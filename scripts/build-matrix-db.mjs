import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { normalizeStat } from '../src/main/data/matrix/normalize.js';

const ROOT = path.resolve('data/poe1/pob');
const OUT_DIR = path.resolve('data/poe1/db');
const FINAL_DB = path.join(OUT_DIR, 'sarn-poe1.sqlite');
const DB_FILE = path.join(OUT_DIR, 'sarn-poe1.build.sqlite');
const MANIFEST_FILE = path.join(OUT_DIR, 'build-manifest.json');
const GAME_DATA_DIR = path.resolve(process.env.POE1_GAME_DATA_DIR || 'data/poe1/game');
const SCHEMA = fs.readFileSync(path.resolve('src/main/data/matrix/schema.sql'), 'utf8');
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'meta.json'), 'utf8'));

if (!fs.existsSync(path.join(GAME_DATA_DIR, 'base_items.json'))) {
  throw new Error(
    `Actual PoE1 game data is missing from ${GAME_DATA_DIR}. Run scripts/export-poe1-game-data.ps1 first.`
  );
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const suffix of ['', '-journal', '-wal', '-shm']) fs.rmSync(`${DB_FILE}${suffix}`, { force: true });
const db = new DatabaseSync(DB_FILE);
db.exec(SCHEMA);
db.exec(`
  CREATE TABLE IF NOT EXISTS poe1_game_ids (
    kind TEXT NOT NULL,
    game_key TEXT NOT NULL,
    name TEXT,
    data_json TEXT NOT NULL,
    PRIMARY KEY (kind, game_key)
  );
  CREATE INDEX IF NOT EXISTS idx_poe1_game_ids_name ON poe1_game_ids(kind, name);
`);
db.exec('BEGIN');

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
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
const insertBaseInfluence = db.prepare('INSERT OR IGNORE INTO base_influences(base_id, influence, canonical, tag) VALUES (?, ?, ?, ?)');
const insertUnique = db.prepare('INSERT OR IGNORE INTO unique_items(game_id, name, base_id) VALUES (?, ?, ?)');
const insertVariant = db.prepare('INSERT INTO unique_variants(unique_id, label, definition) VALUES (?, ?, ?)');
const insertUniqueMod = db.prepare('INSERT INTO unique_mods(unique_id, variant_id, text, normalized, implicit, multi_roll, condition, min_value, max_value, parts_json, variant_tag, variable) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insertSignature = db.prepare('INSERT OR REPLACE INTO unique_signatures(unique_id, normalized, weight) VALUES (?, ?, ?)');
const insertAlias = db.prepare('INSERT OR IGNORE INTO classification_aliases(normalized, modifier_id, stat_id, confidence) VALUES (?, ?, ?, ?)');
const insertCluster = db.prepare('INSERT OR REPLACE INTO cluster_rules(game_id, base_name, size, min_passives, max_passives, notables_json, small_passives_json) VALUES (?, ?, ?, ?, ?, ?, ?)');
const insertGameId = db.prepare('INSERT OR REPLACE INTO poe1_game_ids(kind, game_key, name, data_json) VALUES (?, ?, ?, ?)');

insertGame.run('poe1', 'Path of Exile 1');
insertMeta.run('schema_version', '3');
insertMeta.run('source_repository', META.source || 'repoe-fork/pob-data');
insertMeta.run('source_commit', META.commit || '');
insertMeta.run('source_commit_date', META.commitDate || '');
insertMeta.run('built_at', new Date().toISOString());

const DOMAINS = [
  ['explicit_prefix', 'Explicit prefix', 'explicit'],
  ['explicit_suffix', 'Explicit suffix', 'explicit'],
  ['unique_explicit', 'Unique explicit', 'explicit'],
  ['base_implicit', 'Base implicit', 'implicit'],
  ['synthesised_implicit', 'Synthesised implicit', 'implicit'],
  ['corrupted_implicit', 'Corrupted implicit', 'implicit'],
  ['delve_implicit', 'Delve implicit', 'implicit'],
  ['fractured', 'Fractured', 'special'],
  ['crafted', 'Crafted', 'crafted'],
  ['veiled', 'Veiled', 'veiled'],
  ['enchant', 'Enchant', 'enchant'],
  ['foulborn', 'Foulborn', 'special'],
  ['scourge', 'Scourge', 'special'],
  ['eldritch_searing', 'Searing Exarch implicit', 'eldritch'],
  ['eldritch_eater', 'Eater of Worlds implicit', 'eldritch'],
  ['influence_shaper', 'Shaper influence', 'influence'],
  ['influence_elder', 'Elder influence', 'influence'],
  ['influence_crusader', 'Crusader influence', 'influence'],
  ['influence_redeemer', 'Redeemer influence', 'influence'],
  ['influence_hunter', 'Hunter influence', 'influence'],
  ['influence_warlord', 'Warlord influence', 'influence'],
  ['cluster_enchant', 'Cluster jewel enchant', 'cluster'],
  ['cluster_notable', 'Cluster jewel notable', 'cluster'],
  ['socketed_gem_or_rune', 'Socketed gem or rune', 'support'],
  ['scalability', 'Scalability metadata', 'meta'],
  ['map', 'Map metadata', 'meta'],
  ['unknown_unclassified', 'Unknown / unclassified', 'unknown']
];
for (const [code, label, kind] of DOMAINS) insertDomain.run(code, label, kind);

function rarityRuleSet(category) {
  const jewelLike = category === 'jewel' || category === 'cluster';
  const flask = category === 'flask';
  const rows = [];
  const add = (rarity, prefix, suffix) => {
    const rare = rarity === 'rare' || rarity === 'unique';
    rows.push([
      rarity, prefix, suffix,
      1, // implicit
      rare && rarity !== 'unique' ? 1 : 0, // crafted
      rare && rarity !== 'unique' ? 1 : 0, // veiled
      rare && rarity !== 'unique' ? 1 : 0, // fractured
      rare && rarity !== 'unique' ? 1 : 0, // synthesised
      1, // enchant
      1, // corrupted
      1, // scourge
      category === 'weapon' || category === 'armour' || category === 'jewellery' ? 1 : 0 // eldritch
    ]);
  };
  add('normal', 0, 0);
  add('magic', 1, 1);
  if (!flask) add('rare', jewelLike ? 2 : 3, jewelLike ? 2 : 3);
  add('unique', 0, 0);
  return rows;
}

for (const category of ['general', 'weapon', 'armour', 'jewellery', 'jewel', 'cluster', 'flask', 'map', 'other']) {
  for (const [rarity, prefix, suffix, implicit, crafted, veiled, fractured, synthesised, enchant, corrupted, scourge, eldritch] of rarityRuleSet(category)) {
    insertRarity.run(
      'poe1', category, rarity, prefix, suffix, implicit, crafted, veiled,
      fractured, synthesised, enchant, corrupted, scourge, eldritch
    );
  }
}

const domainsByFile = {
  ModFoulborn: 'foulborn',
  ModFoulbornMap: 'foulborn',
  ModScourge: 'scourge',
  ModSynthesis: 'synthesised_implicit',
  ModVeiled: 'veiled',
  ModMaster: 'crafted',
  ModDelve: 'delve_implicit',
  ModCorrupted: 'corrupted_implicit',
  ModEldritch: 'eldritch_searing',
  ModJewelCluster: 'cluster_enchant'
};

function classifyDomain(file, mod) {
  const type = String(mod.type || '');
  const text = Object.entries(mod).filter(([field]) => /^\d+$/.test(field)).map(([, value]) => String(value)).join(' ');
  if (file === 'ModScalability') return 'scalability';
  if (file === 'ModMap') return 'map';
  if (/^Socketed Gems are Supported by/i.test(text)) return 'socketed_gem_or_rune';
  if (/^1 Added Passive Skill is/i.test(text)) return 'cluster_notable';
  if (/^Added Small Passive Skills (?:also )?grant/i.test(text)) return 'cluster_enchant';
  if (domainsByFile[file]) {
    if (file === 'ModEldritch') return /eater/i.test(type) ? 'eldritch_eater' : 'eldritch_searing';
    return domainsByFile[file];
  }
  if (/Exarch/i.test(type)) return 'eldritch_searing';
  if (/Eater/i.test(type)) return 'eldritch_eater';
  const influence = /(Elder|Shaper|Crusader|Redeemer|Hunter|Warlord)/i.exec(type);
  if (influence) return `influence_${influence[1].toLowerCase()}`;
  if (/^Prefix$/i.test(type)) return 'explicit_prefix';
  if (/^Suffix$/i.test(type)) return 'explicit_suffix';
  if (/Implicit|Corrupted/i.test(type)) return 'base_implicit';
  if (/Enchant/i.test(type)) return 'enchant';
  if (/socketed/i.test(type)) return 'socketed_gem_or_rune';
  if (file === 'ModImplicit') return 'base_implicit';
  if (['ModItem', 'ModItemExclusive', 'ModExplicit', 'ModJewel'].includes(file)) return 'unique_explicit';
  return 'unknown_unclassified';
}

function generationOf(domain) {
  if (domain.startsWith('explicit')) return 'explicit';
  if (domain.includes('implicit') || domain === 'corrupted_implicit') return 'implicit';
  if (domain.startsWith('influence')) return 'influenced';
  if (domain.startsWith('eldritch')) return 'eldritch';
  return domain;
}

const classes = new Map();
const tags = new Map();
for (const file of fs.readdirSync(path.join(ROOT, 'Bases')).filter((name) => name.endsWith('.json'))) {
  const data = readJson(path.join(ROOT, 'Bases', file));
  for (const [name, info] of Object.entries(data)) {
    const className = info.type || 'Unknown';
    insertClass.run('poe1', className);
    classes.set(className, db.prepare('SELECT id FROM item_classes WHERE game_id = ? AND name = ?').get('poe1', className).id);
    for (const tag of Object.keys(info.tags || {})) {
      insertTag.run(tag);
      tags.set(tag, db.prepare('SELECT id FROM tags WHERE name = ?').get(tag).id);
    }
    const req = info.req || {};
    const armour = info.armour || {};
    const weapon = info.weapon || {};
    insertBase.run(
      'poe1', name, classes.get(className), info.subType || null, info.dropLevel ?? null,
      req.level ?? 0, req.str ?? 0, req.dex ?? 0, req.int ?? 0,
      armour.ArmourBaseMin ?? null, armour.ArmourBaseMax ?? null,
      armour.EvasionBaseMin ?? null, armour.EvasionBaseMax ?? null,
      armour.EnergyShieldBaseMin ?? null, armour.EnergyShieldBaseMax ?? null,
      armour.WardBaseMin ?? null, armour.WardBaseMax ?? null,
      armour.BlockChance ?? null, armour.MovementPenalty ?? null,
      info.implicit ?? null, JSON.stringify(info.implicitIds || []),
      weapon.PhysicalMin ?? null, weapon.PhysicalMax ?? null,
      weapon.AttackRateBase ?? null, weapon.CritChanceBase ?? null, weapon.Range ?? null,
      info.socketLimit ?? null,
      JSON.stringify(info), JSON.stringify(info.influenceTags || {}), JSON.stringify(info.tags || {}), 0
    );
    const baseId = db.prepare('SELECT id FROM item_bases WHERE game_id = ? AND name = ? AND sub_type IS ?').get('poe1', name, info.subType || null).id;
    for (const tag of Object.keys(info.tags || {})) insertBaseTag.run(baseId, tags.get(tag));
    for (const [influence, tag] of Object.entries(info.influenceTags || {})) {
      const canonical = {
        adjudicator: 'warlord',
        basilisk: 'hunter',
        eyrie: 'redeemer',
        shaper: 'shaper',
        elder: 'elder',
        crusader: 'crusader',
        cleansing: 'cleansing',
        tangle: 'tangle'
      }[influence] || influence;
      insertBaseInfluence.run(baseId, influence, canonical, tag);
    }
  }
}

// Actual game data is authoritative for names and classes. POB remains the
// source of unique definitions and modifier trade hashes.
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
    if (db.prepare('SELECT 1 FROM item_bases WHERE game_id = ? AND name = ?').get('poe1', base.name)) {
      continue;
    }
    const className = gameClasses[base.item_class]?.name || base.item_class || 'Other';
    insertClass.run('poe1', className);
    const classId = db.prepare('SELECT id FROM item_classes WHERE game_id = ? AND name = ?').get('poe1', className).id;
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
    const armourValue = (key, side = 'min') => {
      const value = range(properties[key]);
      return value && Number.isFinite(value[side]) ? value[side] : null;
    };
    const tagsObject = Object.fromEntries((base.tags || []).map((tag) => [tag, true]));
    insertBase.run(
      'poe1', base.name, classId, null, base.drop_level ?? null,
      requirements.level ?? 0, requirements.strength ?? 0, requirements.dexterity ?? 0, requirements.intelligence ?? 0,
      armourValue('armour', 'min'), armourValue('armour', 'max'),
      armourValue('evasion', 'min'), armourValue('evasion', 'max'),
      armourValue('energy_shield', 'min'), armourValue('energy_shield', 'max'),
      armourValue('ward', 'min'), armourValue('ward', 'max'),
      Number.isFinite(properties.block) ? properties.block : null,
      Number.isFinite(properties.movement_speed) ? Math.abs(properties.movement_speed) / 100 : null,
      (base.implicit_text || []).join('\n'), JSON.stringify(base.implicits || []),
      Number.isFinite(properties.physical_damage_min) ? properties.physical_damage_min : null,
      Number.isFinite(properties.physical_damage_max) ? properties.physical_damage_max : null,
      Number.isFinite(properties.attack_time) && properties.attack_time > 0 ? 1000 / properties.attack_time : null,
      Number.isFinite(properties.critical_strike_chance) ? properties.critical_strike_chance / 100 : null,
      Number.isFinite(properties.range) ? properties.range : null,
      Number.isFinite(properties.socket_limit) ? properties.socket_limit : null,
      JSON.stringify({ ...base, metadataId }), '{}', JSON.stringify(tagsObject), 0
    );
    const baseId = db.prepare('SELECT id FROM item_bases WHERE game_id = ? AND name = ?').get('poe1', base.name).id;
    for (const tag of Object.keys(tagsObject)) {
      insertTag.run(tag);
      const tagId = db.prepare('SELECT id FROM tags WHERE name = ?').get(tag).id;
      insertBaseTag.run(baseId, tagId);
    }
    gameBaseCount += 1;
  }
  console.log(`game base items added: ${gameBaseCount}`);
} catch (error) {
  console.log(`game base import skipped: ${error.message}`);
}

