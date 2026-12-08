'use strict';

const META =
  /^(item class|rarity|quality|sockets|item level|requires|level|str|dex|int|physical damage|elemental damage|attacks per second|critical strike chance|armour|evasion|energy shield|radius|limited to|stack size|right click|can be exchanged|note:|price:|seller:|account|listed|corrupted|mirrored|unidentified|split|synthesised|fractured)/i;

const CLASS_SUFFIXES = [
  [/\b(body armours?|body armour)$/i, 'Body Armours'],
  [/\b(two handed swords?|two hand swords?)$/i, 'Two Handed Swords'],
  [/\b(one handed swords?|one hand swords?)$/i, 'One Handed Swords'],
  [/\b(thrusting one handed swords?|thrusting swords?)$/i, 'Thrusting One Handed Swords'],
  [/\b(quivers?)$/i, 'Quivers'],
  [/\b(crossbows?|bows?)$/i, 'Bows'],
  [/\b(staves?|quarterstaves?)$/i, 'Staves'],
  [/\b(wands?)$/i, 'Wands'],
  [/\b(sceptres?)$/i, 'Sceptres'],
  [/\b(daggers?)$/i, 'Daggers'],
  [/\b(claws?)$/i, 'Claws'],
  [/\b(axes?)$/i, 'Axes'],
  [/\b(maces?)$/i, 'Maces'],
  [/\b(spears?)$/i, 'Spears'],
  [/\b(helmets?)$/i, 'Helmets'],
  [/\b(gloves?)$/i, 'Gloves'],
  [/\b(boots?)$/i, 'Boots'],
  [/\b(shields?)$/i, 'Shields'],
  [/\b(bucklers?)$/i, 'Bucklers'],
  [/\b(rings?)$/i, 'Rings'],
  [/\b(amulets?)$/i, 'Amulets'],
  [/\b(belts?)$/i, 'Belts'],
  [/\b(jewels?)$/i, 'Jewels'],
  [/\b(flasks?)$/i, 'Flasks'],
  [/\b(waystones?)$/i, 'Waystones'],
  [/\b(tablets?)$/i, 'Tablets'],
  [/\b(maps?)$/i, 'Maps']
];

function clean(line) {
  return String(line || '')
    .replace(/\s+/g, ' ')
    .replace(/[|]/g, 'I')
    .trim();
}

function norm(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function classForBase(base) {
  for (const [pattern, className] of CLASS_SUFFIXES) {
    if (pattern.test(base)) return className;
  }
  return '';
}

function isStatLine(line) {
  return (
    /^[+-]?\d/.test(line) ||
    /%/.test(line) ||
    /\b(increased|reduced|adds|gain|regenerate|leech|chance to|per enemy|with attacks|to maximum|to all)\b/i.test(line)
  );
}

function isNoise(line) {
  return !line || META.test(line) || /^[-=_.·—–]{3,}$/.test(line) || /:$/.test(line) || line.length > 90;
}

/**
 * Reads an in-game tooltip, which has no Item Class/Rarity lines: just the name,
 * the base type and stats. `bases`/`uniques` come from the trade item index.
 */
function buildItemText(rawLines, { bases = new Set(), uniques = new Set() } = {}) {
  const lines = rawLines.map(clean).filter(Boolean);
  if (!lines.length) throw new Error('No text recognised on screen.');

  const explicitClassLine = lines.find((line) => /^item class[:\s]/i.test(line)) || '';
  const explicitRarityLine = lines.find((line) => /^rarity[:\s]/i.test(line)) || '';
  let explicitClass = explicitClassLine.replace(/^item class[:\s]+/i, '').trim();
  let explicitRarity = '';
  const explicitMatch = /rarity[:\s]+([a-z ]+)/i.exec(explicitRarityLine);
  if (explicitMatch) {
    const value = explicitMatch[1].trim().toLowerCase();
    if (['unique', 'rare', 'magic', 'normal', 'currency'].includes(value)) explicitRarity = value;
  }

  const baseKeys = new Map();
  for (const base of bases) {
    const key = norm(base);
    if (key && !baseKeys.has(key)) baseKeys.set(key, base);
  }

  let baseIndex = -1;
  let base = '';
  for (let index = 0; index < lines.length; index += 1) {
    const key = norm(lines[index]);
    if (baseKeys.has(key)) {
      baseIndex = index;
      base = baseKeys.get(key);
      break;
    }
  }

  if (baseIndex < 0) {
    for (let index = 0; index < lines.length; index += 1) {
      const className = classForBase(lines[index]);
      if (className) {
        baseIndex = index;
        base = lines[index];
        break;
      }
    }
  }

  if (baseIndex < 0 && explicitClass && /currency/i.test(explicitClass)) {
    for (let index = 0; index < lines.length; index += 1) {
      if (isNoise(lines[index])) continue;
      baseIndex = index;
      base = lines[index];
      break;
    }
  }

  if (baseIndex < 0) {
    throw new Error('No item tooltip found on screen. Hover the item so its tooltip is visible.');
  }

  // The name sits immediately above the base type for rare/unique items.
  let name = '';
  for (let index = baseIndex - 1; index >= 0 && index >= baseIndex - 3; index -= 1) {
    const candidate = lines[index];
    if (isNoise(candidate) || isStatLine(candidate)) continue;
    if (/^[A-Za-z][A-Za-z' -]{1,48}$/.test(candidate)) {
      name = candidate;
      break;
    }
    break;
  }

  const uniqueNames = new Set([...uniques].map((value) => String(value).toLowerCase()));
  const knownUnique = name && uniqueNames.has(name.toLowerCase());
  let rarity = knownUnique ? 'unique' : name && norm(name) !== norm(base) ? 'rare' : 'normal';
  if (explicitRarity) rarity = explicitRarity;
  const itemClass = explicitClass || classForBase(base) || (rarity === 'currency' ? 'Currency' : '');
  const displayName = rarity === 'normal' || rarity === 'currency' ? base : name || base;

  const mods = [];
  for (let index = baseIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (isNoise(line)) continue;
    if (!isStatLine(line)) continue;
    if (line.length > 120) continue;
    mods.push(line);
  }

  const header = [`Item Class: ${itemClass}`, `Rarity: ${rarity[0].toUpperCase()}${rarity.slice(1)}`];
  if (rarity !== 'normal') header.push(displayName);
  header.push(base);
  return [...header, '--------', ...mods].join('\n');
}

module.exports = { buildItemText, clean, norm, classForBase };
