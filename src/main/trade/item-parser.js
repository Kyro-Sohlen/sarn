'use strict';

/**
 * Clipboard item parser (Path of Exile 1 text format).
 *
 * The clipboard format is line-based with "--------" section separators. It is
 * stable and human-readable, which is the whole reason this tool is allowed to
 * exist — see Documentation/TOS-NOTES.md.
 */

const SEPARATOR = /^-{4,}$/;
const MOD_SUFFIX = /\((implicit|crafted|enchant|fractured|scourge|veiled|delve|perfect)\)\s*$/i;

const RARITIES = new Set(['normal', 'magic', 'rare', 'unique', 'gem', 'currency', 'divination card']);

/** Lines that are metadata, never mods. */
const METADATA = [
  /^Item Class:/i,
  /^Rarity:/i,
  /^Quality:/i,
  /^Armour:/i,
  /^Evasion Rating:/i,
  /^Energy Shield:/i,
  /^Ward:/i,
  /^Requirements:/i,
  /^Level:/i,
  /^Str:/i,
  /^Dex:/i,
  /^Int:/i,
  /^Sockets:/i,
  /^Item Level:/i,
  /^Note:/i,
  /^Stack Size:/i,
  /^Map Tier:/i,
  /^Area Level:/i,
  /^Experience:/i,
  /^Next Level:/i,
  /^Corrupted$/i,
  /^Mirrored$/i,
  /^Split$/i,
  /^Unidentified$/i,
  /^Identified$/i,
  /^Synthesised Item$/i,
  /^Unmodifiable$/i,
  /^Has \d+ /i
];

function isMetadata(line) {
  return METADATA.some((pattern) => pattern.test(line));
}

function extractValues(text) {
  const values = [];
  const regex = /-?\d+(?:\.\d+)?/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    values.push(Number(match[0]));
  }
  return values;
}

function parseSockets(line) {
  const body = line.replace(/^Sockets:\s*/i, '').trim();
  if (!body) return [];
  return body.split(/[\s-]+/).filter(Boolean);
}

/**
 * @param {string} raw clipboard text
 * @returns {{ok: boolean, reason?: string, item?: object}}
 */
function parseItem(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, reason: 'empty' };

  const lines = raw.split(/\r?\n/).map((line) => line.trimEnd());
  const firstLine = lines.find((line) => line.trim().length > 0) || '';

  // Hard gate: this is what stops arbitrary clipboard content being priced.
  if (!/^Item Class:/i.test(firstLine) && !/^Rarity:/i.test(firstLine.trim())) {
    return { ok: false, reason: 'not-an-item' };
  }

  const item = {
    raw,
    itemClass: '',
    rarity: 'normal',
    name: '',
    baseType: '',
    typeLine: '',
    itemLevel: null,
    quality: null,
    corrupted: false,
    mirrored: false,
    sockets: [],
    mods: [],
    flags: []
  };

  // ---- header (everything before the first separator) ----
  const sections = [];
  let current = [];
  for (const line of lines) {
    if (SEPARATOR.test(line.trim())) {
      sections.push(current);
      current = [];
    } else {
      current.push(line);
    }
  }
  sections.push(current);

  const header = sections[0] || [];
  const nameLines = [];

  for (const line of header) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^Item Class:/i.test(trimmed)) item.itemClass = trimmed.replace(/^Item Class:\s*/i, '').trim();
    else if (/^Rarity:/i.test(trimmed)) {
      const rarity = trimmed.replace(/^Rarity:\s*/i, '').trim().toLowerCase();
      item.rarity = RARITIES.has(rarity) ? rarity : rarity || 'normal';
    } else if (!/^Item Class:|^Rarity:/i.test(trimmed)) nameLines.push(trimmed);
  }

  if (item.rarity === 'rare' || item.rarity === 'unique') {
    item.name = nameLines[0] || '';
    item.baseType = nameLines[1] || item.name;
  } else if (item.rarity === 'magic') {
    item.typeLine = nameLines[0] || '';
    item.baseType = item.typeLine;
  } else {
    item.baseType = nameLines[0] || '';
    item.typeLine = item.baseType;
  }
  if (!item.typeLine) item.typeLine = item.baseType || item.name;

  // ---- metadata anywhere ----
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^Item Level:/i.test(trimmed)) item.itemLevel = Number(trimmed.replace(/^Item Level:\s*/i, '')) || null;
    if (/^Quality:/i.test(trimmed)) {
      const match = trimmed.match(/([+-]?\d+)%/);
      if (match) item.quality = Number(match[1]);
    }
    if (/^Sockets:/i.test(trimmed)) item.sockets = parseSockets(trimmed);
    if (/^Corrupted$/i.test(trimmed)) item.corrupted = true;
    if (/^Mirrored$/i.test(trimmed)) item.mirrored = true;
    if (/^(Split|Unidentified|Synthesised Item|Unmodifiable)$/i.test(trimmed)) item.flags.push(trimmed);
  }

  // ---- mods: blocks after the Item Level section ----
  const levelIndex = sections.findIndex((section) => section.some((line) => /^Item Level:/i.test(line.trim())));
  const modStart = levelIndex >= 0 ? levelIndex + 1 : sections.length - 1;

  for (let index = modStart; index < sections.length; index += 1) {
    for (const line of sections[index]) {
      const trimmed = line.trim();
      if (!trimmed || isMetadata(trimmed)) continue;

      const suffixMatch = trimmed.match(MOD_SUFFIX);
      const type = suffixMatch ? suffixMatch[1].toLowerCase() : 'explicit';
      const text = suffixMatch ? trimmed.replace(MOD_SUFFIX, '').trim() : trimmed;
      if (!text) continue;

      item.mods.push({
        text,
        type,
        values: extractValues(text)
      });
    }
  }

  if (!item.mods.length && item.rarity !== 'unique') {
    // Uniques with no explicit mods do exist; everything else without mods is
    // not worth pricing.
    if (item.rarity !== 'normal') {
      return { ok: false, reason: 'no-mods', item };
    }
  }

  return { ok: true, item };
}

module.exports = { parseItem, extractValues, isMetadata };
