import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildItemText } = require('../src/main/ocr/item-text');
const { parseItem } = require('../src/main/trade/item-parser');

const unique = buildItemText([
  'Item Class: Bows',
  'Rarity: Unique',
  'Dread Shot',
  'Spine Bow',
  '+35 to Dexterity',
  '+20% to Critical Strike Multiplier'
]);
const uniqueItem = parseItem(unique);
assert.equal(uniqueItem.ok, true, 'unique OCR text must parse');
assert.equal(uniqueItem.item.rarity, 'unique');
assert.equal(uniqueItem.item.name, 'Dread Shot');
assert.equal(uniqueItem.item.baseType, 'Spine Bow');

const rare = buildItemText([
  'Item Class: Boots',
  'Rarity: Rare',
  'Doom Pace',
  'Two-Toned Boots',
  '+42% to Fire Resistance',
  '+38% to Cold Resistance'
]);
const rareItem = parseItem(rare);
assert.equal(rareItem.ok, true, 'rare OCR text must parse');
assert.equal(rareItem.item.name, 'Doom Pace');
assert.equal(rareItem.item.baseType, 'Two-Toned Boots');

const currency = buildItemText(['Item Class: Currency', 'Rarity: Currency', 'Divine Orb']);
assert.match(currency, /Rarity: Currency/);
assert.match(currency, /Divine Orb/);

assert.throws(
  () => buildItemText(['PRICE CHECK', 'Two-Toned Boots', 'LISTINGS']),
  /No item tooltip found/
);

console.log('ocr tests passed: unique, rare, currency, no-tooltip');
