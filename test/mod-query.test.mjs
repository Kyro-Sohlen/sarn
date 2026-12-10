import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildQuery } = require('../src/main/trade/query.js');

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
