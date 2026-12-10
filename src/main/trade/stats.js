'use strict';

/**
 * Trade stat index.
 *
 * The trade API speaks in stat ids ("explicit.stat_3299347043"); the clipboard
 * speaks in human text ("+94 to maximum Life"). This module downloads the
 * official stat list once, caches it, and resolves one to the other.
 *
 * Nothing here guesses silently: every resolution reports exact / fuzzy / none,
 * and unmatched mods become optional filters instead of vanishing.
 */

const fs = require('node:fs');
const path = require('node:path');
const { request } = require('./http');
const { gameConfig, normalizeGame } = require('./game');

const STATS_URL = 'https://www.pathofexile.com/api/trade/data/stats';
const CACHE_FILE = 'trade-stats-poe1.json';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
let aliasesCache = null;

/** Offline aliases generated from PoB mods + the trade stat table. */
function loadAliases() {
  if (aliasesCache) return aliasesCache;
  aliasesCache = {};
  try {
    const file = path.join(__dirname, '..', '..', '..', 'data', 'poe1', 'pob', 'mod-aliases.json');
    aliasesCache = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* alias cache is optional */
  }
  return aliasesCache;
}

/** Types that can appear on an item, in preference order per mod kind. */
const TYPE_PREFERENCE = {
  explicit: ['explicit', 'fractured', 'crafted', 'implicit', 'scourge', 'veiled', 'delve'],
  implicit: ['implicit', 'enchant'],
  enchant: ['enchant', 'implicit'],
  rune: ['rune', 'implicit', 'explicit'],
  desecrated: ['desecrated', 'explicit'],
  sanctified: ['sanctum', 'explicit'],
  fractured: ['fractured', 'explicit', 'crafted'],
  crafted: ['crafted', 'explicit'],
  scourge: ['scourge', 'explicit'],
  veiled: ['veiled', 'explicit'],
  delve: ['delve', 'explicit']
};

