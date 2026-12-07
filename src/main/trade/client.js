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
const { parseItem } = require('./item-parser');
const { loadStats, resolveMod, normalizeText } = require('./stats');
const { buildQuery, tradeUrl } = require('./query');
const { TtlCache } = require('./cache');
const { categoryFor } = require('./categories');
const { pseudoFor, withValue } = require('./pseudo');

const LEAGUES_URL = 'https://www.pathofexile.com/api/trade/data/leagues';
const FETCH_BATCH = 10;

const SEARCH_POLICY = 'search';
const FETCH_POLICY = 'fetch';

let leaguesCache = null;

const SEARCH_TTL_MS = 300_000;
const searchCache = new TtlCache({ ttlMs: SEARCH_TTL_MS });
const fetchCache = new TtlCache({ ttlMs: SEARCH_TTL_MS });

/** Last query sent, for diagnosing unexpected result counts. No clipboard data. */
let debugDir = null;
let lastBody = null;

/* ---------------- leagues ---------------- */

async function getLeagues() {
  if (leaguesCache && Date.now() - leaguesCache.at < 60 * 60 * 1000) return leaguesCache.list;
  const { json } = await request(LEAGUES_URL, { policy: 'leagues' });
  const list = (json.result || []).map((league) => ({ id: league.id, text: league.text, realm: league.realm }));
  leaguesCache = { at: Date.now(), list };
  return list;
}

function pickDefaultLeague(list) {
  const softcore = list.filter(
    (league) => !/hardcore|ruthless|ssf/i.test(league.id) && !/^standard$/i.test(league.id)
  );
  return (softcore[0] || list[0] || { id: 'Standard' }).id;
}

