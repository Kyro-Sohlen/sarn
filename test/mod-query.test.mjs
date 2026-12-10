import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildQuery } = require('../src/main/trade/query.js');
const { buildClusterPlan } = require('../src/main/trade/cluster.js');
const { groupFilters } = require('../src/main/trade/client.js');
const { normalizeText } = require('../src/main/trade/stats.js');

test('reduced modifiers query the increased stat as a negative max', () => {
  const item = {
    rarity: 'unique',
    name: 'Rime Gaze',
    baseType: 'Mind Cage',
    tradeBase: 'Mind Cage',
    itemClass: 'Helmets',
    mods: []
  };
  const body = buildQuery(
    item,
    [{ id: 'explicit.stat_2339757871', min: 50, max: null, negated: true }],
    { withBase: false }
  );
  const filter = body.query.stats[0].filters[0];
  assert.equal(filter.id, 'explicit.stat_2339757871');
  assert.equal(filter.value.max, -50);
  assert.equal(filter.value.min, undefined);
});

test('item level is a miscellaneous filter, not a stat', () => {
  const body = buildQuery(
    { rarity: 'rare', baseType: 'Opal Wand', itemClass: 'Wands', mods: [] },
    [{ id: 'misc.ilvl', min: 70, max: 80 }],
    { category: 'weapon.wand' }
  );
  assert.equal(body.query.stats[0].filters.length, 0);
  assert.deepEqual(body.query.filters.misc_filters.filters.ilvl, { min: 70, max: 80 });
});

test('base mode searches the exact base type, not the category', () => {
  const body = buildQuery(
    { rarity: 'rare', baseType: 'Opal Wand', tradeBase: 'Opal Wand', itemClass: 'Wands', mods: [] },
    [],
    { exactBase: true, category: 'weapon.wand' }
  );
  assert.equal(body.query.type, 'Opal Wand');
  assert.equal(body.query.filters, undefined);
});

test('cluster jewels use the inline item level in the query', () => {
  const item = {
    itemClass: 'Jewels',
    rarity: 'rare',
    baseType: 'Large Cluster Jewel',
    itemLevel: 84,
    raw: 'Adds 8 Passive Skills',
    mods: []
  };
  const plan = buildClusterPlan(item, { index: new Map() }, { mins: { 'misc.ilvl': 85 } });
  assert.equal(plan.query.type, 'Large Cluster Jewel');
  assert.equal(plan.query.filters.misc_filters.filters.ilvl.min, 85);
});

test('cluster base mode pins the enchant grant and passive count', () => {
  const grantText = 'Added Small Passive Skills grant: 12% increased Attack Damage while holding a Shield';
  const stats = {
    index: new Map([
      [
        normalizeText(grantText),
        [{ type: 'enchant', id: 'enchant.stat_3948993189|123', text: grantText }]
      ]
    ])
  };
  const item = {
    itemClass: 'Jewels',
    rarity: 'rare',
    baseType: 'Large Cluster Jewel',
    itemLevel: 82,
    raw: [
      'Adds 8 Passive Skills',
      '2 Added Passive Skills are Jewel Sockets',
      grantText,
      'Added Small Passive Skills also grant: 5% increased Mana Regeneration Rate',
      '1 Added Passive Skill is Fuel the Fight'
    ].join('\n'),
    mods: []
  };
  const plan = buildClusterPlan(item, stats, { baseMode: true, mins: { 'misc.ilvl': 82 } });
  const ids = plan.query.stats[0].filters.map((filter) => filter.id);
  assert.deepEqual(ids, ['enchant.stat_3086156145', 'enchant.stat_3948993189']);
  assert.equal(plan.query.stats[0].filters[1].value.option, 123);
  assert.equal(plan.query.filters.misc_filters.filters.ilvl.min, 82);
  assert.equal(plan.filters.length, 2);
  assert.ok(plan.filters.every((filter) => filter.baseIdentity && filter.enabled));
});

test('a single energy-shield roll stays explicit, not pseudo', () => {
  const pseudoId = 'pseudo.pseudo_total_energy_shield';
  const stats = { byId: new Map([[pseudoId, { text: '+# total maximum Energy Shield' }]]) };
  const mod = { text: '+32 to maximum Energy Shield', values: [32], type: 'explicit' };
  const stat = { id: 'explicit.stat_es', text: '+# to maximum Energy Shield', type: 'explicit' };
  const [filter] = groupFilters([{ mod, stat }], stats);
  assert.equal(filter.pseudo, false);
  assert.equal(filter.id, 'explicit.stat_es');
});

test('multiple life rolls still combine into a pseudo total', () => {
  const pseudoId = 'pseudo.pseudo_total_life';
  const stats = { byId: new Map([[pseudoId, { text: '+# total maximum Life' }]]) };
  const stat = { id: 'explicit.stat_life', text: '+# to maximum Life', type: 'explicit' };
  const mods = [32, 15].map((value) => ({
    text: `+${value} to maximum Life`,
    values: [value],
    type: 'explicit'
  }));
  const [filter] = groupFilters(mods.map((mod) => ({ mod, stat })), stats);
  assert.equal(filter.pseudo, true);
  assert.equal(filter.id, pseudoId);
});

test('normal modifiers keep positive ranges', () => {
  const item = {
    rarity: 'unique',
    name: 'Test',
    baseType: 'Mind Cage',
    tradeBase: 'Mind Cage',
    itemClass: 'Helmets',
    mods: []
  };
  const body = buildQuery(item, [{ id: 'explicit.stat_1', min: 10, max: 20 }], { withBase: false });
  const filter = body.query.stats[0].filters[0];
  assert.equal(filter.value.min, 10);
  assert.equal(filter.value.max, 20);
});
