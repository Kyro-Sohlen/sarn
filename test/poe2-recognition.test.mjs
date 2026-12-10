import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getEngine } = require('../src/main/data/matrix/engine.js');
const { parseItem } = require('../src/main/trade/item-parser.js');
const { categoryFor } = require('../src/main/trade/categories.js');

const blisteringBond = `Item Class: Rings
Rarity: Unique
Blistering Bond
Ruby Ring
--------
Item Level: 15
--------
{ Implicit Modifier }
+28(20-30)% to Fire Resistance
--------
{ Unique Modifier }
+49(40-60) to maximum Life
+27(20-30)% to Fire Resistance
-14(-15--10)% to Cold Resistance
You take Fire Damage instead of Physical Damage from Bleeding
Fire Damage also Contributes to Bleeding Magnitude
Bleeding you inflict deals Fire Damage instead of Physical Damage
--------
`;

test('recognises a PoE2 unique and keeps base implicits separate', () => {
  const engine = getEngine('poe2');
  const item = parseItem(blisteringBond).item;
  const recognition = engine.recognize(item);
  assert.equal(recognition.base?.name, 'Ruby Ring');
  assert.equal(recognition.selectedUnique?.name, 'Blistering Bond');
  assert.equal(recognition.stats[0].classification.domain, 'base_implicit');
  assert.equal(recognition.stats[2].classification.domain, 'explicit_suffix');
  assert.equal(recognition.stats[3].classification.domain, 'explicit_suffix');
});

test('recognises a PoE2 unique by its complete modifier set', () => {
  const engine = getEngine('poe2');
  const item = parseItem(`Item Class: Belts
Rarity: Unique
Headhunter
Heavy Belt
--------
Item Level: 80
--------
{ Implicit Modifier }
20% increased Stun Threshold
2 Charm Slot
--------
{ Unique Modifier }
+50 to maximum Life
+30 to Strength
+30 to Dexterity
When you kill a Rare monster, you gain its Modifiers for 60 seconds
--------
`).item;
  const recognition = engine.recognize(item);
  assert.equal(recognition.base?.name, 'Heavy Belt');
  assert.equal(recognition.selectedUnique?.name, 'Headhunter');
});

test('PoE2 gem bases and new 1.0 shield classes are recognised', () => {
  const engine = getEngine('poe2');
  assert.equal(engine.base('Ice Nova')?.class_name, 'Skill Gem');
  assert.equal(engine.base('Lightning Mastery')?.class_name, 'Support Gem');
  assert.equal(categoryFor('Tower Shields', null, 'poe2'), 'armour.shield');
  assert.equal(categoryFor('Crest Shields', null, 'poe2'), 'armour.shield');
  assert.equal(categoryFor('Targes', null, 'poe2'), 'armour.shield');
});

test('classifies a PoE2 corruption enhancement as corruption, not an implicit', () => {
  const text = `Item Class: Helmets
Rarity: Unique
The Hollow Mask
Hewn Mask
--------
Evasion Rating: 20
Energy Shield: 13
--------
Requires: Level 5
--------
Item Level: 30
--------
{ Corruption Enhancement — Life }
Regenerate 1.05(1-2)% of maximum Life per second
--------
{ Unique Modifier — Life }
+70(60-80) to maximum Life
--------
Corrupted
`;
  const parsed = parseItem(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.item.mods[0].type, 'corrupted');
  assert.equal(parsed.item.mods[0].label, 'corrupted');
});
