'use strict';

/**
 * Local Item & Modifier Matrix engine.
 *
 * Reads the SQLite matrix and answers three questions without any network call:
 *   1. what base is this?
 *   2. which unique candidates match its complete stat set?
 *   3. what domain/slot role does each stat belong to?
 *
 * Enrichment never changes parsed text, values, bounds or the mod list.
 */

const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { normalizeStat } = require('./normalize');

const PACKED_DB = path.join(__dirname, '..', '..', '..', '..', 'data', 'poe1', 'db', 'sarn-poe1.sqlite');
const UNPACKED_DB = PACKED_DB.replace('app.asar', 'app.asar.unpacked');
const DEFAULT_DB = fs.existsSync(UNPACKED_DB) ? UNPACKED_DB : PACKED_DB;
const PACKED_POE2_DB = path.join(__dirname, '..', '..', '..', '..', 'data', 'poe2', 'db', 'sarn-poe2.sqlite');
const UNPACKED_POE2_DB = PACKED_POE2_DB.replace('app.asar', 'app.asar.unpacked');
const POE2_DB = fs.existsSync(UNPACKED_POE2_DB) ? UNPACKED_POE2_DB : PACKED_POE2_DB;
const DB_FILES = { poe1: DEFAULT_DB, poe2: POE2_DB };
const GEM_VARIANTS = {
  poe1: path.join(__dirname, '..', '..', '..', '..', 'data', 'poe1', 'gem-variants.json'),
  poe2: path.join(__dirname, '..', '..', '..', '..', 'data', 'poe2', 'gem-variants.json')
};
const gemVariantsCache = new Map();

function loadGemVariants(game) {
  if (gemVariantsCache.has(game)) return gemVariantsCache.get(game);
  let rows = [];
  try {
    const file = GEM_VARIANTS[game];
    if (file && fs.existsSync(file)) rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    rows = [];
  }
  if (!Array.isArray(rows)) rows = [];
  gemVariantsCache.set(game, rows);
  return rows;
}
const UNIQUE_CATALOG = path.join(path.dirname(DEFAULT_DB), 'unique-catalog.json');

const DOMAIN_PRIORITY = [
  'socketed_gem_or_rune',
  'foulborn',
  'synthesised_implicit',
  'corrupted_implicit',
  'delve_implicit',
  'base_implicit',
  'fractured',
  'crafted',
  'veiled',
  'enchant',
  'scourge',
  'eldritch_searing',
  'eldritch_eater',
  'cluster_notable',
  'cluster_enchant',
  'explicit_prefix',
  'explicit_suffix',
  'unique_explicit',
  'unknown_unclassified'
];

function cleanBaseName(name) {
  return String(name || '').replace(/^(?:Vestigial|Foulborn)\s+/i, '').trim();
}

function chooseDomain(candidates, context = {}) {
  if (!candidates.length) return null;
  if (/^Socketed Gems are Supported by/i.test(context.text || '')) {
    return candidates.find((candidate) => candidate.code === 'socketed_gem_or_rune') || candidates[0];
  }
  if (context.variant === 'foulborn') {
    // Only a Foulborn-exclusive template is labelled Foulborn. Ordinary stats
    // that also exist in the normal explicit pool stay explicit.
    const foulborn = candidates.find((candidate) => candidate.code === 'foulborn' || candidate.origin === 'ModFoulborn');
    const explicit = candidates.find(
      (candidate) => candidate.code === 'explicit_prefix' || candidate.code === 'explicit_suffix'
    );
    if (foulborn && !explicit) return foulborn;
  }
  if (context.type === 'implicit') {
    // An uncorrupted item's implicit is its base implicit. A corruption implicit
    // only wins when the item is actually corrupted (or no base implicit exists).
    if (context.corrupted) {
      const corrupted = candidates.find((candidate) => candidate.code === 'corrupted_implicit');
      if (corrupted) return corrupted;
    }
    const base = candidates.find((candidate) => candidate.code === 'base_implicit');
    if (base) return base;
    const implicit = candidates.find((candidate) => candidate.kind === 'implicit');
    if (implicit) return implicit;
  }
  if (context.type === 'fractured') {
    const fractured = candidates.find((candidate) => candidate.code === 'fractured');
    if (fractured) return fractured;
  }
  if (context.type === 'crafted') {
    const crafted = candidates.find((candidate) => candidate.code === 'crafted');
    if (crafted) return crafted;
  }
  if (context.type === 'enchant') {
    const enchant = candidates.find((candidate) => candidate.code === 'enchant');
    if (enchant) return enchant;
  }
  if (context.type === 'explicit' || context.type === 'prefix' || context.type === 'suffix') {
    const explicit = candidates.find(
      (candidate) =>
        candidate.code === 'explicit_prefix' ||
        candidate.code === 'explicit_suffix' ||
        candidate.code === 'unique_explicit'
    );
    if (explicit) return explicit;
  }
  return [...candidates].sort(
    (a, b) => DOMAIN_PRIORITY.indexOf(a.code) - DOMAIN_PRIORITY.indexOf(b.code)
  )[0];
}

