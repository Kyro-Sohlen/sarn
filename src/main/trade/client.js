'use strict';

/**
 * The price check pipeline:
 *   clipboard text → parsed item → resolved stat ids → search → fetch → listings
 *
 * Two to four API calls per check (one or more searches, one batched fetch).
 * Every call goes through the rate gate in http.js. No polling, no retries
 * beyond the bounded ladder below, no background refresh.
 */

const { request, cooldownFor } = require('./http');
const { parseItem } = require('./item-parser');
const { loadStats, resolveMod, normalizeText } = require('./stats');
const { buildQuery, tradeUrl } = require('./query');

const LEAGUES_URL = 'https://www.pathofexile.com/api/trade/data/leagues';
const FETCH_BATCH = 10; // practical maximum per fetch call

const SEARCH_POLICY = 'search';
const FETCH_POLICY = 'fetch';

let leaguesCache = null;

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
 * Search attempts, cheapest first.
 *
 * A perfect rare with six good mods often matches nothing even at a 30% margin
 * — the market has no such item online right now. Dropping the last resolved
 * mod is a blunt but predictable third attempt; everything stays visible in the
 * UI so the user can see what was searched with.
 */
function buildAttempts(item, active) {
  if (item.rarity === 'unique' || active.length === 0) {
    return [{ margin: 0.9, mods: [] }];
  }
  const attempts = [
    { margin: 0.9, mods: active },
    { margin: 0.7, mods: active }
  ];
  if (active.length > 2) {
    attempts.push({ margin: 0.7, mods: active.slice(0, -1) });
  }
  return attempts;
}

async function runSearch(item, mods, league, margin) {
  const body = buildQuery(item, mods, { margin });
  const { json } = await request(
    `https://www.pathofexile.com/api/trade/search/${encodeURIComponent(league)}`,
    { method: 'POST', body, policy: SEARCH_POLICY }
  );
  if (!json || !json.id) throw new Error('Trade search returned no id.');
  return json;
}

/**
 * @param {{itemText: string, league: string, cacheDir: string, onProgress?: (step: string) => void,
 *          disabledIds?: string[]}} options
 */
async function priceCheck({ itemText, league, cacheDir, onProgress = () => {}, disabledIds = [] }) {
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
  const stats = await loadStats({ cacheDir });

  const resolutions = item.mods.map((mod) => {
    const stat = resolveMod(mod, stats.index, mod.type);
    return { mod, stat, include: Boolean(stat) };
  });

  // Uniques are compared by name: filtering on their fixed mods hides the
  // listings that actually differ in rolls.
  const resolved = item.rarity === 'unique' ? [] : resolutions.filter((entry) => entry.stat);
  const active = resolved.filter((entry) => !disabledIds.includes(entry.stat.id));
  const unmatched = resolutions.filter((entry) => !entry.stat);

  onProgress('search');
  let chosen = null;
  let fallback = null;

  for (const attempt of buildAttempts(item, active)) {
    // A relaxation ladder is not worth a two-minute wait; stop while it is still
    // quick and let the user see what did come back.
    if (cooldownFor(SEARCH_POLICY) > 8000) break;
    const search = await runSearch(item, attempt.mods, league, attempt.margin);
    if (!fallback) fallback = search;
    if ((search.total || 0) > 0) {
      chosen = { search, ...attempt };
      break;
    }
  }

  if (!fallback) {
    const seconds = Math.ceil(cooldownFor(SEARCH_POLICY) / 1000);
    return {
      ok: false,
      reason: 'rate-limited',
      retryAfter: seconds,
      message: `Rate limited by GGG — ${seconds}s to go.`,
      item
    };
  }

  const search = chosen?.search || fallback;
  const usedIds = new Set((chosen?.mods || []).map((entry) => entry.stat.id));
  const url = tradeUrl(league, search.id);
  const filters = resolved.map(({ mod, stat }) => ({
    id: stat.id,
    text: stat.text,
    type: stat.type,
    confidence: stat.confidence,
    mod: mod.text,
    used: usedIds.has(stat.id),
    disabled: disabledIds.includes(stat.id)
  }));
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
    margin: chosen?.margin ?? 0.9,
    relaxed: Boolean(chosen && chosen.margin < 0.9),
    dropped,
    statsCount: stats.count
  };

  if (!ids.length) return { ...base, listings: [] };

  onProgress('fetch');
  const { json: fetched } = await request(
    `https://www.pathofexile.com/api/trade/fetch/${ids.join(',')}?query=${encodeURIComponent(search.id)}`,
    { policy: FETCH_POLICY }
  );

  const userModsByText = modsByText(item.mods.map((mod) => ({ text: mod.text })));
  const listings = (fetched.result || [])
    .map((entry) => mapListing(entry, userModsByText))
    .filter(Boolean);

  return { ...base, listings };
}

module.exports = { priceCheck, getLeagues, resolveLeague, pickDefaultLeague, mapListing, buildAttempts };