const tradeByHash = new Map();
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
try {
  const cache = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || '', 'Sarn', 'Cache', 'trade-stats-poe1.json'), 'utf8'));
  for (const group of cache.groups || []) {
    for (const entry of group.entries || []) {
      insertTradeStatText.run(normalizeStat(entry.text), entry.type, entry.id, entry.text);
      const match = /stat_(\d+)$/.exec(entry.id);
      if (!match) continue;
      if (!tradeByHash.has(match[1])) tradeByHash.set(match[1], []);
      tradeByHash.get(match[1]).push(entry);
    }
  }
} catch {
  /* trade stats are optional; classification still works */
}

const baseRows = db.prepare('SELECT id, name, tags_json FROM item_bases WHERE game_id = ?').all('poe1')
  .map((row) => ({ ...row, tags: JSON.parse(row.tags_json || '{}') }));
const baseByName = new Map(baseRows.map((row) => [row.name, row]));
const poolCounts = new Map();
let modCount = 0;

for (const file of fs.readdirSync(ROOT).filter((name) => /^Mod.*\.json$/.test(name) && name !== 'ModCache.json')) {
  const data = readJson(path.join(ROOT, file));
  for (const [key, mod] of Object.entries(data)) {
    if (!mod || typeof mod !== 'object') continue;
    const texts = Object.entries(mod).filter(([field]) => /^\d+$/.test(field)).map(([, text]) => String(text));
    if (!texts.length) continue;
    const domain = classifyDomain(file.replace(/\.json$/, ''), mod);
    const influence = /(Elder|Shaper|Crusader|Redeemer|Hunter|Warlord)/i.exec(String(mod.type || ''));
    const origin = file.replace(/\.json$/, '');
    insertModifier.run(
      'poe1', `${origin}:${key}`, domain, origin,
      mod.type || null, mod.affix || null, influence ? influence[1].toLowerCase() : null,
      generationOf(domain), Number.isFinite(mod.level) ? mod.level : null, mod.group || null,
      JSON.stringify(mod.modTags || []), JSON.stringify({ keys: mod.weightKey || [], values: mod.weightVal || [] }),
      JSON.stringify(mod.tradeHashes || {}), texts.length > 1 ? 1 : 0
    );
    const modifierId = db.prepare('SELECT id FROM modifiers WHERE game_id = ? AND key = ?').get('poe1', `${file.replace(/\.json$/, '')}:${key}`).id;
    for (const text of texts) insertModifierText.run(modifierId, text, normalizeStat(text), JSON.stringify(mod.statOrder || []));
    for (let weightIndex = 0; weightIndex < (mod.weightKey || []).length; weightIndex += 1) {
      insertWeightTag.run(modifierId, mod.weightKey[weightIndex], Number(mod.weightVal?.[weightIndex]) || 0);
    }
    for (const [hash, list] of Object.entries(mod.tradeHashes || {})) {
      for (const trade of tradeByHash.get(hash) || []) {
        insertTradeStat.run(modifierId, trade.id, trade.text, trade.type);
      }
    }
    modCount += 1;

    const pool = domain.startsWith('explicit_') ? (domain === 'explicit_prefix' ? 'prefix' : 'suffix')
      : domain.includes('implicit') ? 'implicit'
      : domain.startsWith('influence') ? 'influence'
      : domain.startsWith('eldritch') ? 'eldritch'
      : domain === 'crafted' ? 'crafted'
      : domain === 'veiled' ? 'veiled'
      : domain === 'fractured' ? 'fractured'
      : domain === 'foulborn' ? 'foulborn'
      : domain === 'scourge' ? 'scourge'
      : 'special';
    for (const base of baseRows) {
      let weight = 0;
      const keys = mod.weightKey || [];
      const values = mod.weightVal || [];
      for (let index = 0; index < keys.length; index += 1) if (base.tags[keys[index]]) weight += Number(values[index]) || 0;
      if (weight <= 0) continue;
      if (Number.isFinite(mod.level) && mod.level > 100) continue;
      const poolKey = `${base.id}\u0000${pool}\u0000${domain}`;
      poolCounts.set(poolKey, (poolCounts.get(poolKey) || 0) + 1);
    }
  }
}

