/**
 * Bulk audit of every item GGG knows about, against our parser and query builder.
 *
 * Sources: /api/trade/data/items (the exact list the trade site searches against).
 * poedb and the wiki are useful for mechanics, but only this list has the trade
 * names, so it is the one that decides whether a query will hit.
 *
 * What it checks, without spending search budget:
 *   - every unique: name, base type, variant prefixes (Foulborn/Vestigial)
 *   - every base type: parsed correctly from a synthetic rare clipboard
 *   - every unique query: builds without throwing and carries the right name
 *   - anomalies: duplicate names, apostrophe variants, name == base collisions
 *
 * Usage: node scripts/audit-items.mjs [--refresh]
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { request } = require('../src/main/trade/http');
const { parseItem } = require('../src/main/trade/item-parser');
const { buildQuery } = require('../src/main/trade/query');

const CACHE = `${process.env.APPDATA}\\Sarn\\cache\\trade-items-poe1.json`;
const TTL = 24 * 60 * 60 * 1000;
const refresh = process.argv.includes('--refresh');

async function loadItems() {
  if (!refresh && existsSync(CACHE)) {
    const cached = JSON.parse(readFileSync(CACHE, 'utf8'));
    if (Date.now() - cached.at < TTL) return cached.result;
  }
  const { json } = await request('https://www.pathofexile.com/api/trade/data/items', { policy: 'data' });
  mkdirSync(CACHE.replace(/[\\/][^\\/]+$/, ''), { recursive: true });
  writeFileSync(CACHE, JSON.stringify({ at: Date.now(), result: json.result }), 'utf8');
  return json.result;
}

const groups = await loadItems();

const uniques = [];
const bases = new Map();

for (const group of groups) {
  for (const entry of group.entries || []) {
    const name = entry.name || '';
    const type = entry.type || '';
    if (entry.flags && entry.flags.unique && name && type) {
      uniques.push({ name, type, group: group.id });
      if (!bases.has(type)) bases.set(type, group.id);
    } else if (!name && type && !entry.flags?.unique) {
      if (!bases.has(type)) bases.set(type, group.id);
    }
  }
}

const problems = [];
const variants = [];
let parsedOk = 0;
let queryOk = 0;

/* ---------------- uniques ---------------- */

for (const unique of uniques) {
  const text = `Item Class: ${unique.group}\nRarity: Unique\n${unique.name}\n${unique.type}`;
  const result = parseItem(text);
  if (!result.ok) {
    problems.push(`parse failed: ${unique.name} (${unique.type}) — ${result.reason}`);
    continue;
  }

  const item = result.item;

  if (item.variant) {
    variants.push(`${item.variant}: ${unique.name} → ${item.name}`);
    const expected = unique.name.replace(/^(Foulborn|Vestigial)\s+/i, '');
    if (item.name !== expected) problems.push(`variant strip wrong: ${unique.name} → ${item.name}`);
  } else if (item.name !== unique.name) {
    problems.push(`name mismatch: "${unique.name}" parsed as "${item.name}"`);
  }
  if (item.baseType !== unique.type) {
    problems.push(`base mismatch: ${unique.name} — "${unique.type}" parsed as "${item.baseType}"`);
  }
  parsedOk += 1;

  let query;
  try {
    query = buildQuery(item, [], {}).query;
  } catch (error) {
    problems.push(`query threw: ${unique.name} — ${error.message}`);
    continue;
  }

  const expectedName = unique.name.replace(/^(Foulborn|Vestigial)\s+/i, '');
  if (query.name !== expectedName) problems.push(`query name wrong: ${unique.name} → ${query.name}`);
  if (query.type !== unique.type) {
    problems.push(`unique query lacks its base type: ${unique.name} (${unique.type})`);
  }
  if (query.filters?.type_filters?.filters?.category) {
    problems.push(`unique query carries a category filter: ${unique.name}`);
  }
  queryOk += 1;
}

/* ---------------- base types ---------------- */

let baseOk = 0;
for (const [base, group] of bases) {
  // A synthetic rare needs at least one mod line; parseItem rejects empty items
  // (real clipboard text always has mods).
  const text = [
    `Item Class: ${group}`,
    'Rarity: Rare',
    'Audit Name',
    base,
    '--------',
    'Item Level: 80',
    '--------',
    '{ Prefix Modifier "Hale" (Tier: 1) — Life }',
    '+10(5-15) to maximum Life',
    ''
  ].join('\n');
  const result = parseItem(text);
  if (!result.ok) {
    problems.push(`base parse failed: ${base} — ${result.reason}`);
    continue;
  }
  if (result.item.baseType !== base.trim()) {
    problems.push(`base mismatch: "${base}" parsed as "${result.item.baseType}"`);
    continue;
  }
  baseOk += 1;
}

/* ---------------- anomalies ---------------- */

/* ---------------- fixture regressions ---------------- */

