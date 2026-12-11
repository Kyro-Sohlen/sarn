import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { priceCheck } = require('../src/main/trade/client.js');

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
  const implicits = preview.filters.filter((filter) => filter.implicit && !filter.property);
  assert.equal(implicits.length, 2);
  assert.ok(implicits.some((filter) => /Cannot roll Modifiers of Non-Chaos/.test(filter.text)));
  assert.equal(implicits.every((filter) => filter.enabled === false), true);
});
