'use strict';

let data = null;

function load() {
  if (data) return data;
  try {
    data = require('../../../data/poe1-dust.json');
  } catch {
    data = { values: {} };
  }
  return data;
}

/**
 * Kingsmarch disenchant value for a unique:
 * 5 * floor(25 * value * clamp(ilvl - 64, 1, 20) * (1 + 0.5*influences + 2*quality/100) + 0.01)
 */
function uniqueDust(item) {
  if (!item || item.rarity !== 'unique' || !item.name) return null;
  const values = load().values || {};
  const names = [
    item.name,
    String(item.name).replace(/^(Foulborn|Vestigial)\s+/i, '')
  ];
  const perUnit = names.map((name) => values[name]).find((value) => Number.isFinite(value));
  if (!Number.isFinite(perUnit)) return null;

  const hasIlvl = Number.isFinite(item.itemLevel);
  const rawIlvl = hasIlvl ? item.itemLevel : 84;
  const ilvl = Math.min(84, Math.max(65, rawIlvl));
  const quality = Number.isFinite(item.quality) ? item.quality : 0;
  const influences = Array.isArray(item.influences) ? item.influences.length : 0;
  const corruptedImplicits = Number.isFinite(item.corruptedImplicits) ? item.corruptedImplicits : 0;
  const factor = 1 + 0.5 * (influences + corruptedImplicits) + (2 * quality) / 100;
  const value = 5 * Math.floor(25 * perUnit * (ilvl - 64) * factor + 0.01);

  return {
    value,
    perUnit,
    ilvl,
    assumedIlvl: !hasIlvl,
    quality,
    influences
  };
}

module.exports = { uniqueDust };
