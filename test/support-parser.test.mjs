import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseItem } = require('../src/main/trade/item-parser.js');
const { classifyModHeader } = require('../src/main/trade/mod-headers.js');

test('unlabelled socketed support survives advanced item parsing', () => {
  const text = [
    'Item Class: Helmets',
    'Rarity: Unique',
    'Rime Gaze',
    'Mind Cage',
    '--------',
    'Quality: +12%',
    'Energy Shield: 138',
    '--------',
    'Requirements:',
    'Level: 65',
    'Int: 138',
    '--------',
    'Item Level: 76',
    '--------',
    'Socketed Gems are Supported by Level 20 Concentrated Effect Support',
    '{ Unique Modifier }',
    '+50% to Cold Damage over Time Multiplier',
    '{ Unique Modifier }',
    '50% increased Energy Shield',
    '{ Unique Modifier }',
    '50% reduced Energy Shield Recharge Rate',
    '{ Unique Modifier }',
    '+37(25-75) to maximum Mana'
  ].join('\n');
  const parsed = parseItem(text);
  assert.equal(parsed.ok, true);
  const support = parsed.item.mods.find((mod) => /Socketed Gems/.test(mod.text));
  assert.ok(support, 'support line must not be dropped');
  assert.equal(support.type, 'support');
  assert.deepEqual(support.values, [20]);
  assert.equal(parsed.item.mods.length, 5);
});

test('zero-width space and Unscalable Value do not hide a socketed support', () => {
  const text = [
    'Item Class: Helmets',
    'Rarity: Unique',
    'Rime Gaze',
    'Mind Cage',
    '--------',
    'Item Level: 76',
    '--------',
    '{ Unique Modifier }',
    'Socketed Gems are Supported by Level 20 \u200bConcentrated Effect Support \u2014 Unscalable Value',
    '{ Unique Modifier }',
    '50% increased Energy Shield'
  ].join('\n');
  const parsed = parseItem(text);
  const support = parsed.item.mods.find((mod) => /Socketed Gems/.test(mod.text));
  assert.ok(support);
  assert.equal(support.unscalable, false);
  assert.equal(support.type, 'support');
  assert.deepEqual(support.values, [20]);
  assert.equal(support.text, 'Socketed Gems are Supported by Level 20 Concentrated Effect Support');
});

test('a twice-corrupted item has two implicit corruption outcomes', () => {
  const text = [
    'Item Class: Wands',
    'Rarity: Unique',
    'Twyzel',
    'Blasting Wand',
    '--------',
    'Item Level: 85',
    '--------',
    'Adds 4 to 59 Lightning Damage',
    'Damage Penetrates 8% Elemental Resistances',
    '--------',
    '135% increased Physical Damage',
    '--------',
    'Twice Corrupted'
  ].join('\n');
  const parsed = parseItem(text);
  assert.equal(parsed.item.mods[0].type, 'implicit');
  assert.equal(parsed.item.mods[1].type, 'implicit');
  assert.equal(parsed.item.mods[2].type, 'explicit');
});

test('cluster jewels use two prefix and two suffix slots, not three', () => {
  const text = [
    'Item Class: Jewels',
    'Rarity: Rare',
    'Large Cluster Jewel',
    '--------',
    'Item Level: 82',
    '--------',
    '{ Prefix Modifier "Test" (Tier: 1) }',
    'Added Small Passive Skills also grant: 5% increased Attack Speed',
    '{ Prefix Modifier "Test" (Tier: 1) }',
    '1 Added Passive Skill is Veteran Defender',
    '{ Suffix Modifier "Test" (Tier: 1) }',
    '1 Added Passive Skill is Fuel the Fight',
    '{ Suffix Modifier "Test" (Tier: 1) }',
    '1 Added Passive Skill is Martial Protrusion'
  ].join('\n');
  const parsed = parseItem(text);
  assert.equal(parsed.item.affixes.maxPrefixes, 2);
  assert.equal(parsed.item.affixes.maxSuffixes, 2);
  assert.equal(parsed.item.affixes.emptyPrefixes, 0);
  assert.equal(parsed.item.affixes.emptySuffixes, 0);
});

test('multiline parenthetical descriptions are not parsed as mods', () => {
  const text = [
    'Item Class: Sceptres',
    'Rarity: Rare',
    'Blood Spell',
    'Alternating Sceptre',
    '--------',
    'Item Level: 84',
    '--------',
    '{ Implicit Modifier }',
    'Secrets of Suffering — Unscalable Value',
    '(Cannot Ignite, Chill, Freeze or Shock',
    'Critical Strikes inflict Scorch, Brittle and Sapped)',
    '{ Prefix Modifier "Occultist\'s" (Tier: 4) — Damage, Caster }',
    '59(55-69)% increased Spell Damage'
  ].join('\n');
  const parsed = parseItem(text);
  assert.equal(parsed.item.baseType, 'Alternating Sceptre');
  assert.ok(parsed.item.mods.some((mod) => mod.text === 'Secrets of Suffering'));
  assert.ok(!parsed.item.mods.some((mod) => /Critical Strikes inflict/.test(mod.text)));
  assert.ok(parsed.item.mods.some((mod) => /increased Spell Damage/.test(mod.text)));
});


