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
const { parseItem, isMercenaryWarrant, shouldPriceAsCurrency } = require('./item-parser');
const { uniqueDust } = require('./dust');
const { isClusterJewel, buildClusterPlan } = require('./cluster');
const { loadStats, resolveMod, normalizeText } = require('./stats');
const { buildQuery, tradeUrl } = require('./query');
const { TtlCache } = require('./cache');
const { categoryFor, isEquipment } = require('./categories');
const { pseudoFor, withValue } = require('./pseudo');
const { loadItems, baseFromName, loadCurrencyIcons, loadStaticData, currencyIdFor, currencyMetaFor } = require('./items-data');
const { ninjaPrice } = require('./ninja');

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

/** @returns {string|null} 'currency' | 'divination card' | 'fragment' | null */
function unsupportedKind(item) {
  if (/^(map fragments|misc map items)$/i.test(item.itemClass || '')) return 'fragment';
  if (item.rarity === 'currency') return 'currency';
  if (item.rarity === 'divination card') return 'divination card';
  return null;
}

/** Heist blueprint reveal filters, mapped to the trade site's heist_filters. */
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
function buildGemQuery(item) {
  const misc = { corrupted: { option: item.corrupted ? 'true' : 'false' } };
  const level = Number.isFinite(item.gemLevel) && item.gemLevel > 0 ? item.gemLevel : null;
  if (level) misc.gem_level = item.gemLevelMax ? { min: level } : { min: level, max: level };
  if (Number.isFinite(item.quality) && item.quality > 0) misc.quality = { min: item.quality };

  return {
    status: { option: 'available' },
    type: item.baseType,
    stats: [{ type: 'and', filters: [] }],
    filters: { misc_filters: { filters: misc } }
  };
}

async function getLeagues() {
  if (leaguesCache && Date.now() - leaguesCache.at < 60 * 60 * 1000) return leaguesCache.list;
  const { json } = await request(LEAGUES_URL, { policy: 'leagues' });

  // The endpoint lists every platform realm (pc, xbox, sony), so the same league
  // appears three times. Keep the PC realm and de-duplicate by id.
  const seen = new Set();
  const list = [];
  for (const league of json.result || []) {
    if (league.realm && league.realm !== 'pc') continue;
    if (!league.id || seen.has(league.id)) continue;
    seen.add(league.id);
    list.push({ id: league.id, text: league.text || league.id, realm: league.realm || 'pc' });
  }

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
      // Modern fetch responses describe mods as objects ({description, hash, …}).
      const text =
        typeof line === 'string' ? line : String(line?.description ?? line?.text ?? '');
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

/**
 * Unique tooltips do not print tier ranges, but trade listings carry the exact
 * affix magnitude range. After the first search, attach those bounds to the
 * filters so the UI can show an exact two-handle range (no ±30% extension).
 */
function augmentUniqueRanges(filters, entries) {
  const ranges = new Map();
  const groups = ['implicitMods', 'explicitMods', 'craftedMods', 'fracturedMods', 'enchantMods'];
  for (const entry of entries || []) {
    const item = entry.item || {};
    for (const group of groups) {
      for (const mod of item[group] || []) {
        const hash = String(mod.hash || '').replace(/^stat\./, '');
        if (!hash) continue;
        const parts = [mod, ...(Array.isArray(mod.mods) ? mod.mods : [])];
        for (const part of parts) {
          for (const magnitude of part.magnitudes || []) {
            const rawMin = Number(magnitude.min);
            const rawMax = Number(magnitude.max);
            if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) continue;
            const min = Math.min(rawMin, rawMax);
            const max = Math.max(rawMin, rawMax);
            const current = ranges.get(hash);
            ranges.set(hash, {
              min: current ? Math.min(current.min, min) : min,
              max: current ? Math.max(current.max, max) : max
            });
          }
        }
      }
    }
  }
  for (const filter of filters) {
    const range = ranges.get(filter.id);
    if (!range || filter.range) continue;
    const min = Math.round(range.min);
    const max = Math.round(range.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) continue;
    filter.doubleRange = true;
    filter.bounds = { roll: filter.min, min, max };
    filter.range = { min, max, tierMin: min, tierMax: max, exact: true };
    // First fetch: start with the whole exact band. Later searches must keep the
    // player's chosen handles.
    if (!Number.isFinite(filter.max)) {
      filter.min = min;
      filter.max = max;
    }
  }
}

