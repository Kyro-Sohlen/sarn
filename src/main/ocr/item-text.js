'use strict';

const META =
  /^(item class|rarity|quality|sockets|item level|requires|level|str|dex|int|physical damage|elemental damage|attacks per second|critical strike chance|armour|evasion|energy shield|radius|limited to|stack size|right click|can be exchanged|note:|price:|seller:|account|listed|corrupted|mirrored|unidentified|split|synthesised|fractured)/i;

function clean(line) {
  return String(line || '')
    .replace(/\s+/g, ' ')
    .replace(/[|]/g, 'I')
    .trim();
}

/**
 * OCR flattens the tooltip, so this reconstructs the minimal item text the normal
 * parser understands. Unique/currency name+base is reliable; mod lines are best effort.
 */
function buildItemText(rawLines) {
  const lines = rawLines.map(clean).filter(Boolean);
  const rarityIndex = lines.findIndex(
    (line) => /^rarity[:\s]/i.test(line) || /rarity[:\s]+(unique|rare|magic|normal|currency)/i.test(line)
  );
  const classLine = lines.find((line) => /^item class[:\s]/i.test(line)) || '';
  if (rarityIndex < 0 && !classLine) {
    throw new Error('No item tooltip found on screen. Hover the item so its tooltip is visible.');
  }

  let rarity = 'normal';
  const rarityLine = rarityIndex >= 0 ? lines[rarityIndex] : '';
  const rarityMatch = /rarity[:\s]+([a-z ]+)/i.exec(rarityLine);
  if (rarityMatch) {
    const value = rarityMatch[1].trim().toLowerCase();
    if (['unique', 'rare', 'magic', 'normal', 'currency', 'gem', 'divination card'].includes(value)) {
      rarity = value;
    }
  }

  const itemClass = classLine.replace(/^item class[:\s]+/i, '').trim();
  const start = rarityIndex >= 0 ? rarityIndex + 1 : 0;
  const candidates = [];
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^[-=_.·—–]{3,}$/.test(line)) continue;
    if (META.test(line)) continue;
    if (
      /^[+-]?\d/.test(line) ||
      /%/.test(line) ||
      /\b(increased|reduced|adds|gain|regenerate|leech|chance to|to maximum|to all)\b/i.test(line)
    ) {
      continue;
    }
    if (line.length > 90) continue;
    candidates.push(line);
    if (candidates.length >= 2) break;
  }

  const name = candidates[0] || '';
  const base = candidates[1] || name;
  if (!name) throw new Error('No item name found in the screenshot.');

  if (/currency/i.test(itemClass) || /currency/i.test(rarity)) rarity = 'currency';
  const resolvedName = rarity === 'normal' || rarity === 'currency' ? base : name;
  const resolvedBase = base;

  const mods = [];
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === name || line === base) continue;
    if (META.test(line)) continue;
    if (/^[-=_.·—–]{3,}$/.test(line)) continue;
    if (!(/^[+-]?\d/.test(line) || /%/.test(line))) continue;
    if (line.length <= 120) mods.push(line);
  }

  const normalizedClass = itemClass || (rarity === 'currency' ? 'Currency' : '');
  return [
    `Item Class: ${normalizedClass}`,
    `Rarity: ${rarity[0].toUpperCase()}${rarity.slice(1)}`,
    resolvedName,
    resolvedBase,
    '--------',
    ...mods
  ].join('\n');
}

module.exports = { buildItemText, clean, META };
