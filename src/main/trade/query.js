'use strict';

/**
 * Query construction for /api/trade/search.
 *
 * Kept separate from the client so the exact JSON that goes to GGG can be
 * printed, diffed and tested without touching the network.
 */

/**
 * @param {object} item parsed item
 * @param {{id: string, min: number|null}[]} filters one entry per enabled stat
 */
function buildQuery(item, filters = []) {
  const stats = filters.map((filter) => {
    const entry = { id: filter.id, disabled: false, hide: false };
    if (Number.isFinite(filter.min)) entry.value = { min: filter.min };
    return entry;
  });

  const query = {
    status: { option: 'online' },
    stats: [{ type: 'and', filters: stats }]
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
  // Listings carry a corrupted badge instead.

  return { query, sort: { price: 'asc' } };
}

function tradeUrl(league, searchId) {
  return `https://www.pathofexile.com/trade/search/${encodeURIComponent(league)}/${encodeURIComponent(searchId)}`;
}

module.exports = { buildQuery, tradeUrl };
