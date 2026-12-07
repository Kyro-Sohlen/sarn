'use strict';

/**
 * GGG's item index, used to resolve base types.
 *
 * Magic items print "<prefix> <base>" as their name, and may print a class-ish
 * line ("Rune Dagger") that is not a base type at all. Only GGG's own list can
 * tell them apart, so we cache it for a day and match the longest known base
 * suffix.
 */

const { request } = require('./http');
const fs = require('node:fs');
const path = require('node:path');

const ITEMS_URL = 'https://www.pathofexile.com/api/trade/data/items';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const FILE = 'trade-items-poe1.json';

let memory = null;

function readCache(cacheDir) {
  if (!cacheDir) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(cacheDir, FILE), 'utf8'));
    return raw && Array.isArray(raw.result) ? raw : null;
  } catch {
    return null;
  }
}

function writeCache(cacheDir, payload) {
  if (!cacheDir) return;
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, FILE), JSON.stringify(payload), 'utf8');
  } catch {
    /* cache is best effort */
  }
}

/** @returns {Promise<{bases: Set<string>, uniques: Set<string>, fetchedAt: number}>} */
async function loadItems({ cacheDir, force = false } = {}) {
  if (!force && memory && Date.now() - memory.fetchedAt < MAX_AGE_MS) return memory;

  const cached = force ? null : readCache(cacheDir);
  if (cached && Date.now() - cached.at < MAX_AGE_MS) {
    memory = build(cached.result, cached.at);
    return memory;
  }

  const { json } = await request(ITEMS_URL, { policy: 'data' });
  const result = json.result || [];
  writeCache(cacheDir, { at: Date.now(), result });
  memory = build(result, Date.now());
  return memory;
}

function build(groups, fetchedAt) {
  const bases = new Set();
  const uniques = new Set();
  for (const group of groups) {
    for (const entry of group.entries || []) {
      const type = entry.type || '';
      if (type) bases.add(type);
      if (entry.flags && entry.flags.unique && entry.name) uniques.add(entry.name);
    }
  }
  return { bases, uniques, fetchedAt };
}

/**
 * The base type hidden inside a magic item's name: the longest suffix of the
 * name that GGG lists as a base. "Flaring Ezomyte Dagger" → "Ezomyte Dagger".
 */
function baseFromName(name, bases) {
  if (!name) return null;
  const words = String(name).split(/\s+/);
  for (let start = 1; start < words.length; start += 1) {
    const candidate = words.slice(start).join(' ');
    if (bases.has(candidate)) return candidate;
  }
  return bases.has(name) ? name : null;
}

module.exports = { loadItems, baseFromName, ITEMS_URL };
