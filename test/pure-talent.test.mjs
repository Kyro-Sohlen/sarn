import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseItem } = require('../src/main/trade/item-parser.js');

const PURE_TALENT = `Item Class: Jewels
Rarity: Unique
Pure Talent
Viridian Jewel
--------
Limited to: 1
--------
Item Level: 85
--------
{ Unique Modifier — Life, Attack }
While your Passive Skill Tree connects to the Duelist's starting location, you gain:
1% of Attack Damage Leeched as Life
{ Unique Modifier — Critical }
While your Passive Skill Tree connects to the Shadow's starting location, you gain:
+0.5% to Critical Strike Chance
{ Unique Modifier — Mana }
While your Passive Skill Tree connects to the Witch's starting location, you gain:
0.5% of Mana Regenerated per second
{ Unique Modifier — Damage, Elemental }
While your Passive Skill Tree connects to the Templar's starting location, you gain:
Damage Penetrates 5% Elemental Resistances
{ Unique Modifier — Attribute }
While your Passive Skill Tree connects to the Scion's starting location, you gain:
+25 to All Attributes
{ Unique Modifier — Attack }
While your Passive Skill Tree connects to the Marauder's starting location, you gain:
Melee Skills have 25% increased Area of Effect
{ Unique Modifier — Speed }
While your Passive Skill Tree connects to the Ranger's starting location, you gain:
7% increased Movement Speed`;

test('Pure Talent conditions attach to effects and are not filters', () => {
  const parsed = parseItem(PURE_TALENT);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.item.mods.length, 7);
  for (const mod of parsed.item.mods) {
    assert.match(mod.condition, /^While your Passive Skill Tree connects/);
    assert.doesNotMatch(mod.text, /starting location|you gain:/);
  }
  const texts = parsed.item.mods.map((mod) => mod.text);
  assert.ok(texts.includes('+0.5% to Critical Strike Chance'));
  assert.ok(texts.includes('Melee Skills have 25% increased Area of Effect'));
  assert.ok(texts.includes('+25 to All Attributes'));
});

test('Replica Pure Talent class condition is recognised too', () => {
  const text = PURE_TALENT.replace(
    "While your Passive Skill Tree connects to the Duelist's starting location, you gain:",
    "While your Passive Skill Tree connects to a class' starting location, you gain:"
  );
  const parsed = parseItem(text);
  const conditioned = parsed.item.mods.filter((mod) => mod.condition);
  assert.equal(conditioned.length, 7);
  assert.match(conditioned[0].condition, /class' starting location/);
});
