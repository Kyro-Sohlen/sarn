'use strict';

/**
 * The price check pipeline:
 *   clipboard text → parsed item → resolved stat ids → grouped filters → search
 *   → fetch → listings
 *
 * Rare and magic items are searched by trade *category* with pseudo aggregate
 * stats where possible (total life, total resistances, total attack speed).
 * Uniques are searched by name with their own rolls. One search + one fetch per
 * check, all through the rate limiter.
 */

const { request, cooldownFor, HttpError } = require('./http');
const fs = require('node:fs');
const path = require('node:path');
const { parseItem, isMercenaryWarrant, shouldPriceAsCurrency } = require('./item-parser');
const { uniqueDust } = require('./dust');
const { isClusterJewel, buildClusterPlan } = require('./cluster');
const poeDb = require('../data/poe-db');
const { loadStats, resolveMod, normalizeText } = require('./stats');
const { buildQuery, tradeUrl } = require('./query');
const { TtlCache } = require('./cache');
const { categoryFor, isEquipment, normalizeClass } = require('./categories');
const { pseudoFor, withValue } = require('./pseudo');
const { loadItems, baseFromName, loadCurrencyIcons, loadStaticData, currencyIdFor, currencyMetaFor } = require('./items-data');
const { ninjaPrice } = require('./ninja');
const { getCachedUniqueLayout, getUniqueLayout, applyLayout } = require('./unique-layouts');
const { getEngine: getMatrixEngine, normalizeStat } = require('../data/matrix/engine');
const { gameConfig, normalizeGame } = require('./game');

const LEAGUES_URL = 'https://www.pathofexile.com/api/trade/data/leagues';
const FETCH_BATCH = 10;
const LISTING_DEFAULT = 20;
const LISTING_MAX = 30;

function clampListingLimit(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return LISTING_DEFAULT;
  return Math.max(FETCH_BATCH, Math.min(LISTING_MAX, Math.round(number / FETCH_BATCH) * FETCH_BATCH));
}

const SEARCH_POLICY = 'search';
const FETCH_POLICY = 'fetch';

let leaguesCache = { poe1: null, poe2: null };

const SEARCH_TTL_MS = 300_000;
const searchCache = new TtlCache({ ttlMs: SEARCH_TTL_MS });
const fetchCache = new TtlCache({ ttlMs: SEARCH_TTL_MS });

/** Last query sent, for diagnosing unexpected result counts. No clipboard data. */
let debugDir = null;
let lastBody = null;

/* ---------------- leagues ---------------- */

/** @returns {string|null} 'currency' | 'divination card' | 'fragment' | null */
function unsupportedKind(item) {
  if (/^(map fragments|misc map items)$/i.test(item.itemClass || '')) return 'fragment';
  if (item.rarity === 'currency') return 'currency';
  if (item.rarity === 'divination card') return 'divination card';
  return null;
}

/** Defence/weapon properties are trade filters, not stat ids. */
function propertyFilterRows(item, { enabledIds, mins = {}, maxs = {}, ocr = false, game = 'poe1' } = {}) {
  const rows = [];
  const add = (
    id,
    text,
    value,
    enabledByDefault,
    { factor = item.rarity === 'unique' ? 1 : 0.9, step = 1, format = (number) => String(number), minValue = null, footer = false, allowZero = false, minOnly = false } = {}
  ) => {
    if (!Number.isFinite(value) || value < 0) return;
    if (value === 0 && !allowZero) return;
    const enabled =
      enabledIds === undefined ? enabledByDefault : enabledIds.includes(id);
    const rawMin = Number.isFinite(mins[id])
      ? mins[id]
      : Number.isFinite(minValue)
        ? minValue
        : Math.round(value * factor * 100) / 100;
    const min = step === 1 ? Math.round(rawMin) : rawMin;
    rows.push({
      id,
      text,
      display: text,
      roll: value,
      enabled,
      min,
      max: Number.isFinite(maxs[id]) ? maxs[id] : null,
      bounds: null,
      tier: null,
      pseudo: false,
      implicit: false,
      fractured: false,
      mercenary: null,
      linkGroup: null,
      property: true,
      footer,
      minOnly,
      step
    });
  };

  const defences = item.defences || {};
  add('armour.ar', 'Armour', defences.armour, !ocr, {
    format: (v) => Number(v).toLocaleString('en-US')
  });
  add('armour.ev', 'Evasion Rating', defences.evasion, !ocr, {
    format: (v) => Number(v).toLocaleString('en-US')
  });
  add('armour.es', 'Energy Shield', defences.energyShield, !ocr, {
    format: (v) => Number(v).toLocaleString('en-US')
  });
  add('armour.ward', 'Ward', defences.ward, !ocr, {
    format: (v) => Number(v).toLocaleString('en-US')
  });
  add('armour.block', 'Block', defences.block, !ocr, {
    format: (v) => `${v}%`
  });

  // Links only matter where a five- or six-link is possible. A one-hand weapon,
  // gloves, helmet or boots cannot produce that market; the row is just noise.
  const baseInfo = game === 'poe1' ? poeDb.baseInfo(item.baseType) : null;
  const socketLimit = Number.isFinite(baseInfo?.socketLimit) ? baseInfo.socketLimit : null;
  const linkEligible = game === 'poe1' && (socketLimit !== null ? socketLimit >= 5 : item.links >= 5);
  if (item.links > 0 && linkEligible) {
    add('socket.links', 'Links', item.links, item.links >= 5, {
      factor: 1,
      minValue: item.links,
      step: 1,
      format: (v) => String(v)
    });
    const linkRow = rows[rows.length - 1];
    if (linkRow) linkRow.max = item.links;
  }
  // PoE2 sockets are edited inline beside the item level; no separate row.


  const weapon = item.weapon || {};
  const weaponDefault = !ocr;
  add('weapon.dps', 'Total DPS', weapon.dps, weaponDefault, { factor: 0.97, step: 1 });
  add('weapon.pdps', 'Phys. DPS', weapon.pdps, false, { factor: 0.97, step: 1 });
  add('weapon.edps', 'Ele. DPS', weapon.edps, false, { factor: 0.97, step: 1 });
  add('weapon.aps', 'Atk. Speed', weapon.aps, weaponDefault, {
    factor: 0.99,
    step: 0.01,
    format: (v) => String(v)
  });
  add('weapon.crit', 'Crit. Chance', weapon.crit, weaponDefault, {
    factor: 0.99,
    step: 0.01,
    format: (v) => `${v}%`
  });

  const affixes = item.affixes || {};
  if (affixes.maxPrefixes) {
    add(
      'pseudo.pseudo_number_of_empty_prefix_mods',
      'Open Prefixes',
      affixes.emptyPrefixes,
      false,
      {
        factor: 1,
        minValue: affixes.emptyPrefixes,
        format: (v) => String(v),
        footer: true,
        allowZero: true,
        minOnly: true
      }
    );
    add(
      'pseudo.pseudo_number_of_empty_suffix_mods',
      'Open Suffixes',
      affixes.emptySuffixes,
      false,
      {
        factor: 1,
        minValue: affixes.emptySuffixes,
        format: (v) => String(v),
        footer: true,
        allowZero: true,
        minOnly: true
      }
    );
  }
  return rows;
}
function blueprintGroups(item) {
  const blueprint = item.blueprint;
  if (!blueprint) return [];
  const defs = [
    ['heist_wings', 'Wings Revealed', blueprint.wings, true],
    ['heist_escape_routes', 'Escape Routes Revealed', blueprint.escapeRoutes, true],
    ['heist_reward_rooms', 'Reward Rooms Revealed', blueprint.rewardRooms, true]
  ];
  const groups = [];
  for (const [id, text, value, enabledByDefault] of defs) {
    if (!value || !Number.isFinite(value.revealed) || !Number.isFinite(value.max)) continue;
    groups.push({
      id,
      key: id,
      text,
      display: `${text} (${value.revealed}/${value.max})`,
      tier: null,
      pseudo: false,
      mercenary: null,
      linkGroup: null,
      mods: [],
      roll: value.revealed,
      min: value.revealed,
      max: null,
      bounds: { roll: value.revealed, min: 0, max: value.max },
      heist: true,
      enabledByDefault
    });
  }

  const jobs = [
    ['lockpicking', 'heist_lockpicking', 'Lockpicking'],
    ['brute_force', 'heist_brute_force', 'Brute Force'],
    ['perception', 'heist_perception', 'Perception'],
    ['demolition', 'heist_demolition', 'Demolition'],
    ['counter_thaumaturgy', 'heist_counter_thaumaturgy', 'Counter-Thaumaturgy'],
    ['trap_disarmament', 'heist_trap_disarmament', 'Trap Disarmament'],
    ['agility', 'heist_agility', 'Agility'],
    ['deception', 'heist_deception', 'Deception'],
    ['engineering', 'heist_engineering', 'Engineering']
  ];
  for (const [key, id, text] of jobs) {
    const level = Number(blueprint.jobs && blueprint.jobs[key]);
    if (!Number.isFinite(level) || level <= 0) continue;
    groups.push({
      id,
      key: id,
      text,
      display: `${text} (Level ${level})`,
      tier: null,
      pseudo: false,
      mercenary: null,
      linkGroup: null,
      mods: [],
      roll: level,
      min: level,
      max: null,
      bounds: { roll: level, min: 0, max: 5 },
      heist: true,
      enabledByDefault: false
    });
  }
  return groups;
}

/**
 * Maps are identified by category and tier, not by their printed affix name:
 * "Ceremonial Map of Giants (Tier 1)" is a tier-1 map, and its mods decide value.
 * Unique maps and fixed-base maps (Shaper Guardian) carry a usable name/type.
 */
function buildMapQuery(item) {
  const tier = Number.isFinite(item.mapTier) ? item.mapTier : null;
  const cleanBase = (item.baseType || '').replace(/\s*\(Tier \d+\)/i, '').trim();
  const fixedBase = /guardian|invitation|breachstone|scarab|valdo/i.test(cleanBase);
  const blighted = /blight/i.test(item.baseType || '');
  const ravaged = /ravaged/i.test(item.baseType || '');

  const mapFilters = {};
  if (tier) mapFilters.map_tier = { min: tier, max: tier };
  if (blighted) mapFilters.map_blighted = { option: 'true' };
  if (ravaged) mapFilters.map_uberblighted = { option: 'true' };

  const query = {
    status: { option: 'available' },
    stats: [{ type: 'and', filters: [] }],
    filters: { type_filters: { filters: { category: { option: 'map' } } } }
  };
  if (Object.keys(mapFilters).length) query.filters.map_filters = { filters: mapFilters };
  if (item.rarity === 'unique' && item.name) query.name = item.name;
  else if (fixedBase && cleanBase) query.type = cleanBase;

  return query;
}

/**
 * Gems are not affix items: the trade site identifies them by name (the `type`
 * field) and filters level, quality and corruption. A level-20 gem is not
 * comparable to a level-1 one, so the level is searched exactly (min = max) unless
 * the gem is already at its maximum.
 */
function buildGemQuery(
  item,
  {
    gemBaseType = item.baseType,
    discriminator = null,
    supportIds = [],
    level = Number.isFinite(item.gemLevel) ? item.gemLevel : null,
    levelMax = null,
    quality = Number.isFinite(item.quality) ? item.quality : null,
    corruptedOnly = false
  } = {}
) {
  const misc = { corrupted: { option: corruptedOnly || item.corrupted ? 'true' : 'false' } };
  // Match Awakened: a gem at level N is compared against level N or higher.
  // Low-level gems are not sealed to exactly their current level.
  if (Number.isFinite(level)) {
    misc.gem_level = Number.isFinite(levelMax) ? { min: level, max: levelMax } : { min: level };
  }
  if (Number.isFinite(item.gemExperience) && item.gemExperience > 0) {
    misc.gem_level_progress = { min: item.gemExperience };
  }
  if (Number.isFinite(quality) && quality > 0) misc.quality = { min: quality };
  if (item.gemImbued) misc.gem_imbued = { option: 'true' };
  if (item.gemVaal) misc.gem_vaal = { option: 'true' };
  if (item.twiceCorrupted) misc.twice_corrupted = { option: 'true' };

  const stats = [{ type: 'and', filters: [] }];
  for (const supportId of [].concat(supportIds || []).filter(Boolean)) {
    stats[0].filters.push({ id: supportId, disabled: false, hide: false });
  }

  return {
    status: { option: 'available' },
    // Alternate gems use the base skill plus GGG's discriminator ("alt_x").
    type: discriminator
      ? { discriminator, option: gemBaseType }
      : gemBaseType,
    stats,
    filters: { misc_filters: { filters: misc } }
  };
}

function gemFilterRows(item, { enabledIds, mins = {}, maxs = {} } = {}) {
  const rows = [];
  const add = (id, display, value, enabledByDefault = true, step = 1) => {
    if (!Number.isFinite(value) || value <= 0) return;
    const enabled =
      enabledIds === undefined ? enabledByDefault : enabledIds.includes(id);
    rows.push({
      id,
      display,
      property: true,
      enabled,
      min: Number.isFinite(mins[id]) ? mins[id] : value,
      max: Number.isFinite(maxs[id]) ? maxs[id] : null,
      bounds: null,
      tier: null,
      pseudo: false,
      implicit: false,
      fractured: false,
      step
    });
  };
  add('gem.level', 'Gem Level', item.gemLevel, true);
  add('gem.quality', 'Quality', item.quality, Number(item.quality) > 0);
  return rows;
}

