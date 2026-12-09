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
    this.db = new DatabaseSync(dbFile, { readOnly: true });
    this.db.exec('PRAGMA mmap_size = 268435456; PRAGMA cache_size = -32768; PRAGMA temp_store = MEMORY;');
    this.cache = new Map();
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
         WHERE b.game_id = 'poe1' AND b.name = ? COLLATE NOCASE
         ORDER BY b.id LIMIT 1`
      )
      .get(cleaned);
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
      .all('poe1', category)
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
      const classification = this.classify(mod.text, { type: mod.type, variant: item.variant });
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
function getEngine(dbFile) {
  if (!shared || (dbFile && dbFile !== shared.dbFile)) {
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

module.exports = { MatrixEngine, getEngine, normalizeStat, chooseDomain, cleanBaseName, DEFAULT_DB };
