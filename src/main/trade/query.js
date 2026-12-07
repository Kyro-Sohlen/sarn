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
  {
    category = null,
    anyRarity = false,
    includeOffline = false,
    variantFlag = true,
    withBase = true,
    exactBase = false,
    miscFilters = true
  } = {}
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

  const misc = {};

  if (item.rarity === 'unique') {
    if (item.name) query.name = item.name;
    // 77 unique names exist on more than one base (Precursor's Emblem on five
    // rings, Asphyxia's Wrath on three quivers). Name alone mixes those markets.
    if (withBase && item.baseType) query.type = item.baseType;

    if (variantFlag && item.variant === 'foulborn') misc.foulborn_item = { option: 'true' };
    else if (variantFlag && item.variant === 'vestigial') misc.vestigial = { option: 'true' };
  } else if (exactBase && item.baseType) {
    query.type = item.baseType;
  } else if (category) {
    query.filters = { type_filters: { filters: { category: { option: category } } } };
  } else if (item.baseType) {
    query.type = item.baseType;
  }

  // Fractured items are a separate market: a fractured 170% physical wand is worth
  // divines where the same roll unfractured is worth chaos. Non-fractured items
  // must exclude fractured copies, and fractured items must require the flag.
  if (miscFilters) misc.fractured_item = { option: item.fractured ? 'true' : 'false' };

  // A corrupted item is a different market too, and a twice-corrupted one is a
  // different market again (double corruptions are the expensive ones).
  if (item.twiceCorrupted) {
    misc.corrupted = { option: 'true' };
    misc.twice_corrupted = { option: 'true' };
  } else {
    misc.corrupted = { option: item.corrupted ? 'true' : 'false' };
  }

  if (!anyRarity && (item.rarity === 'rare' || item.rarity === 'magic' || item.rarity === 'normal')) {
    query.filters = query.filters || {};
    query.filters.type_filters = query.filters.type_filters || { filters: {} };
    query.filters.type_filters.filters.rarity = { option: item.rarity };
  }

  if (Object.keys(misc).length) {
    query.filters = query.filters || {};
    query.filters.misc_filters = { filters: misc };
  }

  // Corruption is deliberately NOT filtered: it would hide most of the market.
  // Listings carry a corrupted badge instead.

  return { query, sort: { price: 'asc' } };
}

function tradeUrl(league, searchId) {
  return `https://www.pathofexile.com/trade/search/${encodeURIComponent(league)}/${encodeURIComponent(searchId)}`;
}

module.exports = { buildQuery, tradeUrl };
