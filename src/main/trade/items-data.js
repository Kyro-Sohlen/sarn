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
const { resolveIcon, warmIcons } = require('./icon-store');
const { gameConfig, normalizeGame } = require('./game');
const fs = require('node:fs');
const path = require('node:path');

const ITEMS_URL = 'https://www.pathofexile.com/api/trade/data/items';
const STATIC_URL = 'https://www.pathofexile.com/api/trade/data/static';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const FILE = 'trade-items-poe1.json';
const STATIC_FILE = 'trade-static-poe1.json';

const memories = { poe1: null, poe2: null };
const currencyMemories = { poe1: null, poe2: null };

function cacheName(base, game) {
  return base.replace('poe1', gameConfig(game).cache);
}

function readCache(cacheDir, game = 'poe1') {
  if (!cacheDir) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(cacheDir, cacheName(FILE, game)), 'utf8'));
    return raw && Array.isArray(raw.result) ? raw : null;
  } catch {
    return null;
  }
}

function writeCache(cacheDir, payload, game = 'poe1') {
  if (!cacheDir) return;
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, cacheName(FILE, game)), JSON.stringify(payload), 'utf8');
  } catch {
    /* cache is best effort */
  }
}

/** @returns {Promise<{bases: Set<string>, uniques: Set<string>, fetchedAt: number}>} */
async function loadItems({ cacheDir, force = false, game = 'poe1', maxAge = MAX_AGE_MS } = {}) {
  game = normalizeGame(game);
  const effectiveMaxAge = game === 'poe2' ? Math.min(maxAge, 12 * 60 * 60 * 1000) : maxAge;
  const memory = memories[game];
  if (!force && memory && Date.now() - memory.fetchedAt < effectiveMaxAge) return memory;

  const cached = force ? null : readCache(cacheDir, game);
  if (cached && Date.now() - cached.at < effectiveMaxAge) {
    memories[game] = build(cached.result, cached.at);
    return memories[game];
  }

  const { json } = await request(`${gameConfig(game).data}/items`, { policy: 'data' });
  const result = json.result || [];
  writeCache(cacheDir, { at: Date.now(), result }, game);
  memories[game] = build(result, Date.now());
  return memories[game];
}

function build(groups, fetchedAt) {
  const bases = new Set();
  const uniques = new Set();
  const uniquesByBase = new Map();
  const baseDisplay = new Map();
  const gemBaseTypes = new Map();
  const gemVariants = new Map();
  const meta = new Map();
  for (const group of groups) {
    for (const entry of group.entries || []) {
      const type = entry.type || '';
      if (type) {
        bases.add(type);
        baseDisplay.set(type.toLowerCase(), type);
        if (!meta.has(type.toLowerCase())) {
          meta.set(type.toLowerCase(), { group: group.id, label: group.label || group.id });
        }
        if (group.id === 'gem') gemBaseTypes.set(type.toLowerCase(), type);
      }
      if (group.id === 'gem' && entry.text && type) {
        gemBaseTypes.set(String(entry.text).toLowerCase(), type);
        if (entry.disc) {
          gemVariants.set(String(entry.text).toLowerCase(), { base: type, discriminator: entry.disc });
        }
      }
      if (entry.flags && entry.flags.unique && entry.name) {
        uniques.add(entry.name);
        if (type) {
          const key = type.toLowerCase();
          if (!uniquesByBase.has(key)) uniquesByBase.set(key, []);
          if (!uniquesByBase.get(key).includes(entry.name)) uniquesByBase.get(key).push(entry.name);
        }
      }
    }
  }
  return { bases, uniques, uniquesByBase, baseDisplay, gemBaseTypes, gemVariants, meta, fetchedAt };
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
 * The exchange endpoints use internal item paths ("Metadata/Items/Currency/
 * CurrencyRerollRare"), while the trade site's static data only exposes a base64
 * image payload that contains it. Decode it instead of hard-coding a table that
 * would rot with every league.
 */
function metadataPath(image) {
  if (!image) return null;
  const segment = String(image).split('/')[3];
  if (!segment) return null;
  try {
    const decoded = Buffer.from(segment, 'base64').toString('utf8');
    const match = /"f":"([^"]+)"/.exec(decoded);
    return match ? match[1].replace('2DItems', 'Metadata/Items') : null;
  } catch {
    return null;
  }
}