function expectedTradeType(domain) {
  if (domain === 'crafted') return 'crafted';
  if (domain === 'fractured') return 'fractured';
  if (domain.includes('implicit')) return 'implicit';
  if (domain === 'enchant') return 'enchant';
  if (domain === 'scourge') return 'scourge';
  return 'explicit';
}

function pickTradeStat(stats, domain) {
  if (!stats || !stats.length) return null;
  const wanted = expectedTradeType(domain);
  return stats.find((stat) => stat.stat_type === wanted) || stats[0];
}

function refineCandidate(chosen, candidates, context) {
  const sameDomain = candidates.filter((candidate) => candidate.code === chosen.code);
  if (!sameDomain.length) return chosen;
  const wantedTrade = chosen.code === 'crafted'
    ? 'crafted'
    : chosen.code === 'fractured'
      ? 'fractured'
      : chosen.code.includes('implicit')
        ? 'implicit'
        : 'explicit';
  const originPriority = {
    explicit_prefix: ['ModExplicit', 'ModItem', 'ModItemExclusive'],
    explicit_suffix: ['ModExplicit', 'ModItem', 'ModItemExclusive'],
    unique_explicit: ['ModItemExclusive', 'ModItem', 'ModExplicit', 'ModImplicit'],
    base_implicit: ['ModImplicit'],
    foulborn: ['ModFoulborn'],
    socketed_gem_or_rune: ['ModFoulborn', 'ModExplicit', 'ModItem'],
    cluster_notable: ['ModJewelCluster'],
    cluster_enchant: ['ModJewelCluster']
  }[chosen.code] || [];
  const score = (candidate) => {
    let value = 0;
    if (candidate.statIds.some((stat) => stat.stat_type === wantedTrade)) value += 10;
    const originIndex = originPriority.indexOf(candidate.origin);
    if (originIndex >= 0) value += 5 - originIndex;
    if (context.variant === 'foulborn' && candidate.origin === 'ModFoulborn') value += 2;
    return value;
  };
  return [...sameDomain].sort((a, b) => score(b) - score(a))[0];
}

class MatrixEngine {
  constructor(dbFile = DEFAULT_DB) {
    this.dbFile = dbFile;
    this.game = path.resolve(dbFile) === path.resolve(POE2_DB) ? 'poe2' : 'poe1';
    this.db = new DatabaseSync(dbFile, { readOnly: true });
    this.db.exec('PRAGMA mmap_size = 268435456; PRAGMA cache_size = -32768; PRAGMA temp_store = MEMORY;');
    this.cache = new Map();
    this.baseSearchRows = null;
    this.uniqueSearchRows = null;
    this.influenceLabelRows = null;
  }

  close() {
    this.db.close();
  }

  meta() {
    return Object.fromEntries(
      this.db.prepare('SELECT key, value FROM dataset_meta').all().map((row) => [row.key, row.value])
    );
  }

