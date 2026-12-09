import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeStat } from '../src/main/data/matrix/normalize.js';

const ROOT = path.resolve('data/poe1/pob');
const OUT_DIR = path.resolve('data/poe1/db');
const DB_FILE = path.join(OUT_DIR, 'sarn-poe1.sqlite');
const SCHEMA = fs.readFileSync(path.resolve('src/main/data/matrix/schema.sql'), 'utf8');
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'meta.json'), 'utf8'));

fs.mkdirSync(OUT_DIR, { recursive: true });
if (fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE);
const db = new DatabaseSync(DB_FILE);
db.exec(SCHEMA);
db.exec('BEGIN');

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const insertMeta = db.prepare('INSERT OR REPLACE INTO dataset_meta(key, value) VALUES (?, ?)');
const insertGame = db.prepare('INSERT OR IGNORE INTO games(id, name) VALUES (?, ?)');
const insertClass = db.prepare('INSERT OR IGNORE INTO item_classes(game_id, name) VALUES (?, ?)');
const insertTag = db.prepare('INSERT OR IGNORE INTO tags(name) VALUES (?)');
const insertBase = db.prepare(`
  INSERT INTO item_bases(game_id, name, class_id, sub_type, drop_level, req_level, req_str, req_dex, req_int, socket_limit, properties_json, influence_tags_json, tags_json)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
const insertBaseInfluence = db.prepare('INSERT OR IGNORE INTO base_influences(base_id, influence, tag) VALUES (?, ?, ?)');
const insertUnique = db.prepare('INSERT OR IGNORE INTO unique_items(game_id, name, base_id) VALUES (?, ?, ?)');
const insertVariant = db.prepare('INSERT INTO unique_variants(unique_id, label, definition) VALUES (?, ?, ?)');
const insertUniqueMod = db.prepare('INSERT INTO unique_mods(unique_id, variant_id, text, normalized, implicit, multi_roll, condition, min_value, max_value, variable) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insertSignature = db.prepare('INSERT OR REPLACE INTO unique_signatures(unique_id, normalized, weight) VALUES (?, ?, ?)');
const insertCluster = db.prepare('INSERT OR REPLACE INTO cluster_rules(game_id, base_name, size, min_passives, max_passives, notables_json, small_passives_json) VALUES (?, ?, ?, ?, ?, ?, ?)');

insertGame.run('poe1', 'Path of Exile 1');
insertMeta.run('schema_version', '2');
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

for (const category of [
  ['normal', 0, 0, 0],
  ['magic', 1, 1, 0],
  ['rare', 3, 3, 0],
  ['jewel-magic', 1, 1, 0],
  ['jewel-rare', 2, 2, 0],
  ['cluster-magic', 1, 1, 0],
  ['cluster-rare', 2, 2, 0],
  ['flask-magic', 1, 1, 0]
]) {
  const [rarity, prefix, suffix, implicit] = category;
  insertRarity.run('poe1', 'general', rarity, prefix, suffix, implicit, 1, 1, 1, 1, 1, 1, 1, 1);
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
    insertBase.run(
      'poe1', name, classes.get(className), info.subType || null, info.dropLevel ?? null,
      req.level ?? null, req.str ?? null, req.dex ?? null, req.int ?? null,
      info.socketLimit ?? null,
      JSON.stringify(info), JSON.stringify(info.influenceTags || {}), JSON.stringify(info.tags || {})
    );
    const baseId = db.prepare('SELECT id FROM item_bases WHERE game_id = ? AND name = ? AND sub_type IS ?').get('poe1', name, info.subType || null).id;
    for (const tag of Object.keys(info.tags || {})) insertBaseTag.run(baseId, tags.get(tag));
    for (const [influence, tag] of Object.entries(info.influenceTags || {})) {
      insertBaseInfluence.run(baseId, influence, tag);
    }
  }
}

const tradeByHash = new Map();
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
    if (/^(Variant|League|Source|Requires|Level|Str|Dex|Int|Sockets|Has Alt|Quality|Item Level|Limited to|Place into|Right click|Can be exchanged|This item|Note|Shaper Item|Elder Item|Crusader Item|Hunter Item|Redeemer Item|Warlord Item|Searing Exarch Item|Eater of Worlds Item):?/i.test(line)) continue;
    if (/^(The |A |An |When |Where |From )/.test(line)) continue;
    if (conditionPattern.test(line)) {
      condition = line;
      continue;
    }
    const range = /\((\d+(?:\.\d+)?)\s*[-\u2013]\s*(\d+(?:\.\d+)?)\)/.exec(line);
    const effect = line.replace(/^[A-Z][a-z]+:\s+/, '');
    const normalized = normalizeStat(effect);
    if (!normalized) continue;
    out.push({
      text: line,
      normalized,
      implicit: implicitRemaining > 0,
      condition,
      min: range ? Number(range[1]) : null,
      max: range ? Number(range[2]) : null,
      variable: Boolean(range),
      variantTag: variantTag ? variantTag[1] : null
    });
    if (implicitRemaining > 0) implicitRemaining -= 1;
  }
  return out;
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
      const baseName = String(lines[1] || '').trim();
      if (!name) continue;
      const base = baseByName.get(baseName);
      const baseId = base ? base.id : null;
      insertUnique.run('poe1', name, baseId);
      const unique = db.prepare('SELECT id FROM unique_items WHERE game_id = ? AND name = ? AND base_id IS ?').get('poe1', name, baseId);
      const variants = lines.filter((line) => /^Variant:/i.test(line)).map((line) => line.replace(/^Variant:\s*/i, ''));
      let variantId = null;
      for (const label of variants) {
        insertVariant.run(unique.id, label, definition);
        variantId = db.prepare('SELECT id FROM unique_variants WHERE unique_id = ? AND label = ?').get(unique.id, label).id;
      }
      for (const mod of uniqueMods(definition)) {
        insertUniqueMod.run(
          unique.id, variantId, mod.text, mod.normalized, mod.implicit ? 1 : 0,
          0, mod.condition || null, mod.min, mod.max, mod.variable ? 1 : 0
        );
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

insertMeta.run('count_items', String(baseRows.length));
const actualModCount = db.prepare('SELECT COUNT(*) AS count FROM modifiers').get().count;
insertMeta.run('count_mods', String(actualModCount));
insertMeta.run('count_domains', String(DOMAINS.length));
db.exec('COMMIT');
db.exec('ANALYZE');
db.close();
console.log(JSON.stringify({ db: DB_FILE, items: baseRows.length, mods: actualModCount, domains: DOMAINS.length }, null, 2));