function mapListing(entry, userModsByText) {  const listing = entry.listing || {};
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
    { match: /maximum Life/i, weight: 1 },
    { match: /total Elemental Resistance/i, weight: 1 },
    { match: /Spell Suppression/i, weight: 0.9 },
    { match: /increased Armour|increased Evasion|maximum Energy Shield|increased Energy Shield/i, weight: 0.85 },
    { match: /Movement Speed/i, weight: 0.85 },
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
    { match: /to Level of all .*Skill Gems/i, weight: 1 },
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
  const scored = grouped
    // Viscera are nothing but an implicit roll, so the implicit is the stat to price.
    .filter((group) => archetype === 'viscera' || !group.mods.every((mod) => mod.type === 'implicit'))
    // Map mods can be numberless (chilled ground, charge stealing) and still change
    // what the map is; keep them as presence filters.
    .filter((group) => archetype === 'map' || group.roll > 0 || group.bounds)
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
function groupFilters(resolutions, stats) {
  const groups = new Map();
  let explicitIndex = 0;

  for (const { mod, stat } of resolutions) {
    if (!stat) continue;

    const pseudo = pseudoFor(stat.text);
    const pseudoId = pseudo && stats.byId.has(pseudo.id) ? pseudo.id : null;
    const usePseudo = Boolean(pseudoId);
    const factor = usePseudo ? pseudo.factor : 1;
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
        mods: []
      };
      groups.set(id, group);
    }

    // "Adds 4 to 73 Lightning Damage" is one stat whose trade value is the
    // average roll (this is how the site compares it), not the high number.
    const roll = mod.values.length
      ? Math.floor(mod.values.reduce((sum, value) => sum + value, 0) / mod.values.length)
      : 0;
    // A multi-element resistance counts once per element in the total.
    group.rolls.push(roll * factor);
    if (mod.bounds) group.bands.push({ min: mod.bounds.min * factor, max: mod.bounds.max * factor });
    group.mods.push(mod);
  }

  const list = [...groups.values()];
  for (const group of list) {
    group.fractured = group.mods.length > 0 && group.mods.every((mod) => mod.type === 'fractured');
    group.implicitOnly = group.mods.length > 0 && group.mods.every((mod) => mod.type === 'implicit');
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
/**
 * Two-handled range for non-unique affixes. The handles start one "few digits"
 * outside the rolled tier and may travel 30% of that tier farther out on each
 * side, so a player can include the neighbouring tiers without typing values.
 * Uniques keep the old single-minimum behaviour (their name/base is the filter).
 */
function statRange(group, item) {
  if (!group.bounds || group.heist || group.cluster) return null;
  const tierMin = Math.round(group.bounds.min);
  const tierMax = Math.round(group.bounds.max);
  if (!Number.isFinite(tierMin) || !Number.isFinite(tierMax)) return null;
  if (item.rarity === 'unique') {
    // A unique's affix band is fixed; do not let the handles leave it.
    return {
      min: tierMin,
      max: tierMax,
      floor: tierMin,
      ceil: tierMax,
      tierMin,
      tierMax,
      exact: true
    };
  }
  const span = Math.max(1, Math.abs(tierMax - tierMin));
  const pad = Math.max(1, Math.round(span * 0.1));
  const domainPad = Math.max(pad, Math.round(span * 0.3));
  return {
    min: tierMin - pad,
    max: tierMax + pad,
    floor: tierMin - domainPad,
    ceil: tierMax + domainPad,
    tierMin,
    tierMax,
    exact: false
  };
}

function groupMin(group, item, mins, margin, rangeMin) {  const override = mins && mins[group.id];
  if (Number.isFinite(override)) return Math.round(override);

  // Numberless mods (e.g. "Increases and Reductions to your Evasion Rating …")
  // are presence filters: no threshold at all.
  if (!group.roll && !group.bounds) return null;

  // "This affix band and better": the lowest roll of the tier the item rolled.
  // Anything worse than the tier's floor is excluded, anything at or above it
  // (same tier or better tiers) is included.
  if (group.bounds) return group.bounds.min;
  if (rangeMin) return null;

  if (group.pseudo) return Math.max(1, Math.round(group.roll * 0.85));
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

async function runSearch(item, specs, league, category, options = {}) {
  const body = options.body || buildQuery(item, specs, { category, ...options });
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
 * Live buy-side offers: "chaos (or divine) that I pay" for "the item I want". Each
 * offer is a seller's asking price per unit; the cheapest is the buy price.
 */
async function liveBuyOffers({ league, wantId, payId, cacheDir }) {
  const key = `${league}|${wantId}|${payId}`;
  const cached = offerCache.get(key);
  if (cached && Date.now() - cached.at < OFFER_CACHE_MS) return cached.result;

  const { json } = await request(
    `https://www.pathofexile.com/api/trade/exchange/${encodeURIComponent(league)}`,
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
        account: entry.listing?.account?.name || null
      });
    }
  }
  offers.sort((a, b) => a.unit - b.unit);

  const result = { offers, total: typeof json.total === 'number' ? json.total : offers.length };
  offerCache.set(key, { at: Date.now(), result });
  return result;
}

