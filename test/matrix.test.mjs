import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MatrixEngine } = require('../src/main/data/matrix/engine.js');

const engine = new MatrixEngine();

test.after(() => engine.close());

test('shared-base unique is resolved from all stats, not the name', () => {
  const item = {
    rarity: 'unique',
    name: 'Mind of the Council',
    baseType: 'Harlequin Mask',
    mods: [
      { text: 'Grants Level 20 Aspect of the Cat' },
      { text: '200% increased Evasion and Energy Shield' },
      { text: '+30% to Cold Resistance' },
      { text: '+1% to Critical Strike Chance while affected by Aspect of the Cat' }
    ]
  };
  const result = engine.recognize(item);
  assert.equal(result.selectedUnique?.name, "Farrul's Bite");
  assert.ok(result.uniqueCandidates.some((candidate) => candidate.name === 'Mind of the Council'));
  assert.equal(result.stats.length, item.mods.length);
});

test('Foulborn support line keeps its text and gets the support domain', () => {
  const item = {
    rarity: 'unique',
    name: "Doedre's Scorn",
    baseType: 'Lunaris Circlet',
    variant: 'foulborn',
    mods: [
      { text: '+26 to Intelligence', type: 'explicit', values: [26] },
      { text: '+106 to maximum Energy Shield', type: 'explicit', values: [106] },
      {
        text: 'Socketed Gems are Supported by Level 30 Impending Doom',
        type: 'explicit',
        values: [30]
      }
    ]
  };
  const snapshot = JSON.stringify(item);
  const result = engine.recognize(item);
  const support = result.stats.find((stat) => /Impending Doom/.test(stat.text));
  assert.equal(support.classification.domain, 'socketed_gem_or_rune');
  assert.equal(support.classification.origin, 'ModFoulborn');
  assert.equal(support.classification.tradeStat?.stat_id, 'explicit.stat_3227145554');
  assert.equal(JSON.stringify(item), snapshot, 'recognition must not mutate parsed mods');
  assert.equal(result.stats.length, item.mods.length);
});

test('cluster jewel enchant and notable are separated', () => {
  const item = {
    rarity: 'magic',
    name: '',
    baseType: 'Large Cluster Jewel',
    mods: [
      { text: 'Added Small Passive Skills grant: 12% increased Attack Damage', type: 'explicit' },
      { text: '1 Added Passive Skill is Adrenaline', type: 'explicit' }
    ]
  };
  const result = engine.recognize(item);
  assert.equal(result.stats[0].classification.domain, 'cluster_enchant');
  assert.equal(result.stats[1].classification.domain, 'cluster_notable');
});

test('unknown stat is preserved and classified as unknown', () => {
  const item = {
    rarity: 'rare',
    baseType: 'Astral Plate',
    mods: [{ text: 'Your mother was a hamster', type: 'explicit', values: [] }]
  };
  const result = engine.recognize(item);
  assert.equal(result.unresolved, 1);
  assert.equal(result.stats[0].text, 'Your mother was a hamster');
  assert.equal(result.stats[0].classification.domain, 'unknown_unclassified');
});

test('socketed support uses the searchable effect stat', () => {
  const support = engine.classify(
    'Socketed Gems are Supported by Level 20 Concentrated Effect Support',
    { type: 'explicit' }
  );
  assert.equal(support.domain, 'socketed_gem_or_rune');
  assert.equal(support.tradeStat?.stat_id, 'explicit.effect_3293595800');
});

test('explicit unique stat does not inherit the crafted trade-stat variant', () => {
  const suppress = engine.classify('+15% chance to Suppress Spell Damage', { type: 'explicit' });
  assert.equal(suppress.domain, 'explicit_suffix');
  assert.equal(suppress.tradeStat?.stat_type, 'explicit');
  assert.equal(suppress.tradeStat?.stat_id, 'explicit.stat_3680664274');

  const dexterity = engine.classify('+58 to Dexterity', { type: 'explicit' });
  assert.equal(dexterity.tradeStat?.stat_type, 'explicit');
  assert.equal(dexterity.tradeStat?.stat_id, 'explicit.stat_3261801346');
});

test('structured unique matrix marks fixed and variable uniques', () => {
  const pure = engine.recognize({
    rarity: 'unique',
    name: 'Pure Talent',
    baseType: 'Viridian Jewel',
    mods: [
      { text: '1% of Attack Damage Leeched as Life' },
      { text: '+25 to All Attributes' }
    ]
  });
  assert.equal(pure.selectedUnique?.name, 'Pure Talent');
  assert.equal(pure.unique?.fixed, true);
  assert.ok(pure.unique.rows.some((row) => row.condition));

  const blunderbore = engine.recognize({
    rarity: 'unique',
    name: 'Blunderbore',
    baseType: 'Astral Plate',
    mods: [
      { text: '74% increased Effect of Shrine Buffs on you' },
      { text: '118% increased Armour' },
      { text: 'You have Lesser Brutal Shrine Buff' }
    ]
  });
  assert.equal(blunderbore.selectedUnique?.name, 'Blunderbore');
  assert.equal(blunderbore.unique?.fixed, false);

  const replica = engine.recognize({
    rarity: 'unique',
    name: 'Replica Pure Talent',
    baseType: 'Viridian Jewel',
    mods: [
      { text: '1% of Life Regenerated per second' },
      { text: '+2 to Melee Strike Range' }
    ]
  });
  assert.equal(replica.selectedUnique?.name, 'Replica Pure Talent');
  assert.equal(replica.unique?.fixed, true);
});

test('base and rarity matrix rows are available', () => {
  const base = engine.base('Vestigial Astral Plate');
  assert.equal(base?.name, 'Astral Plate');
  assert.ok(base.tags.body_armour);
  const rules = engine.rarityRules();
  assert.ok(rules.some((rule) => rule.rarity === 'rare' && rule.prefix_slots === 3));
  const jewelRules = engine.rarityRules('jewel');
  assert.ok(jewelRules.some((rule) => rule.rarity === 'rare' && rule.prefix_slots === 2));
  assert.ok(engine.pools(base.id).some((pool) => pool.pool === 'prefix'));

  const synthetic = engine.base('Mycelium Core');
  assert.match(synthetic?.class_name || '', /^Jewel/);
  const astral = engine.base('Astral Plate');
  assert.equal(astral?.armour_min, 711);
  assert.equal(astral?.armour_max, 782);
});
