import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { applyLayout, templateOf } = require('../src/main/trade/unique-layouts.js');

test('layout enrichment never drops or replaces parsed mods', () => {
  const item = {
    mods: [
      { text: 'A parsed stat not present in the layout', values: [1] },
      { text: '+50% to Item Rarity', values: [50] }
    ]
  };
  const original = JSON.stringify(item.mods);
  const layout = {
    mods: [
      {
        description: '+50% to Item Rarity',
        template: templateOf('+50% to Item Rarity'),
        domain: 'implicit',
        values: [50],
        parts: [],
        bounds: null,
        statId: 'implicit.stat_3917489142',
        support: false
      },
      {
        description: 'A layout-only stat',
        template: templateOf('A layout-only stat'),
        domain: 'explicit',
        values: [9],
        parts: [],
        bounds: null,
        statId: null,
        support: false
      }
    ]
  };
  applyLayout(item, layout, item.mods);
  assert.equal(item.mods.length, 2);
  assert.equal(item.mods[0].text, 'A parsed stat not present in the layout');
  assert.equal(item.mods[1].text, '+50% to Item Rarity');
  assert.equal(item.mods[1].type, 'implicit');
  assert.equal(item.mods[1].statId, 'implicit.stat_3917489142');
  assert.notEqual(JSON.stringify(item.mods), original);
  assert.ok(item.mods.every((mod) => Number.isFinite(mod.values[0])));
});
