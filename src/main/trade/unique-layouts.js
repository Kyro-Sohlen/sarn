'use strict';

/**
 * Cached unique layouts.
 *
 * A unique's stats are fixed, but a tooltip does not say which are implicit,
 * explicit or gem-support lines. An identified trade listing does. Build one
 * canonical layout per name + base from the live listing data, cache it, and let
 * OCR supply only the rolled values.
 */

const fs = require('node:fs');
const path = require('node:path');
const { request } = require('./http');
const { gameConfig, normalizeGame } = require('./game');

const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const stores = new Map();

const GROUPS = [
  ['implicitMods', 'implicit'],
  ['explicitMods', 'explicit'],
  ['craftedMods', 'crafted'],
  ['fracturedMods', 'fractured'],
  ['enchantMods', 'enchant'],
  ['scourgeMods', 'scourge']
];

function templateOf(text) {
  return String(text || '')
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function numbersOf(text) {
  return [...String(text || '').matchAll(/[+-]?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
}

function cacheFile(game) {
  return game === 'poe2' ? 'unique-layouts-poe2.json' : 'unique-layouts.json';
}

function store(cacheDir, game = 'poe1') {
  game = normalizeGame(game);
  const key = `${game}|${cacheDir ? path.resolve(cacheDir) : ''}`;
  let value = stores.get(key);
  if (value) return value;
  value = { file: cacheDir ? path.join(cacheDir, cacheFile(game)) : null, layouts: {} };
  if (value.file) {
    try {
      const disk = JSON.parse(fs.readFileSync(value.file, 'utf8'));
      if (disk && disk.layouts) value.layouts = disk.layouts;
    } catch {
      /* first run */
    }
  }
  stores.set(key, value);
  return value;
}

function save(cacheDir, data) {
  if (!data.file) return;
  try {
    fs.mkdirSync(path.dirname(data.file), { recursive: true });
    fs.writeFileSync(data.file, JSON.stringify({ layouts: data.layouts }, null, 2), 'utf8');
  } catch {
    /* cache write is best effort */
  }
}

function layoutKey(item, league, game = 'poe1') {
  return [normalizeGame(game), league || '', item.tradeName || item.name || '', item.tradeBase || item.baseType || '', item.variant || '']
    .join('|')
    .toLowerCase();
}

function layoutFromListing(raw, item) {
  const mods = [];
  for (const [group, domain] of GROUPS) {
    for (const mod of raw[group] || []) {
      const description = String(mod.description || '')
        .replace(/\[([^\]|]*)\|([^\]]+)\]/g, '$2')
        .replace(/\[([^\]]+)\]/g, '$1')
        .trim();
      if (!description) continue;
      const statId = String(mod.hash || '').replace(/^stat\./, '') || null;
      const support = /^socketed gems are supported by/i.test(description);
      let min = 0;
      let max = 0;
      let count = 0;
      const parts = [];
      for (const part of mod.mods || []) {
        for (const magnitude of part.magnitudes || []) {
          const lo = Number(magnitude.min);
          const hi = Number(magnitude.max);
          if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue;
          min += lo;
          max += hi;
          count += 1;
          parts.push({ min: lo, max: hi });
        }
      }
      const descriptionValues = numbersOf(description);
      parts.forEach((part, index) => {
        if (Number.isFinite(descriptionValues[index])) part.value = descriptionValues[index];
      });
      mods.push({
        statId,
        domain,
        support,
        description,
        template: templateOf(description),
        values: descriptionValues,
        parts,
        bounds:
          count && max > min
            ? { min: min / count, max: max / count }
            : count
              ? { min: min / count, max: max / count }
              : null
      });
    }
  }
  if (!mods.length) return null;
  return {
    schema: 2,
    name: item.tradeName || item.name || '',
    base: item.tradeBase || item.baseType || '',
    variant: item.variant || null,
    at: Date.now(),
    mods
  };
}

function pickIdentified(result, item) {
  const entries = (result.result || []).map((entry) => entry.item || {});
  const wantedName = String(item.tradeName || item.name || '').toLowerCase();
  const wantedBase = String(item.tradeBase || item.baseType || '').toLowerCase();
  // Never fall back to an arbitrary listing: a layout from another unique would
  // attach the wrong stat ids and silently poison the search.
  return (
    entries.find(
      (entry) =>
        entry.identified !== false &&
        String(entry.name || '').toLowerCase() === wantedName &&
        String(entry.baseType || '').toLowerCase() === wantedBase &&
        (entry.explicitMods || entry.implicitMods || []).length
    ) || null
  );
}