const fixtures = [
  ['quiver-real.txt', (item) => item.baseType === 'Sharktooth Arrow Quiver' && !item.fractured],
  ['foulborn-ward.txt', (item) => item.variant === 'foulborn' && item.name === "Great Old One's Ward"],
  ['fractured-wand.txt', (item) => item.fractured && item.mods.some((mod) => mod.type === 'fractured')],
  ['three-dragons.txt', (item) => item.name === 'The Three Dragons' && item.mods.filter((m) => m.unscalable).length === 3],
  ['unblinking-eye.txt', (item) => item.name === 'The Unblinking Eye' && item.baseType === 'Harlequin Mask'],
  ['magic-fractured-dagger.txt', (item) => item.rarity === 'magic' && item.fractured && item.mods.some((m) => m.type === 'fractured')],
  ['storm-prison.txt', (item) => item.twiceCorrupted && item.mods.filter((m) => m.type === 'implicit').length === 1],
  ['foulborn-bereks.txt', (item) => item.variant === 'foulborn' && item.mods.filter((m) => m.type === 'explicit').length === 5],
  ['somatic-wand.txt', (item) => item.rarity === 'magic'],
  ['mercenary-warrant.txt', (item) => item.mercenaryLevel === 68 && item.baseType === 'Mercenary Warrant'],
  ['mercenary-warrant-real.txt', (item) => item.mercenaryLevel === 83 && item.mercenaryBuild === 'Stormhand'],
  // A unique whose only mods are unscalable/numberless: no stat filter can be built.
  ['putrid-seed.txt', (item) => item.name === 'Putrid Seed' && item.rarity === 'unique'],
  ['viscera-pocked-arm.txt', (item) => item.itemClass === 'Viscera' && item.visceraSlot === 'arm'],
  ['viscera-blazing-skull.txt', (item) => item.visceraSlot === 'head' && item.tradeBase === 'Blazing Skull'],
  ['viscera-devourer-antenna.txt', (item) => item.visceraSlot === 'arm' && item.tradeBase === "Devourer's Antenna"],
  ['viscera-flaming-furnace.txt', (item) => item.visceraSlot === 'body' && item.tradeBase === 'Flaming Furnace'],
  ['brutal-restraint.txt', (item) => item.name === 'Brutal Restraint' && item.baseType === 'Timeless Jewel'],
  ['timeless-unidentified-85.txt', (item) => item.rarity === 'unique' && item.unidentified === true],
  ['watchers-eye-a.txt', (item) => item.name === "Watcher's Eye" && item.mods.length === 5],
  ['wombgift-provisioning.txt', (item) => item.itemClass === 'Wombgifts' && item.hiveblood === 1239],
  ['valdo-death-vault.txt', (item) => item.mapArea === 'Maze' && /Foil Veil of the Night/.test(item.reward || '')],
  ['simplex-amulet.txt', (item) => item.rarity === 'normal' && item.baseType === 'Simplex Amulet'],
  ['rare-boots.txt', (item) => item.defences?.armour === 312 && item.defences?.evasion === 312],
  ['storm-prison.txt', (item) => item.weapon?.dps === 139.2 && item.weapon?.pdps === 50 && item.weapon?.edps === 89.2],
  ['rare-advanced.txt', (item) => item.affixes?.prefixes === 3 && item.affixes?.suffixes === 3 && item.affixes?.emptyPrefixes === 0],
  ['blueprint-tunnels.txt', (item) => item.blueprint?.wings?.revealed === 1 && item.blueprint?.jobs?.demolition === 4],
  ['cluster-medium-5.txt', (item) => item.rarity === 'rare' && item.baseType === 'Medium Cluster Jewel'],
  ['cluster-large-8.txt', (item) => item.rarity === 'rare' && item.baseType === 'Large Cluster Jewel'],
  ['cluster-large-12.txt', (item) => item.rarity === 'rare' && item.baseType === 'Large Cluster Jewel'],
  ['cluster-voices.txt', (item) => item.rarity === 'unique' && item.name === 'Voices'],
  ['map-abandoned-solace.txt', (item) => item.mapTier === 16 && item.mapBonus?.map_iir === 26],
  ['map-steel-trek.txt', (item) => item.mapTier === 16 && /Originator/i.test(item.mods.map((mod) => mod.text).join(' '))],
  ['map-ominous-trek.txt', (item) => item.mapTier === 16 && item.mods.some((mod) => /Critical Strike Multiplier/.test(mod.text))]
];

// Magic names hide the base: "<prefix> <base>". Resolve it the way the app does.
const { loadItems: loadItemIndex, baseFromName } = require('../src/main/trade/items-data');
const items = await loadItemIndex({ cacheDir: `${process.env.APPDATA}\\Sarn\\cache` });
if (baseFromName('Flaring Ezomyte Dagger', items.bases) !== 'Ezomyte Dagger') {
  problems.push('base resolver: Flaring Ezomyte Dagger did not resolve to Ezomyte Dagger');
}
if (baseFromName('Rune Dagger', items.bases) !== null) {
  problems.push('base resolver: "Rune Dagger" was accepted as a base type');
}
// Suffix-only magic names put the base first, not last.
if (baseFromName('Somatic Wand of Success', items.bases) !== 'Somatic Wand') {
  problems.push('base resolver: Somatic Wand of Success did not resolve to Somatic Wand');
}

