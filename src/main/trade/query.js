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
 * @param {{category?: string|null}} options
 */
/**
 * The only status Sarn searches with: the trade site's "Instant Buyout and In
 * Person". Offline sellers trade through Faustus now, so `any` and the online-only
 * modes are deliberately not offered.
 */
const STATUS = 'available';

function buildQuery(
  item,
  filters = [],
  {
    category = null,
    variantFlag = true,
    withBase = true,
    exactBase = false,
    miscFilters = true,
    fracturedOnly = false,
    corruptedOnly = false,
    nonCorruptedOnly = false,
    mapBonuses = true,
    game = 'poe1'
  } = {}
) {
  const heist = {};
  const misc = {};
  const propertyGroups = { armour: {}, weapon: {}, socket: {} };
  let typeIlvl = null;
  for (const filter of filters) {
    const miscProperty = /^misc\.([a-z_]+)$/.exec(filter.id);
    if (miscProperty) {
      const value = {};
      if (Number.isFinite(filter.min)) value.min = filter.min;
      if (Number.isFinite(filter.max)) value.max = filter.max;
      if (!Object.keys(value).length) continue;
      if (game === 'poe2' && miscProperty[1] === 'ilvl') typeIlvl = value;
      else misc[miscProperty[1]] = value;
      continue;
    }
    const property = /^(armour|weapon|socket)\.([a-z_]+)$/.exec(filter.id);
    if (property) {
      const value = {};
      if (Number.isFinite(filter.min)) value.min = filter.min;
      if (Number.isFinite(filter.max)) value.max = filter.max;
      if (Object.keys(value).length) {
        const key = game === 'poe2' && property[1] === 'socket' && property[2] === 'count'
          ? 'total_augment_sockets'
          : property[2];
        propertyGroups[property[1]][key] = value;
      }
      continue;
    }
    if (!/^heist_/.test(filter.id)) continue;
    const value = {};
    if (Number.isFinite(filter.min)) value.min = filter.min;
    if (Number.isFinite(filter.max)) value.max = filter.max;
    if (Object.keys(value).length) heist[filter.id] = value;
  }

  const stats = filters
    .filter(
      (filter) =>
        !/^heist_/.test(filter.id) &&
        !/^misc\./.test(filter.id) &&
        !/^(armour|weapon|socket)\./.test(filter.id)
    )
    .map((filter) => {
      const entry = { id: filter.id, disabled: false, hide: false };
      const value = {};
      if (filter.negated) {
        // "50% reduced X" is the same stat as "increased X" with value -50.
        if (Number.isFinite(filter.max)) value.min = -filter.max;
        if (Number.isFinite(filter.min)) value.max = -filter.min;
      } else {
        if (Number.isFinite(filter.min)) value.min = filter.min;
        if (Number.isFinite(filter.max)) value.max = filter.max;
      }
      if (Object.keys(value).length) entry.value = value;
      return entry;
    });

  const query = {
    status: { option: STATUS },
    stats: [{ type: 'and', filters: stats }]
  };

  const tradeBase = item.tradeBase || item.baseType;
  const isMap = /^maps$/i.test(item.itemClass || '');

  if (item.rarity === 'unique') {
    // An unidentified unique has no printable name; the base plus "unidentified" is
    // the only honest query.
    if (!item.unidentified && (item.tradeName || item.name)) {
      query.name = item.tradeName || item.name;
    }
    // 77 unique names exist on more than one base (Precursor's Emblem on five
    // rings, Asphyxia's Wrath on three quivers). Name alone mixes those markets.
    if (withBase && tradeBase && !isMap) query.type = tradeBase;

    // GGG's PoE1 field is `mutated` for Foulborn. Sending `mutated:false`
    // makes the search endpoint return 502, so normal uniques omit the flag.
    if (game === 'poe1' && variantFlag && item.variant === 'foulborn') {
      misc.mutated = { option: 'true' };
    } else if (game === 'poe1' && variantFlag && item.variant === 'vestigial') {
      misc.vestigial = { option: 'true' };
    }
  } else if (exactBase && tradeBase) {
    query.type = tradeBase;
  } else if (category) {
    query.filters = { type_filters: { filters: { category: { option: category } } } };
  } else if (tradeBase) {
    query.type = tradeBase;
  }

  // Viscera need both: the category is the slot (arm/leg/…) and the type is the body
  // part. Category alone was matching the wrong slot and returning nothing.
  if (/^viscera$/i.test(item.itemClass || '') && tradeBase) {
    query.type = tradeBase;
    if (category) query.filters = { type_filters: { filters: { category: { option: category } } } };
  }

  // Maps are their tier and their rolls. The printed "Map (Tier N)" line is not a trade
  // type; tier and bonuses live under map_filters.
  if (isMap) {
    const mapFilters = {};
    if (Number.isFinite(item.mapTier)) mapFilters.map_tier = { min: item.mapTier, max: item.mapTier };
    if (/blight-ravaged/i.test(tradeBase || '')) mapFilters.map_uberblighted = { option: 'true' };
    else if (/blighted/i.test(tradeBase || '')) mapFilters.map_blighted = { option: 'true' };
    if (mapBonuses !== false) {
      for (const [key, value] of Object.entries(item.mapBonus || {})) {
        if (Number.isFinite(value)) mapFilters[key] = { min: value };
      }
    }
    if (Object.keys(mapFilters).length) {
      query.filters = query.filters || {};
      query.filters.map_filters = { filters: mapFilters };
    }
  }

  // Fractured and corrupted copies are priced differently, but they are not
  // excluded by default — the whole market shows first, and the popup offers a
  // one-click filter when the item actually carries the flag.
  if (miscFilters) {
    if (fracturedOnly) misc.fractured_item = { option: 'true' };
    if (nonCorruptedOnly) {
      misc.corrupted = { option: 'false' };
    } else if (corruptedOnly) {
      misc.corrupted = { option: 'true' };
      if (item.twiceCorrupted) misc.twice_corrupted = { option: 'true' };
    }
  }

  // Rarity is not filtered: magic and rare names are generated, and several item
  // kinds (mercenary warrants) have no trade rarity at all — a normal/rare filter
  // returns zero listings for them. Uniques keep their rarity because the name is
  // the item, so `unique` is both correct and harmless.
  if (item.rarity === 'unique') {
    query.filters = query.filters || {};
    query.filters.type_filters = query.filters.type_filters || { filters: {} };
    query.filters.type_filters.filters.rarity = { option: 'unique' };
  }

  // Unidentified items are their own market, and on uniques it can be the more
  // valuable one. Never let an unidentified item mix with identified listings.
  if (item.unidentified) {
    misc.identified = { option: 'false' };
    const rarity = String(item.rarity || '').toLowerCase();
    if (!isMap && ['unique', 'rare', 'magic', 'normal'].includes(rarity)) {
      query.filters = query.filters || {};
      query.filters.type_filters = query.filters.type_filters || { filters: {} };
      query.filters.type_filters.filters = query.filters.type_filters.filters || {};
      query.filters.type_filters.filters.rarity = { option: rarity };
    }
  }

  if (Object.keys(misc).length) {
    query.filters = query.filters || {};
    query.filters.misc_filters = { filters: misc };
  }

  if (typeIlvl) {
    query.filters = query.filters || {};
    query.filters.type_filters = query.filters.type_filters || { filters: {} };
    query.filters.type_filters.filters = query.filters.type_filters.filters || {};
    query.filters.type_filters.filters.ilvl = typeIlvl;
  }

  if (Object.keys(heist).length) {
    query.filters = query.filters || {};
    query.filters.heist_filters = { filters: heist };
  }

  for (const [group, groupFilters] of Object.entries(propertyGroups)) {
    if (!Object.keys(groupFilters).length) continue;
    query.filters = query.filters || {};
    // PoE2 exposes armour, weapon and socket values under equipment_filters.
    const groupName = game === 'poe2'
      ? 'equipment_filters'
      : `${group}_filters`;
    query.filters[groupName] = query.filters[groupName] || { filters: {} };
    Object.assign(query.filters[groupName].filters, groupFilters);
  }

  // Corruption is deliberately NOT filtered: it would hide most of the market.
  // Listings carry a corrupted badge instead.

  return { query, sort: { price: 'asc' } };
}

function tradeUrl(league, searchId, game = 'poe1') {
  if (game === 'poe2') {
    return `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}/${encodeURIComponent(searchId)}`;
  }
  return `https://www.pathofexile.com/trade/search/${encodeURIComponent(league)}/${encodeURIComponent(searchId)}`;
}

module.exports = { buildQuery, tradeUrl, STATUS };
