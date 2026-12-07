'use strict';

/**
 * Clipboard item class → trade site category id.
 *
 * The trade site filters by category ("armour.quiver"), not by base type. That is
 * the difference between 121 rare Sharktooth Arrow Quivers and 2,392 rare quivers
 * of any base — and it is what makes a price check useful on a common base.
 *
 * Ids verified against Awakened PoE Trade's CATEGORY_TO_TRADE_ID map.
 */

const CATEGORY_BY_CLASS = {
  'Body Armours': 'armour.chest',
  Helmets: 'armour.helmet',
  Gloves: 'armour.gloves',
  Boots: 'armour.boots',
  Shields: 'armour.shield',
  Quivers: 'armour.quiver',

  Belts: 'accessory.belt',
  Rings: 'accessory.ring',
  Amulets: 'accessory.amulet',
  Trinkets: 'accessory.trinket',

  Bows: 'weapon.bow',
  Wands: 'weapon.wand',
  Staves: 'weapon.staff',
  Warstaves: 'weapon.warstaff',
  'One Hand Swords': 'weapon.onesword',
  'Thrusting One Hand Swords': 'weapon.onesword',
  'Two Hand Swords': 'weapon.twosword',
  'One Hand Axes': 'weapon.oneaxe',
  'Two Hand Axes': 'weapon.twoaxe',
  'One Hand Maces': 'weapon.onemace',
  'Two Hand Maces': 'weapon.twomace',
  Claws: 'weapon.claw',
  Daggers: 'weapon.dagger',
  'Rune Daggers': 'weapon.runedagger',
  Sceptres: 'weapon.sceptre',
  'Fishing Rods': 'weapon.rod',

  Jewels: 'jewel',
  'Abyss Jewels': 'jewel.abyss',
  'Cluster Jewels': 'jewel.cluster',

  'Life Flasks': 'flask',
  'Mana Flasks': 'flask',
  'Hybrid Flasks': 'flask',
  'Utility Flasks': 'flask',

  Maps: 'map',
  Tinctures: 'tincture',
  Charms: 'azmeri.charm',
  'Sanctum Relics': 'sanctum.relic',
  Viscera: 'viscera.body'
};

function categoryFor(itemClass) {
  return CATEGORY_BY_CLASS[itemClass] || null;
}

module.exports = { categoryFor, CATEGORY_BY_CLASS };
