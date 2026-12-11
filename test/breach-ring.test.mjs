import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { priceCheck } = require('../src/main/trade/client.js');
const { parseItem } = require('../src/main/trade/item-parser.js');

const breachRing = `Item Class: Rings
Rarity: Rare
Pandemonium Eye
Fugitive Ring
--------
Item Level: 79
--------
+2% to maximum Chaos Resistance
Cannot roll Modifiers of Non-Chaos Damage Types
--------
+51 to maximum Life
+314 to Accuracy Rating
Regenerate 11.9 Life per second
+36 to maximum Mana`;

test('Breach ring base implicits are never auto-selected', async () => {
  const preview = await priceCheck({
    itemText: breachRing,
    league: 'Covens',
    game: 'poe1',
    cacheDir: path.join(process.cwd(), 'test', '.cache'),
    previewOnly: true
  });
  assert.equal(preview.ok, true);
  assert.equal(parseItem(breachRing).item.gemLevel, undefined);
  const implicits = preview.filters.filter((filter) => filter.implicit && !filter.property);
  assert.equal(implicits.length, 2);
  assert.ok(implicits.some((filter) => /Cannot roll Modifiers of Non-Chaos/.test(filter.text)));
  assert.equal(implicits.every((filter) => filter.enabled === false), true);
});

test('multi-implicit amulet bases are handled generically', async () => {
  const amulet = `Item Class: Amulets
Rarity: Rare
Doom Charm
Focused Amulet
--------
Item Level: 82
--------
-1 Prefix Modifier allowed
-2 Suffix Modifiers allowed
Implicit Modifiers Cannot Be Changed
100% increased Explicit Modifier magnitudes
--------
+40 to maximum Life
+30% to Fire Resistance`;
  const preview = await priceCheck({
    itemText: amulet,
    league: 'Covens',
    game: 'poe1',
    cacheDir: path.join(process.cwd(), 'test', '.cache'),
    previewOnly: true
  });
  assert.equal(preview.ok, true);
  const implicits = preview.filters.filter((filter) => filter.implicit && !filter.property);
  assert.equal(implicits.length, 4);
  assert.equal(implicits.every((filter) => filter.enabled === false), true);
});