for (const [file, check] of fixtures) {
  const raw = readFileSync(new URL(`../test/fixtures/${file}`, import.meta.url), 'utf8');
  const result = parseItem(raw);
  if (!result.ok || !check(result.item)) problems.push(`fixture regression: ${file}`);
}

// Equipment mods are local on the trade site: the wand's "Adds 2 to 59 Lightning
// Damage" is implicit.stat_3336890334 (Local), not the global twin.
const { loadStats, resolveMod } = require('../src/main/trade/stats');
const { isEquipment } = require('../src/main/trade/categories');
const statData = await loadStats({ cacheDir: `${process.env.APPDATA}\\Sarn\\cache` });
const wand = parseItem(readFileSync(new URL('../test/fixtures/storm-prison.txt', import.meta.url), 'utf8')).item;
const wandImplicit = wand.mods.find((mod) => mod.type === 'implicit' && /Lightning Damage/.test(mod.text));
const resolvedImplicit = wandImplicit
  ? resolveMod(wandImplicit, statData.index, wandImplicit.type, { preferLocal: isEquipment(wand.itemClass) })
  : null;
if (!resolvedImplicit || resolvedImplicit.id !== 'implicit.stat_3336890334' || !/\(Local\)/.test(resolvedImplicit.text)) {
  problems.push(`local stat: wand implicit resolved to ${resolvedImplicit ? resolvedImplicit.id : 'nothing'}`);
}

// "Adds 4 to 73" must use the average (38), never the high number (73).
const { groupFilters, mercenaryMods: mercenaryModsForAudit } = require('../src/main/trade/client');
const storm = parseItem(readFileSync(new URL('../test/fixtures/storm-prison.txt', import.meta.url), 'utf8')).item;
const stormGroups = groupFilters([{ mod: wandImplicit, stat: resolvedImplicit }], statData);
if (!stormGroups.length || stormGroups[0].roll !== 38) {
  problems.push(`multi-value roll: expected 38, got ${stormGroups[0] ? stormGroups[0].roll : 'none'}`);
}
void storm;

// Query shape: exactly one stat group, always type 'and' (the site's plain
// "+ Add Stat Filter" panel). Extra AND/OR/NOT groups are what tips GGG over the
// "too complex" line, so we never emit them.
const sample = parseItem(readFileSync(new URL('../test/fixtures/quiver-real.txt', import.meta.url), 'utf8')).item;
const shaped = buildQuery(
  sample,
  [
    { id: 'pseudo.pseudo_total_life', min: 3 },
    { id: 'pseudo.pseudo_total_attack_speed', min: 5 }
  ],
  { category: 'armour.quiver' }
).query;

if (!Array.isArray(shaped.stats) || shaped.stats.length !== 1) {
  problems.push(`query shape: expected 1 stat group, got ${shaped.stats && shaped.stats.length}`);
} else if (shaped.stats[0].type !== 'and') {
  problems.push(`query shape: stat group type is "${shaped.stats[0].type}", expected "and"`);
}

