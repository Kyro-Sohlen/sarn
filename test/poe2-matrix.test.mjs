import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getEngine } = require('../src/main/data/matrix/engine.js');
const { parseItem } = require('../src/main/trade/item-parser.js');
const { uniqueDefaultMin } = require('../src/main/trade/client.js');

test('the PoE2 matrix is a separate database', () => {
  assert.equal(fs.existsSync('data/poe2/db/sarn-poe2.sqlite'), true);
  const engine = getEngine('poe2');
  assert.equal(engine.meta().game, 'poe2');
  assert.ok(Number(engine.meta().count_items) > 3000);
  assert.ok(Number(engine.meta().count_mods) > 10000);
  assert.ok(Number(engine.meta().count_uniques) > 500);
});

test('PoE2 bases, gems and uniques load from the matrix', () => {
  const engine = getEngine('poe2');
  assert.equal(engine.base('Heavy Belt')?.name, 'Heavy Belt');
  assert.equal(engine.base('Long Quarterstaff')?.name, 'Long Quarterstaff');
  const gem = engine.base('Ice Nova');
  assert.equal(gem?.class_name, 'Skill Gem');
  const uniques = engine.searchUniques('Headhunter', 10);
  assert.ok(uniques.some((entry) => entry.name === 'Headhunter' && entry.base === 'Heavy Belt'));
  assert.ok(uniques.every((entry) => entry.id > 0), 'PoE1 catalog fallback must not leak into PoE2');
});

test('PoE2 unique modifiers are available to the manual builder', () => {
  const engine = getEngine('poe2');
  const entry = engine.searchUniques('Headhunter', 1)[0];
  const unique = engine.manualUnique(entry.id);
  assert.equal(unique.name, 'Headhunter');
  assert.ok(unique.variants[0].mods.some((mod) => /maximum Life/i.test(mod.text)));
});

test('PoE2 base implicits stay implicit, not corrupted', () => {
  const engine = getEngine('poe2');
  const item = parseItem(`Item Class: Rings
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
--------
`).item;
  const stats = engine.recognize(item).stats;
  assert.equal(stats[0].classification.domain, 'base_implicit');
  assert.equal(stats[2].classification.domain, 'explicit_suffix');
});

test('negative unique rolls search with a negative minimum', () => {
  assert.equal(uniqueDefaultMin(-14, { min: -15, max: -10 }), -14);
});

test('PoE2 modifier search uses PoE2 domains', () => {
  const engine = getEngine('poe2');
  const mods = engine.manualMods('physical damage', 10);
  assert.ok(mods.length > 0);
  assert.ok(mods.some((mod) => mod.domains.includes('explicit_prefix')));
});

