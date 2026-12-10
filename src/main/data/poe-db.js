'use strict';

/**
 * Local Path of Exile item database.
 *
 * Source: repoe-fork/pob-data (Path of Building's current export), vendored in
 * data/poe1/pob. It contains every base item with its class/tags, cluster jewel
 * sizes and grant options, unique definitions and the mod pools with spawn tags.
 */

const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.join(__dirname, '..', '..', '..', 'data', 'poe1', 'pob');
const MATRIX_DIR = path.join(DATA_DIR, 'db');
const BASE_DIR = path.join(DATA_DIR, 'Bases');
const UNIQUE_DIR = path.join(DATA_DIR, 'Uniques');
function listModFiles() {
  try {
    return fs
      .readdirSync(DATA_DIR)
      .filter((name) => /^Mod.*\.json$/.test(name) && name !== 'ModCache.json');
  } catch {
    return [];
  }
}
let cache = null;

function normalizeModText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\d+(?:\.\d+)?/g, '#')
    .replace(/[-+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function listJson(dir) {
  try {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...listJson(file));
      else if (entry.name.endsWith('.json')) out.push(file);
    }
    return out;
  } catch {
    return [];
  }
}

function loadBases() {
  const matrix = readJson(path.join(MATRIX_DIR, 'items.json'));
  if (Array.isArray(matrix)) {
    return new Map(
      matrix.map((item) => [
        item.name.toLowerCase(),
        {
          name: item.name,
          type: item.class || null,
          subType: item.subType || null,
          tags: item.tags || {},
          req: item.requirements || [],
          implicit: item.implicit || null,
          implicitIds: item.implicitIds || [],
          implicitModTypes: item.implicitModTypes || []
        }
      ])
    );
  }
  const bases = new Map();
  let files = [];
  try {
    files = fs.readdirSync(BASE_DIR).filter((name) => name.endsWith('.json'));
  } catch {
    return bases;
  }
  for (const name of files) {
    const data = readJson(path.join(BASE_DIR, name));
    if (!data || typeof data !== 'object') continue;
    for (const [baseName, info] of Object.entries(data)) {
      if (!info || typeof info !== 'object') continue;
      bases.set(baseName.toLowerCase(), {
        name: baseName,
        type: info.type || null,
        subType: info.subType || null,
        tags: info.tags || {},
        req: info.req || [],
        implicitModTypes: info.implicitModTypes || []
      });
    }
  }
  return bases;
}

function loadClusters() {
  const matrix = readJson(path.join(MATRIX_DIR, 'clusters.json'));
  if (matrix && matrix.jewels) return matrix.jewels;
  const data = readJson(path.join(DATA_DIR, 'ClusterJewels.json'));
  return data && data.jewels ? data.jewels : {};
}

function loadUniques() {
  const uniques = new Map();
  const matrix = readJson(path.join(MATRIX_DIR, 'uniques.json'));
  if (Array.isArray(matrix)) {
    for (const entry of matrix) {
      if (!entry || !entry.name) continue;
      if (!uniques.has(entry.name)) uniques.set(entry.name, []);
      uniques.get(entry.name).push({
        name: entry.name,
        base: entry.base || '',
        file: entry.file || '',
        variants: entry.variants || [],
        definition: entry.definition || ''
      });
    }
    return uniques;
  }
  for (const file of listJson(UNIQUE_DIR)) {
    const list = readJson(file);
    if (!Array.isArray(list)) continue;
    for (const definition of list) {
      if (typeof definition !== 'string') continue;
      const lines = definition.split(/\r?\n/);
      const name = String(lines[0] || '').trim();
      if (!name) continue;
      if (!uniques.has(name)) uniques.set(name, []);
      uniques.get(name).push({
        name,
        base: String(lines[1] || '').trim(),
        file: path.basename(file),
        definition
      });
    }
  }
  return uniques;
}

function loadMods() {
  const matrix = readJson(path.join(MATRIX_DIR, 'mods.json'));
  if (Array.isArray(matrix)) return matrix;
  const mods = [];
  for (const file of listModFiles()) {
    const data = readJson(path.join(DATA_DIR, file));
    if (!data || typeof data !== 'object') continue;
    for (const [key, mod] of Object.entries(data)) {
      if (!mod || typeof mod !== 'object') continue;
      mods.push({ key, file, ...mod });
    }
  }
  return mods;
}

function load() {
  if (cache) return cache;
  cache = {
    bases: loadBases(),
    clusters: loadClusters(),
    uniques: loadUniques(),
    mods: null
  };
  return cache;
}

function getMods() {
  const data = load();
  if (!data.mods) data.mods = loadMods();
  return data.mods;
}

function baseInfo(name) {
  return load().bases.get(String(name || '').toLowerCase()) || null;
}

function clusterInfo(name) {
  return load().clusters[String(name || '')] || null;
}

function schemaInfo() {
  return readJson(path.join(MATRIX_DIR, 'schema.json')) || null;
}

function rarityRules() {
  return readJson(path.join(MATRIX_DIR, 'rarities.json')) || {
    normal: { prefixes: 0, suffixes: 0 },
    magic: { prefixes: 1, suffixes: 1 },
    rare: { prefixes: 3, suffixes: 3 }
  };
}

function poolSummary(baseName) {
  const data = load();
  if (!data.pools) data.pools = readJson(path.join(MATRIX_DIR, 'pools.json')) || {};
  return data.pools[String(baseName || '')] || null;
}