for (const [key, count] of poolCounts) {
  const [baseId, pool, domain] = key.split('\u0000');
  insertPool.run(Number(baseId), pool, domain, count);
}

function uniqueMods(definition) {
  const lines = String(definition || '').split(/\r?\n/);
  const out = [];
  let implicitRemaining = 0;
  let condition = null;
  const conditionPattern = /^While your Passive Skill Tree connects to .*you gain:$/i;
  for (let index = 2; index < lines.length; index += 1) {
    let raw = lines[index];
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
    if (/^(Variant|Version|Selected Variant Group|League|Source|Requires|Level|Str|Dex|Int|Sockets|Has Alt|Quality|Item Level|Limited to|Place into|Right click|Can be exchanged|This item|Note|Shaper Item|Elder Item|Crusader Item|Hunter Item|Redeemer Item|Warlord Item|Searing Exarch Item|Eater of Worlds Item):?/i.test(line)) continue;
    if (/^(The |A |An |When |Where |From )/.test(line)) continue;
    if (conditionPattern.test(line)) {
      condition = line;
      continue;
    }
    const rangePattern = /\(\s*([-+]?\d+(?:\.\d+)?)\s*[-\u2013]\s*([-+]?\d+(?:\.\d+)?)\s*\)/g;
    const ranges = [];
    for (const match of line.matchAll(rangePattern)) {
      ranges.push({ min: Number(match[1]), max: Number(match[2]) });
    }
    const effect = line.replace(/^[A-Z][a-z]+:\s+/, '');
    const normalized = normalizeStat(effect);
    if (!normalized) continue;
    out.push({
      text: line,
      normalized,
      implicit: implicitRemaining > 0,
      condition,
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

const syntheticClassByFile = {
  helmet: 'Helmet', boots: 'Boots', gloves: 'Gloves', body: 'Body Armour',
  shield: 'Shield', quiver: 'Quiver', ring: 'Ring', amulet: 'Amulet',
  belt: 'Belt', staff: 'Staff', wand: 'Wand', bow: 'Bow', jewel: 'Jewel',
  flask: 'Flask', sword: 'One Handed Sword', axe: 'One Handed Axe',
  mace: 'One Handed Mace', claw: 'Claw', dagger: 'Dagger', sceptre: 'Sceptre'
};

function ensureUniqueBase(baseName, file) {
  if (baseByName.has(baseName)) return baseByName.get(baseName);
  const stem = path.basename(file, '.json');
  const className = syntheticClassByFile[stem] || 'Other';
  insertClass.run('poe1', className);
  const classId = db.prepare('SELECT id FROM item_classes WHERE game_id = ? AND name = ?').get('poe1', className).id;
  const tagName = className.toLowerCase().replace(/\s+/g, '_');
  insertTag.run(tagName);
  const tagId = db.prepare('SELECT id FROM tags WHERE name = ?').get(tagName).id;
  const tagsObject = { [tagName]: true, default: true };
  insertBase.run(
    'poe1', baseName, classId, null, null, 0, 0, 0, 0,
    null, null, null, null, null, null, null, null, null, null,
    null, '[]',
    null, null, null, null, null,
    null,
    JSON.stringify({}), JSON.stringify({}), JSON.stringify(tagsObject), 1
  );
  const row = db.prepare('SELECT id, name FROM item_bases WHERE game_id = ? AND name = ? AND sub_type IS NULL').get('poe1', baseName);
  insertBaseTag.run(row.id, tagId);
  baseByName.set(baseName, row);
  return row;
}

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
      if (!name || /^Item Class:/i.test(name) || /^Rarity:/i.test(baseName)) continue;
      if (!baseByName.has(baseName)) {
        const discovered = lines
          .slice(1, 8)
          .map((line) => line.replace(/^(?:\{[^}]*\})+/, '').trim())
          .find((line) => baseByName.has(line));
        if (discovered) baseName = discovered;
      }
      const base = ensureUniqueBase(baseName, file);
      const baseId = base.id;
      insertUnique.run('poe1', name, baseId);
      const unique = db.prepare('SELECT id FROM unique_items WHERE game_id = ? AND name = ? AND base_id IS ?').get('poe1', name, baseId);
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
        const variantTargets = tags.length
          ? tags.map((tag) => variantIds.get(tag)).filter(Boolean)
          : variants.length
            ? [...variantIds.values()]
            : [null];
        for (const variantId of variantTargets) {
          insertUniqueMod.run(
            unique.id, variantId, mod.text, mod.normalized, mod.implicit ? 1 : 0,
            0, mod.condition || null, mod.min, mod.max,
            JSON.stringify(mod.parts || []), mod.variantTag || null, mod.variable ? 1 : 0
          );
        }
        insertSignature.run(unique.id, mod.normalized);
      }
    }
  }
}
walkUnique(path.join(ROOT, 'Uniques'));