/** "#" for anything numeric (signs kept), lowercase, single spaces. */
function normalizeText(text) {
  return String(text || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/\d+(?:\.\d+)?/g, '#')
    // "-5% ... Resistance" and "+#% ... Resistance" are the same stat: the sign is
    // part of the printed roll, not the stat identity.
    .replace(/[-+](?=#)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([%:])\s*/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(text) {
  return new Set(normalizeText(text).split(/[^a-z#%:]+/).filter(Boolean));
}

function jaccard(a, b) {
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  return shared / (a.size + b.size - shared || 1);
}

function tokenList(text) {
  return normalizeText(text).split(/[^a-z#%:]+/).filter(Boolean);
}

function editDistance(a, b, limit) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  const previous = new Array(b.length + 1);
  const current = new Array(b.length + 1);
  for (let index = 0; index <= b.length; index += 1) previous[index] = index;
  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    let rowMin = current[0];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      rowMin = Math.min(rowMin, current[j]);
    }
    if (rowMin > limit) return limit + 1;
    for (let j = 0; j <= b.length; j += 1) previous[j] = current[j];
  }
  return previous[b.length];
}

/** Token similarity tolerant of the small character swaps Windows OCR makes. */
function ocrSimilarity(text, candidate) {
  const left = tokenList(text);
  const right = tokenList(candidate);
  if (!left.length || !right.length) return 0;
  const used = new Set();
  let matches = 0;
  for (const token of left) {
    let bestIndex = -1;
    let bestDistance = Infinity;
    for (let index = 0; index < right.length; index += 1) {
      if (used.has(index)) continue;
      const limit = token.length >= 6 ? 2 : 1;
      const distance = editDistance(token, right[index], limit);
      if (distance < bestDistance && distance <= limit) {
        bestDistance = distance;
        bestIndex = index;
      }
    }
    if (bestIndex >= 0) {
      used.add(bestIndex);
      matches += 1;
    }
  }
  return matches / Math.max(left.length, right.length);
}


/** Mercenary skills and support gems, matched by their printed name. */
function buildMercenaryIndex(groups) {
  const byName = new Map();
  const byBase = new Map();
  for (const group of groups) {
    if (group.id !== 'mercenary') continue;
    for (const entry of group.entries || []) {
      const kind = String(entry.id).includes('.support_') ? 'support' : 'skill';
      const item = { id: entry.id, text: entry.text, kind };
      byName.set(item.text.toLowerCase(), item);
      const base = item.text.replace(/\s*\(Tier \d+\)$/i, '').toLowerCase();
      if (!byBase.has(base)) byBase.set(base, []);
      byBase.get(base).push(item);
    }
  }
  return { byName, byBase };
}

function buildIndex(groups) {
  const byText = new Map();
  const byId = new Map();
  for (const group of groups) {
    for (const entry of group.entries || []) {
      byId.set(entry.id, { ...entry, type: group.id });
      const key = normalizeText(entry.text);
      if (!key) continue;
      if (!byText.has(key)) byText.set(key, []);
      byText.get(key).push({ id: entry.id, text: entry.text, type: group.id });
    }
  }
  return { byText, byId, mercenary: buildMercenaryIndex(groups) };
}

function cachePath(cacheDir, game = 'poe1') {
  return path.join(cacheDir, `trade-stats-${gameConfig(game).cache}.json`);
}

function readCache(cacheDir, game = 'poe1') {
  try {
    const file = cachePath(cacheDir, game);
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || !Array.isArray(parsed.groups)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(cacheDir, payload, game = 'poe1') {
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cachePath(cacheDir, game), JSON.stringify(payload), 'utf8');
  } catch (error) {
    console.warn('[sarn] could not cache trade stats:', error.message);
  }
}

/**
 * @returns {Promise<{groups: object[], fetchedAt: number, index: Map, count: number, fromCache: boolean, game: string}>}
 */
async function loadStats({ cacheDir, maxAge = MAX_AGE_MS, force = false, game = 'poe1' } = {}) {
  game = normalizeGame(game);
  // PoE2 patches change stat ids and texts; never keep a pre-patch stat table
  // for a week after a content update.
  const effectiveMaxAge = game === 'poe2' ? Math.min(maxAge, 12 * 60 * 60 * 1000) : maxAge;
  const cached = force ? null : readCache(cacheDir, game);
  const fresh = cached && Date.now() - cached.fetchedAt < effectiveMaxAge;

  if (fresh) {
    const index = buildIndex(cached.groups);
    return {
      groups: cached.groups,
      fetchedAt: cached.fetchedAt,
      index: index.byText,
      byId: index.byId,
      mercenary: index.mercenary,
      count: count(index.byText),
      fromCache: true,
      game
    };
  }

  const { json } = await request(`${gameConfig(game).data}/stats`, { policy: 'data' });
  const groups = json.result || [];
  if (!groups.length) throw new Error('Trade stat list came back empty.');
  const payload = { fetchedAt: Date.now(), groups };
  writeCache(cacheDir, payload, game);
  const index = buildIndex(groups);
  return {
    groups,
    fetchedAt: payload.fetchedAt,
    index: index.byText,
    byId: index.byId,
    mercenary: index.mercenary,
    count: count(index.byText),
    fromCache: false,
    game
  };
}

function count(index) {
  let total = 0;
  for (const entries of index.values()) total += entries.length;
  return total;
}

/**
 * Clipboard text and trade stat text disagree about leading "+" all the time:
 * the game writes "37 to maximum Life" where the trade site says "+# to maximum
 * Life". Both variants are tried before falling back to fuzzy matching.
 */
function signVariants(text) {
  const key = normalizeText(text);
  const variants = [key];
  if (key.startsWith('+')) variants.push(key.slice(1).trim());
  else variants.push(`+${key}`);
  // "15% reduced Attribute Requirements" is the same trade stat as
  // "15% increased Attribute Requirements", with a negative value.
  if (/\breduced\b/.test(key)) variants.push(key.replace(/\breduced\b/, 'increased'));
  if (/\bincreased\b/.test(key)) variants.push(key.replace(/\bincreased\b/, 'reduced'));
  return [...new Set(variants)];
}

/**
 * Resolve one clipboard mod line to a trade stat.
 * @param {{text: string, type: string}} mod
 * @returns {{id: string, text: string, type: string, confidence: 'exact'|'fuzzy'|'none'} | null}
 */
/**
 * Equipment rolls are local by default: "Adds 2 to 59 Lightning Damage" on a wand
 * is the weapon's own damage pool, and the trade site indexes it as
 * "Adds # to # Lightning Damage (Local)" — a different stat id from the global
 * version of the same text. 93 stats have such a local twin.
 */
function preferLocalVariant(hit, index) {
  if (!hit || !hit.text || /\(Local\)/i.test(hit.text)) return hit;
  const localKey = normalizeText(`${hit.text} (Local)`);
  const candidates = index.get(localKey);
  if (!candidates || !candidates.length) return hit;

  const sameType = candidates.find((entry) => entry.type === hit.type);
  if (sameType) return { ...sameType, confidence: hit.confidence };
  return { ...candidates[0], confidence: hit.confidence };
}

/**
 * @param {object} mod parsed mod
 * @param {Map} index stats index
 * @param {string|null} prefer mod type preference
 * @param {{preferLocal?: boolean, game?: 'poe1'|'poe2', ocr?: boolean, fuzzyPool?: Set}} options
 */
function resolveMod(mod, index, prefer = null, options = {}) {
  const local = Boolean(options.preferLocal);
  const preferred = TYPE_PREFERENCE[prefer || mod.type] || TYPE_PREFERENCE.explicit;
  const finish = (hit) => (local ? preferLocalVariant(hit, index) : hit);

  // The game prints some integer mods as words. The trade site indexes the
  // numeric template, so "an additional Target" is "# additional Targets" (1).
  if (/^Projectiles Pierce an additional Target$/i.test(String(mod.text || '').trim())) {
    if (!Array.isArray(mod.values) || !mod.values.length) mod.values = [1];
    return {
      id: 'explicit.stat_2067062068',
      text: 'Projectiles Pierce # additional Targets',
      type: 'explicit',
      confidence: 'exact'
    };
  }

  // Socketed support gems print "... Concentrated Effect Support". The trade
  // site exposes several variants; the searchable one is usually the
  // explicit.effect_* stat with the full printed text.
  if (/^Socketed Gems are Supported by Level/i.test(String(mod.text || '').trim())) {
    const supportKey = normalizeText(mod.text);
    const supportCandidates = index.get(supportKey) || [];
    const support =
      supportCandidates.find((entry) => /^explicit\.effect_/.test(entry.id)) ||
      supportCandidates.find((entry) => /^explicit\.indexable_support_/.test(entry.id)) ||
      supportCandidates.find((entry) => entry.type === 'explicit');
    if (support) return finish({ ...support, confidence: 'exact' });
  }

  for (const key of signVariants(mod.text)) {
    const candidates = index.get(key) || [];
    if (!candidates.length) continue;
    for (const type of preferred) {
      const hit = candidates.find((entry) => entry.type === type);
      if (hit) return finish({ ...hit, confidence: 'exact' });
    }
    return finish({ ...candidates[0], confidence: 'exact' });
  }

  // Offline alias pass: PoB mod text -> trade stat id, built from tradeHashes
  // and the cached trade stat table. This catches worded/legacy variants without
  // any additional GGG request.
  // Offline aliases are generated for PoE1's Path of Building data. Never let
  // them resolve a PoE2 modifier.
  if (options.game !== 'poe2') {
    const aliases = loadAliases();
    for (const key of signVariants(mod.text)) {
      for (const type of preferred) {
        const alias = aliases[`${key}|${type}`];
        if (alias) return { ...alias, confidence: 'local' };
      }
    }
  }

  // Fuzzy matching needs a number to anchor on, otherwise flavour text and
  // descriptions can drift onto unrelated stats. Exact matches above are enough
  // for numberless mods like "Cannot be Frozen".
  if (!/\d/.test(mod.text)) return null;

  // Fuzzy pass: same type family only, best token overlap wins.
  const tokens = tokenSet(mod.text);

  // OCR-only, base-restricted pass. The pool contains only spawnable templates
  // for this item's base, and a clear winner is required.
  if (options.ocr && options.fuzzyPool instanceof Set && options.fuzzyPool.size) {
    let bestPool = null;
    let bestPoolScore = 0;
    let secondPoolScore = 0;
    for (const key of options.fuzzyPool) {
      const entries = index.get(key);
      if (!entries) continue;
      const score = ocrSimilarity(mod.text, key);
      if (score < 0.74) continue;
      for (const entry of entries) {
        if (!preferred.includes(entry.type)) continue;
        if (score > bestPoolScore) {
          secondPoolScore = bestPoolScore;
          bestPoolScore = score;
          bestPool = entry;
        } else if (score > secondPoolScore) {
          secondPoolScore = score;
        }
      }
    }
    if (bestPool && bestPoolScore >= 0.74 && bestPoolScore - secondPoolScore >= 0.06) {
      return finish({ ...bestPool, confidence: 'ocr-fuzzy' });
    }
    return null;
  }

  let best = null;
  let bestScore = 0;
  const allowed = new Set(preferred);

  for (const [text, entries] of index) {
    for (const entry of entries) {
      if (!allowed.has(entry.type)) continue;
      const score = jaccard(tokens, tokenSet(text));
      if (score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }
  }

  if (best && bestScore >= 0.78) return finish({ ...best, confidence: 'fuzzy' });
  return null;
}

module.exports = { loadStats, resolveMod, normalizeText, buildIndex, CACHE_FILE, MAX_AGE_MS };