async function priceCurrency(item, { league, cacheDir, onProgress = () => {} } = {}) {
  const name = item.baseType || item.name;
  const [id, meta] = await Promise.all([
    currencyIdFor(name, { cacheDir }),
    currencyMetaFor(name, { cacheDir })
  ]);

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
    url: `https://www.pathofexile.com/trade/exchange/${encodeURIComponent(league || '')}`,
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
    const iconMap = await loadCurrencyIcons({ cacheDir });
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
    const ninja = await ninjaPrice(name, { league, cacheDir, itemClass: item.itemClass });
    if (ninja) {
      // Names and icons come from GGG's static data (the same images the trade site
      // uses); ninja only exposes slugs.
      let icons = {};
      let names = {};
      try {
        const [staticData, resolvedIcons] = await Promise.all([
          loadStaticData({ cacheDir }),
          loadCurrencyIcons({ cacheDir }).catch(() => ({}))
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

      return {
        ...base,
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

  // 2. Live bulk exchange needs a trade id the exchange knows.
  if (!meta || !id) {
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
      const live = await liveBuyOffers({ league, wantId: id, payId, cacheDir });
      if (!live.offers.length) continue;
      // The cheapest five are a fair range; a single joke listing should not
      // stretch it.
      const shown = live.offers.slice(0, 5);
      return {
        ...base,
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
async function priceWithBody(item, { body, meta = {}, league, cacheDir, onProgress = () => {} } = {}) {
  const base = {
    ok: true,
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
    search = await runSearch(item, [], league, null, { body });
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

  const result = {
    ...base,
    total: typeof search.total === 'number' ? search.total : 0,
    url: tradeUrl(league, search.id)
  };

  const ids = (search.result || []).slice(0, FETCH_BATCH);
  if (!ids.length) return { ...result, listings: [] };

  onProgress('fetch');
  const fetchKey = TtlCache.key('fetch', search.id, ids);
  let fetched = fetchCache.get(fetchKey);
  if (!fetched) {
    try {
      const { json } = await request(
        `https://www.pathofexile.com/api/trade/fetch/${ids.join(',')}?query=${encodeURIComponent(search.id)}`,
        { policy: FETCH_POLICY }
      );
      fetched = fetchCache.set(fetchKey, json);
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
  }

  const listings = (fetched.result || []).map((entry) => mapListing(entry, new Map())).filter(Boolean);
  try {
    const icons = await loadCurrencyIcons({ cacheDir });
    for (const listing of listings) {
      listing.price.icon = icons[listing.price.currency] || null;
    }
  } catch {
    /* text-only prices are fine */
  }

  return { ...result, cached: Boolean(search.__cached), listings };
}

async function priceGem(item, { league, cacheDir, onProgress = () => {} } = {}) {
  return priceWithBody(item, {
    league,
    cacheDir,
    onProgress,
    body: { query: buildGemQuery(item), sort: { price: 'asc' } },
    meta: {
      category: 'gem',
      gem: {
        level: Number.isFinite(item.gemLevel) ? item.gemLevel : null,
        maxLevel: Boolean(item.gemLevelMax),
        quality: Number.isFinite(item.quality) ? item.quality : null,
        corrupted: Boolean(item.corrupted),
        transfigured: Boolean(item.gemTransfigured)
      }
    }
  });
}

async function priceWombgift(item, { league, cacheDir, onProgress = () => {} } = {}) {
  return priceWithBody(item, {
    league,
    cacheDir,
    onProgress,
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

async function priceMap(item, { league, cacheDir, onProgress = () => {} } = {}) {
  return priceWithBody(item, {
    league,
    cacheDir,
    onProgress,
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

async function priceCheck({
  itemText,
  league,
  cacheDir,
  onProgress = () => {},
  enabledIds,
  widenLevel = 0,
  mins = {},
  exactBase,
  fracturedOnly = false,
  corruptedOnly = false,
  fromOcr = false,
  maxs = {}
}) {
  const parsed = parseItem(itemText);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };

  const item = parsed.item;
  const dust = item.rarity === 'unique' ? uniqueDust(item) : null;
  // Mercenary Warrants print "Item Class: Map Fragments", but they are searched as
  // items (skill/support filters), not bulk currency. Check this before the fragment
  // routing below, which would otherwise swallow every warrant.
  const isWarrant = isMercenaryWarrant(item);
  if (item.rarity === 'gem') {
    return priceGem(item, { league, cacheDir, onProgress });
  }
  if (/^wombgifts$/i.test(item.itemClass || '')) {
    return priceWombgift(item, { league, cacheDir, onProgress });
  }
  // Maps go through the stat pipeline like any other item: their mods are the price.
  // (priceMap remains for anything that still needs a body without stats.)
  if (shouldPriceAsCurrency(item)) {
    return priceCurrency(item, { league, cacheDir, onProgress });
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
  const stats = await loadStats({ cacheDir });

  if (isClusterJewel(item)) {
    const plan = buildClusterPlan(item, stats, { enabledIds, mins, maxs });
    return priceWithBody(item, {
      league,
      cacheDir,
      onProgress,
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
      const items = await loadItems({ cacheDir });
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
  const resolutions = isWarrant
    ? []
    : item.mods
        .filter((mod) => !mod.unscalable)
        .map((mod) => ({
          mod,
          stat: resolveMod(mod, stats.index, mod.type, { preferLocal: isEquipment(item.itemClass) })
        }));

  if (isWarrant) {
    for (const mod of mercenaryMods(item, stats)) {
      resolutions.push({
        mod,
        stat: { id: mod.mercenaryId, text: mod.text, type: 'mercenary', confidence: 'exact' }
      });
    }
  }

  const grouped = groupFilters(resolutions, stats);
  const heistGroups = blueprintGroups(item);
  grouped.push(...heistGroups);

  // undefined = first look at this item, so tick the valuable rows; an explicit
  // array (even empty) is the user's own choice. Only rares get defaults: a
  // unique is identified by its name and a magic base by its base type, and one
  // mod roll would collapse either market.
  const viscera = /^viscera$/i.test(item.itemClass || '');
  const isMap = /^maps$/i.test(item.itemClass || '');
  // A normal item with explicit mods is a grown/crafted base (Simplex Amulet from a
  // Wombgift, for example); its explicit rolls are what the market prices.
  const grownBase = item.rarity === 'normal' && item.mods.some((mod) => mod.type === 'explicit');
  const rolledMap = isMap && item.mods.some((mod) => mod.type === 'explicit');
  const defaultIds =
    enabledIds === undefined
      ? item.rarity === 'rare' || viscera || grownBase || rolledMap
        ? defaultEnabledIds(grouped, item, isMap ? 2 : 4)
        : []
      : enabledIds;
  // Support gems follow their skill in the clipboard when it prints links, but the
  // order is not guaranteed; never drop a support from the query because its skill
  // is unticked — the user's ticks are the truth.
  const active = grouped.filter((group) => defaultIds.includes(group.id));
  const unmatched = resolutions.filter((entry) => !entry.stat);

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
      ? item.rarity === 'magic' || item.rarity === 'normal'
      : Boolean(exactBase);
  const category = item.rarity === 'unique' ? null : categoryFor(item.itemClass, item.visceraSlot);
  const searchOptions = { exactBase: useExactBase, fracturedOnly, corruptedOnly };
  const specs = [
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
    ...attempt.mods.map((group) => {
      const range = attempt.rangeMin ? null : statRange(group, item);
      const min = Number.isFinite(mins[group.id])
        ? Math.round(mins[group.id])
        : range
          ? range.min
          : groupMin(group, item, mins, attempt.margin, attempt.rangeMin);
      const max = Number.isFinite(maxs[group.id])
        ? Math.round(maxs[group.id])
        : range
          ? range.max
          : null;
      // Timeless jewels are identified by their seed; a range would mix outcomes.
      if (/^explicit\.pseudo_timeless_jewel_/.test(group.id)) {
        return { id: group.id, min: group.roll, max: group.roll };
      }
      return { id: group.id, min, max };
    })
  ];

  // Built before the search so a rate-limited check still shows the item and its
  // stats instead of a bare error card.
  const filters = grouped.map((group) => {
    const roll = group.roll;
    const range = statRange(group, item);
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
      tier: group.tier,
      pseudo: group.pseudo,
      implicit: group.heist ? false : group.mods.every((mod) => mod.type === 'implicit'),
      fractured: group.heist ? false : group.mods.every((mod) => mod.type === 'fractured'),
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
        : Number.isFinite(mins[group.id])
          ? Math.round(mins[group.id])
          : range
            ? range.min
            : groupMin(group, item, mins, attempt.margin, attempt.rangeMin),
      max: Number.isFinite(maxs[group.id])
        ? Math.round(maxs[group.id])
        : range
          ? range.max
          : null,
      doubleRange: Boolean(range),
      range: range
        ? {
            min: range.floor,
            max: range.ceil,
            tierMin: range.tierMin,
            tierMax: range.tierMax,
            exact: Boolean(range.exact)
          }
        : null,
      bounds
    };
  });

  const preview = {
    ok: false,
    reason: 'rate-limited',
    retryAfter: rateLimitedSeconds,
    message: `Rate limited by GGG — ${rateLimitedSeconds}s to go.`,
    item,
    league,
    isWarrant,
    dust,
    filters
  };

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
  let appliedSpecs = specs;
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

  if (
    (search.total || 0) === 0 &&
    item.rarity === 'unique' &&
    !item.unidentified &&
    item.baseType &&
    fallbackBudget()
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
  const url = tradeUrl(league, search.id);

  // Only the filters that actually ran stay ticked, and explicit values win.
  for (const filter of filters) {
    filter.enabled = filter.enabled && appliedIds.has(filter.id);
    if (usedMins.has(filter.id)) filter.min = usedMins.get(filter.id);
  }

  const ids = (search.result || []).slice(0, FETCH_BATCH);
  const base = {
    ok: true,
    item,
    league,
    dust,
    category,
    isWarrant,
    reducedFrom: appliedSpecs.length < specs.length ? specs.length : null,
    statusOption: 'available',
    offlineFallback,
    exactBase: useExactBase,
    fractured: Boolean(item.fractured),
    fracturedOnly: Boolean(fracturedOnly),
    corruptedOnly: Boolean(corruptedOnly),
    filters,
    unmatched: unmatched.map((entry) => entry.mod.text),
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
  const fetchKey = TtlCache.key('fetch', search.id, ids);
  let fetched = fetchCache.get(fetchKey);
  const cachedFetch = Boolean(fetched);

  if (!fetched) {
    try {
      const { json } = await request(
        `https://www.pathofexile.com/api/trade/fetch/${ids.join(',')}?query=${encodeURIComponent(search.id)}`,
        { policy: FETCH_POLICY }
      );
      fetched = fetchCache.set(fetchKey, json);
    } catch (error) {
      if (error.code === 'rate-limited') return rateLimitPreview(error);
      throw error;
    }
  }

  const userModsByText = modsByText(item.mods.map((mod) => ({ text: mod.text })));
  if (item.rarity === 'unique') augmentUniqueRanges(filters, fetched.result || []);
  const listings = (fetched.result || [])
    .map((entry) => mapListing(entry, userModsByText))
    .filter(Boolean);

  // Currency icons come from GGG's static data (the same images the trade site
  // uses); a failure here must not break the price list.
  try {
    const icons = await loadCurrencyIcons({ cacheDir });
    for (const listing of listings) {
      listing.price.icon = icons[listing.price.currency] || null;
    }
  } catch {
    /* text-only prices are fine */
  }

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
  liveBuyOffers,
  getLeagues,
  unsupportedKind,
  buildGemQuery,
  buildMapQuery,
  resolveLeague,
  pickDefaultLeague,
  mapListing,
  widenSteps,
  probeScopes,
  groupFilters,
  mercenaryMods,
  defaultEnabledIds,
  archetypeFor
};