const clusters = readJson(path.join(ROOT, 'ClusterJewels.json'));
for (const [baseName, info] of Object.entries(clusters.jewels || {})) {
  insertCluster.run('poe1', baseName, info.size || null, info.minNodes ?? null, info.maxNodes ?? null, JSON.stringify(info.notableIndicies || []), JSON.stringify(info.skills || {}));
  for (const [skillKey, skill] of Object.entries(info.skills || {})) {
    const texts = [];
    for (const enchant of skill.enchant || []) texts.push({ text: enchant, domain: 'cluster_enchant' });
    if (skill.name) texts.push({ text: `1 Added Passive Skill is ${skill.name}`, domain: 'cluster_notable' });
    for (const stat of skill.stats || []) texts.push({ text: stat, domain: 'cluster_notable' });
    for (const [textIndex, entry] of texts.entries()) {
      const key = `ClusterJewels:${baseName}:${skillKey}:${textIndex}:${entry.domain}`;
      insertModifier.run(
        'poe1', key, entry.domain, 'ClusterJewels', 'Prefix', '', null, 'cluster',
        null, skillKey, JSON.stringify([]), JSON.stringify({ keys: [], values: [] }), JSON.stringify({}), 0
      );
      const modifier = db.prepare('SELECT id FROM modifiers WHERE game_id = ? AND key = ?').get('poe1', key);
      insertModifierText.run(modifier.id, entry.text, normalizeStat(entry.text), JSON.stringify([]));
    }
  }
}