function modWeightForBase(mod, base) {
  if (!base || !Array.isArray(mod.weightKey) || !Array.isArray(mod.weightVal)) return 0;
  let weight = 0;
  for (let index = 0; index < mod.weightKey.length; index += 1) {
    if (base.tags && base.tags[mod.weightKey[index]]) {
      weight += Number(mod.weightVal[index]) || 0;
    }
  }
  return weight;
}

/**
 * Every mod this base can actually roll at the requested rarity/level, split by
 * affix slot, implicit and special generations (influence, eldritch, etc.).
 */
function eligibleMods(baseName, { rarity = 'rare', ilvl = 100, influences = [] } = {}) {
  const base = baseInfo(baseName);
  if (!base) return { prefix: [], suffix: [], implicit: [], special: [] };
  const wantedInfluences = new Set(influences.map((value) => String(value).toLowerCase()));
  const result = { prefix: [], suffix: [], implicit: [], special: [] };
  const allowAffixes = rarity === 'magic' || rarity === 'rare';

  for (const mod of getMods()) {
    if (Number.isFinite(mod.level) && mod.level > ilvl) continue;
    if (modWeightForBase(mod, base) <= 0) continue;
    if (mod.type === 'Prefix' || mod.type === 'Suffix') {
      if (!allowAffixes) continue;
      result[mod.type === 'Prefix' ? 'prefix' : 'suffix'].push(mod);
      continue;
    }
    if (mod.generation === 'implicit') {
      result.implicit.push(mod);
      continue;
    }
    if (mod.influence) {
      if (wantedInfluences.has(mod.influence)) result.special.push(mod);
      continue;
    }
    if (mod.generation === 'influenced') {
      if (wantedInfluences.size) result.special.push(mod);
      continue;
    }
    result.special.push(mod);
  }
  return result;
}

function uniqueDefinitions(name) {
  return load().uniques.get(String(name || '')) || [];
}

function normalizeStatLine(text) {
  return String(text || '')
    .replace(/\([^)]*\d[^)]*\)/g, ' ')
    .replace(/[-+]?\d+(?:\.\d+)?\s*-\s*[-+]?\d+(?:\.\d+)?/g, '#')
    .replace(/[-+]?\d+(?:\.\d+)?/g, '#')
    .replace(/^[^a-z#]+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function definitionStats(definition) {
  if (definition._stats) return definition._stats;
  const lines = String(definition.definition || '').split(/\r?\n/);
  const stats = new Set();
  for (let index = 2; index < lines.length; index += 1) {
    const line = lines[index]
      .replace(/^(?:\{[^}]*\})+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!line) continue;
    if (
      /^(Variant|League|Source|Requires|Level|Str|Dex|Int|Sockets|Has Alt|Quality|Item Level|Place into|Right click|Can be exchanged|This item|Note|Implicits|Shaper Item|Elder Item|Crusader Item|Hunter Item|Redeemer Item|Warlord Item|Searing Exarch Item|Eater of Worlds Item):?/i.test(line) ||
      /^(The |A |An |When |Where |From )/.test(line)
    ) {
      continue;
    }
    const normalized = normalizeStatLine(line);
    if (normalized && /[a-z]/.test(normalized)) stats.add(normalized);
  }
  definition._stats = stats;
  return stats;
}

/** Identify a unique from its actual stats when the name is missing/ambiguous. */
function identifyUnique(item) {
  if (!item || item.rarity !== 'unique' || item.unidentified) return null;
  const base = String(item.baseType || '').replace(/^(?:Vestigial|Foulborn)\s+/i, '').toLowerCase();
  const itemStats = new Set(
    (item.mods || [])
      .map((mod) => normalizeStatLine(mod.text))
      .filter((text) => text && /[a-z]/.test(text))
  );
  if (!itemStats.size) return null;

  let best = null;
  for (const definitions of load().uniques.values()) {
    for (const definition of definitions) {
      if (base && String(definition.base || '').toLowerCase() !== base) continue;
      const known = definitionStats(definition);
      if (!known || !known.size) continue;
      let hits = 0;
      for (const stat of itemStats) if (known.has(stat)) hits += 1;
      const score = hits / Math.max(1, itemStats.size);
      if (!best || score > best.score) best = { name: definition.name, base: definition.base, score, hits };
    }
  }
  return best && best.hits >= 2 && best.score >= 0.4 ? best : null;
}

function classifyText(text) {
  const data = load();
  if (!data.categories) {
    try {
      data.categories = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'mod-categories.json'), 'utf8'));
    } catch {
      data.categories = {};
    }
  }
  return data.categories[normalizeModText(text)] || [];
}

/** Mods whose spawn tags and level allow them on this base. */
function modPoolFor(baseName, { ilvl = 100 } = {}) {
  const base = baseInfo(baseName);
  if (!base) return [];
  const out = [];
  for (const mod of getMods()) {
    if (Number.isFinite(mod.level) && mod.level > ilvl) continue;
    if (modWeightForBase(mod, base) <= 0) continue;
    out.push(mod);
  }
  return out;
}

module.exports = {
  load,
  baseInfo,
  clusterInfo,
  uniqueDefinitions,
  identifyUnique,
  classifyText,
  schemaInfo,
  rarityRules,
  poolSummary,
  eligibleMods,
  modPoolFor
};