test('classifies every advanced header family from the game data', () => {
  const cases = [
    ['{ Implicit Modifier — Fire }', 'implicit'],
    ['{ Prefix Modifier "of the Brute" (Tier: 2) — Attribute }', 'explicit'],
    ['{ Suffix Modifier "of the Brute" (Tier: 2) — Attribute }', 'explicit'],
    ['{ Unique Modifier — Life }', 'explicit'],
    ['{ Corruption Enhancement — Life }', 'enchant'],
    ['{ Corruption Implicit Modifier — Caster, Speed }', 'implicit'],
    ['{ Searing Exarch Implicit Modifier (Lesser) }', 'implicit'],
    ['{ Eater of Worlds Implicit Modifier (Lesser) }', 'implicit'],
    ['{ Shaper Implicit Modifier }', 'implicit'],
    ['{ Synthesised Implicit Modifier }', 'implicit'],
    ['{ Delve Implicit Modifier }', 'implicit'],
    ['{ Foulborn Prefix Modifier }', 'explicit'],
    ['{ Cluster Jewel Notable }', 'explicit'],
    ['{ Soul Core Modifier }', 'rune'],
    ['{ Augment Modifier }', 'rune'],
    ['{ Master Crafted Suffix Modifier "of Craft" (Rank: 2) }', 'crafted'],
    ['{ Desecrated Prefix Modifier — Life }', 'desecrated'],
    ['{ Fractured Suffix Modifier — Resistance }', 'fractured'],
    ['{ Crafted Modifier — Life }', 'crafted'],
    ['{ Enchanted Modifier — Life }', 'enchant'],
    ['{ Rune Modifier — Life }', 'rune'],
    ['{ Sanctified Modifier — Life }', 'sanctified'],
    ['{ Future Unknown Modifier — Life }', 'unknown']
  ];
  for (const [line, type] of cases) assert.equal(classifyModHeader(line).type, type, line);
});


test('an unidentified item with no mods is still parseable', () => {
  const text = [
    'Item Class: Body Armours',
    'Rarity: Normal',
    'Feathered Robe',
    '--------',
    'Energy Shield: 35',
    '--------',
    'Requires: Level 11, 22 Int',
    '--------',
    'Unidentified'
  ].join('\n');
  const parsed = parseItem(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.item.unidentified, true);
  assert.equal(parsed.item.baseType, 'Feathered Robe');
  assert.equal(parsed.item.mods.length, 0);
});


test('rune and stackable-currency items are routed to exchange pricing', () => {
  const { shouldPriceAsCurrency } = require('../src/main/trade/item-parser.js');
  assert.equal(shouldPriceAsCurrency({ rarity: 'currency', itemClass: 'Augment', baseType: 'Lesser Iron Rune' }), true);
  assert.equal(shouldPriceAsCurrency({ rarity: 'currency', itemClass: 'Stackable Currency', baseType: "Artificer's Orb" }), true);
});


test('parses built-in granted skills', () => {
  const text = [
    'Item Class: Shields',
    'Rarity: Normal',
    'Wooden Buckler',
    '--------',
    'Block: 20%',
    '--------',
    'Grants Skill: Parry',
    '--------',
    'Unidentified'
  ].join('\n');
  const parsed = parseItem(text);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.item.grantedSkills, [{ name: 'Parry', level: null }]);
});


test('influence and crafted headers keep their label', () => {
  assert.equal(classifyModHeader('{ Searing Exarch Implicit Modifier (Lesser) }').label, 'searing');
  assert.equal(classifyModHeader('{ Eater of Worlds Implicit Modifier (Lesser) }').label, 'eater');
  assert.equal(classifyModHeader('{ Shaper Implicit Modifier }').label, 'shaper');
  assert.equal(classifyModHeader('{ Master Crafted Suffix Modifier "of Craft" (Rank: 2) }').label, 'crafted');
});


test('specific implicit and socketable headers keep their label', () => {
  assert.equal(classifyModHeader('{ Synthesised Implicit Modifier }').label, 'synthesised');
  assert.equal(classifyModHeader('{ Delve Implicit Modifier }').label, 'delve');
  assert.equal(classifyModHeader('{ Foulborn Prefix Modifier }').label, 'foulborn');
  assert.equal(classifyModHeader('{ Cluster Jewel Notable }').label, 'cluster');
  assert.equal(classifyModHeader('{ Soul Core Modifier }').label, 'soulcore');
  assert.equal(classifyModHeader('{ Augment Modifier }').label, 'augment');
});


test('wrapped unique modifier stays one line', () => {
  const text = [
    'Item Class: Rings', 'Rarity: Unique', 'The Taming', 'Prismatic Ring', '--------', 'Item Level: 78', '--------',
    '{ Unique Modifier — Damage, Elemental — 20% Increased }',
    '40(30-40)% increased Elemental Damage with Hits and Ailments for',
    'each type of Elemental Ailment on Enemy',
    '--------',
    'Corrupted'
  ].join('\n');
  const parsed = parseItem(text);
  const mod = parsed.item.mods.find((entry) => entry.text.includes('each type'));
  assert.ok(mod);
  assert.match(mod.text, /for\neach type of Elemental Ailment on Enemy/);
});

test('hybrid numeric stat lines stay separate', () => {
  const text = [
    'Item Class: Body Armours', 'Rarity: Rare', 'Vengeance Ward', "Saint's Hauberk", '--------', 'Item Level: 84', '--------',
    '{ Prefix Modifier "Monk\'s" (Tier: 4) — Life, Defences, Energy Shield }',
    '+8(8-10) to maximum Energy Shield',
    '+22(18-23) to maximum Life'
  ].join('\n');
  const parsed = parseItem(text);
  assert.equal(parsed.item.mods.filter((entry) => entry.affixType === 'prefix').length, 2);
});