// Backfill trade stat mapping by canonical normalized text. Hash mappings only
// cover PoB entries that retained tradeHashes; text mapping covers the rest.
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
        WHEN d.code = 'enchant' THEN 'enchant'
        WHEN d.code = 'scourge' THEN 'scourge'
        WHEN d.code LIKE '%implicit%' THEN 'implicit'
        ELSE 'explicit'
      END
   AND ts.id = (
     SELECT MIN(t2.id) FROM trade_stat_texts t2
     WHERE t2.normalized = ts.normalized AND t2.stat_type = ts.stat_type
   )
  WHERE d.code NOT IN ('scalability', 'map')
`);

// Populate the offline alias table from the canonical alias map when available.
try {
  const aliases = readJson(path.join(ROOT, 'mod-aliases.json'));
  const domainForType = {
    explicit: ['explicit_prefix', 'explicit_suffix', 'unique_explicit'],
    implicit: ['base_implicit', 'corrupted_implicit', 'synthesised_implicit'],
    fractured: ['fractured'],
    crafted: ['crafted'],
    enchant: ['enchant']
  };
  const lookup = db.prepare(`
    SELECT m.id FROM modifier_texts mt
    JOIN modifiers m ON m.id = mt.modifier_id
    JOIN modifier_domains d ON d.id = m.domain_id
    WHERE mt.normalized = ? AND d.code = ?
    ORDER BY m.id LIMIT 1
  `);
  for (const [key, alias] of Object.entries(aliases)) {
    const [normalized, type] = key.split('|');
    const domains = domainForType[type] || ['explicit_prefix', 'explicit_suffix', 'unique_explicit'];
    for (const domain of domains) {
      const hit = lookup.get(normalized, domain);
      if (hit) {
        insertAlias.run(normalized, hit.id, alias.id, 'local');
        break;
      }
    }
  }
} catch {
  /* alias file is optional for raw builds */
}

const actualItemCount = db.prepare('SELECT COUNT(*) AS count FROM item_bases').get().count;
const actualModCount = db.prepare('SELECT COUNT(*) AS count FROM modifiers').get().count;
let gameDataVersion = null;
try {
  gameDataVersion = fs.readFileSync(path.join(GAME_DATA_DIR, 'version.txt'), 'utf8').trim();
} catch {
  gameDataVersion = null;
}
insertMeta.run('count_items', String(actualItemCount));
insertMeta.run('count_mods', String(actualModCount));
insertMeta.run('count_domains', String(DOMAINS.length));
insertMeta.run('source_missing_fields', 'drop_level');
insertMeta.run('game_data_version', gameDataVersion || '');
insertMeta.run(
  'synthetic_bases',
  JSON.stringify(db.prepare('SELECT name FROM item_bases WHERE is_synthetic = 1 ORDER BY name').all().map((row) => row.name))
);
db.exec('COMMIT');
db.exec('ANALYZE');
db.close();
fs.rmSync(FINAL_DB, { force: true });
fs.renameSync(DB_FILE, FINAL_DB);
const hash = crypto.createHash('sha256').update(fs.readFileSync(FINAL_DB)).digest('hex');
fs.writeFileSync(
  MANIFEST_FILE,
  JSON.stringify(
    {
      game: 'poe1',
      source: { repository: META.source, commit: META.commit, commitDate: META.commitDate },
      gameDataVersion,
      counts: { items: actualItemCount, mods: actualModCount, domains: DOMAINS.length },
      databaseSha256: hash
    },
    null,
    2
  ) + '\n'
);
console.log(JSON.stringify({ db: FINAL_DB, gameDataVersion, items: actualItemCount, mods: actualModCount, domains: DOMAINS.length }, null, 2));
