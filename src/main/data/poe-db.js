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
  const data = readJson(path.join(DATA_DIR, 'ClusterJewels.json'));
  return data && data.jewels ? data.jewels : {};
}

function loadUniques() {
  const uniques = new Map();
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

function uniqueDefinitions(name) {
  return load().uniques.get(String(name || '')) || [];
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
  classifyText,
  modPoolFor
};
