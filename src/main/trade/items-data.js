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
const STATIC_URL = 'https://www.pathofexile.com/api/trade/data/static';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const FILE = 'trade-items-poe1.json';
const STATIC_FILE = 'trade-static-poe1.json';

let memory = null;
let currencyMemory = null;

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
 * The base type hidden inside a magic item's name. The base is not always a
 * suffix — "Somatic Wand of Success" has it first, "Flaring Ezomyte Dagger" has it
 * last — so take the longest contiguous run of words that GGG lists as a base.
 */
function baseFromName(name, bases) {
  if (!name) return null;
  if (bases.has(name)) return name;

  const words = String(name).split(/\s+/);
  let best = null;
  for (let start = 0; start < words.length; start += 1) {
    for (let end = start + 1; end <= words.length; end += 1) {
      const candidate = words.slice(start, end).join(' ');
      if (bases.has(candidate) && (!best || candidate.length > best.length)) best = candidate;
    }
  }
  return best;
}

/**
 * Currency id → icon URL, from GGG's own static data (the same images the trade
 * site shows). Cached for a day like the item index.
 */
async function loadCurrencyIcons({ cacheDir, force = false } = {}) {
  if (!force && currencyMemory && Date.now() - currencyMemory.fetchedAt < MAX_AGE_MS) {
    return currencyMemory.icons;
  }

  if (!force && cacheDir) {
    try {
      const cached = JSON.parse(fs.readFileSync(path.join(cacheDir, STATIC_FILE), 'utf8'));
      if (cached && cached.icons && Date.now() - cached.at < MAX_AGE_MS) {
        currencyMemory = { fetchedAt: cached.at, icons: cached.icons };
        return currencyMemory.icons;
      }
    } catch {
      /* no cache */
    }
  }

  const { json } = await request(STATIC_URL, { policy: 'data' });
  const icons = {};
  for (const group of json.result || []) {
    for (const entry of group.entries || []) {
      if (entry.id && entry.image) icons[entry.id] = `https://web.poecdn.com${entry.image}`;
    }
  }

  if (cacheDir) {
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(path.join(cacheDir, STATIC_FILE), JSON.stringify({ at: Date.now(), icons }), 'utf8');
    } catch {
      /* cache is best effort */
    }
  }

  currencyMemory = { fetchedAt: Date.now(), icons };
  return icons;
}

module.exports = { loadItems, loadCurrencyIcons, baseFromName, ITEMS_URL, STATIC_URL };
