'use strict';

/**
 * The price check pipeline:
 *   clipboard text → parsed item → resolved stat ids → search → fetch → listings
 *
 * Two to four API calls per check (one or more searches, one batched fetch).
 * Every call goes through the rate gate in http.js. No polling, no retries
 * beyond the bounded ladder below, no background refresh.
 */

const { request, cooldownFor, HttpError } = require('./http');
const { parseItem } = require('./item-parser');
const { loadStats, resolveMod, normalizeText } = require('./stats');
const { buildQuery, tradeUrl } = require('./query');
const { TtlCache } = require('./cache');

const LEAGUES_URL = 'https://www.pathofexile.com/api/trade/data/leagues';
const FETCH_BATCH = 10; // practical maximum per fetch call

const SEARCH_POLICY = 'search';
const FETCH_POLICY = 'fetch';

let leaguesCache = null;

// 300 s, same as Awakened: re-checking the same item or the same query payload
// must not cost another request.
const SEARCH_TTL_MS = 300_000;
const searchCache = new TtlCache({ ttlMs: SEARCH_TTL_MS });
const fetchCache = new TtlCache({ ttlMs: SEARCH_TTL_MS });

/** Last query sent, for diagnosing unexpected result counts. No clipboard data. */
let debugDir = null;
let lastBody = null;

async function getLeagues() {
  if (leaguesCache && Date.now() - leaguesCache.at < 60 * 60 * 1000) return leaguesCache.list;
  const { json } = await request(LEAGUES_URL, { policy: 'leagues' });
  const list = (json.result || []).map((league) => ({ id: league.id, text: league.text, realm: league.realm }));
  leaguesCache = { at: Date.now(), list };
  return list;
}

/** First softcore challenge league in the list. */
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

function filterBounds(values) {
  if (!Array.isArray(values) || !values.length) return null;
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (!Number.isFinite(average) || average <= 0) return null;
  return {
    roll: Math.round(average),
    min: Math.max(1, Math.floor(average * 0.5)),
    max: Math.max(Math.ceil(average * 1.25), Math.floor(average) + 1)
  };
}

