import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildItemText } = require('../src/main/ocr/item-text');
const { parseItem } = require('../src/main/trade/item-parser');

const bases = new Set([
  'Sharktooth Arrow Quiver',
  'Spine Bow',
  'Two-Toned Boots',
  'Divine Orb'
]);
const uniques = new Set(['Dread Shot']);

// Real tooltip shape: no "Rarity:" or "Item Class:" line.
const rare = buildItemText(
  [
    'Onslaught',
    'Sharktooth Arrow Quiver',
    'Requires Level 20, 35 Dex',
    'Gain 8 Life per Enemy Hit with Attacks',
    'Adds 6 to 9 Physical Damage to Attacks',
    '+4 to maximum Life',
    '+9% to Lightning Resistance'
  ],
  { bases, uniques }
);
const rareItem = parseItem(rare);
assert.equal(rareItem.ok, true, 'real-tooltip rare must parse');
assert.equal(rareItem.item.rarity, 'rare');
assert.equal(rareItem.item.name, 'Onslaught');
assert.equal(rareItem.item.baseType, 'Sharktooth Arrow Quiver');
assert.equal(rareItem.item.itemClass, 'Quivers');
assert.ok(rareItem.item.mods.length >= 3);

const unique = buildItemText(
  ['Dread Shot', 'Spine Bow', '+35 to Dexterity', '+20% to Critical Strike Multiplier'],
  { bases, uniques }
);
const uniqueItem = parseItem(unique);
assert.equal(uniqueItem.ok, true, 'real-tooltip unique must parse');
assert.equal(uniqueItem.item.rarity, 'unique');
assert.equal(uniqueItem.item.name, 'Dread Shot');
assert.equal(uniqueItem.item.baseType, 'Spine Bow');

// Copied-text shape still works (explicit metadata).
const explicit = buildItemText(
  ['Item Class: Boots', 'Rarity: Rare', 'Doom Pace', 'Two-Toned Boots', '+42% to Fire Resistance'],
  { bases, uniques }
);
const explicitItem = parseItem(explicit);
assert.equal(explicitItem.ok, true);
assert.equal(explicitItem.item.baseType, 'Two-Toned Boots');

const currency = buildItemText(['Item Class: Currency', 'Rarity: Currency', 'Divine Orb'], {
  bases,
  uniques
});
assert.match(currency, /Rarity: Currency/);

const noisy = buildItemText(
  [
    'PRICE CHECK',
    'Sharktooth Arrow Quiver',
    'Quivers',
    'STAT FILTERS',
    'GAIN 8 LIFE PER ENEMY HIT WITH ATTACKS',
    'LISTINGS',
    'ONSLAUGHT BRAND',
    'SHARKTOOTH ARROW QUIVER',
    'REQUIRES LEVEL 15',
    'GAIN 8 LIFE PER ENEMY HIT WITH ATTACKS',
    'ADDS 6 TO 9 PHYSICAL DAMAGE TO ATTACKS',
    '70KlNCREASED ATTACK SPEED',
    '.+4 TO MAXIMUM LIFE',
    '+9% TO LIGHTNING RESISTANCE',
    "INC'&ASEb STUN DURATION ON ENEMIES",
    '13% INCREASED DAMAGE WITH Bow SKILLS',
    'LISTINGS',
    'ilvl 85',
    '4',
    '12'
  ],
  { bases, uniques }
);
const noisyItem = parseItem(noisy);
assert.equal(noisyItem.ok, true);
assert.equal(noisyItem.item.name, 'Onslaught Brand');
assert.equal(noisyItem.item.baseType, 'Sharktooth Arrow Quiver');
assert.equal(noisyItem.item.mods.length, 6);
assert.ok(noisyItem.item.mods.some((mod) => mod.text.startsWith('+4')));
assert.ok(!noisyItem.item.mods.some((mod) => /^\d+$/.test(mod.text.trim())));

assert.throws(() => buildItemText(['PRICE CHECK', 'LISTINGS', '2 buyable now'], { bases, uniques }), /No item tooltip found/);

console.log('ocr tests passed: real tooltip, UI-noise rejection, copied text, currency');
