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

const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_FILE = 'unique-layouts.json';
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

function store(cacheDir) {
  const key = cacheDir ? path.resolve(cacheDir) : '';
  let value = stores.get(key);
  if (value) return value;
  value = { file: key ? path.join(key, CACHE_FILE) : null, layouts: {} };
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

function layoutKey(item, league) {
  return [league || '', item.name || '', item.tradeBase || item.baseType || '', item.variant || '']
    .join('|')
    .toLowerCase();
}

function layoutFromListing(raw, item) {
  const mods = [];
  for (const [group, domain] of GROUPS) {
    for (const mod of raw[group] || []) {
      const description = String(mod.description || '')
        .replace(/\[[^\]|]*\|([^\]]+)\]/g, '$1')
        .replace(/\[[^\]]+\]/g, '')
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
    name: item.name || '',
    base: item.tradeBase || item.baseType || '',
    variant: item.variant || null,
    at: Date.now(),
    mods
  };
}

function pickIdentified(result, item) {
  const entries = (result.result || []).map((entry) => entry.item || {});
  const wantedName = String(item.name || '').toLowerCase();
  const wantedBase = String(item.tradeBase || item.baseType || '').toLowerCase();
  return (
    entries.find(
      (entry) =>
        entry.identified !== false &&
        String(entry.name || '').toLowerCase() === wantedName &&
        String(entry.baseType || '').toLowerCase() === wantedBase &&
        (entry.explicitMods || entry.implicitMods || []).length
    ) ||
    entries.find((entry) => entry.identified !== false && (entry.explicitMods || entry.implicitMods || []).length) ||
    null
  );
}

async function fetchLayout(item, { league, cacheDir, force = false } = {}) {
  if (!league || !item.name) return null;
  const data = store(cacheDir);
  const key = layoutKey(item, league);
  const cached = data.layouts[key];
  if (!force && cached && cached.schema === 2 && Date.now() - Number(cached.at || 0) < TTL_MS) return cached;

  const body = {
    query: {
      status: { option: 'available' },
      name: item.name,
      type: item.tradeBase || item.baseType || undefined,
      stats: [{ type: 'and', filters: [] }]
    },
    sort: { price: 'asc' }
  };
  const { json: search } = await request(
    `https://www.pathofexile.com/api/trade/search/${encodeURIComponent(league)}`,
    { method: 'POST', body, policy: 'search' }
  );
  const ids = (search.result || []).slice(0, 10);
  if (!ids.length) return null;
  const { json: fetched } = await request(
    `https://www.pathofexile.com/api/trade/fetch/${ids.join(',')}?query=${encodeURIComponent(search.id)}`,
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
  const remaining = Array.isArray(ocrMods) ? [...ocrMods] : [];
  const mods = layout.mods.map((entry) => {
    const index = remaining.findIndex((mod) => templateOf(mod.text) === entry.template);
    const ocr = index >= 0 ? remaining.splice(index, 1)[0] : null;
    const values = ocr && ocr.values && ocr.values.length ? ocr.values : entry.values;
    return {
      text: ocr ? ocr.text : entry.description,
      display: ocr ? ocr.display || ocr.text : entry.description,
      type: entry.support ? 'support' : entry.domain,
      label: entry.support ? null : entry.domain,
      values,
      parts: (entry.parts || []).map((part, index) => ({
        min: part.min,
        max: part.max,
        value: Number.isFinite(values[index]) ? values[index] : part.value
      })),
      bounds: entry.bounds,
      statId: entry.support ? null : entry.statId,
      tier: null,
      unscalable: false
    };
  });
  item.mods = mods;
  item.uniqueLayoutApplied = true;
  return true;
}

async function getUniqueLayout(item, options = {}) {
  if (!item || item.rarity !== 'unique' || !item.name || item.unidentified) return null;
  try {
    return await fetchLayout(item, options);
  } catch {
    return null;
  }
}

module.exports = { getUniqueLayout, applyLayout, templateOf, fetchLayout, CACHE_FILE };