function medianOf(sorted) {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function quantile(sorted, fraction) {
  if (sorted.length === 1) return sorted[0];
  const position = (sorted.length - 1) * fraction;
  const base = Math.floor(position);
  const rest = position - base;
  return sorted[base] + rest * ((sorted[base + 1] ?? sorted[base]) - sorted[base]);
}

function isBaitLow(sorted) {
  if (sorted.length < 4) return false;
  const median = medianOf(sorted);
  const first = sorted[0];
  const second = sorted[1];
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  const iqrLow = iqr > 0 && first < q1 - 1.5 * iqr;
  // Also catch tiny samples where the IQR fence is too wide: the cheapest must be
  // both far below the median and far below the next listing.
  const gapLow = first < median * 0.25 && first < second * 0.4;
  return iqrLow || gapLow;
}

function listingPriceSummary(listings) {
  const groups = new Map();
  for (const listing of listings) {
    const amount = Number(listing.price?.amount);
    const currency = listing.price?.currency;
    if (!Number.isFinite(amount) || amount <= 0 || !currency) continue;
    if (!groups.has(currency)) groups.set(currency, []);
    groups.get(currency).push({ amount, account: listing.account || '' });
  }
  const ranked = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  const [currency, entries] = ranked[0] || [];
  if (!currency || entries.length < 3) return null;

  const rawAmounts = entries.map((entry) => entry.amount);
  const rawLow = Math.min(...rawAmounts);
  const rawHigh = Math.max(...rawAmounts);

  // One seller's stack should count once, otherwise a single fixer listing five
  // cheap copies looks like five independent market samples.
  const bySeller = new Map();
  entries.forEach((entry, index) => {
    const key = entry.account.trim() || `anon:${index}`;
    if (!bySeller.has(key) || entry.amount < bySeller.get(key)) {
      bySeller.set(key, entry.amount);
    }
  });
  let amounts = [...bySeller.values()].sort((a, b) => a - b);
  let ignored = entries.length - amounts.length;
  if (amounts.length < 3) {
    amounts = [...rawAmounts].sort((a, b) => a - b);
    ignored = 0;
  }

  // The result set only enforces minimum rolls, so every more expensive listing
  // can simply be a better roll. The honest headline is the cheapest credible
  // comparable, not the median of the better ones. Only remove a genuinely
  // implausible low outlier; a normal cheap listing is market data.
  let suspicious = 0;
  while (amounts.length >= 4 && suspicious < 2 && isBaitLow(amounts)) {
    amounts = amounts.slice(1);
    ignored += 1;
    suspicious += 1;
  }

  const median = medianOf(amounts);
  const low = amounts[0];
  const unit = currency === 'divine' ? 'div' : currency;
  const format = (value) => (value >= 10 ? Math.round(value) : Math.round(value * 10) / 10);
  return {
    currency,
    amount: low,
    median,
    count: amounts.length,
    rawCount: entries.length,
    sellers: bySeller.size,
    low: rawLow,
    high: rawHigh,
    ignored,
    label: `from ${format(low)} ${unit}`
  };
}

function iconVariantKeys(icon) {
  const match = String(icon || '').match(/\/gen\/image\/([^/]+)\//);
  if (!match) return [];
  try {
    const data = JSON.parse(Buffer.from(match[1], 'base64').toString('utf8'));
    const params = data && data[2] ? data[2] : {};
    return Object.keys(params).filter((key) => !['f', 'w', 'h', 'scale'].includes(key));
  } catch {
    return [];
  }
}

function listingPresentation(listings, item) {
  if (!listings.length) return { icon: null, priceSummary: null };
  const base = String(item.baseType || '').trim().toLowerCase();
  const name = String(item.name || '').trim().toLowerCase();
  const rarity = String(item.rarity || '').trim().toLowerCase();

  // Unique and non-unique items can share a base type but use completely different
  // artwork (e.g. Ahuana's Bite vs a rare Sharktooth Arrow Quiver). Never let a
  // unique listing's icon stand in for a rare/magic base, or vice versa.
  const candidates = listings.filter((listing) => {
    const listingRarity = String(listing.rarity || '').trim().toLowerCase();
    if (!base || String(listing.baseType || '').trim().toLowerCase() !== base) return false;
    if (rarity === 'unique') {
      return listingRarity === 'unique' && String(listing.name || '').trim().toLowerCase() === name;
    }
    return listingRarity !== 'unique';
  });

  // The CDN art URL encodes influence/flags (elder, fractured, …). Prefer a plain
  // identified copy so a random elder/fractured listing does not define the item's
  // icon. A unique's own art is usually flagged too, so this scoring only picks
  // between copies of the same base.
  const expected = new Set();
  if (item.fractured) expected.add('fractured');
  for (const influence of item.influences || []) expected.add(String(influence).toLowerCase());

  const score = (listing) => {
    let value = listing.unidentified ? 100 : 0;
    const keys = iconVariantKeys(listing.icon);
    for (const key of keys) value += expected.has(key) ? 0 : 10;
    return value + keys.length;
  };
  const match = [...candidates].sort((a, b) => score(a) - score(b))[0] || null;

  return {
    icon: match?.icon || null,
    priceSummary: listingPriceSummary(listings)
  };
}

const baseIconCaches = new Map();

function baseIconStore(cacheDir) {
  const key = cacheDir ? path.resolve(cacheDir) : '';
  let store = baseIconCaches.get(key);
  if (store) return store;
  store = { file: key ? path.join(key, 'base-icons.json') : null, icons: {} };
  if (store.file) {
    try {
      const disk = JSON.parse(fs.readFileSync(store.file, 'utf8'));
      if (disk && disk.icons) store.icons = disk.icons;
    } catch {
      /* first run */
    }
  }
  baseIconCaches.set(key, store);
  return store;
}

function saveBaseIconStore(store) {
  if (!store.file) return;
  try {
    fs.mkdirSync(path.dirname(store.file), { recursive: true });
    fs.writeFileSync(store.file, JSON.stringify({ icons: store.icons }, null, 2));
  } catch {
    /* cache write is best effort */
  }
}

async function resolveUniqueIcon(item, { league, cacheDir, game = 'poe1' } = {}) {
  game = normalizeGame(game);
  const name = String(item.tradeName || item.name || '').trim();
  const base = String(item.tradeBase || item.baseType || '').trim();
  if (!name || !league || String(item.rarity || '').toLowerCase() !== 'unique') return null;

  const key = `${game}|${league}|unique|${name.toLowerCase()}|${base.toLowerCase()}`;
  const store = baseIconStore(cacheDir);
  if (store.icons[key]) return store.icons[key];

  try {
    const body = {
      query: {
        status: { option: 'available' },
        name,
        ...(base ? { type: base } : {}),
        stats: [{ type: 'and', filters: [] }]
      },
      sort: { price: 'asc' }
    };
    const { json: search } = await request(
      `${gameConfig(game).search}/${encodeURIComponent(league)}`,
      { method: 'POST', body, policy: SEARCH_POLICY }
    );
    const ids = (search.result || []).slice(0, 6);
    if (!ids.length) return null;
    const { json: fetched } = await request(
      `${gameConfig(game).fetch}/${ids.join(',')}?query=${encodeURIComponent(search.id)}`,
      { policy: FETCH_POLICY }
    );
    const candidates = (fetched.result || [])
      .map((entry) => entry.item || {})
      .filter((entry) => String(entry.name || '').toLowerCase() === name.toLowerCase());
    const plain = candidates.filter((entry) => iconVariantKeys(entry.icon).length === 0);
    const icon = (plain.find((entry) => !entry.unidentified) || plain[0] || candidates[0])?.icon || null;
    if (icon) {
      store.icons[key] = icon;
      saveBaseIconStore(store);
    }
    return icon;
  } catch {
    return null;
  }
}

async function resolveResultIcon(item, presentation, options = {}) {
  if (presentation?.icon) return presentation.icon;
  let baseIcon = await resolveBaseIcon(item, options);
  if (!baseIcon) {
    // The base-art lookup is a separate trade request and can lose a race with
    // the first result. Give it one calm retry before accepting a text-only card.
    await new Promise((resolve) => setTimeout(resolve, 300));
    baseIcon = await resolveBaseIcon(item, options);
  }
  if (baseIcon) return baseIcon;
  return resolveUniqueIcon(item, options);
}

/**
 * Non-unique item art is the base art. The current result page often contains
 * only other bases, so look up the exact base once and cache the icon forever.
 * Unique items are deliberately excluded: their art comes from the unique name.
 */
async function resolveBaseIcon(item, { league, cacheDir, game = 'poe1' } = {}) {
  game = normalizeGame(game);
  const rarity = String(item.rarity || '').toLowerCase();
  const base = String(item.baseType || '').trim();
  if (!base || !league || rarity === 'unique') return null;

  const key = `${game}|${league}|${base.toLowerCase()}`;
  const store = baseIconStore(cacheDir);
  if (store.icons[key]) return store.icons[key];

  try {
    const body = {
      query: {
        status: { option: 'available' },
        type: base,
        stats: [{ type: 'and', filters: [] }]
      },
      sort: { price: 'asc' }
    };
    const { json: search } = await request(
      `${gameConfig(game).search}/${encodeURIComponent(league)}`,
      { method: 'POST', body, policy: SEARCH_POLICY }
    );
    const ids = (search.result || []).slice(0, 10);
    if (!ids.length) return null;

    const { json: fetched } = await request(
      `${gameConfig(game).fetch}/${ids.join(',')}?query=${encodeURIComponent(search.id)}`,
      { policy: FETCH_POLICY }
    );
    const candidates = (fetched.result || [])
      .map((entry) => entry.item || {})
      .filter(
        (entry) =>
          String(entry.baseType || '').trim().toLowerCase() === base.toLowerCase() &&
          String(entry.rarity || '').toLowerCase() !== 'unique'
      );
    const plain = candidates.filter((entry) => iconVariantKeys(entry.icon).length === 0);
    const pick = plain.find((entry) => !entry.unidentified) || plain[0] || candidates[0];
    const icon = pick?.icon || null;
    if (icon) {
      store.icons[key] = icon;
      saveBaseIconStore(store);
    }
    return icon;
  } catch {
    return null;
  }
}

/**
 * Unique rolls have a fixed range but the clipboard does not include it. The
 * fetched listings carry each mod's exact magnitude range, so use those to turn
 * unique stat rows into real sliders.
 */
function augmentUniqueBounds(filters, entries, mins = {}, maxs = {}) {
  if (!entries?.length) return;
  const ranges = new Map();

  for (const entry of entries) {
    const item = entry.item || {};
    const perListing = new Map();
    for (const groupName of ['explicitMods', 'implicitMods', 'craftedMods', 'fracturedMods', 'enchantMods']) {
      for (const mod of item[groupName] || []) {
        const id = String(mod.hash || '').replace(/^stat\./, '');
        if (!id) continue;
        let min = 0;
        let max = 0;
        let count = 0;
        for (const part of mod.mods || []) {
          const magnitudes = part.magnitudes || [];
          for (const magnitude of magnitudes) {
            const lo = Number(magnitude.min);
            const hi = Number(magnitude.max);
            if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue;
            min += lo;
            max += hi;
            count += 1;
          }
        }
        if (!count) continue;
        const range = { min: min / count, max: max / count };
        const previous = perListing.get(id);
        if (previous) {
          previous.min += range.min;
          previous.max += range.max;
        } else {
          perListing.set(id, range);
        }
      }
    }
    for (const [id, range] of perListing) {
      const existing = ranges.get(id);
      if (!existing) ranges.set(id, { ...range });
      else {
        existing.min = Math.min(existing.min, range.min);
        existing.max = Math.max(existing.max, range.max);
      }
    }
  }

  for (const filter of filters) {
    const range = ranges.get(filter.id);
    if (!range || !(range.max > range.min)) continue;
    // The listing's stat version can differ from the item (legacy/modified
    // variants). Don't offer a slider whose band excludes the item's own roll.
    if (Number.isFinite(filter.min) && (filter.min < range.min - 0.01 || filter.min > range.max + 0.01)) {
      continue;
    }
    filter.bounds = {
      roll: Number.isFinite(filter.roll) ? filter.roll : range.min,
      min: range.min,
      max: range.max
    };
    if (!Number.isFinite(mins[filter.id])) {
      filter.min = uniqueDefaultMin(filter.roll, range);
    }
    if (!Number.isFinite(maxs[filter.id])) filter.max = range.max;
  }
}

const PROPERTY_FILTER_NAMES = {
  'armour.ar': /^Armour$/i,
  'armour.ev': /^Evasion Rating$/i,
  'armour.es': /^Energy Shield$/i,
  'armour.ward': /^Ward$/i,
  'armour.block': /^(Chance to Block|Block)$/i
};

function itemPropertyNumber(item, pattern) {
  const property = (item.properties || []).find((entry) => pattern.test(String(entry.name || '').trim()));
  const raw = property && property.values && property.values[0] ? property.values[0][0] : null;
  const match = /([\d,]+(?:\.\d+)?)/.exec(String(raw || ''));
  return match ? Number(match[1].replace(/,/g, '')) : null;
}

function itemQuality(item) {
  const property = (item.properties || []).find((entry) => /^Quality$/i.test(String(entry.name || '').trim()));
  const raw = property && property.values && property.values[0] ? property.values[0][0] : null;
  const match = /(\d+)\s*%/.exec(String(raw || ''));
  return match ? Number(match[1]) : 0;
}

const PROPERTY_MOD_PATTERNS = {
  'armour.ar': /to Armour$/i,
  'armour.ev': /to Evasion Rating$/i,
  'armour.es': /to maximum Energy Shield$/i,
  'armour.ward': /to Ward$/i,
  'armour.block': /Chance to Block$/i
};

function propertyRangesFromMods(item) {
  const ranges = new Map();
  for (const mod of item.mods || []) {
    if (!mod.bounds || !Number.isFinite(mod.bounds.min) || !Number.isFinite(mod.bounds.max)) continue;
    const text = String(mod.text || '');
    for (const [id, pattern] of Object.entries(PROPERTY_MOD_PATTERNS)) {
      if (!pattern.test(text) || !/\+/.test(text)) continue;
      const actual = Array.isArray(mod.values) && mod.values.length
        ? mod.values.reduce((sum, value) => sum + Number(value || 0), 0) / mod.values.length
        : (mod.bounds.min + mod.bounds.max) / 2;
      const entry = ranges.get(id) || { min: 0, max: 0, actual: 0 };
      entry.min += mod.bounds.min;
      entry.max += mod.bounds.max;
      entry.actual += actual;
      ranges.set(id, entry);
    }
  }
  return ranges;
}

function augmentUniquePropertyBounds(filters, entries, mins = {}, maxs = {}, wantedQuality = 0, item = null) {
  const modRanges = propertyRangesFromMods(item || {});
  const collected = new Map();
  for (const entry of entries) {
    const listing = entry.item || {};
    // Quality scales the displayed defence total. Comparing quality-20 listings
    // against a quality-0 item produced sliders like 38–72 for a 30–60 roll.
    if (itemQuality(listing) !== wantedQuality) continue;
    for (const [id, pattern] of Object.entries(PROPERTY_FILTER_NAMES)) {
      const value = itemPropertyNumber(listing, pattern);
      if (!Number.isFinite(value)) continue;
      if (!collected.has(id)) collected.set(id, []);
      collected.get(id).push(value);
    }
  }

  for (const filter of filters) {
    if (!filter.property) continue;

    const modRange = modRanges.get(filter.id);
    if (modRange && Number.isFinite(filter.roll)) {
      // Some tooltips show the base defence and print the unique's flat defence
      // as a separate mod (e.g. base ES 20 + "55 to maximum Energy Shield").
      // When subtracting the mod gives a negative base, the printed number is
      // the base, so the total is base + mod.
      let offset = filter.roll - modRange.actual;
      if (offset < 0) {
        const base = filter.roll;
        filter.roll = Math.round(base + modRange.actual);
        filter.display = `${filter.text} ${filter.roll}`;
        offset = base;
      }
      const min = Math.round(modRange.min + offset);
      const max = Math.round(modRange.max + offset);
      if (max > min) {
        filter.bounds = { roll: filter.roll, min, max };
        if (!Number.isFinite(mins[filter.id])) {
          filter.min =
            item && item.rarity === 'unique'
              ? Math.floor(filter.roll)
              : min;
        }
        if (!Number.isFinite(maxs[filter.id])) {
          filter.max = item && item.rarity === 'unique' ? null : max;
        }
        continue;
      }
    }

    const values = collected.get(filter.id);
    if (!values || values.length < 2) continue;
    const min = Math.min(...values);
    const max = Math.max(...values);
    if (!(max > min) || !Number.isFinite(filter.roll)) continue;
    if (filter.roll < min || filter.roll > max) continue;
    filter.bounds = { roll: filter.roll, min, max };
    if (!Number.isFinite(mins[filter.id])) {
      filter.min =
        item && item.rarity === 'unique'
          ? Math.floor(filter.roll)
          : min;
    }
    if (!Number.isFinite(maxs[filter.id])) {
      filter.max = item && item.rarity === 'unique' ? null : max;
    }
  }
}

async function getLeagues(game = 'poe1') {
  game = normalizeGame(game);
  const cached = leaguesCache[game];
  if (cached && Date.now() - cached.at < 60 * 60 * 1000) return cached.list;
  const { json } = await request(`${gameConfig(game).data}/leagues`, { policy: 'leagues' });

  const seen = new Set();
  const list = [];
  for (const league of json.result || []) {
    // PoE2 leagues report their own realm; PoE1 reports pc/xbox/sony.
    if (game === 'poe1' && league.realm && league.realm !== 'pc') continue;
    if (game === 'poe2' && league.realm && league.realm !== 'poe2') continue;
    if (!league.id || seen.has(league.id)) continue;
    seen.add(league.id);
    list.push({ id: league.id, text: league.text || league.id, realm: league.realm || (game === 'poe2' ? 'poe2' : 'pc') });
  }

  leaguesCache[game] = { at: Date.now(), list };
  return list;
}

function pickDefaultLeague(list) {
  const softcore = list.filter(
    (league) => !/hardcore|ruthless|ssf/i.test(league.id) && !/^standard$/i.test(league.id)
  );
  return (softcore[0] || list[0] || { id: 'Standard' }).id;
}

async function resolveLeague(preferred, game = 'poe1') {
  game = normalizeGame(game);
  try {
    const list = await getLeagues(game);
    if (preferred && list.some((league) => league.id === preferred)) return preferred;
    return pickDefaultLeague(list);
  } catch (error) {
    if (preferred) return preferred;
    throw error;
  }
}

/**
 * Build a trade search for one fetched listing's exact base and rolls. The trade
 * site has no stable per-listing URL, so this is the closest one-click view:
 * a query that should contain that listing (and only matching rolls).
 */
async function listingSearchUrl(listing, { league, cacheDir, game = 'poe1' } = {}) {
  game = normalizeGame(game);
  const stats = await loadStats({ cacheDir, game });
  const baseInfo = game === 'poe1' ? poeDb.baseInfo(listing.baseType || listing.typeLine) : null;
  const item = {
    itemClass: normalizeClass(listing.itemClass || baseInfo?.type || ''),
    rarity: listing.rarity || 'rare',
    baseType: listing.baseType || listing.typeLine,
    name: listing.name || '',
    tradeBase: listing.baseType || listing.typeLine,
    game
  };
  const filters = [];
  const seen = new Set();
  for (const mod of (listing.mods || []).slice(0, 24)) {
    if (!mod || !mod.text) continue;
    const type = mod.type === 'enchant' || mod.type === 'implicit' || mod.type === 'fractured' || mod.type === 'crafted'
      ? mod.type
      : 'explicit';
    const value = Number(mod.value);
    const resolved = resolveMod(
      {
        text: mod.text,
        type,
        values: Number.isFinite(value) ? [value] : []
      },
      stats.index,
      type,
      { preferLocal: isEquipment(item.itemClass, game), game }
    );
    if (!resolved) continue;
    let id = resolved.id;
    let filterValue = {};
    const pipe = String(id).indexOf('|');
    if (pipe > 0) {
      const option = Number(id.slice(pipe + 1));
      id = id.slice(0, pipe);
      if (Number.isFinite(option)) filterValue.option = option;
    } else if (Number.isFinite(value)) {
      filterValue = { min: value, max: value };
    }
    const key = `${id}|${JSON.stringify(filterValue)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    filters.push({ id, disabled: false, hide: false, ...(Object.keys(filterValue).length ? { value: filterValue } : {}) });
  }

  const query = {
    status: { option: 'available' },
    type: item.tradeBase,
    stats: [{ type: 'and', filters }]
  };
  if (item.rarity === 'unique' && item.name) query.name = item.name;
  if (!query.type) throw new Error('This listing has no base type to search.');
  const search = await runSearch(item, [], league, null, {
    body: { query, sort: { price: 'asc' } },
    game
  });
  return tradeUrl(league, search.id, game);
}

/* ---------------- listings ---------------- */

function averageValue(values) {
  if (!Array.isArray(values) || !values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function modsByText(mods) {
  const map = new Map();
  for (const mod of mods || []) {
    const text = typeof mod === 'string' ? mod : mod.text;
    const numbers = [...String(text).matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
    map.set(normalizeText(text), averageValue(numbers));
  }
  return map;
}

function cleanTradeModText(value) {
  return String(value || '')
    .replace(/\[[^\]|]+\|([^\]]+)\]/g, '$1')
    .replace(/\[([^\]]+)\]/g, '$1')
    .trim();
}

function compareMods(listingItem, userModsByText = new Map(), parsedItem, influenceLabels = null) {
  const groups = [
    ['enchant', listingItem.enchantMods],
    ['implicit', listingItem.implicitMods],
    ['fractured', listingItem.fracturedMods],
    ['crafted', listingItem.craftedMods],
    ['explicit', listingItem.explicitMods]
  ];

  const labels = new Map();
  for (const mod of parsedItem?.mods || []) {
    if (mod.label && mod.label !== 'explicit') labels.set(normalizeText(mod.text), mod.label);
  }

  const rows = [];
  for (const [type, lines] of groups) {
    if (!Array.isArray(lines)) continue;
    for (const line of lines) {
      // Modern fetch responses describe mods as objects ({description, hash, …}).
      const rawText =
        typeof line === 'string' ? line : String(line?.description ?? line?.text ?? '');
      const hash = typeof line === 'object' ? String(line?.hash || '') : '';
      const statId = hash.replace(/^stat\./, '');
      const influenceLabel =
        type === 'implicit' && influenceLabels && statId
          ? influenceLabels.get(statId) || influenceLabels.get(hash) || null
          : null;
      const rawFlags = typeof line === 'object' && line?.flags ? line.flags : {};
      const variantLabel = rawFlags.mutated
        ? 'foulborn'
        : rawFlags.vestigial
          ? 'vestigial'
          : null;
      const text = cleanTradeModText(rawText);
      if (!text) continue;
      const numbers = [...text.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
      const value = averageValue(numbers);
      const mine = userModsByText.get(normalizeText(text));
      const delta =
        typeof mine === 'number' && typeof value === 'number'
          ? Number((value - mine).toFixed(2))
          : null;
      rows.push({
        type,
        // GGG returns corruption enhancements in enchantMods. On a corrupted
        // listing they are corruption lines, not ordinary enchants.
        label:
          type === 'enchant' && (parsedItem?.corrupted || listingItem.corrupted)
            ? 'corrupted'
            : variantLabel ||
              influenceLabel ||
              labels.get(normalizeText(text)) ||
              type,
        text,
        value,
        mine: mine === undefined ? null : mine,
        delta
      });
    }
  }
  return rows;
}

function decodeListingItem(item, game = 'poe1') {
  const encoded = item?.extended?.text;
  if (typeof encoded !== 'string' || !encoded) return null;
  try {
    const text = Buffer.from(encoded, 'base64').toString('utf8');
    if (!/^Item Class:/i.test(text.trim())) return null;
    const parsed = parseItem(text, { game });
    return parsed.ok ? parsed.item : null;
  } catch {
    return null;
  }
}

/**
 * Fetched listings label each affix with tier "P1"/"P2"/… or "S1"/"S2"/… on
 * explicit/crafted/fractured mods. Distinct name+tier pairs are the affix slots,
 * which gives us open prefix/suffix counts without the advanced clipboard text.
 */
function affixesFromTradeItem(item) {
  const rarity = String(item.rarity || '').toLowerCase();
  if (rarity !== 'rare' && rarity !== 'magic') return null;
  const max = rarity === 'rare' ? 3 : 1;
  const seen = new Set();
  let unknown = false;
  for (const group of ['explicitMods', 'craftedMods', 'fracturedMods']) {
    for (const mod of item[group] || []) {
      let found = false;
      for (const part of mod.mods || []) {
        const tier = String(part.tier || '');
        if (!/^[PS]\d+/i.test(tier)) continue;
        found = true;
        const type = /^P/i.test(tier) ? 'prefix' : 'suffix';
        seen.add(`${type}:${tier}:${part.name || ''}`);
      }
      // Crafted/fractured/veiled mods without P/S metadata still occupy a slot;
      // don't pretend an open slot exists when we cannot place it.
      if (!found && (mod.mods || []).length) unknown = true;
    }
  }
  if (unknown) return null;
  const prefixes = [...seen].filter((key) => key.startsWith('prefix:')).length;
  const suffixes = [...seen].filter((key) => key.startsWith('suffix:')).length;
  if (!prefixes && !suffixes) return null;
  return {
    prefixes,
    suffixes,
    maxPrefixes: max,
    maxSuffixes: max,
    emptyPrefixes: Math.max(0, max - prefixes),
    emptySuffixes: Math.max(0, max - suffixes)
  };
}

function mapListing(entry, userModsByText, influenceLabels = null, game = 'poe1') {
  const listing = entry.listing || {};
  const item = entry.item || {};
  if (!listing.price) return null;
  const parsedItem = decodeListingItem(item, game);

  const qualityProperty = (item.properties || []).find((property) => /^Quality$/i.test(property.name || ''));
  const qualityMatch = qualityProperty
    ? String(qualityProperty.values?.[0]?.[0] || '').match(/([+-]?\d+)%/)
    : null;
  const levelProperty = (item.properties || []).find((property) =>
    /^(?:Gem\s+)?Level$/i.test(property.name || '')
  );
  const levelText = levelProperty ? String(levelProperty.values?.[0]?.[0] || '') : '';
  const levelMatch = /(\d+)/.exec(levelText);
  const frameId = String(item.frameTypeId || '').toLowerCase();
  const isGem = frameId === 'gem' || item.frameType === 4;

  return {
    id: entry.id,
    price: {
      amount: listing.price.amount,
      currency: listing.price.currency,
      type: listing.price.type || ''
    },
    account: listing.account?.name || '',
    indexed: listing.indexed || null,
    rarity: isGem ? 'gem' : item.rarity || 'rare',
    gem: isGem,
    name: item.name || '',
    typeLine: item.typeLine || '',
    baseType: item.baseType || '',
    icon: item.icon || null,
    unidentified: Boolean(item.unidentified),
    ilvl: item.ilvl ?? null,
    corrupted: Boolean(item.corrupted),
    quality: qualityMatch ? Number(qualityMatch[1]) : null,
    gemLevel: isGem && levelMatch ? Number(levelMatch[1]) : null,
    gemLevelMax: isGem && /\(max\)/i.test(levelText),
    sockets: Array.isArray(item.sockets) ? item.sockets.length : null,
    affixes: parsedItem?.affixes || affixesFromTradeItem(item),
    mods: compareMods(item, userModsByText, parsedItem, influenceLabels)
  };
}

/* ---------------- default filter selection ---------------- */

/**
 * Which stat rows to tick on a fresh check. The item's implicit stays off (it is a
 * property of the base), and the two most valuable affixes are enabled so the first
 * result is a comparable market rather than the whole category.
 */
/*
 * What a price check should tick first depends on the base, not on a generic list: a
 * wand is worth its local spell damage and gem levels, boots their movement speed and
 * life/res, jewels their crit multi and life. These families are matched against the
 * resolved stat text and scored by the roll quality.
 */
function archetypeFor(item) {
  const klass = String(item.itemClass || '').toLowerCase();
  const base = String(item.baseType || '').toLowerCase();

  if (/viscera/.test(klass)) return 'viscera';
  if (/^maps$/i.test(item.itemClass || '')) return 'map';
  if (/jewel/.test(klass)) return /cluster/.test(base) ? 'cluster' : 'jewel';
  if (/flask/.test(klass)) return 'flask';
  if (/quiver/.test(klass) || /quiver/.test(base)) return 'quiver';
  if (/ring|amulet|belt/.test(klass)) return 'jewellery';
  if (/shield/.test(klass) || /shield/.test(base)) return 'shield';
  if (
    /boots|gloves|helmet|armour|body|robe|garb|vest|coat|plate|scale|mail|leather|silk|hunter|assassin|sadist/.test(
      klass
    )
  ) {
    return 'armour';
  }
  if (/wand|sceptre|staff|dagger|claw|sword|axe|mace|bow/i.test(base + ' ' + klass)) {
    return /wand|sceptre|staff/i.test(base + ' ' + klass) ? 'casterWeapon' : 'weapon';
  }
  return 'generic';
}

const STAT_WEIGHTS = {
  // Map pricing is the mod set: every monster/player mod contributes to how the map
  // plays and what it is worth. Ticked by default, capped at four below.
  map: [
    { match: /Monsters|Players|Area has|Area is|Projectiles|Chain/i, weight: 0.8 }
  ],
  viscera: [
    { match: /Evasion Rating from Equipped|Armour and Evasion|Armour, Evasion and Energy Shield/i, weight: 1 },
    { match: /maximum Life|Resistance|Ward|Damage/i, weight: 0.8 }
  ],
  weapon: [
        { match: /Damage over Time Multiplier/i, weight: 0.9 },
    { match: /increased Damage over Time/i, weight: 0.7 },
    { match: /increased Physical Damage|Adds # to # Physical Damage/i, weight: 1 },
    { match: /increased Attack Speed/i, weight: 0.9 },
    { match: /increased Critical Strike Chance/i, weight: 0.85 },
    { match: /Adds # to # .*Damage/i, weight: 0.75 },
    { match: /increased Accuracy Rating/i, weight: 0.5 },
    { match: /Leech/i, weight: 0.4 }
  ],
  casterWeapon: [
        { match: /Damage over Time Multiplier/i, weight: 0.9 },
    { match: /increased Damage over Time/i, weight: 0.7 },
    { match: /to Level of Socketed/i, weight: 1 },
    { match: /Spell Damage/i, weight: 1 },
    { match: /increased Cast Speed/i, weight: 0.9 },
    { match: /increased Critical Strike Chance for Spells/i, weight: 0.85 },
    { match: /increased Physical Damage|Adds # to # Physical Damage/i, weight: 0.95 },
    { match: /increased Attack Speed/i, weight: 0.85 },
    { match: /increased Critical Strike Chance/i, weight: 0.8 },
    { match: /Adds # to # .*Damage/i, weight: 0.7 }
  ],
  armour: [
    { match: /Supported by Level|Socketed Gems are Supported/i, weight: 1 },
    { match: /maximum Life/i, weight: 1 },
    { match: /total Elemental Resistance/i, weight: 1 },
    { match: /to Level of all .*Gems/i, weight: 1 },
    { match: /Reservation Efficiency/i, weight: 0.9 },
    { match: /Mana Cost Efficiency/i, weight: 0.85 },
    { match: /Shrine/i, weight: 0.8 },
    { match: /Item Rarity/i, weight: 0.75 },
    { match: /Attribute Requirements|Strength Requirement/i, weight: 0.7 },
    { match: /to .*Resistance/i, weight: 0.75 },
    { match: /Spell Suppression/i, weight: 0.9 },
    { match: /increased Armour|increased Evasion|maximum Energy Shield|increased Energy Shield/i, weight: 0.85 },
    { match: /Movement Speed/i, weight: 0.85 },
    { match: /Adds # to # .*Damage/i, weight: 0.6 },
    { match: /Chaos Resistance/i, weight: 0.7 },
    { match: /to (Strength|Dexterity|Intelligence)/i, weight: 0.5 },
    { match: /Regeneration|Block/i, weight: 0.4 }
  ],
  shield: [
    { match: /maximum Life/i, weight: 1 },
    { match: /total Elemental Resistance/i, weight: 1 },
    { match: /maximum Energy Shield|increased Armour|increased Evasion/i, weight: 0.9 },
    { match: /increased Block|Chance to Block|Spell Suppression/i, weight: 0.85 },
    { match: /Chaos Resistance/i, weight: 0.7 },
    { match: /Regeneration/i, weight: 0.4 }
  ],
  quiver: [
        { match: /Damage over Time Multiplier/i, weight: 0.9 },
    { match: /increased Damage over Time/i, weight: 0.7 },
    { match: /maximum Life/i, weight: 1 },
    { match: /increased Attack Speed/i, weight: 0.95 },
    { match: /Adds # to # Physical Damage/i, weight: 0.9 },
    { match: /total Elemental Resistance/i, weight: 0.9 },
    { match: /increased Critical Strike Chance/i, weight: 0.85 },
    { match: /increased Damage with Bow Skills/i, weight: 0.7 },
    { match: /Accuracy Rating/i, weight: 0.5 }
  ],
  jewellery: [
    { match: /Damage over Time Multiplier/i, weight: 0.9 },
    { match: /Supported by Level|Socketed Gems are Supported/i, weight: 1 },
    { match: /to Level of all .*Gems/i, weight: 1 },
    { match: /Reservation Efficiency/i, weight: 0.95 },
    { match: /Attribute Requirements/i, weight: 0.9 },
    { match: /to all Elemental Resistances/i, weight: 0.9 },
    { match: /Mana Cost Efficiency/i, weight: 0.9 },
    { match: /Minion/i, weight: 0.8 },
    { match: /Physical Damage taken/i, weight: 0.75 },
    { match: /increased Area of Effect/i, weight: 0.7 },
    { match: /increased Damage over Time/i, weight: 0.7 },
    { match: /maximum Life/i, weight: 1 },
    { match: /total Elemental Resistance/i, weight: 1 },
    { match: /Critical Strike Multiplier|Critical Strike Chance/i, weight: 0.9 },
    { match: /increased Attack Speed|increased Cast Speed/i, weight: 0.8 },
    { match: /Adds # to # .*Damage/i, weight: 0.8 },
    { match: /to (Strength|Dexterity|Intelligence)/i, weight: 0.7 },
    { match: /Chaos Resistance/i, weight: 0.7 },
    { match: /increased .*Damage/i, weight: 0.65 },
    { match: /maximum Energy Shield|increased Energy Shield/i, weight: 0.7 },
    { match: /Life Regeneration|Regenerate .* Life/i, weight: 0.5 },
    { match: /maximum Mana/i, weight: 0.5 }
  ],
  jewel: [
        { match: /Damage over Time Multiplier/i, weight: 0.9 },
    { match: /increased Damage over Time/i, weight: 0.7 },
    { match: /increased maximum Life|to maximum Life/i, weight: 1 },
    { match: /Critical Strike Multiplier/i, weight: 1 },
    { match: /increased Attack Speed/i, weight: 0.85 },
    { match: /increased Cast Speed/i, weight: 0.85 },
    { match: /Adds # to # .*Damage/i, weight: 0.7 },
    { match: /Elemental Resistance/i, weight: 0.65 },
    { match: /increased .*Damage/i, weight: 0.6 }
  ],
  cluster: [
        { match: /Damage over Time Multiplier/i, weight: 0.9 },
    { match: /increased Damage over Time/i, weight: 0.7 },
    { match: /increased maximum Life/i, weight: 1 },
    { match: /Critical Strike Multiplier/i, weight: 0.95 },
    { match: /increased Attack Speed|increased Cast Speed/i, weight: 0.8 },
    { match: /to (Strength|Dexterity|Intelligence)/i, weight: 0.6 },
    { match: /Elemental Resistance/i, weight: 0.6 }
  ],
  flask: [
    { match: /Charge Recovery/i, weight: 1 },
    { match: /increased Effect/i, weight: 0.95 },
    { match: /increased Duration/i, weight: 0.8 },
    { match: /Charges per Use|Charges when/i, weight: 0.7 },
    { match: /Resistance/i, weight: 0.55 }
  ],
  generic: [
        { match: /Damage over Time Multiplier/i, weight: 0.9 },
    { match: /increased Damage over Time/i, weight: 0.7 },
    { match: /maximum Life|Elemental Resistance|Chaos Resistance|Attack Speed/i, weight: 1 },
    { match: /Adds # to # .*Damage|increased .*Damage|Spell Damage|Critical/i, weight: 0.8 },
    { match: /to (Strength|Dexterity|Intelligence)|maximum Mana|Energy Shield|Armour|Evasion/i, weight: 0.5 },
    { match: /Stun|Leech|Regeneration|Block/i, weight: 0.3 }
  ]
};

function statWeight(text, archetype) {
  const rules = STAT_WEIGHTS[archetype] || STAT_WEIGHTS.generic;
  for (const rule of rules) {
    if (rule.match.test(text || '')) return rule.weight;
  }
  return 0.35;
}

function defaultEnabledIds(grouped, item = {}, limit = 4) {
  const archetype = archetypeFor(item);
  const excluded = /\b(mana|attributes?|strength|dexterity|intelligence|stun)\b/i;
  const scored = grouped
    // Viscera are nothing but an implicit roll, so the implicit is the stat to price.
    .filter((group) => archetype === 'viscera' || item.rarity === 'unique' || !group.mods.every((mod) => mod.type === 'implicit'))
    // Map mods can be numberless (chilled ground, charge stealing) and still change
    // what the map is; keep them as presence filters.
    .filter((group) => archetype === 'map' || group.roll > 0 || group.bounds || group.presence)
    .filter((group) => !excluded.test(String(group.text || '')))
    .map((group) => {
      const quality =
        group.bounds && group.bounds.max > 0 ? Math.min(1, group.roll / group.bounds.max) : 0.6;
      return { id: group.id, archetype, score: statWeight(group.text, archetype) * (0.5 + 0.5 * quality) };
    })
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).filter((entry) => entry.score >= 0.45).map((entry) => entry.id);
}

/* ---------------- mercenaries ---------------- */

/**
 * A Mercenary Warrant prints its skills and support gems as plain lines. They are
 * not affixes, but the trade site indexes each one (mercenary.skill_* /
 * mercenary.support_*), so they become normal filter rows — tick the ones that
 * matter and the search narrows.
 */
function mercenaryMods(item, stats) {
  const mercenary = stats.mercenary;
  if (!mercenary || !mercenary.byName.size) return [];

  const seen = new Set();
  const mods = [];
  let linkGroup = 0;
  let currentGroup = null;

  for (const line of String(item.rawText || '').split(/\r?\n/)) {
    // A warrant prints one skill group per section: the skill, then its supports.
    if (/^\s*-{3,}\s*$/.test(line)) {
      currentGroup = null;
      continue;
    }

    const raw = line
      .trim()
      .replace(/^[\s•·\-–—*]+/u, '')
      .replace(/\s+x\d+$/i, '')
      .trim();
    if (!raw || raw.length > 80) continue;

    // The game prints "(Tier: 3)"; the trade site prints "(Tier 3)". Strip the
    // tier first — otherwise the colon makes the line look like metadata.
    const tierMatch = raw.match(/\(\s*tier\s*:?\s*(\d+)\s*\)/i);
    const tier = tierMatch ? Number(tierMatch[1]) : null;
    const base = raw.replace(/\(\s*tier\s*:?\s*\d+\s*\)/i, '').trim();
    if (!base || base.includes(':') || base.startsWith('{')) continue;

    const key = base.toLowerCase().replace(/\s+/g, ' ');
    let hit = tier ? mercenary.byName.get(`${key} (tier ${tier})`) : null;
    if (!hit) hit = mercenary.byName.get(key) || null;
    if (!hit) {
      const candidates = mercenary.byBase.get(key);
      if (candidates && candidates.length === 1) hit = candidates[0];
    }
    if (!hit || seen.has(hit.id)) continue;

    seen.add(hit.id);
    // Skills open a link group; the supports printed under it belong there (the
    // trade site's "Mercenary Skill Group").
    if (hit.kind === 'skill') {
      linkGroup += 1;
      currentGroup = linkGroup;
    }

    mods.push({
      text: hit.text,
      display: hit.text,
      type: 'explicit',
      values: [],
      bounds: null,
      unscalable: false,
      mercenary: hit.kind,
      mercenaryId: hit.id,
      linkGroup: currentGroup
    });
  }

  return mods;
}

/* ---------------- filters ---------------- */

/**
 * Collapse resolved mods into filter rows. Aggregatable stats become one pseudo
 * filter (sum of every matching roll); everything else stays explicit.
 */
function groupFilters(resolutions, stats, { pseudo: usePseudoGrouping = true, fixedTexts = null } = {}) {
  const groups = new Map();
  let explicitIndex = 0;

  // Every resolved modifier is searchable on GGG, including the fixed lines on
  // a unique. They stay visible as filters; selecting one simply does not
  // narrow a single-variant market.
  const fixed = () => false;

  // Pseudo totals only make sense when they actually aggregate more than one
  // roll. A single +32 maximum Energy Shield is an explicit affix, not a pseudo.
  const pseudoCounts = new Map();
  if (usePseudoGrouping) {
    for (const { mod, stat } of resolutions) {
      if (!stat) continue;
      const rule = pseudoFor(stat.text);
      if (!rule || !stats.byId.has(rule.id)) continue;
      pseudoCounts.set(rule.id, (pseudoCounts.get(rule.id) || 0) + 1);
    }
  }

  for (const { mod, stat, presence } of resolutions) {
    if (fixed(mod)) continue;
    if (!stat) continue;

    const pseudoRule = usePseudoGrouping ? pseudoFor(stat.text) : null;
    const pseudoId =
      pseudoRule && stats.byId.has(pseudoRule.id) && (pseudoCounts.get(pseudoRule.id) || 0) > 1
        ? pseudoRule.id
        : null;
    const usePseudo = Boolean(pseudoId);
    const factor = usePseudo ? pseudoRule.factor : 1;
    const id = usePseudo ? pseudoId : `${stat.id}#${explicitIndex++}`;

    let group = groups.get(id);
    if (!group) {
      group = {
        id: usePseudo ? pseudoId : stat.id,
        key: id,
        pseudo: usePseudo,
        text: usePseudo ? stats.byId.get(pseudoId).text : stat.text,
        display: usePseudo ? null : mod.display || mod.text,
        tier: usePseudo ? null : mod.tier || null,
        mercenary: mod.mercenary || null,
        linkGroup: mod.linkGroup === undefined ? null : mod.linkGroup,
        rolls: [],
        bands: [],
        parts: [],
        mods: []
      };
      groups.set(id, group);
    }

    // "Adds 4 to 73 Lightning Damage" is one stat whose trade value is the
    // average roll (this is how the site compares it), not the high number.
    const values = Array.isArray(mod.values) ? mod.values : [];
    const roll = values.length
      ? Math.floor(values.reduce((sum, value) => sum + value, 0) / values.length)
      : 0;
    // A multi-element resistance counts once per element in the total.
    group.rolls.push(roll * factor);
    if (mod.bounds) group.bands.push({ min: mod.bounds.min * factor, max: mod.bounds.max * factor });
    if (Array.isArray(mod.parts) && mod.parts.length) group.parts.push(...mod.parts);
    group.mods.push(mod);
    if (stat.id.startsWith('rune.')) group.rune = true;
    if (presence) group.presence = true;
    if (stat.confidence === 'ocr-fuzzy') group.fuzzy = true;
  }

  const list = [...groups.values()];
  for (const group of list) {
    group.fractured = group.mods.length > 0 && group.mods.every((mod) => mod.type === 'fractured');
    group.implicitOnly = group.mods.length > 0 && group.mods.every((mod) => mod.type === 'implicit');
    const labels = [...new Set(group.mods.map((mod) => mod.label).filter(Boolean))];
    const types = new Set(group.mods.map((mod) => mod.type));
    group.label = group.rune
      ? 'rune'
      : types.has('crafted')
        ? 'crafted'
        : labels.length === 1
          ? labels[0]
          : types.size === 1
            ? [...types][0]
            : null;
    // Trade stats use the "increased" form even for "reduced" modifiers. The
    // query needs a negative value range; the UI keeps the printed text.
    group.negated =
      group.mods.length > 0 &&
      group.mods.every((mod) => /\breduced\b/i.test(mod.text)) &&
      /\bincreased\b/i.test(group.text || '');
    group.roll = Math.round(group.rolls.reduce((sum, value) => sum + value, 0));
    group.bounds =
      group.bands.length && group.bands.length === group.mods.length
        ? {
            min: group.bands.reduce((sum, band) => sum + band.min, 0),
            max: group.bands.reduce((sum, band) => sum + band.max, 0)
          }
        : null;
    if (group.pseudo) group.display = withValue(group.text, group.roll);
  }
  return list;
}

/**
 * Minimum accepted value for a filter row.
 * Pseudo totals use a 15% margin (their market is broad); ranged explicit mods
 * start on the item's own roll inside the affix band.
 */
function uniqueDefaultMin(roll, bounds, { corrupted = false } = {}) {
  if (!Number.isFinite(roll)) return null;
  // PoE2 0.5 corruption multiplies the existing unique roll by 78–122%, so a
  // corrupted roll can sit outside the printed normal range. Never clamp it
  // back into that range.
  if (corrupted) return roll < 0 ? Math.ceil(roll) : Math.max(1, Math.floor(roll));
  // Negative resistance/attribute rolls are not "at least 1". The trade stat is
  // stored as a signed number, so keep the sign and start at the item's roll.
  if (roll < 0) {
    const negative = Math.ceil(roll);
    if (!bounds || !Number.isFinite(bounds.min) || !Number.isFinite(bounds.max)) return negative;
    return Math.min(bounds.max, Math.max(bounds.min, negative));
  }
  if (!bounds || !Number.isFinite(bounds.min) || !Number.isFinite(bounds.max) || bounds.max <= bounds.min) {
    return Math.max(1, Math.floor(roll));
  }
  // A unique roll is inside its fixed range; PoE 1 has no Vaal-style roll
  // outside that range. Start near the item value but never below the modifier
  // minimum or above its maximum.
  const candidate = Math.max(1, Math.floor(roll * 0.97));
  return Math.min(bounds.max, Math.max(bounds.min, candidate));
}

function groupMin(group, item, mins, margin, rangeMin) {
  const override = mins && mins[group.id];
  if (Number.isFinite(override)) {
    // A negative unique roll cannot be "at least 0". An empty number input
    // serializes as 0; treat that as "use the item's negative roll" instead of
    // silently turning -14% cold resistance into a 0 minimum.
    if (group.roll < 0 && override === 0) {
      return uniqueDefaultMin(group.roll, group.bounds, { corrupted: group.corrupted });
    }
    return Math.round(override);
  }

  // Numberless mods (e.g. "Increases and Reductions to your Evasion Rating …")
  // are presence filters: no threshold at all.
  if (!group.roll && !group.bounds) return null;

  // Unique rolls are fixed per item. Start at the item's own value, not the
  // tier's floor; the widen step can deliberately fall back to the band.
  if (item.rarity === 'unique') {
    if (rangeMin && group.bounds) return Math.floor(group.bounds.min);
    return uniqueDefaultMin(group.roll, group.bounds, { corrupted: group.corrupted });
  }

  // "This affix band and better": the lowest roll of the tier the item rolled.
  // Anything worse than the tier's floor is excluded, anything at or above it
  // (same tier or better tiers) is included.
  if (group.bounds) return group.bounds.min;
  if (rangeMin) return null;

  if (group.pseudo) return Math.max(1, Math.round(group.roll * 0.85));
  return Math.max(1, Math.floor(group.roll * margin));
}

/**
 * Search widening, user-driven: full rolls → affix band minimums → drop the
 * least significant mods → base/category market.
 */
function widenSteps(item, active) {
  const ranged = active.some((group) => group.bounds);
  const steps = [{ margin: 0.9, mods: active, rangeMin: false }];

  if (ranged) {
    steps.push({ margin: 0.9, mods: active, rangeMin: true });
    if (active.length > 2) steps.push({ margin: 0.9, mods: active.slice(0, -1), rangeMin: true });
    if (active.length > 3) steps.push({ margin: 0.9, mods: active.slice(0, -2), rangeMin: true });
    steps.push({ margin: 0.9, mods: [], rangeMin: true, baseOnly: true });
    return steps;
  }

  if (item.rarity !== 'unique' && active.length) {
    steps.push({ margin: 0.7, mods: active, rangeMin: false });
    if (active.length > 2) steps.push({ margin: 0.7, mods: active.slice(0, -1), rangeMin: false });
  }
  return steps;
}

/* ---------------- search ---------------- */

async function runSearch(item, specs, league, category, options = {}) {
  const game = normalizeGame(options.game || item.game);
  const body = options.body || buildQuery(item, specs, { category, ...options });
  lastBody = body;

  const key = TtlCache.key('search', game, league, body);
  const cached = searchCache.get(key);
  if (cached) return { ...cached, __cached: true };

  let json;
  try {
    ({ json } = await request(
      `${gameConfig(game).search}/${encodeURIComponent(league)}`,
      { method: 'POST', body, policy: SEARCH_POLICY }
    ));
  } catch (error) {
    if (error instanceof HttpError && /unknown item name/i.test(error.message)) {
      throw new HttpError('GGG does not know this item name.', { code: 'unsupported-name' });
    }
    if (error instanceof HttpError && /unknown item base type|unknown category/i.test(error.message)) {
      throw new HttpError('GGG has no trade category for this item type.', { code: 'unsupported-base' });
    }
    throw error;
  }

  if (!json || !json.id) throw new Error('Trade search returned no id.');
  return searchCache.set(key, json);
}

/* ---------------- currency price check ---------------- */

// poe.ninja publishes an average from real trades, which is what a price check
// wants; a single cheapest listing is often a 1-stock bait. The live bulk exchange
// stays as the fallback for anything ninja does not cover.

const OFFER_CACHE_MS = 2 * 60 * 1000;
const offerCache = new Map();

const round2 = (value) => Math.round(value * 100) / 100;

/**
 * Flag thin-market cards where the ninja line and the live exchange disagree.
 * Ninja is still the headline price; this is a warning, not a silent override.
 */
function marketPriceWarning({ ninjaChaos, offers = [], volume = 0 } = {}) {
  if (!Number.isFinite(ninjaChaos) || ninjaChaos <= 0) return null;
  const values = offers
    .map((offer) => offer.unitChaos)
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  if (values.length < 3) return null;
  const middle = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  if (!Number.isFinite(median) || median <= 0) return null;
  const ratio = Math.max(ninjaChaos, median) / Math.min(ninjaChaos, median);
  const threshold = volume < 1 ? 2.2 : 3;
  if (ratio < threshold) return null;
  return {
    ninja: round2(ninjaChaos),
    trade: round2(median),
    best: round2(values[0]),
    count: values.length,
    ratio: round2(ratio),
    lowVolume: volume < 1
  };
}

/**
 * Live buy-side offers: "chaos (or divine) that I pay" for "the item I want". Each
 * offer is a seller's asking price per unit; the cheapest is the buy price.
 */
async function liveBuyOffers({ league, wantId, payId, cacheDir, game = 'poe1' }) {
  const key = `${game}|${league}|${wantId}|${payId}`;
  const cached = offerCache.get(key);
  if (cached && Date.now() - cached.at < OFFER_CACHE_MS) return cached.result;

  const { json } = await request(
    `${gameConfig(game).exchange}/${encodeURIComponent(league)}`,
    {
      method: 'POST',
      body: {
        exchange: {
          status: { option: 'online' },
          have: [payId],
          want: [wantId],
          minimum: 1
        }
      },
      policy: 'exchange'
    }
  );

  const offers = [];
  for (const entry of Object.values(json.result || {})) {
    for (const offer of entry.listing?.offers || []) {
      if (offer.exchange?.currency !== payId) continue;
      if (offer.item?.currency !== wantId) continue;
      if (!offer.item.amount) continue;
      offers.push({
        pay: offer.exchange.amount,
        currency: offer.exchange.currency,
        get: offer.item.amount,
        stock: offer.item.stock || 0,
        unit: offer.exchange.amount / offer.item.amount,
        account: entry.listing?.account?.name || null,
        indexed: entry.listing?.indexed || null
      });
    }
  }
  offers.sort((a, b) => a.unit - b.unit);

  const result = { offers, total: typeof json.total === 'number' ? json.total : offers.length };
  offerCache.set(key, { at: Date.now(), result });
  return result;
}

async function priceCurrency(item, { league, cacheDir, onProgress = () => {}, game = 'poe1' } = {}) {
  const name = item.baseType || item.name;
  const [id, meta] = await Promise.all([
    currencyIdFor(name, { cacheDir, game }),
    currencyMetaFor(name, { cacheDir, game })
  ]);
  const isDivinationCard = /divination card/i.test(item.itemClass || '');

  const base = {
    ok: true,
    item,
    league,
    category: 'currency',
    isWarrant: false,
    reducedFrom: null,
    statusOption: 'available',
    offlineFallback: false,
    exactBase: true,
    filters: [],
    unmatched: [],
    total: 0,
    stack: Number.isFinite(item.stackSize)
      ? { size: item.stackSize, max: item.stackMax ?? null }
      : null,
    url:
      game === 'poe2'
        ? `${gameConfig(game).site}/exchange/poe2/${encodeURIComponent(league || '')}`
        : `${gameConfig(game).site}/exchange/${encodeURIComponent(league || '')}`,
    margin: 1,
    relaxed: false,
    widenLevel: 0,
    canWiden: false,
    statsCount: 0,
    listings: []
  };

  // Unit icons for the price line (chaos/divine coins).
  let chaosIcon = null;
  let divineIcon = null;
  try {
    const iconMap = await loadCurrencyIcons({ cacheDir, game });
    chaosIcon = iconMap.chaos || null;
    divineIcon = iconMap.divine || null;
  } catch {
    /* icons are decoration */
  }

  if (id === 'chaos') {
    return {
      ...base,
      currency: {
        id,
        name,
        base: 'chaos',
        lowest: 1,
        highest: 1,
        volume: 0,
        chaosIcon,
        divineIcon,
        source: 'base'
      }
    };
  }

  onProgress('search');

  // 1. poe.ninja average.
  try {
    const ninja = game === 'poe1' ? await ninjaPrice(name, { league, cacheDir, itemClass: item.itemClass }) : null;
    if (ninja) {
      // Names and icons come from GGG's static data (the same images the trade site
      // uses); ninja only exposes slugs.
      let icons = {};
      let names = {};
      try {
        const [staticData, resolvedIcons] = await Promise.all([
          loadStaticData({ cacheDir, game }),
          loadCurrencyIcons({ cacheDir, game }).catch(() => ({}))
        ]);
        icons = resolvedIcons || {};
        names = staticData.names || {};
      } catch {
        /* names/icons are decoration */
      }

      const prettify = (slugValue) =>
        String(slugValue || '')
          .split('-')
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(' ');

      const siblings = (ninja.siblings || [])
        .filter((entry) => entry.id !== id)
        .slice(0, 16)
        .map((entry) => ({
          id: entry.id,
          name: names[entry.id] || prettify(entry.id),
          chaos: round2(entry.chaos),
          volume: Math.round(entry.volume),
          change: entry.change,
          divine:
            Number.isFinite(entry.chaos) && Number.isFinite(ninja.divineRate)
              ? round2(entry.chaos * ninja.divineRate)
              : null,
          icon: icons[entry.id] || null
        }));

      // Divination cards are traded on the bulk exchange. Fetch the live offers
      // so the popup can show sellers/stock, not just the ninja average.
      let cardMarket = {};
      if (isDivinationCard) {
        try {
          const wantId = id || ninja.id || String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-');
          const offers = [];
          for (const payId of ['chaos', 'divine']) {
            try {
              const live = await liveBuyOffers({ league, wantId, payId, cacheDir });
              offers.push(...live.offers);
            } catch {
              /* try the next currency */
            }
          }
          // 1 divine is worth many chaos; sorting raw units puts a 1-divine offer
          // ahead of a 3-chaos one. Compare in chaos space.
          const divineRate = Number.isFinite(ninja.divineRate) && ninja.divineRate > 0 ? ninja.divineRate : null;
          for (const offer of offers) {
            offer.unitChaos =
              offer.currency === 'divine'
                ? divineRate
                  ? offer.unit / divineRate
                  : Number.POSITIVE_INFINITY
                : offer.unit;
          }
          offers.sort((a, b) => a.unitChaos - b.unitChaos);
          if (offers.length) {
            cardMarket = {
              total: offers.length,
              warning: marketPriceWarning({
                ninjaChaos: ninja.chaos,
                offers,
                volume: ninja.volume
              }),
              listings: offers.slice(0, LISTING_DEFAULT).map((offer, index) => ({
                id: `card-${index}-${offer.account || 'seller'}`,
                price: { amount: round2(offer.unit), currency: offer.currency, type: offer.currency },
                account: offer.account || '',
                indexed: offer.indexed || null,
                rarity: 'divination',
                card: true,
                stackSize: offer.stock,
                name: '',
                typeLine: name,
                baseType: name,
                ilvl: null,
                corrupted: false,
                quality: null,
                mods: []
              })),
              url: `https://www.pathofexile.com/trade/exchange/${encodeURIComponent(league || '')}`
            };
          }
        } catch {
          /* keep the bulk price */
        }
      }

      return {
        ...base,
        ...cardMarket,
        priceWarning: cardMarket.warning || null,
        currency: {
          id,
          name,
          base: ninja.primary,
          lowest: round2(ninja.chaos),
          highest: round2(ninja.chaos),
          volume: Math.round(ninja.volume),
          change: ninja.change,
          divine:
            Number.isFinite(ninja.chaos) && Number.isFinite(ninja.divineRate)
              ? round2(ninja.chaos * ninja.divineRate)
              : null,
          category: ninja.type,
          icon: icons[id] || null,
          chaosIcon,
          divineIcon,
          siblings,
          source: 'poe.ninja'
        }
      };
    }
  } catch {
    /* ninja is optional; fall through to live offers */
  }

  // Meta is only used for display/exchange metadata; the id is enough to query
  // the live exchange. New cards may not be in the static meta list yet.
  if (!id) {
    return { ...base, ok: false, reason: 'unsupported-kind', kind: 'currency' };
  }
  const exchangeWait = cooldownFor('exchange');
  if (exchangeWait > 5000) {
    const seconds = Math.ceil(exchangeWait / 1000);
    return {
      ...base,
      ok: false,
      reason: 'rate-limited',
      retryAfter: seconds,
      message: `Exchange rate limit — ${seconds}s to go.`
    };
  }

  for (const payId of ['chaos', 'divine']) {
    if (payId === id) continue;
    try {
      const live = await liveBuyOffers({ league, wantId: id, payId, cacheDir, game });
      if (!live.offers.length) continue;
      // The cheapest five are a fair range; a single joke listing should not
      // stretch it.
      const shown = live.offers.slice(0, 5);
      const liveListings = isDivinationCard
        ? shown.map((offer, index) => ({
            id: `card-live-${index}-${offer.account || 'seller'}`,
            price: { amount: round2(offer.unit), currency: offer.currency, type: offer.currency },
            account: offer.account || '',
            indexed: offer.indexed || null,
            rarity: 'divination',
            card: true,
            stackSize: offer.stock,
            name: '',
            typeLine: name,
            baseType: name,
            ilvl: null,
            corrupted: false,
            quality: null,
            mods: []
          }))
        : [];
      return {
        ...base,
        total: live.total,
        listings: liveListings,
        currency: {
          id,
          name,
          base: shown[0].currency,
          lowest: round2(shown[0].unit),
          highest: round2(shown[shown.length - 1].unit),
          volume: 0,
          stock: shown.reduce((sum, offer) => sum + offer.stock, 0),
          chaosIcon,
          divineIcon,
          offers: shown,
          source: 'live',
          league
        }
      };
    } catch (error) {
      if (error.code === 'rate-limited') {
        const seconds = error.retryAfter || Math.ceil(cooldownFor('exchange') / 1000);
        return {
          ...base,
          ok: false,
          reason: 'rate-limited',
          retryAfter: seconds,
          message: error.message
        };
      }
      /* try the next currency */
    }
  }

  return {
    ...base,
    ok: false,
    reason: 'no-market-data',
    message: 'No poe.ninja price or live offers for this item.'
  };
}

/* ---------------- non-affix price checks ---------------- */

/**
 * Shared search/fetch path for items that are identified by a custom query rather
 * than by stat filters (gems, maps). Both use the same limiter, cache and listing
 * mapping as normal checks.
 */
async function fetchListingResults(ids, queryId, game = 'poe1') {
  game = normalizeGame(game);
  const entries = [];
  let allCached = true;
  for (let offset = 0; offset < ids.length; offset += FETCH_BATCH) {
    const chunk = ids.slice(offset, offset + FETCH_BATCH);
    const key = TtlCache.key('fetch', game, queryId, chunk);
    let fetched = fetchCache.get(key);
    if (!fetched) {
      allCached = false;
      const { json } = await request(
        `${gameConfig(game).fetch}/${chunk.join(',')}?query=${encodeURIComponent(queryId)}`,
        { policy: FETCH_POLICY }
      );
      fetched = fetchCache.set(key, json);
    }
    entries.push(...(fetched.result || []));
  }
  return { entries, cached: allCached };
}

async function priceWithBody(item, { body, meta = {}, league, cacheDir, game = 'poe1', onProgress = () => {}, listingLimit = LISTING_DEFAULT } = {}) {
  game = normalizeGame(game);
  const base = {
    ok: true,
    game,
    item,
    league,
    category: 'item',
    isWarrant: false,
    reducedFrom: null,
    statusOption: 'available',
    offlineFallback: false,
    exactBase: true,
    fractured: false,
    fracturedOnly: false,
    corruptedOnly: Boolean(item.corrupted),
    stack: Number.isFinite(item.stackSize)
      ? { size: item.stackSize, max: item.stackMax ?? null }
      : null,
    filters: [],
    unmatched: [],
    total: 0,
    url: '',
    margin: 1,
    relaxed: false,
    widenLevel: 0,
    canWiden: false,
    statsCount: 0,
    ...meta
  };

  const waitBeforeStart = cooldownFor(SEARCH_POLICY);
  if (waitBeforeStart > 5000) {
    const seconds = Math.ceil(waitBeforeStart / 1000);
    return {
      ...base,
      ok: false,
      reason: 'rate-limited',
      retryAfter: seconds,
      message: `Rate limited by GGG — ${seconds}s to go.`,
      total: null
    };
  }

  onProgress('search');
  let search;
  try {
    search = await runSearch(item, [], league, null, { body, game });
  } catch (error) {
    if (error.code === 'rate-limited') {
      return {
        ...base,
        ok: false,
        reason: 'rate-limited',
        retryAfter: error.retryAfter || 0,
        message: error.message,
        total: null
      };
    }
    throw error;
  }

  const limit = clampListingLimit(listingLimit);
  const result = {
    ...base,
    total: typeof search.total === 'number' ? search.total : 0,
    url: tradeUrl(league, search.id, game),
    listingLimit: limit,
    canLoadMore: (search.result || []).length > limit && limit < LISTING_MAX,
    nextListingCount: Math.min(FETCH_BATCH, LISTING_MAX - limit)
  };

  const ids = (search.result || []).slice(0, limit);
  if (!ids.length) return { ...result, listings: [] };

  onProgress('fetch');
  let fetched;
  try {
    fetched = await fetchListingResults(ids, search.id, game);
  } catch (error) {
    if (error.code === 'rate-limited') {
      return {
        ...result,
        ok: false,
        reason: 'rate-limited',
        retryAfter: error.retryAfter || 0,
        message: error.message
      };
    }
    throw error;
  }

  const influenceLabels =
    game === 'poe1'
      ? (() => {
          try {
            return getMatrixEngine('poe1').influenceStatLabels();
          } catch {
            return null;
          }
        })()
      : null;
  const listings = fetched.entries
    .map((entry) => mapListing(entry, new Map(), influenceLabels, game))
    .filter(Boolean);
  try {
    const icons = await loadCurrencyIcons({ cacheDir, game });
    for (const listing of listings) {
      listing.price.icon = icons[listing.price.currency] || null;
    }
  } catch {
    /* text-only prices are fine */
  }

  const presentation = listingPresentation(listings, item);
  const icon = await resolveResultIcon(item, presentation, { league, cacheDir, game });
  return {
    ...result,
    cached: Boolean(search.__cached),
    icon,
    priceSummary: presentation.priceSummary,
    listings
  };
}

async function priceGem(
  item,
  {
    league,
    cacheDir,
    game = 'poe1',
    onProgress = () => {},
    listingLimit = LISTING_DEFAULT,
    enabledIds,
    mins = {},
    maxs = {},
    corruptedOnly = false
  } = {}
) {
  game = normalizeGame(game);
  if (game === 'poe2') {
    const itemClass = String(item.itemClass || '');
    const support = /support/i.test(itemClass);
    const metaCategory = /meta/i.test(itemClass);
    const category = support ? 'gem.supportgem' : metaCategory ? 'gem.metagem' : 'gem.activegem';
    const query = {
      status: { option: 'available' },
      type: item.baseType || item.name,
      stats: [{ type: 'and', filters: [] }],
      filters: { type_filters: { filters: { category: { option: category } } } }
    };
    if (!support && !metaCategory && Number.isFinite(item.gemLevel)) {
      query.filters.misc_filters = {
        filters: { gem_level: { min: item.gemLevel, max: item.gemLevel } }
      };
    }
    const result = await priceWithBody(item, {
      league,
      cacheDir,
      game,
      onProgress,
      listingLimit,
      body: { query, sort: { price: 'asc' } },
      meta: {
        category: 'gem',
        gem: {
          level: Number.isFinite(item.gemLevel) ? item.gemLevel : null,
          maxLevel: false,
          quality: Number.isFinite(item.quality) ? item.quality : null,
          corrupted: Boolean(item.corrupted),
          transfigured: false,
          imbued: false,
          supports: []
        }
      }
    });
    result.filters = [];
    result.corruptedOnly = Boolean(corruptedOnly);
    return result;
  }
  const gemRows = gemFilterRows(item, { enabledIds, mins, maxs });
  const levelRow = gemRows.find((row) => row.id === 'gem.level');
  const qualityRow = gemRows.find((row) => row.id === 'gem.quality');
  const level = levelRow && levelRow.enabled ? levelRow.min : null;
  const levelMax = levelRow && levelRow.enabled && Number.isFinite(levelRow.max) ? levelRow.max : null;
  const quality = qualityRow && qualityRow.enabled ? qualityRow.min : null;

  let gemBaseType = item.baseType;
  let discriminator = null;
  try {
    const catalog = await loadItems({ cacheDir });
    const variant = catalog.gemVariants?.get(String(item.baseType).toLowerCase());
    if (variant) {
      gemBaseType = variant.base;
      discriminator = variant.discriminator;
    } else {
      const mapped = catalog.gemBaseTypes?.get(String(item.baseType).toLowerCase());
      if (mapped) gemBaseType = mapped;
      else if (/\s+of\s+/i.test(String(item.baseType || ''))) {
        // Transfigured gems are not separate trade base types: GGG exposes the
        // parent skill. Search the parent; the printed transfigured name stays
        // on the item card.
        const parent = String(item.baseType).replace(/\s+of\s+.*$/i, '').trim();
        const parentMapped = catalog.gemBaseTypes?.get(parent.toLowerCase());
        if (parentMapped) gemBaseType = parentMapped;
      }
    }
  } catch {
    /* fall back to the printed name */
  }

  let supportIds = [];
  const supports = item.gemSupports?.length ? item.gemSupports : item.gemSupport ? [item.gemSupport] : [];
  if (supports.length) {
    try {
      const stats = await loadStats({ cacheDir });
      supportIds = supports
        .map((support) =>
          resolveMod(
            { text: `Supported by Level ${support.level} ${support.name}`, type: 'imbued' },
            stats.index,
            'imbued',
            {}
          )?.id
        )
        .filter(Boolean);
    } catch {
      supportIds = [];
    }
  }

  return priceWithBody(item, {
    league,
    cacheDir,
    onProgress,
    listingLimit,
    body: {
      query: buildGemQuery(item, {
        gemBaseType,
        discriminator,
        supportIds,
        level,
        levelMax,
        quality,
        corruptedOnly
      }),
      sort: { price: 'asc' }
    },
    meta: {
      category: 'gem',
      gem: {
        level: Number.isFinite(item.gemLevel) ? item.gemLevel : null,
        maxLevel: Boolean(item.gemLevelMax),
        quality: Number.isFinite(item.quality) ? item.quality : null,
        corrupted: Boolean(item.corrupted),
        transfigured: Boolean(item.gemTransfigured),
        imbued: Boolean(item.gemImbued),
        supports: supports,
        support: supports[0] || null
      }
    }
  }).then((result) => {
    result.filters = gemRows;
    result.corruptedOnly = Boolean(corruptedOnly);
    return result;
  });
}

async function priceWombgift(item, { league, cacheDir, onProgress = () => {}, listingLimit = LISTING_DEFAULT } = {}) {
  return priceWithBody(item, {
    league,
    cacheDir,
    onProgress,
    listingLimit,
    body: {
      query: {
        status: { option: 'available' },
        type: item.baseType,
        stats: [{ type: 'and', filters: [] }],
        filters: { type_filters: { filters: { category: { option: 'wombgift' } } } }
      },
      sort: { price: 'asc' }
    },
    meta: {
      category: 'wombgift',
      wombgift: {
        ilvl: item.itemLevel,
        hiveblood: item.hiveblood || null,
        growsInto: item.growsInto || null
      }
    }
  });
}

async function priceMap(item, { league, cacheDir, onProgress = () => {}, listingLimit = LISTING_DEFAULT } = {}) {
  return priceWithBody(item, {
    league,
    cacheDir,
    onProgress,
    listingLimit,
    body: { query: buildMapQuery(item), sort: { price: 'asc' } },
    meta: {
      category: 'map',
      map: {
        tier: Number.isFinite(item.mapTier) ? item.mapTier : null,
        blighted: /blight/i.test(item.baseType || ''),
        ravaged: /ravaged/i.test(item.baseType || ''),
        unique: item.rarity === 'unique'
      }
    }
  });
}

/* ---------------- price check ---------------- */

function normalSocketLimit(item) {
  const cls = String(item?.itemClass || '');
  if (/body|bow|crossbow|staff|quarterstaff|two.?hand/i.test(cls)) return 2;
  return 1;
}

function requiresCorruption(item, mins = {}) {
  if (!item) return false;
  const sockets = Number.isFinite(mins['socket.count'])
    ? mins['socket.count']
    : item.sockets?.length;
  // PoE2 caps normal sockets at 1–2; PoE1 routinely has 3–6, so this rule must
  // never leak into PoE1.
  if (item.game === 'poe2' && Number.isFinite(sockets) && sockets > normalSocketLimit(item)) return true;
  const level = Number.isFinite(mins['gem.level']) ? mins['gem.level'] : item.gemLevel;
  const quality = Number.isFinite(mins['gem.quality']) ? mins['gem.quality'] : item.quality;
  const maxLevel = Number.isFinite(item.gemMaxLevel) ? item.gemMaxLevel : 20;
  return (Number.isFinite(level) && level > maxLevel) || (Number.isFinite(quality) && quality > 20);
}

async function priceCheck({
  itemText,
  league,
  cacheDir,
  game = 'poe1',
  onProgress = () => {},
  enabledIds,
  widenLevel = 0,
  mins = {},
  exactBase,
  fracturedOnly = false,
  corruptedOnly = false,
  nonCorruptedOnly = false,
  socketEnabled = false,
  skillEnabled = false,
  fromOcr = false,
  previewOnly = false,
  maxs = {},
  listingLimit = LISTING_DEFAULT,
  onParsed = () => {}
}) {
  game = normalizeGame(game);
  const parsed = parseItem(itemText, { game });
  if (!parsed.ok) return { ok: false, reason: parsed.reason };

  const item = parsed.item;
  item.game = game;
  // Foulborn/Vestigial are printed as a name prefix on PoE1 uniques, while the
  // trade item keeps the original unique name and exposes the variant through a
  // flag. Preserve the printed name for the card, but query the real name.
  const nameVariant = /^(Foulborn|Vestigial)\s+(.+)$/i.exec(String(item.name || '').trim());
  if (nameVariant) {
    item.displayName = item.name;
    item.tradeName = nameVariant[2];
    item.variant = nameVariant[1].toLowerCase();
  }
  // Corruption is item state, not a search preference. It is only forced by
  // values that cannot exist on an uncorrupted item (gem level/quality above
  // 20, or a socket count above the base limit). A plain corrupted item is
  // searched against the whole market; its corruption-labelled stat can narrow
  // it, and the non-corrupted checkbox can narrow the other way.
  const corruptionRequiredByValues = requiresCorruption(item, mins);
  corruptedOnly = corruptionRequiredByValues;
  // Currency uses a different API. PoE2 gems are searchable by type and gem
  // level through the normal item search; they are routed below.

  // GGG does not have a trade base called "Vestigial Astral Plate"; the type is
  // Astral Plate and the variant is a modifier flag. Keep the display name but
  // query the real base.
  const variantBase = /^(?:Vestigial|Foulborn)\s+(.+)$/i.exec(String(item.baseType || '').trim());
  const lookupBase = variantBase ? variantBase[1] : item.baseType;
  const baseInfo = game === 'poe1' ? poeDb.baseInfo(lookupBase) : null;
  if (baseInfo) {
    item.tradeBase = baseInfo.name;
    item.baseClass = baseInfo.type || null;
  }

  // Experimental bases (Anarchic Spiritblade, Pneumatic Dagger, Alternating
  // Sceptre) carry their value in the base implicit. Searching the whole weapon
  // category would throw that away, so those rares search their exact base.
  const specialBase = Boolean(baseInfo?.tags?.experimental_base);
  const baseImplicitKey = (text) =>
    String(text || '')
      .toLowerCase()
      .replace(/\(?-?\d+(?:\.\d+)?\s*[-\u2013]\s*-?\d+(?:\.\d+)?\)?/g, '#')
      .replace(/-?\d+(?:\.\d+)?/g, '#')
      .replace(/[^a-z#]+/g, ' ')
      .trim();
  const baseImplicitText = baseInfo?.implicit ? baseImplicitKey(baseInfo.implicit) : null;
  if (specialBase && baseInfo?.implicit) {
    item.specialBase = true;
    item.baseImplicit = baseInfo.implicit;
  }

  // Local SQLite matrix: base, unique candidates and exact stat domains, before
  // any trade request. Recognition only attaches metadata; parsed mods stay.
  let matrixRecognition = null;
  if (game === 'poe1' || game === 'poe2') {
    try {
      matrixRecognition = getMatrixEngine(game).recognize(item);
      if (game === 'poe1' && matrixRecognition.selectedUnique && !item.variant) {
        item.identifiedByStats = matrixRecognition.selectedUnique.name;
        item.name = matrixRecognition.selectedUnique.name;
      }
      item.matrixBase = matrixRecognition.base
        ? { name: matrixRecognition.base.name, class: matrixRecognition.base.class }
        : null;
    } catch {
      matrixRecognition = null;
    }
  }
  if (
    game === 'poe1' &&
    item.rarity === 'unique' &&
    !item.unidentified &&
    !item.variant &&
    !/^Replica\s/i.test(item.name || '') &&
    !matrixRecognition?.selectedUnique
  ) {
    const identified = poeDb.identifyUnique(item);
    if (identified && identified.score >= 0.5) {
      item.identifiedByStats = identified.name;
      item.name = identified.name;
    }
  }
  // Authoritative unique layout: names/bases are fixed, but OCR cannot tell an
  // implicit from a gem-support line. The cached layout supplies the real stat ids
  // and domains; OCR only supplies rolls.
  if (item.rarity === 'unique' && item.name && !item.unidentified) {
    // Some uniques share a name/base but swap one mod by variant (Replica
    // Dragonfang's Flight gem, Watcher's Eye aura). A cached single layout must
    // not overwrite the actual variant; those items use their parsed mods.
    const variantSensitive =
      /^Replica\s/i.test(item.name) ||
      /^Watcher'?s Eye$/i.test(item.name) ||
      /foulborn|vestigial|relic/i.test(item.variant || '') ||
      /^(?:Vestigial|Foulborn)\s/i.test(item.baseType || '') ||
      item.mods.some((mod) => /Level of all .*Gems/i.test(mod.text));
    if (!variantSensitive) {
      let layout = getCachedUniqueLayout(item, { league, cacheDir, game });
      // PoE2 has no bundled unique layout data; GGG's own identified listings are
      // the authority. Fetch once, then use the cache. Unsupported lines remain
      // visible but are not turned into filters.
      if (!layout && game === 'poe2' && item.mods.length && !previewOnly) {
        layout = await getUniqueLayout(item, { league, cacheDir, game });
      }
      if (layout) {
        const originalMods = item.mods;
        applyLayout(item, layout, originalMods);
      }
    }
  }
  // OCR tooltips have no advanced headers, so the parser guesses that the first
  // mod is an implicit. Only promote it when the unique's own matrix rows prove
  // it is a unique explicit modifier. Corruption implicits are not unique rows
  // and must stay implicit.
  if (
    fromOcr &&
    item.rarity === 'unique' &&
    !/^(?:Vestigial|Foulborn)\s/i.test(item.baseType || '')
  ) {
    const first = item.mods.find((mod) => mod.type === 'implicit');
    if (first) {
      const normalized = normalizeStat(first.text);
      const uniqueRow = matrixRecognition?.unique?.rows?.find(
        (row) => row.normalized === normalized && !row.implicit
      );
      if (uniqueRow) {
        first.type = 'explicit';
        first.label = null;
      }
    }
  }
  if (game === 'poe1' && item.rarity === 'unique' && !item.variant) {
    if (/^Vestigial\s/i.test(item.baseType || '')) item.variant = 'vestigial';
    else if (/^Foulborn\s/i.test(item.baseType || '')) item.variant = 'foulborn';
  }
  for (const mod of item.mods || []) {
    const domains = game === 'poe1' ? poeDb.classifyText(mod.text) : [];
    if (domains.length) mod.domains = domains;
    const matrixStat = matrixRecognition
      ? matrixRecognition.stats.find(
          (stat) =>
            normalizeStat(stat.text) === normalizeStat(mod.text) &&
            String(stat.type || 'explicit') === String(mod.type || 'explicit')
        ) ||
        matrixRecognition.stats.find((stat) => normalizeStat(stat.text) === normalizeStat(mod.text))
      : null;
    if (matrixStat?.classification) {
      const classification = matrixStat.classification;
      mod.matrix = {
        domain: classification.domain,
        origin: classification.origin,
        confidence: classification.confidence,
        multiRoll: classification.multiRoll,
        tradeStatId: classification.tradeStat?.stat_id || null
      };
      mod.domains = [...new Set([...(mod.domains || []), classification.domain, classification.origin].filter(Boolean))];
      // Trade stat IDs are resolved later by stats.resolveMod, which knows
      // whether the item needs the local variant (weapon attack speed) or the
      // global one. Do not inject the matrix's canonical ID here.
      if (classification.domain === 'socketed_gem_or_rune') mod.label = 'support';
      else if (
        (!mod.label || mod.label === 'explicit') &&
        classification.domain !== 'unknown_unclassified' &&
        classification.domain !== 'unique_explicit' &&
        !classification.domain.startsWith('explicit')
      ) {
        mod.label = classification.domain;
      }
    }
    if (item.variant && domains.includes(item.variant)) {
      mod.label = item.variant;
    } else if (
      (!mod.label || mod.label === 'explicit') &&
      domains.length === 1 &&
      domains[0] !== 'explicit' &&
      domains[0] !== 'unique_explicit'
    ) {
      mod.label = domains[0];
    }
  }
  const dust = game === 'poe1' && item.rarity === 'unique' ? uniqueDust(item) : null;
  const dustUnknown = game === 'poe1' && item.rarity === 'unique' && !Number.isFinite(item.itemLevel);
  // Mercenary Warrants print "Item Class: Map Fragments", but they are searched as
  // items (skill/support filters), not bulk currency. Check this before the fragment
  // routing below, which would otherwise swallow every warrant.
  const isWarrant = game === 'poe1' && isMercenaryWarrant(item);
  if (item.rarity === 'gem') {
    return priceGem(item, {
      league,
      cacheDir,
      game,
      onProgress,
      listingLimit,
      enabledIds,
      mins,
      maxs,
      corruptedOnly
    });
  }
  if (game === 'poe1' && /^wombgifts$/i.test(item.itemClass || '')) {
    return priceWombgift(item, { league, cacheDir, onProgress, listingLimit });
  }
  // Maps go through the stat pipeline like any other item: their mods are the price.
  // (priceMap remains for anything that still needs a body without stats.)
  if (shouldPriceAsCurrency(item, game)) {
    return priceCurrency(item, { league, cacheDir, onProgress, game });
  }

  // Kinds the trade item search cannot answer. Maps need their own tier/category
  // handling and currency uses the bulk exchange. Refusing here spends no request
  // at all — the earlier version searched maps with "Map (Tier 4)" as a base type
  // and burned requests to learn it was wrong.
  const unsupported = isWarrant ? null : unsupportedKind(item);
  if (unsupported) {
    return { ok: false, reason: 'unsupported-kind', item, kind: unsupported };
  }

  const waitBeforeStart = cooldownFor(SEARCH_POLICY);
  const rateLimitedSeconds = waitBeforeStart > 5000 ? Math.ceil(waitBeforeStart / 1000) : 0;

  onProgress('stats');
  debugDir = cacheDir || null;
  const stats = await loadStats({ cacheDir, game });

  if (game === 'poe1' && isClusterJewel(item)) {
    const plan = buildClusterPlan(item, stats, {
      enabledIds,
      mins,
      maxs,
      baseMode: Boolean(exactBase)
    });
    return priceWithBody(item, {
      league,
      cacheDir,
      onProgress,
      listingLimit,
      body: { query: plan.query, sort: { price: 'asc' } },
      meta: {
        ...plan.meta,
        filters: plan.filters,
        unmatched: plan.unmatched,
        dust
      }
    });
  }

  // Magic items print "<prefix> <base>" as their name and sometimes a class-ish
  // line that is not a base at all. Resolve the real base from GGG's item list.
  if (item.rarity === 'magic' || item.rarity === 'rare') {
    try {
      const items = await loadItems({ cacheDir, game });
      if (!items.bases.has(item.baseType)) {
        const resolved = baseFromName(item.name, items.bases) || baseFromName(item.baseType, items.bases);
        if (resolved) item.baseType = resolved;
      }
    } catch {
      /* item index is optional; base type stays as parsed */
    }
  }

  // A Mercenary Warrant has no affixes at all: its skills and support gems are the
  // only meaningful lines, so skip the affix pipeline entirely for it.
  const fixedConditionalUnique =
    game === 'poe1' &&
    ((matrixRecognition?.selectedUnique && matrixRecognition.unique?.fixed === true) ||
      (item.rarity === 'unique' &&
        item.mods.length > 0 &&
        item.mods.some((mod) => mod.condition) &&
        item.mods.every((mod) => !mod.bounds && !(Array.isArray(mod.parts) && mod.parts.length > 1))));
  if (fixedConditionalUnique) item.fixedMods = true;

  // A unique mod that never varies is always present on every copy. Keep it
  // visible as a read-only line instead of pretending it is a selectable filter.
  const fixedUnique = new Set();
  if (item.rarity === 'unique' && Array.isArray(matrixRecognition?.unique?.rows)) {
    const states = new Map();
    for (const row of matrixRecognition.unique.rows) {
      const key = normalizeStat(row.text);
      if (!key) continue;
      const list = states.get(key) || [];
      list.push(Boolean(row.variable));
      states.set(key, list);
    }
    for (const [key, list] of states) {
      if (list.every((variable) => variable === false)) fixedUnique.add(key);
    }
  }

  // OCR-only fuzzy matching is restricted to templates that can actually spawn
  // on this base. Clipboard items never use the fuzzy fallback.
  let ocrFuzzyPool = null;
  if (
    fromOcr &&
    baseInfo &&
    (item.rarity === 'rare' || item.rarity === 'magic')
  ) {
    try {
      const pools = poeDb.eligibleMods(baseInfo.name, {
        rarity: item.rarity,
        ilvl: Number.isFinite(item.itemLevel) ? item.itemLevel : 100,
        influences: item.influences || []
      });
      const keys = new Set();
      for (const list of Object.values(pools)) {
        for (const mod of list) {
          for (const text of mod.texts || []) keys.add(normalizeText(text));
        }
      }
      if (keys.size) ocrFuzzyPool = keys;
    } catch {
      ocrFuzzyPool = null;
    }
  }

  const resolutions = isWarrant || fixedConditionalUnique
    ? []
    : item.mods
        .filter((mod) => {
          if (
            specialBase &&
            mod.type === 'implicit' &&
            baseImplicitText &&
            baseImplicitKey(mod.text) === baseImplicitText
          ) {
            return false;
          }
          return true;
        })
        .map((mod) => {
          // Normal stat searches use the explicit version of a fractured/crafted
          // affix. The fractured/crafted ids belong to base search only.
          const effective =
            exactBase === true
              ? mod
              : mod.type === 'fractured' || mod.type === 'crafted'
                ? { ...mod, type: 'explicit', label: mod.type, sourceType: mod.type }
                : mod;
          const localSpeedOnArmour =
            /gloves|boots|helmet|body|armour|quiver/i.test(item.itemClass || '') &&
            /Attack Speed|Cast Speed/i.test(effective.text);
          const preferLocal =
            isEquipment(item.itemClass, game) &&
            (effective.type === 'explicit' || effective.type === 'implicit') &&
            !localSpeedOnArmour;

          if (effective.condition) {
            return { mod: effective, stat: null };
          }
          if (game === 'poe2' && effective.type === 'corrupted') {
            // Legacy parsed corruption without a known enchant mapping.
            return { mod: effective, stat: null };
          }
          if (effective.type === 'unknown') {
            return { mod: effective, stat: null };
          }
          // On a PoE2 base with no implicit of its own, an implicit line is
          // normally a socketed rune/soul core. GGG indexes those in the rune
          // group, not the base-implicit group.
          if (
            game === 'poe2' &&
            effective.type === 'implicit' &&
            !effective.statId &&
            !effective.label &&
            !(baseImplicitText && baseImplicitKey(effective.text) === baseImplicitText)
          ) {
            const runeStat = resolveMod(effective, stats.index, 'rune', {
              preferLocal: false,
              game,
              ocr: fromOcr,
              fuzzyPool: ocrFuzzyPool
            });
            if (runeStat) {
              return { mod: { ...effective, type: 'rune', label: 'rune' }, stat: runeStat };
            }
          }
          if (effective.statId) {
            const stat = stats.byId.get(effective.statId);
            return {
              mod: effective,
              // A layout stat id comes from an actual GGG listing, so it is
              // valid even when the local stat table has not cached this
              // unique-only stat yet.
              stat: stat
                ? { id: stat.id, text: stat.text, type: effective.type, confidence: 'exact' }
                : {
                    id: effective.statId,
                    text: effective.text,
                    type: effective.type,
                    confidence: 'exact'
                  }
            };
          }
          return {
            mod: effective,
            presence: Boolean(effective.unscalable && !effective.values?.length && !effective.bounds),
            // Pure Talent and similar uniques print one combined trade stat
            // ("While your Passive Skill Tree connects…") with no individual
            // effect filters. Keep every effect line visible as read-only.
            stat: effective.condition
              ? null
              : resolveMod(effective, stats.index, effective.type, {
                  preferLocal,
                  game,
                  ocr: fromOcr,
                  fuzzyPool: ocrFuzzyPool
                })
          };
        })
        // Local defence rolls are already baked into the armour/evasion/ES property
        // values. Listing them again would double-count them and lets a low local
        // percentage distort a high absolute defence roll.
        .filter(({ stat }) => {
          if (!stat || !/\(Local\)/i.test(stat.text || '')) return true;
          // Unique local defence lines are still searchable and are sometimes
          // the only way to distinguish a high-roll copy. Keep them for uniques.
          if (item.rarity === 'unique') return true;
          return !/(Armour|Evasion|Energy Shield|Ward)/i.test(stat.text);
        });

  if (isWarrant) {
    for (const mod of mercenaryMods(item, stats)) {
      resolutions.push({
        mod,
        stat: { id: mod.mercenaryId, text: mod.text, type: 'mercenary', confidence: 'exact' }
      });
    }
  }

  const fixedTexts = new Set();
  const grouped = groupFilters(resolutions, stats, {
    pseudo: game === 'poe1' && item.rarity !== 'unique',
    fixedTexts
  });
  const heistGroups = blueprintGroups(item);
  grouped.push(...heistGroups);
  // Match the in-game reading order: implicit, prefixes, suffixes, crafted.
  // Unique modifiers have no affix side, so they stay in their original order.
  const groupRank = (group) => {
    const mods = group.mods || [];
    if (mods.some((mod) => /^crafted$/i.test(String(mod.label || '')) || mod.type === 'crafted' || mod.sourceType === 'crafted')) {
      return 3;
    }
    if (mods.some((mod) => mod.affixType === 'prefix' || mod.label === 'prefix')) return 1;
    if (mods.some((mod) => mod.affixType === 'suffix' || mod.label === 'suffix')) return 2;
    if (mods.length && mods.every((mod) => mod.type === 'implicit')) return 0;
    return 1.5;
  };
  grouped.sort((a, b) => groupRank(a) - groupRank(b));
  if (game === 'poe2' && item.rarity === 'unique' && item.corrupted) {
    for (const group of grouped) {
      group.corrupted = true;
      group.bounds = null;
    }
  }

  // undefined = first look at this item, so tick the valuable rows; an explicit
  // array (even empty) is the user's own choice. Only rares get defaults: a
  // unique is identified by its name and a magic base by its base type, and one
  // mod roll would collapse either market.
  const viscera = /^viscera$/i.test(item.itemClass || '');
  const isMap = /^maps$/i.test(item.itemClass || '');
  // A fresh clipboard read can arrive as an empty selection from an older
  // renderer state. For uniques that means "use the defaults", not "price with
  // no filters"; a real manual search has values or a non-empty selection.
  if (
    item.rarity === 'unique' &&
    Array.isArray(enabledIds) &&
    enabledIds.length === 0 &&
    Object.keys(mins).length === 0 &&
    Object.keys(maxs).length === 0
  ) {
    enabledIds = undefined;
  }
  // A normal item with explicit mods is a grown/crafted base (Simplex Amulet from a
  // Wombgift, for example); its explicit rolls are what the market prices.
  const grownBase = item.rarity === 'normal' && item.mods.some((mod) => mod.type === 'explicit');
  const rolledMap = isMap && item.mods.some((mod) => mod.type === 'explicit');
  const defaultIds =
    enabledIds === undefined
      ? item.rarity === 'unique'
        ? (() => {
            // Every resolved unique modifier is a real GGG stat, but only
            // variable or well-rolled ones are worth filtering by default.
            const auto = (group) => {
              if (/\bstun\b/i.test(String(group.text || ''))) return false;
              if (group.bounds) {
                const max = Number(group.bounds.max);
                const roll = Number(group.roll);
                if (Number.isFinite(max) && Number.isFinite(roll) && max !== 0) {
                  return roll >= Math.abs(max) * 0.7;
                }
                return true;
              }
              // Range-less stats include choice variables (a granted skill,
              // an aura, a mode). Fixed unique lines stay unchecked.
              return !fixedUnique.has(normalizeStat(group.text));
            };
            const ids = grouped.filter(auto).map((group) => group.id);
            for (const group of grouped) {
              if (group.mods.some((mod) => mod.label === 'corrupted') && !ids.includes(group.id)) {
                ids.unshift(group.id);
              }
            }
            return [...new Set(ids)];
          })()
        : item.rarity === 'rare' || viscera || grownBase || rolledMap
          ? (() => {
              const excluded = /\b(mana|attributes?|strength|dexterity|intelligence|stun)\b/i;
              const ids = defaultEnabledIds(grouped, item, isMap ? 2 : 4).filter((id) => {
                const group = grouped.find((entry) => entry.id === id);
                return !group || !excluded.test(String(group.text || ''));
              });
              // Every T3-or-better roll is part of what makes the item worth
              // pricing. Mana and attributes are deliberately left unchecked.
              const highTier = grouped
                .filter((group) => {
                  if (group.tier === null || group.tier === undefined) return false;
                  const tier = Number(group.tier);
                  return Number.isFinite(tier) && tier <= 3 && !excluded.test(String(group.text || ''));
                })
                .map((group) => group.id);
              // Fractured and corruption mods are part of the item identity.
              const identity = grouped
                .filter((group) =>
                  group.mods.some(
                    (mod) => mod.sourceType === 'fractured' || /^corrupted/i.test(String(mod.label || ''))
                  )
                )
                .map((group) => group.id);
              return [...new Set([...identity, ...ids, ...highTier])];
            })()
          : []
      : enabledIds;
  // Support gems follow their skill in the clipboard when it prints links, but the
  // order is not guaranteed; never drop a support from the query because its skill
  // is unticked — the user's ticks are the truth.
  const active = grouped.filter((group) => defaultIds.includes(group.id));
  // A corruption stat is only forced into the query while its filter row is
  // ticked. Unticking it asks for the normal market too.
  const corruptionGroups = grouped.filter(
    (group) =>
      /^corrupted/i.test(String(group.label || '')) ||
      group.mods.some((mod) => /^corrupted/i.test(String(mod.label || '')))
  );
  if (corruptionGroups.length) {
    corruptedOnly = corruptionGroups.some((group) => defaultIds.includes(group.id));
  } else {
    corruptedOnly = corruptionRequiredByValues;
  }
  const unmatched = resolutions.filter((entry) => !entry.stat);
  const unmatchedSeen = new Set(unmatched.map((entry) => normalizeText(entry.mod.text)));
  for (const text of fixedTexts) {
    const key = normalizeText(text);
    if (unmatchedSeen.has(key)) continue;
    unmatchedSeen.add(key);
    unmatched.push({ mod: { text } });
  }

  onProgress('search');
  const steps = widenSteps(item, active);
  const level = Math.max(0, Math.min(steps.length - 1, Number(widenLevel) || 0));
  const attempt = steps[level];
  const canWiden = level < steps.length - 1;

  // Magic items are identified by their base type on the trade site: the base is
  // the item. Rares are compared across their category.
  // Magic and normal items are identified by their base; a Simplex Amulet is not
  // comparable to a random rare amulet of the same category.
  const useExactBase = isMap
    ? false
    : exactBase === undefined
      ? item.rarity === 'magic' ||
        item.rarity === 'normal' ||
        specialBase ||
        /jewel/i.test(item.itemClass || '') ||
        // A granted skill is part of the base identity, but only constrain to
        // the exact base when the user explicitly enables that search.
        (game === 'poe2' && skillEnabled && Array.isArray(item.grantedSkills) && item.grantedSkills.length > 0)
      : Boolean(exactBase);
  const category = item.rarity === 'unique' ? null : categoryFor(item.itemClass, item.visceraSlot, game);
  const searchOptions = { exactBase: useExactBase, fracturedOnly, corruptedOnly, nonCorruptedOnly, game };
  const propertyRows = propertyFilterRows(item, { enabledIds, mins, maxs, ocr: fromOcr, game });
  const specs = [
    ...(Number.isFinite(mins['misc.ilvl'])
      ? [{ id: 'misc.ilvl', min: Math.round(mins['misc.ilvl']), max: Number.isFinite(maxs['misc.ilvl']) ? Math.round(maxs['misc.ilvl']) : null }]
      : []),
    ...(game === 'poe2' && socketEnabled && item.sockets?.length
      ? [{
          id: 'socket.count',
          min: Number.isFinite(mins['socket.count']) ? Math.round(mins['socket.count']) : item.sockets.length,
          max: null
        }]
      : []),
    ...heistGroups
      .filter((group) =>
        enabledIds === undefined
          ? group.enabledByDefault !== false
          : enabledIds.includes(group.id)
      )
      .map((group) => ({
        id: group.id,
        min: Number.isFinite(mins[group.id]) ? Math.round(mins[group.id]) : group.roll,
        max: null
      })),
    ...propertyRows
      .filter((row) => row.enabled)
      .map((row) => ({ id: row.id, min: row.min, max: row.max })),
    ...attempt.mods.map((group) => {
      const min = groupMin(group, item, mins, attempt.margin, attempt.rangeMin);
      const max = Number.isFinite(maxs[group.id]) ? Math.round(maxs[group.id]) : null;
      // Timeless jewels are identified by their seed; a range would mix outcomes.
      if (/^explicit\.pseudo_timeless_jewel_/.test(group.id)) {
        return { id: group.id, min: group.roll, max: group.roll };
      }
      return { id: group.id, min, max, negated: Boolean(group.negated) };
    })
  ];

  // Built before the search so a rate-limited check still shows the item and its
  // stats instead of a bare error card.
  const filters = [
    ...propertyRows,
    ...grouped.map((group) => {
      const roll = group.roll;
      // OCR text has no affix ranges, so the UI would show a bare number box. Give
      // OCR-derived filters a visual band around the printed roll; the typed minimum
      // still controls the search.
      const bounds = group.bounds
        ? { roll, min: group.bounds.min, max: group.bounds.max }
        : fromOcr && Number.isFinite(roll) && roll !== 0
          ? {
              roll,
              min: Math.min(0, roll * 2),
              max: Math.max(1, roll * 2)
            }
          : null;
      return {
        id: group.id,
        text: group.text,
        display: group.display,
        roll,
        parts: group.parts,
        tier: group.tier,
        label: group.label || null,
        negated: Boolean(group.negated),
        fuzzy: Boolean(group.fuzzy),
        presence: Boolean(group.presence),
        pseudo: group.pseudo,
        pseudoCount: group.pseudo ? group.mods.length : 0,
        implicit: group.heist ? false : group.mods.every((mod) => mod.type === 'implicit'),
        fractured: group.heist
          ? false
          : group.mods.some((mod) => mod.type === 'fractured' || mod.sourceType === 'fractured'),
        mercenary: group.mercenary || null,
        linkGroup: group.linkGroup === null || group.linkGroup === undefined ? null : group.linkGroup,
        enabled: group.heist
          ? enabledIds === undefined
            ? group.enabledByDefault !== false
            : enabledIds.includes(group.id)
          : defaultIds.includes(group.id),
        min: group.heist
          ? Number.isFinite(mins[group.id])
            ? Math.round(mins[group.id])
            : group.roll
          : groupMin(group, item, mins, attempt.margin, attempt.rangeMin),
        max: Number.isFinite(maxs[group.id]) ? Math.round(maxs[group.id]) : null,
        bounds
      };
    })
  ];

  const preview = {
    ok: false,
    reason: 'rate-limited',
    retryAfter: rateLimitedSeconds,
    message: `Rate limited by GGG — ${rateLimitedSeconds}s to go.`,
    item,
    league,
    isWarrant,
    dust,
    dustUnknown,
    filters
  };

  if (previewOnly) {
    return {
      ok: true,
      previewOnly: true,
      item,
      league,
      category,
      isWarrant,
      dust,
      dustUnknown,
      listingLimit,
      canLoadMore: false,
      nextListingCount: 0,
      reducedFrom: null,
      statusOption: 'available',
      offlineFallback: false,
      exactBase: useExactBase,
      fractured: Boolean(item.fractured),
      fracturedOnly: false,
      corruptedOnly: false,
      filters,
      unmatched: unmatched.map((entry) => entry.mod.text),
      fromOcr,
      listings: [],
      total: null,
      url: '',
      margin: attempt.margin,
      relaxed: false,
      mapRelaxed: false,
      mapRollsRelaxed: false,
      widenLevel: level,
      canWiden: false,
      statsCount: stats.count
    };
  }

  // Recognition is local and instant: publish the parsed item/filters before
  // waiting on the trade request, so the popup can render the item immediately.
  try {
    onParsed({
      ok: true,
      item,
      league,
      isWarrant,
      dust,
      dustUnknown,
      filters,
      listings: [],
      total: null,
      listingLimit,
      canLoadMore: false,
      fromOcr
    });
  } catch {
    /* a UI preview failure must not break the search */
  }

  if (rateLimitedSeconds) return preview;
  // Same shape for a 429 that arrives despite the local limiter: keep the parsed
  // item and its filters so the popup can still show them.
  const rateLimitPreview = (error) => ({
    ...preview,
    retryAfter: error.retryAfter || preview.retryAfter,
    message: error.message
  });

  // GGG caps how complex a query may be ("too complex" seen around 6–8 stat
  // filters). Try the full set first; if GGG refuses, halve until it accepts and
  // report how many filters actually applied.
  // Foulborn/Vestigial markets are defined by the variant flag, not by every
  // printed stat. Start with the name/base/variant query so an unfamiliar stat
  // id cannot turn the search into a 502 or a zero-result wall.
  let appliedSpecs =
    game === 'poe1' && (item.variant === 'foulborn' || item.variant === 'vestigial')
      ? []
      : specs;
  let search;
  try {
    search = await runSearch(item, appliedSpecs, league, category, searchOptions);
  } catch (error) {
    if (error.code === 'rate-limited') return rateLimitPreview(error);
    if (error.code === 'unsupported-name') {
      return {
        ok: false,
        reason: 'unknown-item',
        item,
        filters,
        message: 'GGG does not know this item name — it may be untradeable, renamed, or from another league.'
      };
    }
    if (/too complex|complexity/i.test(error.message || '')) {
      let reduced = appliedSpecs.slice();
      while (!search && reduced.length > 1) {
        reduced = reduced.slice(0, Math.max(1, Math.ceil(reduced.length / 2)));
        try {
          search = await runSearch(item, reduced, league, category, searchOptions);
          appliedSpecs = reduced;
        } catch (retryError) {
          if (!/too complex|complexity/i.test(retryError.message || '')) throw retryError;
        }
      }
      if (!search) throw error;
    } else if (item.rarity === 'unique') {
      // A bad/unknown stat filter can make GGG return 502, and the same happens
      // transiently while GGG restarts a realm. Retry the authoritative
      // name/base query once before surfacing an error.
      for (let attempt = 0; attempt < 2 && !search; attempt += 1) {
        try {
          search = await runSearch(item, [], league, category, searchOptions);
          appliedSpecs = [];
        } catch (retryError) {
          if (retryError.code === 'rate-limited') return rateLimitPreview(retryError);
          if (attempt === 1) throw error;
          await new Promise((resolve) => setTimeout(resolve, 900));
        }
      }
    } else {
      // A filter or base GGG does not know must not sink the whole check: retry
      // with the plain category query and no optional filters.
      search = await runSearch(item, appliedSpecs, league, category, {
        ...searchOptions,
        exactBase: false,
        variantFlag: false,
        miscFilters: false
      });
    }
  }

  // Uniques: name + base first, then name alone if that base combination has no
  // listings (some trade entries carry a base the clipboard does not print).
  // These maps carry huge IIR/packsize rolls; requiring at least this map's values can
  // leave nothing. Retry with the stat rolls but without the bonus floors.
  let mapRelaxed = false;
  if (
    (search.total || 0) === 0 &&
    isMap &&
    item.mapBonus &&
    Object.keys(item.mapBonus).length
  ) {
    search = await runSearch(item, appliedSpecs, league, category, {
      ...searchOptions,
      mapBonuses: false
    });
    mapRelaxed = true;
  }

  // Still nothing: the roll combination itself is too rare. Fall back to the tier
  // market so the item can be priced at all.
  let mapRollsRelaxed = false;
  if ((search.total || 0) === 0 && isMap && appliedSpecs.length) {
    search = await runSearch(item, [], league, category, {
      ...searchOptions,
      mapBonuses: false
    });
    mapRollsRelaxed = true;
    mapRelaxed = true;
    appliedSpecs = [];
  }

  // A unique's printed rolls can resolve to filters that exclude every current
  // listing (bad local/global mapping, new mods, or a rare variant). The name is
  // still authoritative, so fall back to the name/base market rather than zero.
  if ((search.total || 0) === 0 && item.rarity === 'unique' && appliedSpecs.length) {
    try {
      const withoutStats = await runSearch(item, [], league, category, searchOptions);
      if ((withoutStats.total || 0) > 0) {
        search = withoutStats;
        appliedSpecs = [];
      }
    } catch (error) {
      if (error.code === 'rate-limited') return rateLimitPreview(error);
      throw error;
    }
  }

  if (
    (search.total || 0) === 0 &&
    item.rarity === 'unique' &&
    !item.unidentified &&
    item.baseType
  ) {
    try {
      const withoutBase = await runSearch(item, appliedSpecs, league, category, {
        ...searchOptions,
        withBase: false
      });
      if ((withoutBase.total || 0) > 0) search = withoutBase;
    } catch (error) {
      if (error.code === 'rate-limited') return rateLimitPreview(error);
      throw error;
    }
  }
  // No fallback to "any": Sarn only ever searches Instant Buyout and In Person.
  const offlineFallback = false;
  const usedMins = new Map(specs.map((spec) => [spec.id, spec.min]));
  const chosen = { search, ...attempt };

  if (debugDir) {
    try {
      const fs = require('node:fs');
      const path = require('node:path');
      fs.mkdirSync(debugDir, { recursive: true });
      fs.writeFileSync(
        path.join(debugDir, 'last-query.json'),
        JSON.stringify({ at: new Date().toISOString(), total: search.total, body: lastBody }, null, 2),
        'utf8'
      );
    } catch {
      /* diagnostics only */
    }
  }

  const usedIds = new Set((chosen.mods || []).map((group) => group.id));
  const appliedIds = new Set(appliedSpecs.map((spec) => spec.id));
  const url = tradeUrl(league, search.id, game);

  // Only the filters that actually ran stay ticked, and explicit values win.
  // The first unique OCR pass deliberately searches name/base only; keep those
  // rows ticked so the player can apply the discovered ranges on the next Search.
  for (const filter of filters) {
    filter.enabled = filter.enabled && appliedIds.has(filter.id);
    if (usedMins.has(filter.id)) filter.min = usedMins.get(filter.id);

    // Trade filters for affixes and defences are whole numbers. Averaging a
    // two-placeholder stat produced values like 5.5, which the trade site does
    // not use. Weapon speed/DPS keep their legitimate decimals.
    if (!/^weapon\./.test(filter.id)) {
      if (Number.isFinite(filter.min)) filter.min = Math.floor(filter.min);
      if (Number.isFinite(filter.max)) filter.max = Math.floor(filter.max);
      if (filter.bounds) {
        filter.bounds = {
          roll: Number.isFinite(filter.bounds.roll) ? Math.floor(filter.bounds.roll) : filter.bounds.roll,
          min: Math.floor(filter.bounds.min),
          max: Math.floor(filter.bounds.max)
        };
      }
    }
  }

  const limit = clampListingLimit(listingLimit);
  const ids = (search.result || []).slice(0, limit);
  const base = {
    ok: true,
    item,
    league,
    dust,
    dustUnknown,
    category,
    isWarrant,
    listingLimit: limit,
    canLoadMore: (search.result || []).length > limit && limit < LISTING_MAX,
    nextListingCount: Math.min(FETCH_BATCH, LISTING_MAX - limit),
    reducedFrom: appliedSpecs.length < specs.length ? specs.length : null,
    statusOption: 'available',
    offlineFallback,
    exactBase: useExactBase,
    fractured: Boolean(item.fractured),
    fracturedOnly: Boolean(fracturedOnly),
    corruptedOnly: Boolean(corruptedOnly),
    filters,
    unmatched: unmatched.map((entry) => entry.mod.text),
    fromOcr,
    total: typeof search.total === 'number' ? search.total : ids.length,
    url,
    margin: chosen.margin,
    relaxed: chosen.margin < 0.9,
    mapRelaxed,
    mapRollsRelaxed,
    widenLevel: level,
    canWiden,
    statsCount: stats.count
  };

  if (!ids.length) return { ...base, listings: [] };

  onProgress('fetch');
  let fetched;
  try {
    fetched = await fetchListingResults(ids, search.id, game);
  } catch (error) {
    if (error.code === 'rate-limited') return rateLimitPreview(error);
    throw error;
  }

  const userModsByText = modsByText(item.mods.map((mod) => ({ text: mod.text })));
  let influenceLabels = null;
  if (game === 'poe1') {
    try {
      influenceLabels = getMatrixEngine('poe1').influenceStatLabels();
    } catch {
      influenceLabels = null;
    }
  }
  const listings = fetched.entries
    .map((entry) => mapListing(entry, userModsByText, influenceLabels, game))
    .filter(Boolean);

  // Currency icons come from GGG's static data (the same images the trade site
  // uses); a failure here must not break the price list.
  try {
    const icons = await loadCurrencyIcons({ cacheDir, game });
    for (const listing of listings) {
      listing.price.icon = icons[listing.price.currency] || null;
    }
  } catch {
    /* text-only prices are fine */
  }

  const presentation = listingPresentation(listings, item);
  if (String(item.rarity || '').toLowerCase() === 'unique') {
    augmentUniqueBounds(filters, fetched.entries, mins, maxs);
    augmentUniquePropertyBounds(filters, fetched.entries, mins, maxs, Number(item.quality) || 0, item);
  }
  const icon = await resolveResultIcon(item, presentation, { league, cacheDir, game });
  return {
    ...base,
    cached: Boolean(search.__cached) || Boolean(fetched.cached),
    icon,
    priceSummary: presentation.priceSummary,
    listings
  };
}

/* ---------------- diagnostics ---------------- */

/**
 * One real search to see which rate-limit scopes GGG applies to this client.
 * Data endpoints carry no rate-limit headers, so a search is the only honest probe.
 */
async function probeScopes(league = 'Standard') {
  const body = {
    query: { status: { option: 'online' }, name: 'Tabula Rasa' },
    sort: { price: 'asc' }
  };
  const { json, rate } = await request(
    `https://www.pathofexile.com/api/trade/search/${encodeURIComponent(league)}`,
    { method: 'POST', body, policy: SEARCH_POLICY }
  );
  return {
    ok: true,
    league,
    scopes: rate.rules || [],
    limits: rate.limits || {},
    states: rate.states || {},
    total: typeof json.total === 'number' ? json.total : null
  };
}

module.exports = {
  priceCheck,
  liveBuyOffers,
  getLeagues,
  unsupportedKind,
  buildGemQuery,
  gemFilterRows,
  mapListing,
  cleanTradeModText,
  marketPriceWarning,
  buildMapQuery,
  resolveLeague,
  pickDefaultLeague,
  listingSearchUrl,
  propertyFilterRows,
  mapListing,
  widenSteps,
  probeScopes,
  groupFilters,
  groupMin,
  mercenaryMods,
  defaultEnabledIds,
  archetypeFor,
  uniqueDefaultMin,
  requiresCorruption
};
