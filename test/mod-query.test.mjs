import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildQuery } = require('../src/main/trade/query.js');
const { buildClusterPlan } = require('../src/main/trade/cluster.js');
const { groupFilters, groupMin, propertyFilterRows, requiresCorruption } = require('../src/main/trade/client.js');
const { normalizeText } = require('../src/main/trade/stats.js');
const { categoryFor, isEquipment, normalizeClass } = require('../src/main/trade/categories.js');
const { getEngine } = require('../src/main/data/matrix/engine.js');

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

test('database class names normalize to printed item classes', () => {
  assert.equal(normalizeClass('Body Armour'), 'Body Armours');
  assert.equal(normalizeClass('Wand'), 'Wands');
  assert.equal(categoryFor('Body Armour'), 'armour.chest');
  assert.equal(categoryFor('Wand'), 'weapon.wand');
  assert.equal(isEquipment('Body Armour'), true);
  assert.equal(isEquipment('Wand'), true);
});

test('unidentified items only search unidentified listings', () => {
  const rare = buildQuery(
    {
      rarity: 'rare',
      baseType: 'Vaal Regalia',
      tradeBase: 'Vaal Regalia',
      itemClass: 'Body Armours',
      unidentified: true,
      mods: []
    },
    [],
    { category: 'armour.chest' }
  );
  assert.equal(rare.query.name, undefined);
  assert.equal(rare.query.filters.misc_filters.filters.identified.option, 'false');
  assert.equal(rare.query.filters.type_filters.filters.category.option, 'armour.chest');
  assert.equal(rare.query.filters.type_filters.filters.rarity.option, 'rare');

  const unique = buildQuery(
    {
      rarity: 'unique',
      name: 'Twyzel',
      baseType: 'Blasting Wand',
      tradeBase: 'Blasting Wand',
      itemClass: 'Wands',
      unidentified: true,
      mods: []
    },
    []
  );
  assert.equal(unique.query.name, undefined);
  assert.equal(unique.query.filters.misc_filters.filters.identified.option, 'false');
  assert.equal(unique.query.filters.type_filters.filters.rarity.option, 'unique');
});