  base(name) {
    const cleaned = cleanBaseName(name);
    if (!cleaned) return null;
    const key = `base:${cleaned.toLowerCase()}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const row = this.db
      .prepare(
        `SELECT b.*, c.name AS class_name
         FROM item_bases b LEFT JOIN item_classes c ON c.id = b.class_id
         WHERE b.game_id = ? AND b.name = ? COLLATE NOCASE
         ORDER BY b.id LIMIT 1`
      )
      .get(this.game, cleaned);
    const value = row
      ? {
          ...row,
          tags: JSON.parse(row.tags_json || '{}'),
          properties: JSON.parse(row.properties_json || '{}'),
          influenceTags: JSON.parse(row.influence_tags_json || '{}')
        }
      : null;
    this.cache.set(key, value);
    return value;
  }

  rarityRules(category = 'general') {
    return this.db
      .prepare('SELECT * FROM rarity_slot_rules WHERE game_id = ? AND item_category = ?')
      .all(this.game, category)
      .map((row) => ({ ...row }));
  }

  pools(baseId) {
    return this.db
      .prepare('SELECT pool, domain_code, mod_count FROM base_mod_pools WHERE base_id = ? ORDER BY pool, domain_code')
      .all(baseId);
  }

  classify(text, context = {}) {
    const normalized = normalizeStat(text);
    if (!normalized) {
      return {
        normalized: '',
        domain: 'unknown_unclassified',
        domainLabel: 'Unknown / unclassified',
        kind: 'unknown',
        confidence: 'none',
        candidates: []
      };
    }
    const rows = this.db
      .prepare(
        `SELECT m.id AS modifier_id, m.key, m.origin, m.type, m.affix, m.influence, m.multi_roll,
                d.code, d.label, d.kind
         FROM modifier_texts mt
         JOIN modifiers m ON m.id = mt.modifier_id
         JOIN modifier_domains d ON d.id = m.domain_id
         WHERE mt.normalized = ?
         LIMIT 80`
      )
      .all(normalized);
    if (!rows.length) {
      return {
        normalized,
        domain: 'unknown_unclassified',
        domainLabel: 'Unknown / unclassified',
        kind: 'unknown',
        confidence: 'none',
        candidates: []
      };
    }
    const candidates = rows.map((row) => ({
      modifierId: row.modifier_id,
      key: row.key,
      origin: row.origin,
      type: row.type,
      affix: row.affix,
      influence: row.influence,
      multiRoll: Boolean(row.multi_roll),
      code: row.code,
      label: row.label,
      kind: row.kind,
      statIds: this.db
        .prepare('SELECT stat_id, stat_text, stat_type FROM modifier_trade_stats WHERE modifier_id = ?')
        .all(row.modifier_id)
    }));
    const chosenBase = chooseDomain(candidates, { ...context, text });
    const chosen = refineCandidate(chosenBase, candidates, { ...context, text });
    const wantedType = expectedTradeType(chosen.code);
    const canonicalText = normalized;
    const canonical = this.db
      .prepare(
        `SELECT stat_id, stat_text, stat_type FROM trade_stat_texts
         WHERE normalized = ? AND stat_type = ?
         ORDER BY id LIMIT 1`
      )
      .get(canonicalText, wantedType);
    const tradeStat = canonical || pickTradeStat(chosen.statIds, chosen.code);
    return {
      normalized,
      modifierId: chosen.modifierId,
      key: chosen.key,
      origin: chosen.origin,
      domain: chosen.code,
      domainLabel: chosen.label,
      kind: chosen.kind,
      affix: chosen.affix,
      influence: chosen.influence,
      multiRoll: chosen.multiRoll,
      confidence: 'exact',
      tradeStat,
      tradeStats: chosen.statIds,
      candidates
    };
  }

  uniqueCandidates(item, statTexts) {
    const base = this.base(item.baseType);
    const uniqueStats = new Set(statTexts.map(normalizeStat).filter(Boolean));
    const byId = base
      ? this.db
          .prepare(
            `SELECT u.id, u.name, b.name AS base_name
             FROM unique_items u LEFT JOIN item_bases b ON b.id = u.base_id
             WHERE u.base_id = ?`
          )
          .all(base.id)
      : [];
    const byNameMatches = item.name
      ? this.db
          .prepare(
            `SELECT u.id, u.name, b.name AS base_name
             FROM unique_items u LEFT JOIN item_bases b ON b.id = u.base_id
             WHERE u.name = ? COLLATE NOCASE`
          )
          .all(item.name)
      : [];
    const rows = [...byId, ...byNameMatches];
    const byName = new Map();
    for (const row of rows) {
      if (!byName.has(row.id)) {
        byName.set(row.id, {
          id: row.id,
          name: row.name,
          base: row.base_name || item.baseType || '',
          signatures: new Set(),
          score: 0,
          hits: 0,
          precision: 0,
          recall: 0
        });
      }
    }
    const signatureQuery = this.db.prepare('SELECT normalized FROM unique_signatures WHERE unique_id = ?');
    for (const candidate of byName.values()) {
      for (const row of signatureQuery.all(candidate.id)) candidate.signatures.add(row.normalized);
    }
    for (const candidate of byName.values()) {
      if (!candidate.signatures.size || !uniqueStats.size) continue;
      let hits = 0;
      for (const stat of uniqueStats) if (candidate.signatures.has(stat)) hits += 1;
      candidate.hits = hits;
      candidate.precision = hits / uniqueStats.size;
      candidate.recall = hits / candidate.signatures.size;
      candidate.score = candidate.precision * 0.85 + Math.min(candidate.recall, 0.15);
      if (item.name && item.name.toLowerCase() === candidate.name.toLowerCase()) candidate.score += 0.03;
    }
    return [...byName.values()].sort((a, b) => b.score - a.score).slice(0, 12);
  }

  searchUniques(query, limit = 16) {
    const text = String(query || '').trim().toLowerCase();
    if (text.length < 2) return [];
    const capped = Math.max(1, Math.min(30, Number(limit) || 16));
    if (!this.uniqueSearchRows) {
      this.uniqueSearchRows = this.db
        .prepare(
          `SELECT u.id, u.name, b.name AS base_name, c.name AS class_name,
                  EXISTS(SELECT 1 FROM unique_variants v
                         WHERE v.unique_id = u.id AND lower(v.label) = 'current') AS has_current
           FROM unique_items u
           LEFT JOIN item_bases b ON b.id = u.base_id
           LEFT JOIN item_classes c ON c.id = b.class_id`
        )
        .all()
        .map((row) => ({
          id: row.id,
          name: row.name,
          base: row.base_name || '',
          class: row.class_name || '',
          nameLower: String(row.name || '').toLowerCase(),
          baseLower: String(row.base_name || '').toLowerCase(),
          hasCurrent: Boolean(row.has_current)
        }));
    }
    const rank = (row) =>
      row.nameLower === text
        ? 0
        : row.nameLower.startsWith(text)
          ? 1
          : row.nameLower.includes(text)
            ? 2
            : row.baseLower.includes(text)
              ? 3
              : -1;
    const results = this.uniqueSearchRows
      .map((row) => ({ row, rank: rank(row) }))
      .filter((entry) => entry.rank >= 0)
      .sort((a, b) => a.rank - b.rank || a.row.name.localeCompare(b.row.name))
      .slice(0, capped)
      .map(({ row }) => ({
        id: row.id,
        name: row.name,
        base: row.base,
        class: row.class,
        hasCurrent: row.hasCurrent
      }));
    const seen = new Set(results.map((row) => `${row.name}\u0000${row.base}`));
    if (this.game === 'poe1') {
      for (const [index, entry] of uniqueCatalog().entries()) {
        if (results.length >= capped) break;
        const key = `${entry.name}\u0000${entry.base}`;
        if (seen.has(key)) continue;
        if (!String(entry.name).toLowerCase().includes(text) && !String(entry.base).toLowerCase().includes(text)) {
          continue;
        }
        seen.add(key);
        results.push({
          id: -(index + 1),
          name: entry.name,
          base: entry.base,
          class: entry.class,
          hasCurrent: true
        });
      }
    }
    return results.slice(0, capped);
  }

  /**
   * Everything the manual item editor needs for one unique: current and legacy
   * variants, the base each variant uses, and only that variant's modifier rows.
   */
  manualUnique(uniqueId) {
    if (Number(uniqueId) < 0) {
      if (this.game !== 'poe1') return null;
      const entry = uniqueCatalog()[-Number(uniqueId) - 1];
      if (!entry) return null;
      return {
        id: Number(uniqueId),
        name: entry.name,
        base: entry.base,
        class: entry.class,
        variants: [
          {
            id: null,
            label: 'Current',
            current: true,
            base: entry.base,
            fixed: false,
            mods: []
          }
        ]
      };
    }
    const unique = this.db
      .prepare(
        `SELECT u.id, u.name, b.name AS base_name, c.name AS class_name
         FROM unique_items u
         LEFT JOIN item_bases b ON b.id = u.base_id
         LEFT JOIN item_classes c ON c.id = b.class_id
         WHERE u.id = ?`
      )
      .get(uniqueId);
    if (!unique) return null;

    const variants = this.db
      .prepare(`SELECT id, label, definition FROM unique_variants WHERE unique_id = ? ORDER BY id`)
      .all(uniqueId);
    const baseNames = new Set(
      this.db.prepare('SELECT name FROM item_bases').all().map((row) => row.name.toLowerCase())
    );
    const rowQuery = this.db.prepare(
      `SELECT id, variant_id, text, normalized, implicit, multi_roll, condition,
              min_value, max_value, parts_json, variant_tag, variable
       FROM unique_mods WHERE unique_id = ? AND (? IS NULL OR variant_id = ?)
       ORDER BY id`
    );

    const build = (variant, fallbackRows) => {
      const rows = (fallbackRows || rowQuery.all(uniqueId, variant.id, variant.id)).filter(
        (row) => !baseNames.has(String(row.text || '').toLowerCase())
      );
      const baseRow = (fallbackRows || rowQuery.all(uniqueId, variant.id, variant.id)).find((row) =>
        baseNames.has(String(row.text || '').toLowerCase())
      );
      const seen = new Set();
      const alternativesByNorm = new Map();
      for (const row of rows) {
        const alternatives = alternativesByNorm.get(row.normalized) || [];
        const key = `${row.text}|${row.condition || ''}|${row.parts_json || ''}`;
        if (!alternatives.some((entry) => entry.key === key)) {
          alternatives.push({
            key,
            text: row.text,
            condition: row.condition || null,
            minValue: row.min_value,
            maxValue: row.max_value
          });
        }
        alternativesByNorm.set(row.normalized, alternatives);
      }
      const mods = [];
      for (const row of rows) {
        const key = `${row.normalized}|${row.condition || ''}|${row.parts_json || ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        mods.push({
          id: row.id,
          text: row.text,
          normalized: row.normalized,
          implicit: Boolean(row.implicit),
          multiRoll: Boolean(row.multi_roll),
          condition: row.condition || null,
          minValue: row.min_value,
          maxValue: row.max_value,
          parts: (() => {
            try {
              const parsed = JSON.parse(row.parts_json || '[]');
              return Array.isArray(parsed) ? parsed : [];
            } catch {
              return [];
            }
          })(),
          alternatives: (alternativesByNorm.get(row.normalized) || []).map(({ key: _key, ...entry }) => entry),
          variable: Boolean(row.variable)
        });
      }
      const label = variant.label || 'Current';
      return {
        id: variant.id,
        label,
        current: /^current$/i.test(label),
        base: baseRow ? baseRow.text : unique.base_name,
        fixed: mods.length > 0 && mods.every((mod) => !mod.variable),
        mods
      };
    };