async function resolveLeague(preferred) {
  try {
    const list = await getLeagues();
    if (preferred && list.some((league) => league.id === preferred)) return preferred;
    return pickDefaultLeague(list);
  } catch (error) {
    if (preferred) return preferred;
    throw error;
  }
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

function compareMods(listingItem, userModsByText) {
  const groups = [
    ['implicit', listingItem.implicitMods],
    ['explicit', listingItem.explicitMods],
    ['crafted', listingItem.craftedMods],
    ['enchant', listingItem.enchantMods],
    ['fractured', listingItem.fracturedMods]
  ];

  const rows = [];
  for (const [type, lines] of groups) {
    if (!Array.isArray(lines)) continue;
    for (const line of lines) {
      const text = typeof line === 'string' ? line : String(line?.text ?? '');
      if (!text) continue;
      const numbers = [...text.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
      const value = averageValue(numbers);
      const mine = userModsByText.get(normalizeText(text));
      const delta =
        typeof mine === 'number' && typeof value === 'number'
          ? Number((value - mine).toFixed(2))
          : null;
      rows.push({ type, text, value, mine: mine === undefined ? null : mine, delta });
    }
  }
  return rows;
}

function mapListing(entry, userModsByText) {
  const listing = entry.listing || {};
  const item = entry.item || {};
  if (!listing.price) return null;

  const qualityProperty = (item.properties || []).find((property) => /^Quality$/i.test(property.name || ''));
  const qualityMatch = qualityProperty
    ? String(qualityProperty.values?.[0]?.[0] || '').match(/([+-]?\d+)%/)
    : null;

  return {
    id: entry.id,
    price: {
      amount: listing.price.amount,
      currency: listing.price.currency,
      type: listing.price.type || ''
    },
    account: listing.account?.name || '',
    indexed: listing.indexed || null,
    rarity: item.rarity || 'rare',
    name: item.name || '',
    typeLine: item.typeLine || '',
    ilvl: item.ilvl ?? null,
    corrupted: Boolean(item.corrupted),
    quality: qualityMatch ? Number(qualityMatch[1]) : null,
    mods: compareMods(item, userModsByText)
  };
}

/* ---------------- filters ---------------- */

/**
 * Collapse resolved mods into filter rows. Aggregatable stats become one pseudo
 * filter (sum of every matching roll); everything else stays explicit.
 */
function groupFilters(resolutions, stats) {
  const groups = new Map();
  let explicitIndex = 0;

  for (const { mod, stat } of resolutions) {
    if (!stat) continue;

    const pseudoId = pseudoFor(stat.text);
    const usePseudo = Boolean(pseudoId && stats.byId.has(pseudoId));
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
        rolls: [],
        bands: [],
        mods: []
      };
      groups.set(id, group);
    }

    const roll = mod.values.length ? Math.max(...mod.values) : 0;
    group.rolls.push(roll);
    if (mod.bounds) group.bands.push(mod.bounds);
    group.mods.push(mod);
  }

  const list = [...groups.values()];
  for (const group of list) {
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
function groupMin(group, item, mins, margin, rangeMin) {
  const override = mins && mins[group.id];
  if (Number.isFinite(override)) return Math.round(override);

  if (rangeMin && group.bounds) return group.bounds.min;

  if (group.pseudo) return Math.max(1, Math.round(group.roll * 0.85));
  if (group.bounds) return Math.max(1, Math.round(Math.min(Math.max(group.roll, group.bounds.min), group.bounds.max)));
  if (item.rarity === 'unique') return Math.max(1, Math.round(group.roll));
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

async function runSearch(item, specs, league, category) {
  const body = buildQuery(item, specs, { category });
  lastBody = body;

  const key = TtlCache.key('search', league, body);
  const cached = searchCache.get(key);
  if (cached) return { ...cached, __cached: true };

  let json;
  try {
    ({ json } = await request(
      `https://www.pathofexile.com/api/trade/search/${encodeURIComponent(league)}`,
      { method: 'POST', body, policy: SEARCH_POLICY }
    ));
  } catch (error) {
    if (error instanceof HttpError && /unknown item base type|unknown category/i.test(error.message)) {
      throw new HttpError('GGG has no trade category for this item type.', { code: 'unsupported-base' });
    }
    throw error;
  }

  if (!json || !json.id) throw new Error('Trade search returned no id.');
  return searchCache.set(key, json);
}

/* ---------------- price check ---------------- */

async function priceCheck({
  itemText,
  league,
  cacheDir,
  onProgress = () => {},
  disabledIds = [],
  widenLevel = 0,
  mins = {},
  autoRelax = true
}) {
  const parsed = parseItem(itemText);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };

  const item = parsed.item;
  if (item.rarity === 'gem' || item.rarity === 'currency' || item.rarity === 'divination card') {
    return { ok: false, reason: 'unsupported-kind', item };
  }

  const waitBeforeStart = cooldownFor(SEARCH_POLICY);
  if (waitBeforeStart > 5000) {
    const seconds = Math.ceil(waitBeforeStart / 1000);
    return {
      ok: false,
      reason: 'rate-limited',
      retryAfter: seconds,
      message: `Rate limited by GGG — ${seconds}s to go.`,
      item
    };
  }

  onProgress('stats');
  debugDir = cacheDir || null;
  const stats = await loadStats({ cacheDir });

  const resolutions = item.mods
    .filter((mod) => !mod.unscalable)
    .map((mod) => ({ mod, stat: resolveMod(mod, stats.index, mod.type) }));

  const grouped = groupFilters(resolutions, stats);

  // A rare/magic item's implicit is a property of its base, identical on every
  // copy; filtering it just hides the market. Keep it as a row, leave it off.
  const defaultDisabled =
    item.rarity === 'unique'
      ? []
      : grouped.filter((group) => group.mods.every((mod) => mod.type === 'implicit')).map((group) => group.id);

  const isEnabled = (group) => !disabledIds.includes(group.id) && !defaultDisabled.includes(group.id);
  const active = grouped.filter(isEnabled);
  const unmatched = resolutions.filter((entry) => !entry.stat);

  onProgress('search');
  const steps = widenSteps(item, active);
  const level = Math.max(0, Math.min(steps.length - 1, Number(widenLevel) || 0));
  const attempt = steps[level];
  const canWiden = level < steps.length - 1;

  if (cooldownFor(SEARCH_POLICY) > 8000) {
    const seconds = Math.ceil(cooldownFor(SEARCH_POLICY) / 1000);
    return {
      ok: false,
      reason: 'rate-limited',
      retryAfter: seconds,
      message: `Rate limited by GGG — ${seconds}s to go.`,
      item
    };
  }

  const category = item.rarity === 'unique' ? null : categoryFor(item.itemClass);
  const specs = attempt.mods.map((group) => ({
    id: group.id,
    min: groupMin(group, item, mins, attempt.margin, attempt.rangeMin)
  }));

  let search = await runSearch(item, specs, league, category);
  let usedMins = new Map(specs.map((spec) => [spec.id, spec.min]));
  let usedGroups = attempt.mods;
  let relaxedAuto = false;

  // A six-mod rare with good rolls is often empty online. One relaxed retry —
  // pseudo aggregates only — turns "0 online" into a market. Only when the
  // strict search found nothing, so it costs a request rarely.
  if ((search.total || 0) === 0 && level === 0 && active.length > 2 && autoRelax) {
    const pseudoGroups = active.filter((group) => group.pseudo);
    const relaxedGroups = pseudoGroups.length ? pseudoGroups : active.slice(0, 2);

    if (relaxedGroups.length && relaxedGroups.length < active.length) {
      const relaxedSpecs = relaxedGroups.map((group) => ({
        id: group.id,
        min: groupMin(group, item, mins, 0.9, false)
      }));
      const relaxedSearch = await runSearch(item, relaxedSpecs, league, category);
      if ((relaxedSearch.total || 0) > 0) {
        search = relaxedSearch;
        usedGroups = relaxedGroups;
        usedMins = new Map(relaxedSpecs.map((spec) => [spec.id, spec.min]));
        relaxedAuto = true;
      }
    }
  }

  const chosen = { search, ...attempt, mods: usedGroups };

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
  const url = tradeUrl(league, search.id);
  const filters = grouped.map((group) => {
    const used = usedIds.has(group.id);
    return {
      id: group.id,
      text: group.text,
      display: group.display,
      tier: group.tier,
      pseudo: group.pseudo,
      used,
      // A row the relaxed search skipped is shown as off, so the checkbox tells
      // the truth about what was searched.
      disabled: !isEnabled(group) || (relaxedAuto && !used),
      min: usedMins.has(group.id) ? usedMins.get(group.id) : groupMin(group, item, mins, 0.9, false),
      bounds: group.bounds ? { roll: group.roll, min: group.bounds.min, max: group.bounds.max } : null
    };
  });

  const ids = (search.result || []).slice(0, FETCH_BATCH);
  const base = {
    ok: true,
    item,
    league,
    category,
    filters,
    unmatched: unmatched.map((entry) => entry.mod.text),
    total: typeof search.total === 'number' ? search.total : ids.length,
    url,
    margin: chosen.margin,
    relaxed: chosen.margin < 0.9 || relaxedAuto,
    relaxedAuto,
    widenLevel: level,
    canWiden,
    statsCount: stats.count
  };

  if (!ids.length) return { ...base, listings: [] };

  onProgress('fetch');
  const fetchKey = TtlCache.key('fetch', search.id, ids);
  let fetched = fetchCache.get(fetchKey);
  const cachedFetch = Boolean(fetched);

  if (!fetched) {
    const { json } = await request(
      `https://www.pathofexile.com/api/trade/fetch/${ids.join(',')}?query=${encodeURIComponent(search.id)}`,
      { policy: FETCH_POLICY }
    );
    fetched = fetchCache.set(fetchKey, json);
  }

  const userModsByText = modsByText(item.mods.map((mod) => ({ text: mod.text })));
  const listings = (fetched.result || [])
    .map((entry) => mapListing(entry, userModsByText))
    .filter(Boolean);

  return { ...base, cached: Boolean(search.__cached) || cachedFetch, listings };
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
  getLeagues,
  resolveLeague,
  pickDefaultLeague,
  mapListing,
  widenSteps,
  probeScopes,
  groupFilters
};