/**
 * GGG's static trade data: id → icon URL and lowercase trade name → id. The ids are
 * what the bulk exchange endpoint expects ("opalescent-oil", "chaos", "divine"),
 * the icons are what the price list shows. Cached for a day like the item index.
 */
async function loadStaticData({ cacheDir, force = false, game = 'poe1' } = {}) {
  game = normalizeGame(game);
  const currencyMemory = currencyMemories[game];
  if (!force && currencyMemory && Date.now() - currencyMemory.fetchedAt < MAX_AGE_MS) {
    return currencyMemory;
  }

  if (!force && cacheDir) {
    try {
      const cached = JSON.parse(
        fs.readFileSync(path.join(cacheDir, cacheName(STATIC_FILE, game)), 'utf8')
      );
      if (cached && cached.icons && cached.images && cached.ids && cached.meta && cached.names && Date.now() - cached.at < MAX_AGE_MS) {
        currencyMemories[game] = {
          fetchedAt: cached.at,
          icons: cached.icons,
          images: cached.images || {},
          ids: cached.ids,
          names: cached.names || {},
          meta: cached.meta || {}
        };
        setImmediate(() => warmStaticIcons({ cacheDir, game }).catch(() => {}));
        return currencyMemories[game];
      }
    } catch {
      /* no cache */
    }
  }

  const { json } = await request(`${gameConfig(game).data}/static`, { policy: 'data' });
  const icons = {};
  const images = {};
  const ids = {};
  const names = {};
  const meta = {};
  for (const group of json.result || []) {
    for (const entry of group.entries || []) {
      if (!entry.id) continue;
      if (entry.image) {
        icons[entry.id] = `https://web.poecdn.com${entry.image}`;
        images[entry.id] = entry.image;
      }
      if (entry.text) {
        ids[entry.text.toLowerCase()] = entry.id;
        names[entry.id] = entry.text;
      }
      const metadata = metadataPath(entry.image);
      if (metadata) meta[entry.id] = metadata;
    }
  }

  currencyMemories[game] = { fetchedAt: Date.now(), icons, images, ids, names, meta };
  setImmediate(() => warmStaticIcons({ cacheDir, game }).catch(() => {}));
  if (cacheDir) {
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(
        path.join(cacheDir, cacheName(STATIC_FILE, game)),
        JSON.stringify({ at: Date.now(), icons, images, ids, names, meta }),
        'utf8'
      );
    } catch {
      /* cache is best effort */
    }
  }
  return currencyMemories[game];
}

async function loadCurrencyIcons(options = {}) {
  const data = await loadStaticData(options);
  const resolved = {};
  for (const [id, remote] of Object.entries(data.icons || {})) {
    resolved[id] = resolveIcon(id, (data.images || {})[id], options) || remote;
  }
  return resolved;
}

/** Download every known icon in the background; safe to call repeatedly. */
const WARM_ICONS = !process.argv.includes('--smoke');

function warmStaticIcons(options = {}) {
  if (!WARM_ICONS) return Promise.resolve(0);
  const data = currencyMemories[normalizeGame(options.game)];
  if (!data) return Promise.resolve(0);
  const entries = Object.entries(data.images || {}).map(([id, image]) => ({ id, image }));
  return warmIcons(entries, options).catch(() => 0);
}

/** Trade id for a printed currency name ("Opalescent Oil" → "opalescent-oil"). */
async function currencyIdFor(text, options = {}) {
  const data = await loadStaticData(options);
  return data.ids[String(text || '').toLowerCase()] || null;
}

/** Internal exchange path for a printed currency name. */
async function currencyMetaFor(text, options = {}) {
  const data = await loadStaticData(options);
  const id = data.ids[String(text || '').toLowerCase()];
  return id ? data.meta[id] || null : null;
}

module.exports = { loadItems, loadCurrencyIcons, loadStaticData, warmStaticIcons, currencyIdFor, currencyMetaFor, metadataPath, baseFromName, ITEMS_URL, STATIC_URL };