    const list = variants.length
      ? variants.map((variant) => build(variant))
      : [build({ id: null, label: 'Current' }, rowQuery.all(uniqueId, null, null))];
    list.sort((a, b) => Number(b.current) - Number(a.current) || String(a.label).localeCompare(String(b.label)));
    return {
      id: unique.id,
      name: unique.name,
      base: unique.base_name,
      class: unique.class_name,
      variants: list
    };
  }

  searchBases(query, limit = 30) {
    const text = String(query || '').trim().toLowerCase();
    if (text.length < 2) return [];
    if (!this.baseSearchRows) {
      this.baseSearchRows = this.db
        .prepare(
          `SELECT b.id, b.name, c.name AS class_name
           FROM item_bases b LEFT JOIN item_classes c ON c.id = b.class_id
           WHERE c.name NOT IN ('Hidden Items','Quest Items','Atlas Upgrade Items')`
        )
        .all()
        .map((row) => ({
          id: row.id,
          name: row.name,
          class: row.class_name,
          lower: String(row.name || '').toLowerCase()
        }));
    }
    const capped = Math.max(1, Math.min(60, Number(limit) || 30));
    return this.baseSearchRows
      .map((row) => {
        const name = row.lower;
        const rank = name === text ? 0 : name.startsWith(text) ? 1 : name.includes(text) ? 2 : -1;
        return { row, rank };
      })
      .filter((entry) => entry.rank >= 0)
      .sort((a, b) => a.rank - b.rank || a.row.name.localeCompare(b.row.name))
      .slice(0, capped)
      .map(({ row }) => ({ id: row.id, name: row.name, class: row.class }));
  }

  influenceStatLabels() {
    if (this.influenceLabelRows) return this.influenceLabelRows;
    const labels = {
      eldritch_searing: 'searing',
      eldritch_eater: 'eater',
      influence_shaper: 'shaper',
      influence_elder: 'elder',
      influence_crusader: 'crusader',
      influence_redeemer: 'redeemer',
      influence_hunter: 'hunter',
      influence_warlord: 'warlord'
    };
    // A stat id can belong to several domains. Only label it as an influence
    // when every domain row for that id is the same influence; otherwise a
    // unique/base stat that happens to share the id would be mislabelled.
    const domainsByStat = new Map();
    try {
      const rows = this.db
        .prepare(
          `SELECT mts.stat_id, md.code
           FROM modifier_trade_stats mts
           JOIN modifiers m ON m.id = mts.modifier_id
           JOIN modifier_domains md ON md.id = m.domain_id`
        )
        .all();
      for (const row of rows) {
        const set = domainsByStat.get(row.stat_id) || new Set();
        set.add(row.code);
        domainsByStat.set(row.stat_id, set);
      }
    } catch {
      /* older database */
    }
    const map = new Map();
    for (const [statId, codes] of domainsByStat) {
      if (codes.size !== 1) continue;
      const label = labels[[...codes][0]];
      if (label) map.set(statId, label);
    }
    this.influenceLabelRows = map;
    return map;
  }

  uniqueImplicitTexts(name) {
    const normalized = String(name || '').trim().toLowerCase();
    if (!normalized) return new Set();
    try {
      return new Set(
        this.db
          .prepare(
            `SELECT DISTINCT m.text
             FROM unique_mods m
             JOIN unique_items u ON u.id = m.unique_id
             WHERE lower(u.name) = ? AND m.implicit = 1`
          )
          .all(normalized)
          .map((row) => normalizeStat(row.text))
      );
    } catch {
      return new Set();
    }
  }

  searchGems(query, limit = 30) {
    const text = String(query || '').trim().toLowerCase();
    if (text.length < 2) return [];
    const variants = loadGemVariants(this.game);
    const ranked = [];
    for (const entry of variants) {
      const name = entry.name.toLowerCase();
      if (!name.includes(text)) continue;
      const rank = name === text ? 0 : name.startsWith(text) ? 1 : 2;
      ranked.push({ rank, entry });
    }
    ranked.sort((a, b) => a.rank - b.rank || a.entry.name.localeCompare(b.entry.name));
    return ranked
      .slice(0, Math.max(1, Math.min(60, Number(limit) || 30)))
      .map(({ entry }) => ({ ...entry, kind: 'gem' }));
  }

  manualMods(query, limit = 30) {
    const text = String(query || '').trim().toLowerCase();
    if (text.length < 2) return [];
    return this.db
      .prepare(
        `SELECT mt.text, GROUP_CONCAT(DISTINCT d.code) AS domains
         FROM modifier_texts mt
         JOIN modifiers m ON m.id = mt.modifier_id
         JOIN modifier_domains d ON d.id = m.domain_id
         WHERE d.code IN (
           'explicit_prefix','explicit_suffix','base_implicit','fractured',
           'crafted','veiled','delve_implicit','scourge','eldritch_searing','eldritch_eater',
           'corrupted_implicit','desecrated','sanctified','rune','unique_explicit'
         )
           AND lower(mt.text) LIKE ?
         GROUP BY mt.text
         ORDER BY CASE WHEN lower(mt.text) = ? THEN 0 ELSE 1 END, mt.text
         LIMIT ?`
      )
      .all(`%${text}%`, text, Math.max(1, Math.min(60, Number(limit) || 30)))
      .map((row) => {
        const domains = String(row.domains || '').split(',').filter(Boolean);
        return {
          text: row.text,
          implicit: domains.includes('base_implicit'),
          domains
        };
      });
  }

  corruptionMods(query, limit = 40) {
    const text = String(query || '').trim().toLowerCase();
    const capped = Math.max(1, Math.min(80, Number(limit) || 40));
    const like = `%${text}%`;
    const rows = this.db
      .prepare(
        `SELECT m.id, mt.text, mt.normalized, m.tags_json
         FROM modifiers m
         JOIN modifier_domains d ON d.id = m.domain_id
         JOIN modifier_texts mt ON mt.modifier_id = m.id
         WHERE d.code = 'corrupted_implicit'
           AND (? = '' OR lower(mt.text) LIKE ? OR lower(mt.normalized) LIKE ?)
         GROUP BY mt.text
         ORDER BY mt.text
         LIMIT ?`
      )
      .all(text, like, like, capped);
    return rows.map((row) => {
      let tags = [];
      try {
        tags = JSON.parse(row.tags_json || '[]');
      } catch {
        tags = [];
      }
      return { id: row.id, text: row.text, normalized: row.normalized, tags };
    });
  }

  uniqueDetails(uniqueId) {
    const unique = this.db
      .prepare(
        `SELECT u.id, u.name, b.name AS base_name
         FROM unique_items u LEFT JOIN item_bases b ON b.id = u.base_id
         WHERE u.id = ?`
      )
      .get(uniqueId);
    if (!unique) return null;
    const rows = this.db
      .prepare(
        `SELECT text, normalized, implicit, condition, min_value, max_value, variable
         FROM unique_mods WHERE unique_id = ? ORDER BY id`
      )
      .all(uniqueId);
    return {
      id: unique.id,
      name: unique.name,
      base: unique.base_name,
      fixed: rows.length > 0 && rows.every((row) => !row.variable),
      rows: rows.map((row) => ({ ...row }))
    };
  }

  /**
   * Enrich a parsed item. The returned `stats` are copies; every original field
   * remains and the caller's item is not mutated.
   */
  recognize(item) {
    const base = this.base(item.baseType);
    const stats = (item.mods || []).map((mod) => {
      const classification = this.classify(mod.text, {
        type: mod.type,
        variant: item.variant,
        corrupted: Boolean(item.corrupted)
      });
      return { ...mod, classification };
    });
    const uniqueCandidates = this.uniqueCandidates(
      item,
      stats.map((stat) => stat.text)
    );
    const best = uniqueCandidates[0] || null;
    const unique = best ? this.uniqueDetails(best.id) : null;
    const confident =
      best &&
      best.hits >= 2 &&
      best.precision >= 0.45 &&
      !(item.variant && item.variant !== 'normal');
    const rarityMatches = base ? this.rarityRules() : [];
    return {
      engine: 'local-matrix',
      source: this.meta(),
      base: base
        ? {
            id: base.id,
            name: base.name,
            class: base.class_name,
            subType: base.sub_type,
            tags: base.tags,
            properties: base.properties,
            pools: this.pools(base.id)
          }
        : null,
      rarityRules: rarityMatches,
      uniqueCandidates,
      selectedUnique: confident ? best : null,
      unique,
      stats,
      unresolved: stats.filter((stat) => stat.classification.confidence === 'none').length
    };
  }
}

let shared = null;
let catalogCache = null;

function uniqueCatalog() {
  if (catalogCache) return catalogCache;
  try {
    const parsed = JSON.parse(fs.readFileSync(UNIQUE_CATALOG, 'utf8'));
    catalogCache = Array.isArray(parsed) ? parsed : [];
  } catch {
    catalogCache = [];
  }
  return catalogCache;
}

function getEngine(gameOrFile = 'poe1') {
  const dbFile = DB_FILES[gameOrFile] || gameOrFile || DEFAULT_DB;
  if (!shared || shared.dbFile !== dbFile) {
    if (shared) {
      try {
        shared.close();
      } catch {
        /* ignore */
      }
    }
    shared = new MatrixEngine(dbFile);
  }
  return shared;
}

module.exports = { MatrixEngine, getEngine, normalizeStat, chooseDomain, cleanBaseName, DEFAULT_DB, POE2_DB };