async function fetchLayout(item, { league, cacheDir, force = false, game = 'poe1' } = {}) {
  if (!league || !(item.tradeName || item.name)) return null;
  game = normalizeGame(game);
  const data = store(cacheDir, game);
  const key = layoutKey(item, league, game);
  const cached = data.layouts[key];
  if (!force && cached && cached.schema === 2 && Date.now() - Number(cached.at || 0) < TTL_MS) return cached;

  const body = {
    query: {
      status: { option: 'available' },
      name: item.tradeName || item.name,
      type: item.tradeBase || item.baseType || undefined,
      stats: [{ type: 'and', filters: [] }]
    },
    sort: { price: 'asc' }
  };
  const endpoints = gameConfig(game);
  const { json: search } = await request(
    `${endpoints.search}/${encodeURIComponent(league)}`,
    { method: 'POST', body, policy: 'search' }
  );
  const ids = (search.result || []).slice(0, 10);
  if (!ids.length) return null;
  const { json: fetched } = await request(
    `${endpoints.fetch}/${ids.join(',')}?query=${encodeURIComponent(search.id)}`,
    { policy: 'fetch' }
  );
  const raw = pickIdentified(fetched, item);
  if (!raw) return null;
  const layout = layoutFromListing(raw, item);
  if (!layout) return null;
  data.layouts[key] = layout;
  save(cacheDir, data);
  return layout;
}

function applyLayout(item, layout, ocrMods) {
  if (!layout || !Array.isArray(layout.mods)) return false;
  const parsed = Array.isArray(ocrMods) ? [...ocrMods] : [];
  const remaining = [...layout.mods];

  // Enrich parsed stats; never replace the item's own mod list. A wrong or
  // legacy cached layout must not hide a real modifier.
  const merged = parsed.map((mod) => {
    const index = remaining.findIndex((entry) => templateOf(mod.text) === entry.template);
    if (index < 0) return { ...mod, layoutSupported: false };
    const entry = remaining.splice(index, 1)[0];
    const values = Array.isArray(mod.values) && mod.values.length ? mod.values : entry.values;
    return {
      ...mod,
      layoutSupported: true,
      type: entry.support ? 'support' : entry.domain,
      // The listing supplies the stat domain/id; the clipboard advanced header
      // supplies the semantic label (unique, prefix, suffix, corrupted…).
      label: entry.support ? mod.label || null : mod.label || entry.domain,
      values,
      parts:
        Array.isArray(entry.parts) && entry.parts.length
          ? entry.parts.map((part, partIndex) => ({
              min: part.min,
              max: part.max,
              value: Number.isFinite(values[partIndex]) ? values[partIndex] : part.value
            }))
          : mod.parts,
      bounds: entry.bounds || mod.bounds,
      statId: entry.statId || mod.statId
    };
  });

  // Only a completely unreadable OCR tooltip falls back to the listing's mods.
  item.mods = merged.length ? merged : layout.mods.map((entry) => ({
    text: entry.description,
    display: entry.description,
    type: entry.support ? 'support' : entry.domain,
    label: entry.support ? null : entry.domain,
    values: entry.values,
    parts: entry.parts,
    bounds: entry.bounds,
    statId: entry.statId,
    tier: null,
    unscalable: false
  }));
  item.uniqueLayoutApplied = true;
  return true;
}

function getCachedUniqueLayout(item, { league = '', cacheDir, game = 'poe1' } = {}) {
  if (!item || item.rarity !== 'unique' || !item.name) return null;
  const data = store(cacheDir, game);
  return data.layouts[layoutKey(item, league, game)] || null;
}

async function getUniqueLayout(item, options = {}) {
  if (!item || item.rarity !== 'unique' || !item.name || item.unidentified) return null;
  try {
    return await fetchLayout(item, options);
  } catch {
    return null;
  }
}

module.exports = { getUniqueLayout, getCachedUniqueLayout, applyLayout, templateOf, fetchLayout, cacheFile };