// Mercenary warrants: every skill and its supports must be recognised, or the
// trade filters silently lose the thing that sets the price.
{
  const warrant = parseItem(readFileSync(new URL('../test/fixtures/mercenary-warrant-real.txt', import.meta.url), 'utf8')).item;
  const parsed = mercenaryModsForAudit(warrant, statData);
  const skills = parsed.filter((mod) => mod.mercenary === 'skill');
  const supports = parsed.filter((mod) => mod.mercenary === 'support');
  if (skills.length !== 6) problems.push(`mercenary: expected 6 skills, got ${skills.length}`);
  if (supports.length < 12) problems.push(`mercenary: expected the support gems, got ${supports.length}`);
  if (supports.some((mod) => /\(tier/i.test(mod.display) === false)) {
    problems.push('mercenary: a support lost its tier suffix');
  }
}

// Resistance aggregation: GGG's total Elemental Resistance counts a mod once per
// element it covers (verified live: all-res stops matching above 3 × its roll).
{
  const { pseudoFor } = require('../src/main/trade/pseudo');
  const cases = [
    ['+#% to Cold Resistance', 1],
    ['+#% to Fire and Lightning Resistances', 2],
    ['+#% to all Elemental Resistances', 3]
  ];
  for (const [text, factor] of cases) {
    const rule = pseudoFor(text);
    if (!rule || rule.factor !== factor) {
      problems.push(`pseudo factor: "${text}" should count ×${factor}, got ${rule ? rule.factor : 'none'}`);
    }
  }
}

// Resistances must be searched as the aggregate, never as the specific element:
// 40 cold has to match 40 fire / lightning / all-res just the same.
{
  const cold = parseItem(
    [
      'Item Class: Rings',
      'Rarity: Rare',
      'Audit Ring',
      'Iron Ring',
      '--------',
      'Item Level: 80',
      '--------',
      '{ Suffix Modifier "of the Ice" (Tier: 1) — Elemental, Cold, Resistance }',
      '+40(36-40)% to Cold Resistance',
      ''
    ].join('\n')
  ).item;
  const coldFilters = groupFilters(
    cold.mods.map((mod) => ({ mod, stat: resolveMod(mod, statData.index, mod.type, {}) })),
    statData
  );
  if (!coldFilters.length || coldFilters[0].id !== 'pseudo.pseudo_total_elemental_resistance') {
    problems.push(`resistance aggregation: 40 cold resolved to ${coldFilters[0] ? coldFilters[0].id : 'nothing'}`);
  }
}

// A unique with no scalable mods must not invent filters (there is nothing to vary).
{
  const seed = parseItem(readFileSync(new URL('../test/fixtures/putrid-seed.txt', import.meta.url), 'utf8')).item;
  const seedFilters = groupFilters(
    seed.mods
      .filter((mod) => !mod.unscalable)
      .map((mod) => ({ mod, stat: resolveMod(mod, statData.index, mod.type, {}) })),
    statData
  );
  if (seedFilters.length) {
    problems.push(`unscalable unique produced ${seedFilters.length} stat filter(s): ${seedFilters.map((f) => f.id).join(', ')}`);
  }
}

// Corpus of real pasted items (gems, maps, currency, cards, fragments). The parser
// must classify them all; the ones the trade search cannot answer must be refused
// by the client without spending a request.
{
  const { readdirSync, readFileSync: readFixture } = await import('node:fs');
  const corpusDir = new URL('../test/fixtures/corpus/', import.meta.url);
  const files = readdirSync(corpusDir).filter((file) => file.endsWith('.txt'));
  let gemCount = 0;
  for (const file of files) {
    const parsed = parseItem(readFixture(new URL(file, corpusDir), 'utf8'));
    if (!parsed.ok) {
      problems.push(`corpus parse: ${file} → ${parsed.reason}`);
      continue;
    }
    if (parsed.item.rarity === 'gem') {
      gemCount += 1;
      if (!Number.isFinite(parsed.item.gemLevel)) problems.push(`corpus: ${file} has no gem level`);
    }
  }
  if (files.length < 20) problems.push(`corpus shrank: ${files.length} fixtures`);
  if (gemCount < 5) problems.push(`corpus: only ${gemCount} gems parsed`);

  const empower = parseItem(readFixture(new URL('empower-support.txt', corpusDir), 'utf8'));
  if (!empower.ok || empower.item.gemLevel !== 3 || !empower.item.gemLevelMax || !empower.item.corrupted) {
    problems.push('corpus: Empower Support level/max/corrupted not parsed');
  }
  const pact = parseItem(readFixture(new URL('pact-of-ghorr.txt', corpusDir), 'utf8'));
  if (!pact.ok || pact.item.gemLevel !== 1) problems.push('corpus: Pact of Ghorr level hijacked by requirements');
  const mamba = parseItem(readFixture(new URL('viper-strike-mamba.txt', corpusDir), 'utf8'));
  if (!mamba.ok || mamba.item.gemLevel !== 8 || !mamba.item.gemTransfigured) {
    problems.push('corpus: Viper Strike of the Mamba not transfigured/level 8');
  }
  const blighted = parseItem(readFixture(new URL('blighted-map-tier11.txt', corpusDir), 'utf8'));
  if (!blighted.ok || blighted.item.mapTier !== 11) problems.push('corpus: Blighted Map tier missing');

  // Query shapes for the classes that do not use stat filters.
  const { buildGemQuery, buildMapQuery } = require('../src/main/trade/client');
  const gemQuery = buildGemQuery(empower.item);
  if (gemQuery.type !== 'Empower Support') problems.push('gem query: wrong type');
  if (gemQuery.filters.misc_filters.filters.gem_level?.min !== 3 ||
      'max' in (gemQuery.filters.misc_filters.filters.gem_level || {})) {
    problems.push('gem query: max-level gem should search level 3 and above');
  }
  if (gemQuery.filters.misc_filters.filters.corrupted?.option !== 'true') {
    problems.push('gem query: corrupted flag missing');
  }
  const vicious = parseItem(readFixture(new URL('vicious-projectiles.txt', corpusDir), 'utf8'));
  const levelQuery = buildGemQuery(vicious.item);
  if (levelQuery.filters.misc_filters.filters.gem_level?.min !== 16 ||
      levelQuery.filters.misc_filters.filters.gem_level?.max !== 16) {
    problems.push('gem query: leveled gem should search an exact level');
  }

  const mapQuery = buildMapQuery(blighted.item);
  if (mapQuery.filters.type_filters.filters.category?.option !== 'map') {
    problems.push('map query: category is not map');
  }
  if (mapQuery.filters.map_filters?.filters.map_tier?.min !== 11 ||
      mapQuery.filters.map_filters?.filters.map_blighted?.option !== 'true') {
    problems.push('map query: tier/blighted filters wrong');
  }
  const uniqueMap = parseItem(readFixture(new URL('rewritten-distant-memory.txt', corpusDir), 'utf8'));
  const uniqueQuery = buildMapQuery(uniqueMap.item);
  if (uniqueQuery.name !== 'Rewritten Distant Memory') problems.push('map query: unique name missing');
}

// Currency: poe.ninja name routing (their overview categories) must be predictable.
{
  const { slug, typesFor } = require('../src/main/trade/ninja');
  if (slug('Opalescent Oil') !== 'opalescent-oil') problems.push('ninja slug: Opalescent Oil');
  if (slug('Intrinsic Catalyst') !== 'intrinsic-catalyst') problems.push('ninja slug: Intrinsic Catalyst');
  if (typesFor('Opalescent Oil', 'Stackable Currency')[0] !== 'Oil') problems.push('ninja type: oils');
  if (typesFor('Chaos Orb', 'Stackable Currency')[0] !== 'Currency') problems.push('ninja type: currency');
  if (typesFor('Intrinsic Catalyst', 'Stackable Currency')[0] !== 'Currency') problems.push('ninja type: catalysts');
  if (typesFor('Broken Truce', 'Divination Cards')[0] !== 'DivinationCard') problems.push('ninja type: cards');
}

// Class-aware defaults: the first search must tick what makes that base valuable.
{
  const { defaultEnabledIds, archetypeFor } = require('../src/main/trade/client');

  const rareGroups = (item) =>
    groupFilters(
      item.mods.map((mod) => ({ mod, stat: resolveMod(mod, statData.index, mod.type, {}) })),
      statData
    );

  const makeRare = (klass, base, headers, mods) =>
    parseItem(
      [
        `Item Class: ${klass}`,
        'Rarity: Rare',
        'Audit Name',
        base,
        '--------',
        'Item Level: 80',
        '--------',
        ...headers.flatMap((header, index) => [header, mods[index]]),
        ''
      ].join('\n')
    ).item;

  const selectedText = (item) => {
    const groups = rareGroups(item);
    const ids = defaultEnabledIds(groups, item);
    return groups.filter((group) => ids.includes(group.id)).map((group) => group.text);
  };

  const wand = makeRare(
    'One Handed Weapons',
    'Imbued Wand',
    [
      '{ Prefix Modifier "Paragon\'s" (Tier: 1) — Damage, Caster }',
      '{ Suffix Modifier "of Skill" (Tier: 1) — Speed, Caster }',
      '{ Prefix Modifier "of the Apt" (Tier: 1) — Mana }'
    ],
    ['32% increased Spell Damage', '17% increased Cast Speed', '+20 to maximum Mana']
  );
  if (archetypeFor(wand) !== 'casterWeapon') problems.push('defaults: wand archetype');
  const wandStats = selectedText(wand);
  if (!wandStats.some((entry) => /Spell Damage/i.test(entry))) problems.push('defaults: weapon missed spell damage');
  if (!wandStats.some((entry) => /Cast Speed/i.test(entry))) problems.push('defaults: weapon missed cast speed');
  if (wandStats.some((entry) => /maximum Mana/i.test(entry))) problems.push('defaults: weapon ticked mana');

  const armour = makeRare(
    'Body Armours',
    'Astral Plate',
    [
      '{ Prefix Modifier "Rotund" (Tier: 1) — Life }',
      '{ Suffix Modifier "of the Whelpling" (Tier: 1) — Resistance }',
      '{ Suffix Modifier "of the Ice" (Tier: 1) — Resistance }'
    ],
    ['+90 to maximum Life', '+40% to Fire Resistance', '+38% to Cold Resistance']
  );
  if (archetypeFor(armour) !== 'armour') problems.push('defaults: armour archetype');
  const armourStats = selectedText(armour);
  if (!armourStats.some((entry) => /maximum Life/i.test(entry))) problems.push('defaults: armour missed life');
  if (!armourStats.some((entry) => /Elemental Resistance/i.test(entry))) problems.push('defaults: armour missed resistances');

  const jewel = makeRare(
    'Jewels',
    'Crimson Jewel',
    [
      '{ Prefix Modifier "Vivid" (Tier: 1) — Life }',
      '{ Suffix Modifier "of the Assassin" (Tier: 1) — Critical }'
    ],
    ['+15% increased maximum Life', '+30% to Critical Strike Multiplier']
  );
  if (archetypeFor(jewel) !== 'jewel') problems.push('defaults: jewel archetype');
  const jewelStats = selectedText(jewel);
  if (!jewelStats.some((entry) => /maximum Life/i.test(entry))) problems.push('defaults: jewel missed life');
  if (!jewelStats.some((entry) => /Critical Strike Multiplier/i.test(entry))) problems.push('defaults: jewel missed crit multi');

  const boots = makeRare(
    'Boots',
    'Two-Toned Boots',
    [
      '{ Prefix Modifier "Rotund" (Tier: 1) — Life }',
      '{ Suffix Modifier "of Haste" (Tier: 1) — Speed }'
    ],
    ['+85 to maximum Life', '25% increased Movement Speed']
  );
  const bootsStats = selectedText(boots);
  if (!bootsStats.some((entry) => /Movement Speed/i.test(entry))) problems.push('defaults: boots missed movement speed');

  // Belt defaults: life, energy shield, attributes, resistances (user report).
  const belt = makeRare(
    'Belts',
    'Cloth Belt',
    [
      '{ Prefix Modifier "Rotund" (Tier: 1) — Life }',
      '{ Prefix Modifier "Ghostly" (Tier: 1) — Defences }',
      '{ Suffix Modifier "of the Bear" (Tier: 1) — Attribute }',
      '{ Suffix Modifier "of the Whelpling" (Tier: 1) — Resistance }'
    ],
    [
      '+90 to maximum Life',
      '+32 to maximum Energy Shield',
      '+35 to Strength and Dexterity',
      '+40% to Fire Resistance'
    ]
  );
  const beltStats = selectedText(belt);
  for (const [label, re] of [
    ['life', /maximum Life/i],
    ['energy shield', /Energy Shield/i],
    ['attributes', /Strength and Dexterity/i],
    ['resistances', /Elemental Resistance/i]
  ]) {
    if (!beltStats.some((entry) => re.test(entry))) problems.push(`defaults: belt missed ${label}`);
  }

  // Damage over Time: value-defining when it rolls, so it is ticked on the bases that
  // can carry it — but it must not outrank life/res into the limited slot count.
  const amulet = makeRare(
    'Amulets',
    'Onyx Amulet',
    [
      '{ Prefix Modifier "Rotund" (Tier: 1) — Life }',
      '{ Suffix Modifier "of the DoT" (Tier: 1) — Damage, DoT }'
    ],
    ['+90 to maximum Life', '+28% to Damage over Time Multiplier']
  );
  const amuletStats = selectedText(amulet);
  if (!amuletStats.some((entry) => /maximum Life/i.test(entry))) problems.push('defaults: DoT amulet missed life');
  if (!amuletStats.some((entry) => /Damage over Time Multiplier/i.test(entry))) {
    problems.push('defaults: DoT multiplier not ticked on an amulet');
  }

  const bow = makeRare(
    'Bows',
    'Thicket Bow',
    [
      '{ Prefix Modifier "Heavy" (Tier: 1) — Damage, Physical }',
      '{ Suffix Modifier "of Skill" (Tier: 1) — Speed }',
      '{ Suffix Modifier "of the DoT" (Tier: 1) — Damage, DoT }'
    ],
    ['45% increased Physical Damage', '17% increased Attack Speed', '+25% to Damage over Time Multiplier']
  );
  if (archetypeFor(bow) !== 'weapon') problems.push('defaults: bow archetype');
  const bowStats = selectedText(bow);
  if (!bowStats.some((entry) => /increased Physical Damage/i.test(entry))) problems.push('defaults: bow missed physical');
  if (!bowStats.some((entry) => /Damage over Time Multiplier/i.test(entry))) {
    problems.push('defaults: DoT multiplier not ticked on a bow');
  }
}

// Viscera: the slot picks the trade category ("Upper Limb" is the arm), and the
// trade type drops the tier word ("Lesser Pocked Arm" → "Pocked Arm").
{
  const { categoryFor } = require('../src/main/trade/categories');
  const { buildQuery } = require('../src/main/trade/query');
  const { defaultEnabledIds } = require('../src/main/trade/client');
  const viscera = parseItem(
    readFileSync(new URL('../test/fixtures/viscera-pocked-arm.txt', import.meta.url), 'utf8')
  ).item;

  if (viscera.visceraSlot !== 'arm') problems.push('viscera: slot not parsed');
  if (viscera.visceraSlotLabel !== 'Upper Limb') problems.push('viscera: slot label not kept');
  if (viscera.tradeBase !== 'Pocked Arm') problems.push('viscera: trade base not stripped');
  if (categoryFor('Viscera', 'arm') !== 'viscera.arm') problems.push('viscera: arm category');
  if (categoryFor('Viscera', 'leg') !== 'viscera.leg') problems.push('viscera: leg category');
  if (categoryFor('Viscera', undefined) !== 'viscera') problems.push('viscera: fallback category');

  const query = buildQuery(viscera, [], { category: 'viscera.arm' });
  if (query.query.type !== 'Pocked Arm') problems.push('viscera: query type');
  const queryCategory = query.query.filters?.type_filters?.filters?.category?.option;
  if (queryCategory !== 'viscera.arm') problems.push('viscera: query category');

  const visceraGroups = groupFilters(
    viscera.mods.map((mod) => ({ mod, stat: resolveMod(mod, statData.index, mod.type, {}) })),
    statData
  );
  const visceraDefaults = defaultEnabledIds(visceraGroups, viscera);
  if (!visceraDefaults.includes('implicit.stat_623823763')) {
    problems.push('viscera: implicit roll not ticked by default');
  }

  // Signed rolls: "applies an extra -5(-6--4)%" must parse to -5 with bounds -6..-4,
  // match the "+#%" stat text, and stay out of the player-resistance pseudo.
  const exposure = parseItem(
    readFileSync(new URL('../test/fixtures/corpus/viscera-flaming-furnace.txt', import.meta.url), 'utf8')
  ).item;
  const exposureStat = resolveMod(exposure.mods[0], statData.index, exposure.mods[0].type, {});
  if (!exposureStat || exposureStat.id !== 'implicit.stat_2356684802') {
    problems.push('signed range: exposure stat did not resolve to the implicit id');
  }
  if (exposure.mods[0].bounds?.min !== -6 || exposure.mods[0].bounds?.max !== -4) {
    problems.push(`signed range: bounds ${JSON.stringify(exposure.mods[0].bounds)} should be -6..-4`);
  }
  const exposureGroups = groupFilters([{ mod: exposure.mods[0], stat: exposureStat }], statData);
  if (exposureGroups[0]?.pseudo) problems.push('signed range: exposure became a player-resistance pseudo');
}

// Unique jewels: unidentified uniques are searched by type + unique + identified:false,
// and a Timeless Jewel's seed is an exact value.
{
  const { buildQuery } = require('../src/main/trade/query');

  const unidentified = parseItem(
    readFileSync(new URL('../test/fixtures/timeless-unidentified-85.txt', import.meta.url), 'utf8')
  ).item;
  const unidentifiedQuery = buildQuery(unidentified, [], { category: null });
  if (unidentifiedQuery.query.name) problems.push('unidentified unique: name must be omitted');
  if (unidentifiedQuery.query.type !== 'Timeless Jewel') problems.push('unidentified unique: type');
  const rarity = unidentifiedQuery.query.filters?.type_filters?.filters?.rarity?.option;
  const identified = unidentifiedQuery.query.filters?.misc_filters?.filters?.identified?.option;
  if (rarity !== 'unique') problems.push('unidentified unique: rarity filter');
  if (identified !== 'false') problems.push('unidentified unique: identified filter');

  const brutal = parseItem(
    readFileSync(new URL('../test/fixtures/brutal-restraint.txt', import.meta.url), 'utf8')
  ).item;
  const seed = resolveMod(brutal.mods[0], statData.index, brutal.mods[0].type, {});
  if (!seed || seed.id !== 'explicit.pseudo_timeless_jewel_balbala') {
    problems.push('timeless jewel: seed stat not resolved');
  }
  const seedQuery = buildQuery(brutal, [{ id: seed.id, min: 4195, max: 4195 }], { category: null });
  const value = seedQuery.query.stats[0].filters[0].value;
  if (value.min !== 4195 || value.max !== 4195) problems.push('timeless jewel: seed must be an exact value');
}

// Wombgifts and Valdo maps: tradeable despite their class/rarity.
{
  const { categoryFor } = require('../src/main/trade/categories');
  const { buildMapQuery } = require('../src/main/trade/client');
  const womb = parseItem(
    readFileSync(new URL('../test/fixtures/wombgift-provisioning.txt', import.meta.url), 'utf8')
  ).item;
  if (categoryFor(womb.itemClass) !== 'wombgift') problems.push('wombgift: category');
  if (womb.growsInto !== 'Armour or Jewellery') problems.push('wombgift: grows-into line lost');

  const valdo = parseItem(
    readFileSync(new URL('../test/fixtures/valdo-death-vault.txt', import.meta.url), 'utf8')
  ).item;
  if (!valdo.flags.includes('Unmodifiable')) problems.push('valdo: unmodifiable flag');
  const mapQuery = buildMapQuery(valdo);
  if (mapQuery.type !== 'Valdo Map') problems.push('valdo: query type');
  if (mapQuery.filters.type_filters.filters.category.option !== 'map') problems.push('valdo: query category');
  if (mapQuery.name) problems.push('valdo: rare map name must not be searched');
}

// Grown normal bases: the base type is the market, and the explicit rolls are the
// differentiator. Base-only must work without stats.
{
  const { buildQuery } = require('../src/main/trade/query');
  const { defaultEnabledIds, archetypeFor } = require('../src/main/trade/client');
  const simplex = parseItem(
    readFileSync(new URL('../test/fixtures/simplex-amulet.txt', import.meta.url), 'utf8')
  ).item;

  if (archetypeFor(simplex) !== 'jewellery') problems.push('simplex: archetype');
  const baseQuery = buildQuery(simplex, [], { exactBase: true, category: null });
  if (baseQuery.query.type !== 'Simplex Amulet') problems.push('simplex: base-only type');
  if (baseQuery.query.filters?.type_filters) problems.push('simplex: base-only must not be category-filtered');
  if (baseQuery.query.stats[0].filters.length) problems.push('simplex: base-only must have no stats');

  const stats = groupFilters(
    simplex.mods.map((mod) => ({ mod, stat: resolveMod(mod, statData.index, mod.type, {}) })),
    statData
  );
  const defaults = defaultEnabledIds(stats, simplex);
  for (const id of ['explicit.stat_3988349707', 'explicit.stat_3382807662', 'explicit.stat_67169579']) {
    if (!defaults.includes(id)) problems.push(`simplex: default missing ${id}`);
  }
}

// Fractured stats are part of the base search. The weapon's local twin is the stat
// the trade site indexes, so that is the id the filter must carry.
{
  const { buildQuery } = require('../src/main/trade/query');
  const { groupFilters } = require('../src/main/trade/client');
  const dagger = parseItem(
    readFileSync(new URL('../test/fixtures/magic-fractured-dagger.txt', import.meta.url), 'utf8')
  ).item;
  const daggerGroups = groupFilters(
    dagger.mods.map((mod) => ({
      mod,
      stat: resolveMod(mod, statData.index, mod.type, { preferLocal: true })
    })),
    statData
  );
  const fractured = daggerGroups.find(
    (group) => group.mods.length > 0 && group.mods.every((mod) => mod.type === 'fractured')
  );
  if (!fractured) problems.push('fractured: group not detected');
  else if (fractured.id !== 'fractured.stat_1940865751') {
    problems.push(`fractured: expected the local stat id, got ${fractured.id}`);
  }
  if (fractured) {
    const query = buildQuery(dagger, [{ id: fractured.id, min: fractured.bounds ? fractured.bounds.min : 1 }], {
      exactBase: true
    });
    const applied = query.query.stats[0].filters.map((filter) => filter.id);
    if (!applied.includes(fractured.id)) problems.push('fractured: stat missing from the query');
  }
}

// Maps: tier and bonus properties become map_filters, the mods become stat filters,
// and the printed "(Tier N)" line is never a trade type.
{
  const { buildQuery } = require('../src/main/trade/query');
  const { defaultEnabledIds, archetypeFor } = require('../src/main/trade/client');

  const map = parseItem(
    readFileSync(new URL('../test/fixtures/map-abandoned-solace.txt', import.meta.url), 'utf8')
  ).item;
  if (archetypeFor(map) !== 'map') problems.push('maps: archetype');

  const query = buildQuery(map, [], { category: 'map' });
  if (query.query.type) problems.push('maps: printed tier must not be a type');
  const mapFilters = query.query.filters?.map_filters?.filters || {};
  if (mapFilters.map_tier?.min !== 16 || mapFilters.map_tier?.max !== 16) problems.push('maps: tier filter');
  if (mapFilters.map_iir?.min !== 26) problems.push('maps: iir floor');
  if (mapFilters.map_packsize?.min !== 17) problems.push('maps: packsize floor');

  const relaxed = buildQuery(map, [], { category: 'map', mapBonuses: false });
  const relaxedFilters = relaxed.query.filters?.map_filters?.filters || {};
  if (relaxedFilters.map_iir) problems.push('maps: bonuses should drop when relaxed');
  if (relaxedFilters.map_tier?.min !== 16) problems.push('maps: tier must survive relaxation');

  const groups = groupFilters(
    map.mods.map((mod) => ({ mod, stat: resolveMod(mod, statData.index, mod.type, {}) })),
    statData
  );
  const defaults = defaultEnabledIds(groups, map);
  if (!defaults.includes('explicit.stat_144665660')) problems.push('maps: avoid-poison mod not ticked');
  if (defaults.length > 4) problems.push('maps: more than four defaults');

  const uniqueMap = parseItem(
    ['Item Class: Maps', 'Rarity: Unique', 'Doryani\'s Machinarium', 'Map (Tier 16)', '--------', 'Item Level: 83', ''].join('\n')
  ).item;
  const uniqueQuery = buildQuery(uniqueMap, [], { category: null });
  if (uniqueQuery.query.type) problems.push('maps: unique map must not send a type');
  if (uniqueQuery.query.name !== "Doryani's Machinarium") problems.push('maps: unique map name');
}

console.log(`fixtures:   ${fixtures.length}`);

const byName = new Map();

for (const unique of uniques) {
  const list = byName.get(unique.name) || [];
  list.push(unique.type);
  byName.set(unique.name, list);
}
const multiBase = [...byName].filter(([, types]) => types.length > 1);

const withApostrophe = uniques.filter((unique) => /['’]/.test(unique.name));
const nameIsBase = uniques.filter((unique) => unique.name === unique.type);

console.log(`items data: ${groups.length} groups`);
console.log(`uniques:    ${uniques.length} (parsed ${parsedOk}, queries ${queryOk})`);
console.log(`base types: ${bases.size} (parsed ${baseOk})`);
console.log(`variants:   ${variants.length}`);
for (const line of variants.slice(0, 10)) console.log(`  ${line}`);
console.log(`apostrophe names: ${withApostrophe.length}`);
for (const unique of withApostrophe.slice(0, 6)) console.log(`  ${unique.name} (${unique.type})`);
console.log(`unique whose name equals its base: ${nameIsBase.length}`);
console.log(`names shared by several bases (disambiguated by type): ${multiBase.length}`);
for (const [name, types] of multiBase.slice(0, 8)) console.log(`  ${name}: ${types.join(', ')}`);
console.log(`problems:   ${problems.length}`);
for (const problem of problems.slice(0, 25)) console.log(`  ! ${problem}`);

process.exitCode = problems.length ? 1 : 0;