test('DPS filters are integers while attack speed and crit keep decimals', () => {
  const rows = propertyFilterRows({
    itemClass: 'Wands',
    weapon: { dps: 159.5, aps: 1.39, crit: 6.93 },
    affixes: { maxPrefixes: 3, emptyPrefixes: 1, emptySuffixes: 2 }
  });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(byId['weapon.dps'].step, 1);
  assert.equal(byId['weapon.pdps']?.step ?? 1, 1);
  assert.equal(byId['weapon.aps'].step, 0.01);
  assert.equal(byId['weapon.crit'].step, 0.01);
  assert.equal(byId['pseudo.pseudo_number_of_empty_prefix_mods'].minOnly, true);
  assert.equal(byId['pseudo.pseudo_number_of_empty_suffix_mods'].minOnly, true);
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

test('fixed unique modifiers remain searchable', () => {
  const grouped = groupFilters(
    [
      {
        mod: { text: 'Magic Utility Flasks cannot be Used', values: [], fixedUnique: true },
        stat: { id: 'explicit.fixed', text: 'Magic Utility Flasks cannot be Used', type: 'explicit' }
      }
    ],
    { byId: new Map() }
  );
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].id, 'explicit.fixed');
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

test('a zero field does not turn a negative unique roll into a zero minimum', () => {
  const group = { id: 'explicit.stat_4220027924', roll: -14, bounds: { min: -15, max: -10 } };
  assert.equal(groupMin(group, { rarity: 'unique' }, { [group.id]: 0 }, 0.9, false), -14);
});

test('unique property filters use the printed value, not a 90% threshold', () => {
  const rows = propertyFilterRows(
    { rarity: 'unique', itemClass: 'Gloves', defences: { armour: 112, evasion: 98 } },
    {}
  );
  assert.equal(rows.find((row) => row.id === 'armour.ar')?.min, 112);
  assert.equal(rows.find((row) => row.id === 'armour.ev')?.min, 98);
});


test('PoE2 socket count is parsed and queried as an equipment filter', () => {
  const { parseItem } = require('../src/main/trade/item-parser.js');
  const text = [
    'Item Class: Body Armours',
    'Rarity: Rare',
    'Test Plate',
    'Expert Plate',
    '--------',
    'Armour: 100',
    '--------',
    'Item Level: 80',
    '--------',
    'Sockets: S S S',
    '--------',
    '+10 to maximum Life',
    '--------',
    'Corrupted'
  ].join('\n');
  const parsed = parseItem(text);
  assert.equal(parsed.item.sockets.length, 3);
  const query = buildQuery(
    { rarity: 'rare', itemClass: 'Body Armours', baseType: 'Expert Plate', tradeBase: 'Expert Plate', mods: [], sockets: parsed.item.sockets },
    [{ id: 'socket.count', min: 3, max: 3 }],
    { category: 'armour.chest', game: 'poe2' }
  );
  assert.equal(query.query.filters.equipment_filters.filters.total_augment_sockets.min, 3);
  assert.equal(query.query.filters.equipment_filters.filters.total_augment_sockets.max, 3);
});


test('corruption is inferred from values only possible on a corrupted item', () => {
  assert.equal(requiresCorruption({ game: 'poe2', itemClass: 'Bows', sockets: ['S','S','S'] }), true);
  assert.equal(requiresCorruption({ game: 'poe2', itemClass: 'Gloves', sockets: ['S','S'] }), true);
  assert.equal(requiresCorruption({ game: 'poe2', itemClass: 'Body Armours', sockets: ['S','S'] }), false);
  assert.equal(requiresCorruption({ game: 'poe2', itemClass: 'Skill Gems', gemLevel: 21 }), true);
  assert.equal(requiresCorruption({ game: 'poe2', itemClass: 'Skill Gems', gemLevel: 20 }), false);
  assert.equal(requiresCorruption({ game: 'poe2', itemClass: 'Bows' }, { 'socket.count': 3 }), true);
});


test('PoE1 socket counts do not imply corruption', () => {
  assert.equal(requiresCorruption({ game: 'poe1', itemClass: 'Body Armours', sockets: ['S','S','S','S','S','S'] }), false);
  assert.equal(requiresCorruption({ game: 'poe1', itemClass: 'Bows' }, { 'socket.count': 6 }), false);
});


test('influence stat ids are only labelled when exclusive', () => {
  const labels = getEngine('poe1').influenceStatLabels();
  assert.equal(labels.get('implicit.stat_3342989455'), undefined);
  assert.equal(labels.get('implicit.stat_1880071428'), undefined);
  assert.ok(labels.size > 0);
});


test('Foulborn uniques query the real name and mutated flag', () => {
  const base = {
    rarity: 'unique',
    name: "Foulborn Great Old One's Ward",
    tradeName: "Great Old One's Ward",
    baseType: 'Corrugated Buckler',
    tradeBase: 'Corrugated Buckler',
    itemClass: 'Shields',
    variant: 'foulborn',
    mods: [],
    unidentified: false
  };
  const foulborn = buildQuery(base, [], { game: 'poe1' }).query;
  assert.equal(foulborn.name, "Great Old One's Ward");
  assert.equal(foulborn.filters.misc_filters.filters.mutated.option, 'true');
  assert.equal(foulborn.filters.misc_filters.filters.foulborn_item, undefined);
  const normal = buildQuery({ ...base, name: "Great Old One's Ward", tradeName: undefined, variant: null }, [], { game: 'poe1' }).query;
  assert.equal(normal.filters.misc_filters, undefined);
});


test('influence listing labels only use exclusive stat ids', () => {
  const labels = getEngine('poe1').influenceStatLabels();
  // Shared by base/unique and influence domains, so it must not be labelled.
  assert.equal(labels.get('implicit.stat_3342989455'), undefined);
  assert.equal(labels.get('implicit.stat_1880071428'), undefined);
  assert.ok(labels.size > 0);
});


test('corrupted item state alone does not force a corrupted-only search', () => {
  assert.equal(requiresCorruption({ game: 'poe1', corrupted: true }), false);
  assert.equal(requiresCorruption({ game: 'poe1', twiceCorrupted: true }), false);
});
