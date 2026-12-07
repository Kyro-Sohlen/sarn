'use strict';

/**
 * Query construction for /api/trade/search.
 *
 * Kept separate from the client so the exact JSON that goes to GGG can be
 * printed, diffed and tested without touching the network.
 */

/**
 * A filter value from the mod's rolled numbers. The margin is how much worse
 * than the user's roll still counts as comparable (0.9 = within 10%).
 */
function numericFilter(values, margin = 0.9) {
  if (!Array.isArray(values) || !values.length) return null;
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (!Number.isFinite(average) || average === 0) return null;
  if (average > 0) return { min: Math.max(1, Math.floor(average * margin)) };
  return { max: Math.ceil(average * margin) };
}

/**
 * @param {object} item parsed item
 * @param {{mod: object, stat: object}[]} active resolved stats to filter on
 * @param {{margin?: number}} options
 */
function buildQuery(item, active, { margin = 0.9 } = {}) {
  const filters = active.map(({ mod, stat }) => {
    const filter = { id: stat.id, disabled: false, hide: false };
    const value = numericFilter(mod.values, margin);
    if (value) filter.value = value;
    return filter;
  });

  const query = {
    status: { option: 'online' },
    stats: [{ type: 'and', filters }]
  };

  if (item.rarity === 'unique') {
    if (item.name) query.name = item.name;
  } else if (item.baseType) {
    query.type = item.baseType;
  }

  if (item.rarity === 'rare' || item.rarity === 'magic') {
    query.filters = { type_filters: { filters: { rarity: { option: item.rarity } } } };
  }

  // Corruption is deliberately NOT filtered: it would hide most of the market.
  // Listings carry a corrupted badge instead, and the UI warns when it differs
  // from the user's item.

  return { query, sort: { price: 'asc' } };
}

function tradeUrl(league, searchId) {
  return `https://www.pathofexile.com/trade/search/${encodeURIComponent(league)}/${encodeURIComponent(searchId)}`;
}

module.exports = { buildQuery, tradeUrl, numericFilter };
