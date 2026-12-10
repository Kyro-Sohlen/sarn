import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { normalizeStat } from '../src/main/data/matrix/normalize.js';

const ROOT = path.resolve('data/poe2/pob');
const OUT_DIR = path.resolve('data/poe2/db');
const FINAL_DB = path.join(OUT_DIR, 'sarn-poe2.sqlite');
const DB_FILE = path.join(OUT_DIR, 'sarn-poe2.build.sqlite');
const MANIFEST_FILE = path.join(OUT_DIR, 'build-manifest.json');
const EXPECTED_FILE = path.resolve('data/poe2/expected/1.0-uniques.json');
const GAME_DATA_DIR = path.resolve(process.env.POE2_GAME_DATA_DIR || 'data/poe2/game');
const SCHEMA = fs.readFileSync(path.resolve('src/main/data/matrix/schema.sql'), 'utf8');
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'meta.json'), 'utf8'));
const GAME_META = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(GAME_DATA_DIR, 'meta.json'), 'utf8'));
  } catch {
    return {};
  }
})();
const CACHE = path.join(process.env.APPDATA || '', 'Sarn', 'cache');
const DATA_ERA_OVERRIDE = process.env.POE2_DATA_ERA || '';

if (!fs.existsSync(path.join(GAME_DATA_DIR, 'base_items.json'))) {
  throw new Error(
    `Actual PoE2 game data is missing from ${GAME_DATA_DIR}. Run scripts/export-poe2-game-data.ps1 or scripts/pull-poe2-game-data.mjs first.`
  );
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const suffix of ['', '-journal', '-wal', '-shm']) fs.rmSync(`${DB_FILE}${suffix}`, { force: true });
const db = new DatabaseSync(DB_FILE);
db.exec(SCHEMA);
db.exec(`
  CREATE TABLE IF NOT EXISTS poe2_gems (
    game_id TEXT NOT NULL,
    gem_key TEXT NOT NULL,
    name TEXT NOT NULL,
    base_type TEXT,
    gem_type TEXT,
    tier INTEGER,
    game_item_id TEXT,
    data_json TEXT NOT NULL,
    PRIMARY KEY (game_id, gem_key)
  );
  CREATE TABLE IF NOT EXISTS poe2_game_ids (
    kind TEXT NOT NULL,
    game_key TEXT NOT NULL,
    name TEXT,
    data_json TEXT NOT NULL,
    PRIMARY KEY (kind, game_key)
  );
  CREATE INDEX IF NOT EXISTS idx_poe2_game_ids_name ON poe2_game_ids(kind, name);
`);
db.exec('BEGIN');

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

async function readCacheOrFetch(file, url, maxAge = 12 * 60 * 60 * 1000) {
  try {
    const cached = readJson(file);
    const fetchedAt = cached.fetchedAt || cached.at;
    if (Number.isFinite(fetchedAt) && Date.now() - fetchedAt < maxAge) return cached;
  } catch {
    /* fall through to a fresh request */
  }
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Sarn data build', Accept: 'application/json' }
  });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}