function averageValue(values) {  if (!Array.isArray(values) || !values.length) return null;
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

/** Compare a listing's mod lines against the user's item, by normalised text. */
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
  if (!listing.price) return null; // no price = nothing to compare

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

/**
 * Search widening, user-driven.
 *
 * With advanced clipboard data the filters carry explicit ranges, so changing the
 * margin does nothing. Widening then means dropping the least significant mod, one
 * per step. Legacy (no-range) items keep the margin relaxation.
 */
function widenSteps(item, active) {
  const ranged = active.some((entry) => entry.mod.bounds);
  const steps = [{ margin: 0.9, mods: active, rangeMin: false }];

  if (ranged) {
    // With real affix ranges, widening means accepting the whole affix band,
    // then dropping the least significant mods, then showing the base market.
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

/**
 * The minimum a stat filter should demand.
 *
 * When the clipboard carries the affix's real range (advanced mod descriptions),
 * the slider starts on your own roll inside that range. Without a range: uniques
 * compare roll-for-roll, rares use a 10% margin so comparable items appear.
 */
function resolveMin(mod, stat, item, mins, margin) {
  const values = mod.values || [];
  if (!values.length) return null;

  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (!Number.isFinite(average) || average === 0) return null;

  const override = mins && mins[stat.id];
  if (Number.isFinite(override)) return Math.round(override);

  if (mod.bounds) {
    return Math.round(Math.min(Math.max(average, mod.bounds.min), mod.bounds.max));
  }
  if (item.rarity === 'unique') return Math.floor(average);
  return Math.max(1, Math.floor(average * margin));
}

function boundsFor(mod, roll) {
  if (mod.bounds) return { roll, min: mod.bounds.min, max: mod.bounds.max };
  if (!Number.isFinite(roll) || roll <= 0) return null;
  return { roll, min: Math.max(1, Math.floor(roll * 0.5)), max: Math.ceil(roll * 1.25) };
}

async function runSearch(item, specs, league) {
  const body = buildQuery(item, specs);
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
    // GGG rejects base types it has no trade category for (quest/utility items).
    if (error instanceof HttpError && /unknown item base type/i.test(error.message)) {
      throw new HttpError('GGG has no trade category for this item type.', { code: 'unsupported-base' });
    }
    throw error;
  }

  if (!json || !json.id) throw new Error('Trade search returned no id.');
  return searchCache.set(key, json);
}

/**
 * One real search to see which rate-limit scopes GGG applies to this client.
 * With a session the rules header becomes "Ip,Account"; without it, "Ip".
 *
 * Data endpoints (leagues, static, stats) do not carry rate-limit headers at all,
 * so a search is the only honest probe. It costs one hit from the search budget,
 * which is why the UI labels the button accordingly.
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

/**
 * @param {{itemText: string, league: string, cacheDir: string, onProgress?: (step: string) => void,
 *          disabledIds?: string[]}} options
 */
async function priceCheck({
  itemText,
  league,
  cacheDir,
  onProgress = () => {},
  disabledIds = [],
  widenLevel = 0,
  mins = {}
}) {
  const parsed = parseItem(itemText);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };

  const item = parsed.item;
  if (item.rarity === 'gem' || item.rarity === 'currency' || item.rarity === 'divination card') {
    return { ok: false, reason: 'unsupported-kind', item };
  }

  // Don't start work that would sit in a queue for minutes. The limiter knows
  // exactly when the next search is legal, so answer immediately instead.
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
    .map((mod) => {
      const stat = resolveMod(mod, stats.index, mod.type);
      return { mod, stat, include: Boolean(stat) };
    });

  // Every resolved mod is a filter candidate, uniques included: their rolls are
  // what the sliders are for. Hybrid affixes print two stat lines that can share
  // one trade stat id (two life mods, two energy shield mods); the trade API
  // cannot take the same id twice, so keep the stronger roll and drop the other.
  const byStat = new Map();
  for (const entry of resolutions) {
    if (!entry.stat) continue;
    const roll = entry.mod.values.length ? Math.max(...entry.mod.values) : 0;
    const existing = byStat.get(entry.stat.id);
    if (!existing || roll > existing.roll) byStat.set(entry.stat.id, { ...entry, roll });
  }

  const resolved = [...byStat.values()];
  const active = resolved.filter((entry) => !disabledIds.includes(entry.stat.id));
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

  const specs = attempt.mods.map(({ mod, stat }) => ({
    id: stat.id,
    min: attempt.rangeMin && mod.bounds ? mod.bounds.min : resolveMin(mod, stat, item, mins, attempt.margin)
  }));
  const usedMins = new Map(specs.map((spec) => [spec.id, spec.min]));

  const search = await runSearch(item, specs, league);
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

  const usedIds = new Set((chosen.mods || []).map((entry) => entry.stat.id));
  const url = tradeUrl(league, search.id);
  const filters = resolved.map(({ mod, stat }) => {
    const roll = mod.values.length
      ? Math.round(mod.values.reduce((sum, value) => sum + value, 0) / mod.values.length)
      : null;
    return {
      id: stat.id,
      text: stat.text,
      type: stat.type,
      confidence: stat.confidence,
      mod: mod.text,
      display: mod.display || mod.text,
      tier: mod.tier || null,
      used: usedIds.has(stat.id),
      disabled: disabledIds.includes(stat.id),
      min: usedMins.has(stat.id) ? usedMins.get(stat.id) : null,
      bounds: boundsFor(mod, roll)
    };
  });
  const dropped = resolved
    .filter((entry) => !usedIds.has(entry.stat.id) && !disabledIds.includes(entry.stat.id))
    .map((entry) => entry.mod.text);

  const ids = (search.result || []).slice(0, FETCH_BATCH);
  const base = {
    ok: true,
    item,
    league,
    filters,
    unmatched: unmatched.map((entry) => entry.mod.text),
    total: typeof search.total === 'number' ? search.total : ids.length,
    url,
    margin: chosen.margin,
    relaxed: chosen.margin < 0.9,
    widenLevel: level,
    canWiden,
    dropped,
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

module.exports = { priceCheck, getLeagues, resolveLeague, pickDefaultLeague, mapListing, widenSteps, probeScopes };
