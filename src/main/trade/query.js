'use strict';

/**
 * Query construction for /api/trade/search.
 *
 * Rares and magics filter by trade *category* (armour.quiver, weapon.bow, …),
 * because that is how the live market is priced; filtering by exact base type
 * narrows a common item to a handful of listings. Uniques filter by name.
 *
 * Kept separate from the client so the exact JSON that goes to GGG can be
 * printed, diffed and tested without touching the network.
 */

/**
 * @param {object} item parsed item
 * @param {{id: string, min: number|null}[]} filters one entry per enabled stat
 * @param {{category?: string|null, anyRarity?: boolean}} options
 */
function buildQuery(
  item,
  filters = [],
  { category = null, anyRarity = false, includeOffline = false, baseFallback = false } = {}
) {
  const stats = filters.map((filter) => {
    const entry = { id: filter.id, disabled: false, hide: false };
    if (Number.isFinite(filter.min)) entry.value = { min: filter.min };
    return entry;
  });

  const query = {
    status: { option: includeOffline ? 'any' : 'online' },
    stats: [{ type: 'and', filters: stats }]
  };

  const uniqueByBase = item.rarity === 'unique' && baseFallback && item.baseType;

  if (item.rarity === 'unique' && !uniqueByBase) {
    if (item.name) query.name = item.name;
  } else if (category && !uniqueByBase) {
    query.filters = { type_filters: { filters: { category: { option: category } } } };
  } else if (item.baseType) {
    query.type = item.baseType;
  }

  if (uniqueByBase) {
    query.filters = query.filters || {};
    query.filters.type_filters = query.filters.type_filters || { filters: {} };
    query.filters.type_filters.filters.rarity = { option: 'unique' };
  }

  if (!anyRarity && (item.rarity === 'rare' || item.rarity === 'magic')) {
    query.filters = query.filters || {};
    query.filters.type_filters = query.filters.type_filters || { filters: {} };
    query.filters.type_filters.filters.rarity = { option: item.rarity };
  }

  // Corruption is deliberately NOT filtered: it would hide most of the market.
  // Listings carry a corrupted badge instead.

  return { query, sort: { price: 'asc' } };
}

function tradeUrl(league, searchId) {
  return `https://www.pathofexile.com/trade/search/${encodeURIComponent(league)}/${encodeURIComponent(searchId)}`;
}

module.exports = { buildQuery, tradeUrl };