const insertMeta = db.prepare('INSERT OR REPLACE INTO dataset_meta(key, value) VALUES (?, ?)');
const insertGame = db.prepare('INSERT OR IGNORE INTO games(id, name) VALUES (?, ?)');
const insertClass = db.prepare('INSERT OR IGNORE INTO item_classes(game_id, name) VALUES (?, ?)');
const insertTag = db.prepare('INSERT OR IGNORE INTO tags(name) VALUES (?)');
const insertBase = db.prepare(`
  INSERT INTO item_bases(game_id, name, class_id, sub_type, drop_level, req_level, req_str, req_dex, req_int, armour_min, armour_max, evasion_min, evasion_max, energy_shield_min, energy_shield_max, ward_min, ward_max, block_chance, movement_penalty, implicit, implicit_ids_json, damage_min, damage_max, attack_speed, crit_chance, weapon_range, socket_limit, properties_json, influence_tags_json, tags_json, is_synthetic)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const insertBaseTag = db.prepare('INSERT OR IGNORE INTO item_base_tags(base_id, tag_id) VALUES (?, ?)');
const insertRarity = db.prepare(`
  INSERT OR REPLACE INTO rarity_slot_rules(game_id, item_category, rarity, prefix_slots, suffix_slots, implicit_slots, crafted_slots, veiled_slots, fractured_slots, synthesised_slots, enchant_slots, corrupted_slots, scourge_slots, eldritch_slots)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const insertDomain = db.prepare('INSERT OR IGNORE INTO modifier_domains(code, label, kind) VALUES (?, ?, ?)');
const insertModifier = db.prepare(`
  INSERT INTO modifiers(game_id, key, domain_id, origin, type, affix, influence, generation, level, group_name, tags_json, weights_json, trade_hashes_json, multi_roll)
  VALUES (?, ?, (SELECT id FROM modifier_domains WHERE code = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const insertModifierText = db.prepare('INSERT INTO modifier_texts(modifier_id, text, normalized, stat_order_json) VALUES (?, ?, ?, ?)');
const insertTradeStat = db.prepare('INSERT OR IGNORE INTO modifier_trade_stats(modifier_id, stat_id, stat_text, stat_type) VALUES (?, ?, ?, ?)');
const insertTradeStatText = db.prepare('INSERT OR IGNORE INTO trade_stat_texts(normalized, stat_type, stat_id, stat_text) VALUES (?, ?, ?, ?)');
const insertPool = db.prepare('INSERT OR REPLACE INTO base_mod_pools(base_id, pool, domain_code, mod_count) VALUES (?, ?, ?, ?)');
const insertWeightTag = db.prepare('INSERT OR REPLACE INTO modifier_weight_tags(modifier_id, tag, weight) VALUES (?, ?, ?)');
const insertUnique = db.prepare('INSERT OR IGNORE INTO unique_items(game_id, name, base_id) VALUES (?, ?, ?)');
const insertVariant = db.prepare('INSERT INTO unique_variants(unique_id, label, definition) VALUES (?, ?, ?)');
const insertUniqueMod = db.prepare('INSERT INTO unique_mods(unique_id, variant_id, text, normalized, implicit, multi_roll, condition, min_value, max_value, parts_json, variant_tag, variable) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insertSignature = db.prepare('INSERT OR REPLACE INTO unique_signatures(unique_id, normalized, weight) VALUES (?, ?, ?)');
const insertCluster = db.prepare('INSERT OR REPLACE INTO cluster_rules(game_id, base_name, size, min_passives, max_passives, notables_json, small_passives_json) VALUES (?, ?, ?, ?, ?, ?, ?)');
const insertGemData = db.prepare('INSERT OR REPLACE INTO poe2_gems(game_id, gem_key, name, base_type, gem_type, tier, game_item_id, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
const insertGameId = db.prepare('INSERT OR REPLACE INTO poe2_game_ids(kind, game_key, name, data_json) VALUES (?, ?, ?, ?)');

// Preserve the game's own IDs for bases, mods, uniques and stats. Display names
// change between patches; importer and diagnostics use these keys.
try {
  const gameUniques = readJson(path.join(GAME_DATA_DIR, 'uniques.json'));
  for (const [id, unique] of Object.entries(gameUniques)) {
    insertGameId.run('unique', id, unique.name || unique.id || id, JSON.stringify(unique));
  }
} catch {
  /* optional */
}
try {
  const gameStats = readJson(path.join(GAME_DATA_DIR, 'stats.json'));
  for (const [id, stat] of Object.entries(gameStats)) {
    insertGameId.run('stat', id, null, JSON.stringify(stat));
  }
} catch {
  /* optional */
}

insertGame.run('poe2', 'Path of Exile 2');
insertMeta.run('schema_version', '3');
insertMeta.run('game', 'poe2');
insertMeta.run('data_era', DATA_ERA_OVERRIDE || 'pending');
insertMeta.run('source_repository', META.source || 'repoe-fork/pob-data');
insertMeta.run('source_commit', META.commit || '');
insertMeta.run('source_commit_date', META.commitDate || '');
insertMeta.run('built_at', new Date().toISOString());

const DOMAINS = [
  ['explicit_prefix', 'Explicit prefix', 'explicit'],
  ['explicit_suffix', 'Explicit suffix', 'explicit'],
  ['unique_explicit', 'Unique explicit', 'explicit'],
  ['base_implicit', 'Base implicit', 'implicit'],
  ['corrupted_implicit', 'Corrupted implicit', 'implicit'],
  ['desecrated', 'Desecrated', 'special'],
  ['sanctified', 'Sanctified', 'special'],
  ['fractured', 'Fractured', 'special'],
  ['crafted', 'Crafted', 'crafted'],
  ['veiled', 'Veiled', 'veiled'],
  ['enchant', 'Enchant', 'enchant'],
  ['rune', 'Rune', 'special'],
  ['socketed_gem_or_rune', 'Socketed gem or rune', 'support'],
  ['scalability', 'Scalability metadata', 'meta'],
  ['map', 'Map metadata', 'meta'],
  ['unknown_unclassified', 'Unknown / unclassified', 'unknown']
];
for (const [code, label, kind] of DOMAINS) insertDomain.run(code, label, kind);

for (const category of ['general', 'weapon', 'armour', 'jewellery', 'jewel', 'flask', 'map', 'other']) {
  const jewelLike = category === 'jewel';
  const flask = category === 'flask';
  for (const [rarity, prefix, suffix] of [
    ['normal', 0, 0],
    ['magic', 1, 1],
    ['rare', jewelLike ? 2 : 3, jewelLike ? 2 : 3],
    ['unique', 0, 0]
  ]) {
    const rare = rarity === 'rare';
    insertRarity.run(
      'poe2', category, rarity, prefix, suffix,
      1, rare ? 1 : 0, rare ? 1 : 0, rare ? 1 : 0, rare ? 1 : 0,
      1, 1, 0, 0
    );
  }
}

const classIds = new Map();
const tagIds = new Map();
const baseByName = new Map();

function classFor(info) {
  if (info.type === 'Staff' && info.subType === 'Warstaff') return 'Quarterstaff';
  return info.type || 'Unknown';
}

function ensureClass(name) {
  if (classIds.has(name)) return classIds.get(name);
  insertClass.run('poe2', name);
  const row = db.prepare('SELECT id FROM item_classes WHERE game_id = ? AND name = ?').get('poe2', name);
  classIds.set(name, row.id);
  return row.id;
}

function ensureTag(name) {
  if (!name) return null;
  if (tagIds.has(name)) return tagIds.get(name);
  insertTag.run(name);
  const row = db.prepare('SELECT id FROM tags WHERE name = ?').get(name);
  tagIds.set(name, row.id);
  return row.id;
}

function insertBaseRow(name, info, synthetic = false) {
  if (baseByName.has(name)) return baseByName.get(name);
  const infoTags = info.tags || {};
  const armour = info.armour || {};
  const weapon = info.weapon || {};
  const req = info.req || {};
  const className = classFor(info);
  const classId = ensureClass(className);
  const armourValue = (key) => {
    const value = Number(armour[key]);
    return Number.isFinite(value) ? value : null;
  };
  insertBase.run(
    'poe2', name, classId, info.subType || null,
    Number.isFinite(info.dropLevel) ? info.dropLevel : null,
    Number.isFinite(req.level) ? req.level : 0,
    Number.isFinite(req.str) ? req.str : 0,
    Number.isFinite(req.dex) ? req.dex : 0,
    Number.isFinite(req.int) ? req.int : 0,
    armourValue('Armour'), armourValue('Armour'),
    armourValue('Evasion'), armourValue('Evasion'),
    armourValue('EnergyShield'), armourValue('EnergyShield'),
    armourValue('Ward'), armourValue('Ward'),
    Number.isFinite(armour.BlockChance) ? armour.BlockChance : null,
    Number.isFinite(armour.MovementPenalty) ? armour.MovementPenalty : null,
    info.implicit || null, JSON.stringify(info.implicitIds || []),
    Number.isFinite(weapon.PhysicalMin) ? weapon.PhysicalMin : null,
    Number.isFinite(weapon.PhysicalMax) ? weapon.PhysicalMax : null,
    Number.isFinite(weapon.AttackRateBase) ? weapon.AttackRateBase : null,
    Number.isFinite(weapon.CritChanceBase) ? weapon.CritChanceBase : null,
    Number.isFinite(weapon.Range) ? weapon.Range : null,
    Number.isFinite(info.socketLimit) ? info.socketLimit : null,
    JSON.stringify(info), '{}', JSON.stringify(infoTags), synthetic ? 1 : 0
  );
  const row = db.prepare('SELECT id, name, class_id FROM item_bases WHERE game_id = ? AND name = ? AND sub_type IS ?').get('poe2', name, info.subType || null);
  for (const tag of Object.keys(infoTags)) {
    const tagId = ensureTag(tag);
    if (tagId) insertBaseTag.run(row.id, tagId);
  }
  baseByName.set(name, { ...row, tags: infoTags });
  return baseByName.get(name);
}

for (const file of fs.readdirSync(path.join(ROOT, 'Bases')).filter((name) => name.endsWith('.json'))) {
  const data = readJson(path.join(ROOT, 'Bases', file));
  for (const [name, info] of Object.entries(data)) insertBaseRow(name, info);
}

// Gems are items too; keep their metadata in the same base table so manual
// search and imports can find every skill/support gem.
const gems = readJson(path.join(ROOT, 'Gems.json'));
let gemCount = 0;
for (const [gameId, gem] of Object.entries(gems)) {
  const name = gem.baseTypeName || gem.name;
  if (!name) continue;
  insertGemData.run(
    'poe2', gameId, name, gem.baseTypeName || null, gem.gemType || null,
    Number.isFinite(gem.Tier) ? gem.Tier : null, gem.gameId || gameId, JSON.stringify(gem)
  );
  const className =
    gem.gemType === 'Support' ? 'Support Gem' : gem.gemType === 'Meta' ? 'Meta Gem' : 'Skill Gem';
  const tags = { ...(gem.tags || {}) };
  const info = {
    type: className,
    subType: gem.gemType || null,
    tags,
    req: { str: gem.reqStr || 0, dex: gem.reqDex || 0, int: gem.reqInt || 0, level: gem.Tier || 0 },
    socketLimit: 0,
    properties: { ...gem, gameId },
    syntheticTag: 'gem'
  };
  if (!baseByName.has(name)) {
    const classNameId = ensureClass(className);
    insertBase.run(
      'poe2', name, classNameId, gem.gemType || null, null,
      Number.isFinite(gem.Tier) ? gem.Tier : 0,
      Number.isFinite(gem.reqStr) ? gem.reqStr : 0,
      Number.isFinite(gem.reqDex) ? gem.reqDex : 0,
      Number.isFinite(gem.reqInt) ? gem.reqInt : 0,
      null, null, null, null, null, null, null, null, null, null,
      null, '[]', null, null, null, null, null, 0,
      JSON.stringify({ ...info, gameId }), '{}', JSON.stringify(tags), 0
    );
    const row = db.prepare('SELECT id, name, class_id FROM item_bases WHERE game_id = ? AND name = ? AND sub_type IS ?').get('poe2', name, gem.gemType || null);
    baseByName.set(name, { ...row, tags });
    gemCount += 1;
  }
}

// The trade item index covers everything POB does not model: currency, cards,
// waystones, tablets, relics and the rest. Add only names POB has not supplied.
let tradeItemCount = 0;
try {
  const trade = await readCacheOrFetch(
    path.join(CACHE, 'trade-items-poe2.json'),
    'https://www.pathofexile.com/api/trade2/data/items'
  );
  for (const group of trade.result || []) {
    const className = group.label || group.id || 'Other';
    for (const entry of group.entries || []) {
      if (!entry.type || baseByName.has(entry.type)) continue;
      const info = {
        type: className,
        subType: null,
        tags: {},
        req: {},
        socketLimit: null,
        properties: { tradeGroup: group.id, tradeLabel: group.label, entry }
      };
      insertBaseRow(entry.type, info, false);
      tradeItemCount += 1;
    }
    for (const entry of group.entries || []) {
      if (!entry.flags?.unique || !entry.name) continue;
      // Fill in unique names from trade data when POB's unique list is behind.
      const base = baseByName.get(entry.type);
      if (!base) continue;
      insertUnique.run('poe2', entry.name, base.id);
    }
  }
} catch {
  /* the trade cache is optional; POB bases still build */
}

// The normalized game export is authoritative for base items and gems. POB is
// still the source for unique definitions, whose modifiers are hand-maintained.
let gameBaseCount = 0;
try {
  const gameBases = readJson(path.join(GAME_DATA_DIR, 'base_items.json'));
  const gameClasses = readJson(path.join(GAME_DATA_DIR, 'item_classes.json'));
  for (const [metadataId, base] of Object.entries(gameBases)) {
    if (!base.name || base.release_state === 'unreleased') continue;
    insertGameId.run(
      'base',
      metadataId,
      base.name,
      JSON.stringify({
        item_class: base.item_class,
        release_state: base.release_state,
        tags: base.tags || [],
        implicits: base.implicits || []
      })
    );
    const className = gameClasses[base.item_class]?.name || base.item_class || 'Other';
    const properties = base.properties || {};
    const requirements = base.requirements || {};
    const range = (value) => {
      if (!value) return null;
      if (typeof value === 'number') return { min: value, max: value };
      return {
        min: Number.isFinite(value.min) ? value.min : null,
        max: Number.isFinite(value.max) ? value.max : null
      };
    };
    const armourValue = (key) => {
      const value = range(properties[key]);
      return value && Number.isFinite(value.min) ? value.min : null;
    };
    const info = {
      type: className,
      subType: null,
      tags: Object.fromEntries((base.tags || []).map((tag) => [tag, true])),
      req: {
        level: requirements.level || 0,
        str: requirements.strength || 0,
        dex: requirements.dexterity || 0,
        int: requirements.intelligence || 0
      },
      socketLimit: properties.socket_limit,
      implicit: (base.implicit_text || []).join('\n'),
      implicitIds: base.implicits || [],
      armour: {
        Armour: armourValue('armour'),
        Evasion: armourValue('evasion'),
        EnergyShield: armourValue('energy_shield'),
        Ward: armourValue('ward'),
        BlockChance: Number.isFinite(properties.block) ? properties.block : null,
        MovementPenalty: Number.isFinite(properties.movement_speed)
          ? Math.abs(properties.movement_speed) / 10000
          : null
      },
      weapon: {
        PhysicalMin: Number.isFinite(properties.physical_damage_min) ? properties.physical_damage_min : null,
        PhysicalMax: Number.isFinite(properties.physical_damage_max) ? properties.physical_damage_max : null,
        AttackRateBase: Number.isFinite(properties.attack_time) && properties.attack_time > 0
          ? 1000 / properties.attack_time
          : null,
        CritChanceBase: Number.isFinite(properties.critical_strike_chance)
          ? properties.critical_strike_chance / 100
          : null,
        Range: Number.isFinite(properties.range) ? properties.range : null
      },
      properties: { ...base, metadataId }
    };
    if (!baseByName.has(base.name)) {
      insertBaseRow(base.name, info, false);
      gameBaseCount += 1;
    }
    if (/gem/i.test(className) && !db.prepare('SELECT 1 FROM poe2_gems WHERE game_id = ? AND gem_key = ?').get('poe2', metadataId)) {
      insertGemData.run(
        'poe2', metadataId, base.name, base.name, className,
        null, metadataId, JSON.stringify({ ...base, metadataId })
      );
    }
  }
} catch {
  /* game export is optional; POB bases still build */
}

const tradeByHash = new Map();
try {
  const cache = await readCacheOrFetch(
    path.join(CACHE, 'trade-stats-poe2.json'),
    'https://www.pathofexile.com/api/trade2/data/stats'
  );
  for (const group of cache.groups || []) {
    for (const entry of group.entries || []) {
      insertTradeStatText.run(normalizeStat(entry.text), entry.type, entry.id, entry.text);
      const match = /stat_(\d+)$/.exec(entry.id);
      if (match) {
        if (!tradeByHash.has(match[1])) tradeByHash.set(match[1], []);
        tradeByHash.get(match[1]).push(entry);
      }
    }
  }
} catch {
  /* optional */
}

const SPECIAL_MOD_FILES = new Set(['ModCache', 'ModScalability', 'ModRunes']);
const simpleModFiles = fs
  .readdirSync(ROOT)
  .filter((name) => /^Mod.*\.json$/.test(name))
  .map((name) => name.replace(/\.json$/, ''))
  .filter((name) => !SPECIAL_MOD_FILES.has(name))
  .sort();

const baseRows = db.prepare('SELECT id, name, tags_json, implicit FROM item_bases WHERE game_id = ?').all('poe2')
  .map((row) => ({ ...row, tags: JSON.parse(row.tags_json || '{}') }));
const poolCounts = new Map();
let modCount = 0;

function domainFor(file, mod) {
  const name = file.toLowerCase();
  if (/corrupt/.test(name)) return 'corrupted_implicit';
  if (/sanctif/.test(name)) return 'sanctified';
  if (/desecrat|necropolis/.test(name)) return 'desecrated';
  if (/fractur/.test(name)) return 'fractured';
  if (/enchant/.test(name)) return 'enchant';
  if (/rune/.test(name)) return 'rune';
  if (/craft|master/.test(name)) return 'crafted';
  if (/veiled/.test(name)) return 'veiled';
  if (/map/.test(name)) return 'map';
  if (/incursion/.test(name)) return 'base_implicit';
  if (/exclusive|unique/.test(name)) return 'unique_explicit';
  if (file === 'ModJewelCluster' && /corrupt/i.test(mod.type || '')) return 'corrupted_implicit';
  if (/^Prefix$/i.test(mod.type || '')) return 'explicit_prefix';
  if (/^Suffix$/i.test(mod.type || '')) return 'explicit_suffix';
  if (/Corrupt/i.test(mod.type || '')) return 'corrupted_implicit';
  return 'unique_explicit';
}

function generationOf(domain) {
  if (domain.startsWith('explicit')) return 'explicit';
  if (domain.includes('implicit')) return 'implicit';
  if (domain === 'corrupted_implicit') return 'implicit';
  return domain;
}

function textsOf(mod) {
  return Object.entries(mod || {})
    .filter(([field]) => /^\d+$/.test(field))
    .map(([, text]) => String(text));
}

function insertMod(file, key, mod, domain, suffix = '') {
  const texts = textsOf(mod);
  if (!texts.length) return;
  const origin = file;
  const modKey = `${origin}:${key}${suffix}`;
  const influence = null;
  insertModifier.run(
    'poe2', modKey, domain, origin, mod.type || null, mod.affix || null, influence,
    generationOf(domain), Number.isFinite(mod.level) ? mod.level : null,
    mod.group || key, JSON.stringify(mod.modTags || []),
    JSON.stringify({ keys: mod.weightKey || [], values: mod.weightVal || [] }),
    JSON.stringify(mod.tradeHashes || {}), texts.length > 1 ? 1 : 0
  );
  const modifier = db.prepare('SELECT id FROM modifiers WHERE game_id = ? AND key = ?').get('poe2', modKey);
  if (!modifier) return;
  for (const text of texts) {
    insertModifierText.run(modifier.id, text, normalizeStat(text), JSON.stringify(mod.statOrder || []));
  }
  for (let index = 0; index < (mod.weightKey || []).length; index += 1) {
    insertWeightTag.run(modifier.id, mod.weightKey[index], Number(mod.weightVal?.[index]) || 0);
  }
  for (const [hash, list] of Object.entries(mod.tradeHashes || {})) {
    for (const trade of tradeByHash.get(hash) || []) {
      insertTradeStat.run(modifier.id, trade.id, trade.text, trade.type);
    }
  }
  modCount += 1;

  const pool = domain.startsWith('explicit_')
    ? domain === 'explicit_prefix' ? 'prefix' : 'suffix'
    : domain.includes('implicit') ? 'implicit'
      : domain === 'crafted' ? 'crafted'
        : domain === 'veiled' ? 'veiled'
          : domain === 'fractured' ? 'fractured'
            : domain === 'rune' ? 'rune'
              : 'special';
  for (const base of baseRows) {
    let weight = 0;
    const keys = mod.weightKey || [];
    const values = mod.weightVal || [];
    for (let index = 0; index < keys.length; index += 1) {
      if (base.tags[keys[index]]) weight += Number(values[index]) || 0;
    }
    if (weight <= 0) continue;
    if (Number.isFinite(mod.level) && mod.level > 100) continue;
    const poolKey = `${base.id}\u0000${pool}\u0000${domain}`;
    poolCounts.set(poolKey, (poolCounts.get(poolKey) || 0) + 1);
  }
}

for (const file of simpleModFiles) {
  const data = readJson(path.join(ROOT, `${file}.json`));
  for (const [key, mod] of Object.entries(data)) {
    if (!mod || typeof mod !== 'object') continue;
    insertMod(file, key, mod, domainFor(file, mod));
  }
}

// PoE2 stores base implicits on the base rather than in the mod files. Import
// them as base_implicit modifiers so classification does not mistake a normal
// implicit for a corrupted implicit.
for (const base of baseRows) {
  const lines = String(base.implicit || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const [index, text] of lines.entries()) {
    insertMod(
      'BaseImplicit',
      `${base.name}:${index}`,
      {
        type: 'Implicit',
        group: 'BaseImplicit',
        1: text,
        statOrder: [],
        tradeHashes: {},
        weightKey: [],
        weightVal: []
      },
      'base_implicit'
    );
  }
}

// Runes are grouped by socket type, with an alternate "bonded" line.
const runes = readJson(path.join(ROOT, 'ModRunes.json'));
for (const [runeName, slots] of Object.entries(runes)) {
  if (!slots || typeof slots !== 'object') continue;
  ensureClass('Rune');
  const runeBase = baseByName.get(runeName);
  if (!runeBase) {
    insertBaseRow(
      runeName,
      {
        type: 'Rune',
        tags: { rune: true, default: true },
        req: { level: slots.armour?.levelReq || slots.caster?.levelReq || 0 },
        properties: { rune: true, groups: Object.keys(slots) }
      },
      false
    );
  }
  for (const [slot, mod] of Object.entries(slots)) {
    if (!mod || typeof mod !== 'object') continue;
    insertMod('ModRunes', `${runeName}:${slot}`, { ...mod, type: 'Rune' }, 'rune');
    if (mod.bonded && typeof mod.bonded === 'object') {
      insertMod(
        'ModRunes',
        `${runeName}:${slot}`,
        { ...mod.bonded, type: 'Rune', group: 'Bonded' },
        'rune',
        ':bonded'
      );
    }
  }
}

// Game data carries the authoritative modifier set. Add item-affix domains that
// POB does not cover, de-duplicating by normalized text so the manual builder
// does not show the same modifier twice.
try {
  const gameMods = readJson(path.join(GAME_DATA_DIR, 'mods.json'));
  const existingTexts = new Set(
    db.prepare(`
      SELECT mt.normalized || '|' || d.code AS key
      FROM modifier_texts mt JOIN modifiers m ON m.id = mt.modifier_id
      JOIN modifier_domains d ON d.id = m.domain_id
    `).all().map((row) => row.key)
  );
  const cleanMarkup = (text) =>
    String(text || '')
      .replace(/\[[^\]|]*\|([^\]]+)\]/g, '$1')
      .replace(/\[([^\]]+)\]/g, '$1')
      .trim();
  let gameModCount = 0;
  for (const [id, mod] of Object.entries(gameMods)) {
    if (!mod || typeof mod !== 'object' || !mod.text) continue;
    insertGameId.run(
      'mod',
      id,
      mod.name || null,
      JSON.stringify({
        domain: mod.domain,
        generation_type: mod.generation_type,
        required_level: mod.required_level,
        stats: mod.stats || [],
        groups: mod.groups || []
      })
    );
    const generation = String(mod.generation_type || '').toLowerCase();
    const domain = String(mod.domain || '').toLowerCase();
    let code = null;
    if (generation === 'prefix') code = 'explicit_prefix';
    else if (generation === 'suffix') code = 'explicit_suffix';
    else if (generation === 'corrupted') code = 'corrupted_implicit';
    else if (generation === 'crafted' || domain === 'crafted') code = 'crafted';
    else if (generation === 'veiled' || domain === 'veiled') code = 'veiled';
    else if (domain === 'desecrated') code = 'desecrated';
    else if (domain === 'incursion_limb') code = 'base_implicit';
    if (!code) continue;
    if (!['item', 'flask', 'desecrated', 'crafted', 'veiled', 'incursion_limb'].includes(domain)) continue;
    const lines = cleanMarkup(mod.text)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const texts = lines.filter((line) => !existingTexts.has(`${normalizeStat(line)}|${code}`));
    if (!texts.length) continue;
    for (const line of texts) existingTexts.add(`${normalizeStat(line)}|${code}`);
    insertMod(
      'GameMods',
      id,
      {
        type: generation === 'prefix' ? 'Prefix' : generation === 'suffix' ? 'Suffix' : generation,
        affix: mod.name || null,
        level: Number.isFinite(mod.required_level) ? mod.required_level : null,
        group: (mod.groups || [])[0] || id,
        modTags: mod.adds_tags || [],
        weightKey: (mod.spawn_weights || []).map((entry) => entry.tag),
        weightVal: (mod.spawn_weights || []).map((entry) => entry.weight),
        tradeHashes: {},
        statOrder: (mod.stats || []).map((stat) => stat.id),
        1: texts.join('\n')
      },
      code
    );
    gameModCount += 1;
  }
  console.log(`game modifiers added: ${gameModCount}`);
} catch {
  /* normalized game export is optional */
}

for (const [key, count] of poolCounts) {
  const [baseId, pool, domain] = key.split('\u0000');
  insertPool.run(Number(baseId), pool, domain, count);
}

function uniqueMods(definition) {
  const lines = String(definition || '').split(/\r?\n/);
  const out = [];
  let implicitRemaining = 0;
  const skip = /^(?:Variant|Version|Selected Variant|Selected Alt Variant|Has Alt Variant|League|Source|Requires|Level|Str|Dex|Int|Sockets|Quality|Item Level|Limited to|Place into|Right click|Can be exchanged|Note|Radius|Only Soul Cores|Has no Attribute Requirements):?/i;
  for (let index = 2; index < lines.length; index += 1) {
    const raw = lines[index];
    const variantTag = /\{variant:([^}]+)\}/i.exec(raw);
    let line = raw
      .replace(/^(?:\{[^}]*\})+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!line) continue;
    if (/^Implicits:\s*(\d+)/i.test(line)) {
      implicitRemaining = Number(/^Implicits:\s*(\d+)/i.exec(line)[1]) || 0;
      continue;
    }
    if (skip.test(line)) continue;
    if (/^(?:The|A|An|When|Where|From)\b/.test(line) && /[.!]$/.test(line) && !/[+(]/.test(line)) continue;
    const rangePattern = /\(\s*([-+]?\d+(?:\.\d+)?)\s*[-\u2013]\s*([-+]?\d+(?:\.\d+)?)\s*\)/g;
    const ranges = [];
    for (const match of line.matchAll(rangePattern)) ranges.push({ min: Number(match[1]), max: Number(match[2]) });
    const effect = line.replace(/^[A-Z][a-z]+:\s+/, '');
    const normalized = normalizeStat(effect);
    if (!normalized) continue;
    out.push({
      text: line,
      normalized,
      implicit: implicitRemaining > 0,
      condition: null,
      min: ranges.length ? ranges[0].min : null,
      max: ranges.length ? ranges[0].max : null,
      parts: ranges,
      variable: ranges.length > 0,
      variantTag: variantTag ? variantTag[1] : null
    });
    if (implicitRemaining > 0) implicitRemaining -= 1;
  }
  return out;
}

function ensureUniqueBase(baseName, file) {
  if (baseByName.has(baseName)) return baseByName.get(baseName);
  const stem = path.basename(file, '.json');
  const classByFile = {
    body: 'Body Armour', boots: 'Boots', gloves: 'Gloves', helmet: 'Helmet',
    shield: 'Shield', focus: 'Focus', quiver: 'Quiver', ring: 'Ring',
    amulet: 'Amulet', belt: 'Belt', staff: 'Staff', wand: 'Wand', bow: 'Bow',
    crossbow: 'Crossbow', spear: 'Spear', flail: 'Flail', mace: 'One Hand Mace',
    axe: 'One Hand Axe', sword: 'One Hand Sword', claw: 'Claw', dagger: 'Dagger',
    sceptre: 'Sceptre', jewel: 'Jewel', flask: 'Flask', charm: 'Charm',
    tincture: 'Tincture', talisman: 'Talisman', quiver: 'Quiver',
    soulcore: 'SoulCore', incursionlimb: 'Transcendent Limb', traptool: 'TrapTool'
  };
  const className = classByFile[stem] || 'Other';
  return insertBaseRow(
    baseName,
    {
      type: className,
      tags: { [className.toLowerCase().replace(/\s+/g, '_')]: true, default: true },
      req: {},
      properties: { synthetic: true }
    },
    true
  );
}

let uniqueCount = 0;
function walkUnique(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkUnique(file);
      continue;
    }
    if (!entry.name.endsWith('.json')) continue;
    const data = readJson(file);
    if (!Array.isArray(data)) continue;
    for (const definition of data) {
      if (typeof definition !== 'string') continue;
      const lines = definition.split(/\r?\n/);
      const name = String(lines[0] || '').trim();
      let baseName = String(lines[1] || '').replace(/^(?:\{[^}]*\})+/, '').trim();
      if (!name || /^Item Class:/i.test(name) || !baseName) continue;
      if (!baseByName.has(baseName)) {
        const discovered = lines
          .slice(1, 8)
          .map((line) => line.replace(/^(?:\{[^}]*\})+/, '').trim())
          .find((line) => baseByName.has(line));
        if (discovered) baseName = discovered;
      }
      const base = ensureUniqueBase(baseName, file);
      insertUnique.run('poe2', name, base.id);
      const unique = db.prepare('SELECT id FROM unique_items WHERE game_id = ? AND name = ? AND base_id IS ?').get('poe2', name, base.id);
      if (!unique) continue;
      uniqueCount += 1;
      const variants = lines.filter((line) => /^Variant:/i.test(line)).map((line) => line.replace(/^Variant:\s*/i, ''));
      const variantIds = new Map();
      for (const [index, label] of variants.entries()) {
        const inserted = insertVariant.run(unique.id, label, definition);
        variantIds.set(index + 1, Number(inserted.lastInsertRowid));
      }
      for (const mod of uniqueMods(definition)) {
        const tags = mod.variantTag
          ? mod.variantTag.split(',').map((value) => Number(value.trim())).filter(Number.isFinite)
          : [];
        const targets = tags.length
          ? tags.map((tag) => variantIds.get(tag)).filter(Boolean)
          : variants.length
            ? [...variantIds.values()]
            : [null];
        for (const variantId of targets) {
          insertUniqueMod.run(
            unique.id, variantId, mod.text, mod.normalized, mod.implicit ? 1 : 0,
            0, mod.condition, mod.min, mod.max, JSON.stringify(mod.parts || []),
            mod.variantTag || null, mod.variable ? 1 : 0
          );
        }
        insertSignature.run(unique.id, mod.normalized, mod.variable ? 1 : 2);
      }
    }
  }
}
walkUnique(path.join(ROOT, 'Uniques'));

const clusters = readJson(path.join(ROOT, 'ClusterJewels.json'));
for (const [baseName, info] of Object.entries(clusters.jewels || {})) {
  insertCluster.run('poe2', baseName, info.size || null, info.minNodes ?? null, info.maxNodes ?? null, JSON.stringify(info.notableIndicies || []), JSON.stringify(info.skills || {}));
  for (const [skillKey, skill] of Object.entries(info.skills || {})) {
    const texts = [];
    for (const enchant of skill.enchant || []) texts.push({ text: enchant, domain: 'enchant' });
    if (skill.name) texts.push({ text: `1 Added Passive Skill is ${skill.name}`, domain: 'unique_explicit' });
    for (const stat of skill.stats || []) texts.push({ text: stat, domain: 'unique_explicit' });
    for (const [textIndex, entry] of texts.entries()) {
      const key = `ClusterJewels:${baseName}:${skillKey}:${textIndex}:${entry.domain}`;
      insertModifier.run(
        'poe2', key, entry.domain, 'ClusterJewels', 'Prefix', '', null, 'cluster',
        null, skillKey, JSON.stringify([]), JSON.stringify({ keys: [], values: [] }), JSON.stringify({}), 0
      );
      const modifier = db.prepare('SELECT id FROM modifiers WHERE game_id = ? AND key = ?').get('poe2', key);
      if (modifier) insertModifierText.run(modifier.id, entry.text, normalizeStat(entry.text), JSON.stringify([]));
    }
  }
}

db.exec(`
  INSERT OR IGNORE INTO modifier_trade_stats(modifier_id, stat_id, stat_text, stat_type)
  SELECT mt.modifier_id, ts.stat_id, ts.stat_text, ts.stat_type
  FROM modifier_texts mt
  JOIN modifiers m ON m.id = mt.modifier_id
  JOIN modifier_domains d ON d.id = m.domain_id
  JOIN trade_stat_texts ts
    ON ts.normalized = mt.normalized
   AND ts.stat_type = CASE
        WHEN d.code = 'crafted' THEN 'crafted'
        WHEN d.code = 'fractured' THEN 'fractured'
        WHEN d.code = 'veiled' THEN 'veiled'
        WHEN d.code = 'desecrated' THEN 'desecrated'
        WHEN d.code = 'sanctified' THEN 'sanctified'
        WHEN d.code = 'enchant' THEN 'enchant'
        WHEN d.code LIKE '%implicit%' THEN 'implicit'
        ELSE 'explicit'
      END
   AND ts.id = (
     SELECT MIN(t2.id) FROM trade_stat_texts t2
     WHERE t2.normalized = ts.normalized AND t2.stat_type = ts.stat_type
   )
  WHERE d.code NOT IN ('scalability', 'map')
`);

const actualItemCount = db.prepare('SELECT COUNT(*) AS count FROM item_bases').get().count;
const actualModCount = db.prepare('SELECT COUNT(*) AS count FROM modifiers').get().count;
const actualUniqueCount = db.prepare('SELECT COUNT(*) AS count FROM unique_items').get().count;
const actualGemCount = db.prepare('SELECT COUNT(*) AS count FROM poe2_gems').get().count;
const integrity = db.prepare('PRAGMA integrity_check').get().integrity_check;
const orphanUniques = db.prepare(
  'SELECT COUNT(*) AS count FROM unique_items u LEFT JOIN item_bases b ON b.id = u.base_id WHERE b.id IS NULL'
).get().count;
const missingTexts = db.prepare(
  'SELECT COUNT(*) AS count FROM modifiers m WHERE NOT EXISTS (SELECT 1 FROM modifier_texts t WHERE t.modifier_id = m.id)'
).get().count;

let expectedUniques = [];
try {
  expectedUniques = readJson(EXPECTED_FILE);
} catch {
  expectedUniques = [];
}
const knownUniques = new Set(
  db.prepare(`
    SELECT DISTINCT u.name
    FROM unique_items u
    WHERE EXISTS (SELECT 1 FROM unique_mods m WHERE m.unique_id = u.id)
  `).all().map((row) => row.name)
);
const missingExpected = expectedUniques.filter((name) => !knownUniques.has(name));
const coverage = {
  expected: expectedUniques.length,
  found: expectedUniques.length - missingExpected.length,
  missing: missingExpected
};
const DATA_ERA =
  DATA_ERA_OVERRIDE || (expectedUniques.length && missingExpected.length === 0 ? '1.0' : 'pre-1.0');

if (integrity !== 'ok') throw new Error(`PoE2 database integrity check failed: ${integrity}`);
if (orphanUniques) throw new Error(`PoE2 database has ${orphanUniques} uniques with no base.`);
if (missingTexts) throw new Error(`PoE2 database has ${missingTexts} modifiers with no text.`);
if (actualItemCount < 3000 || actualModCount < 10000 || actualUniqueCount < 500 || actualGemCount < 900) {
  throw new Error(
    `PoE2 database looks incomplete: items=${actualItemCount} mods=${actualModCount} uniques=${actualUniqueCount} gems=${actualGemCount}`
  );
}
if (DATA_ERA === '1.0' && missingExpected.length) {
  throw new Error(`1.0 build is missing ${missingExpected.length} expected uniques: ${missingExpected.slice(0, 8).join(', ')}`);
}
insertMeta.run('data_era', DATA_ERA);

insertMeta.run('count_items', String(actualItemCount));
insertMeta.run('count_gems', String(actualGemCount));
insertMeta.run('count_trade_items', String(tradeItemCount));
insertMeta.run('count_mods', String(actualModCount));
insertMeta.run('count_uniques', String(actualUniqueCount));
insertMeta.run('expected_unique_coverage', JSON.stringify(coverage));
insertMeta.run('synthetic_bases', JSON.stringify(db.prepare('SELECT name FROM item_bases WHERE is_synthetic = 1 ORDER BY name').all().map((row) => row.name)));
db.exec('COMMIT');
db.exec('ANALYZE');
db.close();

// Validate everything in a temporary file, then swap it into place. A failed
// rebuild must never leave the installed app with a half-written matrix.
fs.rmSync(FINAL_DB, { force: true });
fs.renameSync(DB_FILE, FINAL_DB);
const hash = crypto.createHash('sha256').update(fs.readFileSync(FINAL_DB)).digest('hex');
const manifest = {
  game: 'poe2',
  schemaVersion: 3,
  dataEra: DATA_ERA,
  gameDataVersion: GAME_META.gameVersion || null,
  builtAt: new Date().toISOString(),
  source: {
    repository: META.source || 'repoe-fork/pob-data',
    commit: META.commit || '',
    commitDate: META.commitDate || ''
  },
  counts: {
    items: actualItemCount,
    gems: actualGemCount,
    mods: actualModCount,
    uniques: actualUniqueCount,
    tradeItems: tradeItemCount
  },
  expectedUniques: coverage,
  databaseSha256: hash
};
fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify({ db: FINAL_DB, era: DATA_ERA, items: actualItemCount, gems: actualGemCount, tradeItems: tradeItemCount, mods: actualModCount, uniques: actualUniqueCount, expectedUniques: `${coverage.found}/${coverage.expected}` }, null, 2));
