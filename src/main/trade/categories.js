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
  Wombgifts: 'wombgift',
};

const VISCERA_CATEGORY = {
  head: 'viscera.head',
  arm: 'viscera.arm',
  body: 'viscera.body',
  leg: 'viscera.leg'
};

// The local item database stores singular class names, while clipboard text and
// trade categories use the plural printed class.
const CLASS_ALIASES = {
  Amulet: 'Amulets',
  Belt: 'Belts',
  'Body Armour': 'Body Armours',
  Bow: 'Bows',
  Claw: 'Claws',
  Dagger: 'Daggers',
  Flask: 'Utility Flasks',
  Helmet: 'Helmets',
  Jewel: 'Jewels',
  'One Handed Axe': 'One Hand Axes',
  'One Handed Mace': 'One Hand Maces',
  'One Handed Sword': 'One Hand Swords',
  Quiver: 'Quivers',
  Ring: 'Rings',
  Sceptre: 'Sceptres',
  Shield: 'Shields',
  Staff: 'Staves',
  Tincture: 'Tinctures',
  'Two Handed Axe': 'Two Hand Axes',
  'Two Handed Mace': 'Two Hand Maces',
  'Two Handed Sword': 'Two Hand Swords',
  Wand: 'Wands'
};

function normalizeClass(itemClass) {
  return CLASS_ALIASES[itemClass] || itemClass;
}

const POE2_CATEGORY_BY_CLASS = {
  Claws: 'weapon.claw',
  Daggers: 'weapon.dagger',
  'One Hand Swords': 'weapon.onesword',
  'One Hand Axes': 'weapon.oneaxe',
  'One Hand Maces': 'weapon.onemace',
  Spears: 'weapon.spear',
  Flails: 'weapon.flail',
  'Two Hand Swords': 'weapon.twosword',
  'Two Hand Axes': 'weapon.twoaxe',
  'Two Hand Maces': 'weapon.twomace',
  Quarterstaves: 'weapon.warstaff',
  Talismans: 'weapon.talisman',
  Bows: 'weapon.bow',
  Crossbows: 'weapon.crossbow',
  Wands: 'weapon.wand',
  Sceptres: 'weapon.sceptre',
  Staves: 'weapon.staff',
  'Fishing Rods': 'weapon.rod',
  Helmets: 'armour.helmet',
  'Body Armours': 'armour.chest',
  Gloves: 'armour.gloves',
  Boots: 'armour.boots',
  Quivers: 'armour.quiver',
  Shields: 'armour.shield',
  'Tower Shields': 'armour.shield',
  'Crest Shields': 'armour.shield',
  Targes: 'armour.shield',
  Foci: 'armour.focus',
  Bucklers: 'armour.buckler',
  Amulets: 'accessory.amulet',
  Belts: 'accessory.belt',
  Rings: 'accessory.ring',
  Jewels: 'jewel',
  'Life Flasks': 'flask.life',
  'Mana Flasks': 'flask.mana',
  Charms: 'flask.charm',
  Flask: 'flask',
  Runes: 'currency.rune',
  'Soul Cores': 'currency.soulcore',
  Idols: 'currency.idol',
  Waystones: 'map.waystone',
  Tablets: 'map.tablet',
  'Map Fragments': 'map.fragment',
  Logbooks: 'map.logbook',
  Breachstones: 'map.breachstone',
  Baryas: 'map.barya',
  'Pinnacle Keys': 'map.bosskey',
  'Ultimatum Keys': 'map.ultimatum',
  'Sanctum Relics': 'sanctum.relic',
  'Skill Gems': 'gem.activegem',
  'Support Gems': 'gem.supportgem',
  'Meta Gems': 'gem.metagem',
  'Divination Cards': 'card'
};

const POE2_EQUIPMENT = new Set([
  'Claws', 'Daggers', 'One Hand Swords', 'One Hand Axes', 'One Hand Maces',
  'Spears', 'Flails', 'Two Hand Swords', 'Two Hand Axes', 'Two Hand Maces',
  'Quarterstaves', 'Talismans', 'Bows', 'Crossbows', 'Wands', 'Sceptres',
  'Staves', 'Fishing Rods', 'Helmets', 'Body Armours', 'Gloves', 'Boots',
  'Quivers', 'Shields', 'Tower Shields', 'Crest Shields', 'Targes', 'Foci', 'Bucklers'
]);

function categoryFor(itemClass, visceraSlot, game = 'poe1') {
  const normalized = normalizeClass(itemClass);
  if (game === 'poe2') return POE2_CATEGORY_BY_CLASS[normalized] || null;
  if (normalized === 'Viscera') return VISCERA_CATEGORY[visceraSlot] || 'viscera';
  return CATEGORY_BY_CLASS[normalized] || null;
}

/**
 * Item classes whose printed mods are local rolls (weapon damage, armour defences,
 * attack speed). Their trade stats are the "(Local)" twins. Quivers are excluded:
 * their mods describe your bow attacks, not the quiver's own damage.
 */
const EQUIPMENT_CLASSES = new Set([
  'Body Armours',
  'Helmets',
  'Gloves',
  'Boots',
  'Shields',
  'Bows',
  'Wands',
  'Staves',
  'Warstaves',
  'One Hand Swords',
  'Thrusting One Hand Swords',
  'Two Hand Swords',
  'One Hand Axes',
  'Two Hand Axes',
  'One Hand Maces',
  'Two Hand Maces',
  'Claws',
  'Daggers',
  'Rune Daggers',
  'Sceptres',
  'Fishing Rods'
]);

function isEquipment(itemClass, game = 'poe1') {
  const normalized = normalizeClass(itemClass);
  if (game === 'poe2') return POE2_EQUIPMENT.has(normalized);
  return EQUIPMENT_CLASSES.has(normalized);
}

module.exports = {
  categoryFor,
  isEquipment,
  normalizeClass,
  POE2_CATEGORY_BY_CLASS,
  POE2_EQUIPMENT,
  CATEGORY_BY_CLASS,
  EQUIPMENT_CLASSES,
  VISCERA_CATEGORY
};
