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

const flask = buildItemText(
  [
    'CONTINUOUS JADE FLASK OF THE HARE',
    'QUALITY: +20%',
    'LASTS 7.20 SECONDS',
    'CONSUMES 30 OF 60 CHARGES ON USE',
    '+1500 TO EVASION RATING',
    'REQUIRES LEVEL 27',
    'USED WHEN CHARGES REACH FULL',
    '21% INCREASED CHARGE RECOVERY',
    '8% INCREASED MOVEMENT SPEED'
  ],
  { bases: new Set([...bases, 'Jade Flask']), uniques }
);
const flaskItem = parseItem(flask);
assert.equal(flaskItem.ok, true, 'magic flask must parse');
assert.equal(flaskItem.item.rarity, 'magic');
assert.equal(flaskItem.item.name, 'Continuous Jade Flask of the Hare');
assert.equal(flaskItem.item.baseType, 'Jade Flask');
assert.equal(flaskItem.item.itemClass, 'Flasks');
assert.ok(flaskItem.item.mods.length >= 3);

const meta = new Map([
  ['two-toned boots', { group: 'armour', label: 'Armour' }],
  ['jade flask', { group: 'flask', label: 'Flasks' }],
  ['scroll of wisdom', { group: 'currency', label: 'Currency' }]
]);

const white = buildItemText(['Two-Toned Boots'], {
  bases: new Set([...bases, 'Scroll of Wisdom']),
  uniques,
  meta
});
const whiteItem = parseItem(white);
assert.equal(whiteItem.ok, true, 'one-line white item must parse');
assert.equal(whiteItem.item.rarity, 'normal');
assert.equal(whiteItem.item.baseType, 'Two-Toned Boots');

assert.throws(
  () =>
    buildItemText(['Scroll of Wisdom'], {
      bases: new Set(['Scroll of Wisdom']),
      uniques,
      meta
    }),
  /No item tooltip found/,
  'a bare currency stash label is not a tooltip'
);

const variant = buildItemText(
  [
    "FOULBORN BEREK'S RESPITE",
    'TWO-STONE RING',
    'REQUIRES LEVEL 20',
    '+15% TO FIRE AND LIGHTNING RESISTANCES',
    '+37 TO MAXIMUM MANA'
  ],
  { bases: new Set([...bases, 'Two-Stone Ring']), uniques: new Set(["Berek's Respite"]), meta }
);
const variantItem = parseItem(variant);
assert.equal(variantItem.ok, true);
assert.equal(variantItem.item.rarity, 'unique');
assert.equal(variantItem.item.name, "Berek's Respite");
assert.equal(variantItem.item.variant, 'foulborn');

assert.throws(() => buildItemText(['PRICE CHECK', 'LISTINGS', '2 buyable now'], { bases, uniques }), /No item tooltip found/);

console.log('ocr tests passed: real tooltip, magic, white, UI-noise, currency label, copied text');
