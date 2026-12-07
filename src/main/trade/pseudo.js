'use strict';

/**
 * Explicit mods → pseudo aggregate stats.
 *
 * The trade site exposes aggregate filters ("+# total maximum Life",
 * "+#% total Elemental Resistance", "+#% total Attack Speed") that sum every
 * matching mod on the item. Searching those is why Awakened finds thousands of
 * comparable quivers where filtering the raw local rolls finds one.
 */

const PSEUDO_RULES = [
  { id: 'pseudo.pseudo_total_life', match: /to maximum Life$/i },
  { id: 'pseudo.pseudo_total_mana', match: /to maximum Mana$/i },
  { id: 'pseudo.pseudo_total_energy_shield', match: /to maximum Energy Shield$/i },
  { id: 'pseudo.pseudo_total_attack_speed', match: /increased Attack Speed$/i },
  {
    id: 'pseudo.pseudo_total_elemental_resistance',
    match: /to (Fire|Cold|Lightning|all Elemental) Resistances?$/i
  },
  { id: 'pseudo.pseudo_total_chaos_resistance', match: /to Chaos Resistance$/i }
];

/** @returns {string|null} pseudo stat id for a resolved explicit stat text */
function pseudoFor(statText) {
  const text = String(statText || '');
  for (const rule of PSEUDO_RULES) {
    if (rule.match.test(text)) return rule.id;
  }
  return null;
}

/** "+#% total Attack Speed" + 7 → "+7% total Attack Speed" */
function withValue(statText, value) {
  return String(statText || '').replace('#', value);
}

module.exports = { pseudoFor, withValue, PSEUDO_RULES };
