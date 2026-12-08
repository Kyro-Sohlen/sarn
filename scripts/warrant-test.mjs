import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  parseItem,
  isMercenaryWarrant,
  shouldPriceAsCurrency
} = require('../src/main/trade/item-parser');

const warrant = parseItem(readFileSync('test/fixtures/mercenary-warrant-real.txt', 'utf8'));
assert.equal(warrant.ok, true);
assert.equal(warrant.item.itemClass, 'Map Fragments');
assert.equal(warrant.item.baseType, 'Mercenary Warrant');
assert.equal(isMercenaryWarrant(warrant.item), true);
// Regression: this used to route into the bulk-currency pricer because of Map Fragments.
assert.equal(shouldPriceAsCurrency(warrant.item), false);

const fragment = parseItem(`Item Class: Map Fragments
Rarity: Normal
Sacrifice at Dusk
--------
`);
assert.equal(fragment.ok, true);
assert.equal(shouldPriceAsCurrency(fragment.item), true);

console.log('warrant routing tests passed: warrant is an item, fragments stay currency');
