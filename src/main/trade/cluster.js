'use strict';

const { normalizeText, resolveMod } = require('./stats');

const CLUSTER_BASE = /^(Large|Medium|Small) Cluster Jewel$/i;

function isClusterJewel(item) {
  return Boolean(item && CLUSTER_BASE.test(String(item.baseType || '').trim()));
}

function clusterSize(item) {
  const match = CLUSTER_BASE.exec(String(item.baseType || '').trim());
  return match ? match[1].toLowerCase() : null;
}

function rawLines(item) {
  return String(item.raw || '')
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/\s*\((?:enchant|implicit|explicit)\)\s*$/i, '')
        .trim()
    )
    .filter(Boolean);
}

function findStat(stats, text, type) {
  if (!stats || !stats.index) return null;
  const hits = stats.index.get(normalizeText(text)) || [];
  return hits.find((entry) => (type ? entry.type === type : true)) || null;
}

function resolveGrant(stats, text) {
  if (!stats || !stats.index) return null;
  const hits = stats.index.get(normalizeText(text)) || [];
  for (const entry of hits) {
    if (entry.type !== 'enchant' || !String(entry.id).includes('|')) continue;
    const [id, option] = String(entry.id).split('|');
    if (!id || !Number.isFinite(Number(option))) continue;
    return { id, option: Number(option), text: entry.text, displayText: text };
  }
  return null;
}

function resolveNotable(stats, name) {
  if (!stats || !stats.index) return null;
  const hits = stats.index.get(normalizeText(`1 Added Passive Skill is ${name}`)) || [];
  return hits.find((entry) => entry.type === 'explicit') || null;
}

function passiveRule(size, count) {
  if (!Number.isFinite(count)) return null;
  if (size === 'large') {
    // Large clusters are priced by their exact passives. 8 is the optimized
    // notable base; 9/10/11 need an extra point and are a completely different
    // (much cheaper) market. 12 is the iLvl-84 effect base.
    if (count >= 12) return { min: 12, max: 12, high: true, archetype: '12-passive effect stacker' };
    if (count === 8) return { min: 8, max: 8, archetype: '8-passive notable stacker' };
    return { min: count, max: count, archetype: `${count}-passive large` };
  }
  if (size === 'medium') {
    if (count >= 6) return { min: 6, max: 6, high: true, archetype: '6-passive effect stacker' };
    // 4 and 5 passives both take 4 points for 2 notables + 1 socket.
    if (count === 4 || count === 5) return { min: 4, max: 5, archetype: '4/5-passive notable stacker' };
    return { min: count, max: count, archetype: `${count}-passive medium` };
  }
  if (size === 'small') {
    if (count >= 3) return { min: 3, max: 3, high: true, archetype: '3-passive effect stacker' };
    return { min: count, max: count, archetype: `${count}-passive small` };
  }
  return null;
}

function enabledFor(enabledIds, id, fallback) {
  return enabledIds === undefined ? fallback : enabledIds.includes(id);
}

function passiveBounds(size) {
  if (size === 'large') return { min: 0, max: 12 };
  if (size === 'medium') return { min: 0, max: 6 };
  return { min: 0, max: 3 };
}

/**
 * Cluster jewels are a separate market from normal rare jewels:
 * - passives are enchant.stat_3086156145, not an explicit mod;
 * - the small-passive type is an option stat (enchant.stat_3948993189|<option>);
 * - 8/5/2-passive notables and 12/6/3-passive ilvl-84 bases are different products;
 * - Voices' "grant nothing" count is explicit.stat_1085446536.
 */
function buildClusterPlan(item, stats, { enabledIds, mins = {}, maxs = {} } = {}) {
  const size = clusterSize(item);
  const lines = rawLines(item);
  const filters = [];
  const unmatched = [];
  const statFilters = [];
  const addStat = (id, value) => statFilters.push({ id, value });

  const passiveLine = lines.find((line) => /^Adds\s+\d+\s+Passive Skills$/i.test(line));
  const passiveCount = passiveLine ? Number(/(\d+)\s+Passive Skills/i.exec(passiveLine)[1]) : null;
  const rule = passiveRule(size, passiveCount);
  const ilvl = Number.isFinite(item.itemLevel) ? item.itemLevel : null;
  const pinIlvl = Boolean(rule && rule.high && (ilvl === null || ilvl >= 84));

  if (rule) {
    const min = Number.isFinite(mins['enchant.stat_3086156145'])
      ? Math.round(mins['enchant.stat_3086156145'])
      : rule.min;
    const max = Number.isFinite(maxs['enchant.stat_3086156145'])
      ? Math.round(maxs['enchant.stat_3086156145'])
      : rule.max;
    const enabled = enabledFor(enabledIds, 'enchant.stat_3086156145', true);
    const bounds = passiveBounds(size);
    filters.push({
      id: 'enchant.stat_3086156145',
      text: 'Passive Skills',
      display: `${passiveCount} Passive Skills${rule.high ? ' — effect stacker' : ''}${
        Number.isFinite(min) && Number.isFinite(max) && min !== max
          ? ` (${min}–${max})`
          : Number.isFinite(min)
            ? ` (exact ${min})`
            : ''
      }`,
      enabled,
      min: Number.isFinite(min) ? min : null,
      max: Number.isFinite(max) ? max : null,
      bounds: { roll: passiveCount, ...bounds },
      implicit: false,
      fractured: false,
      pseudo: false,
      tier: null,
      cluster: true
    });
    if (enabled) {
      const value = {};
      if (Number.isFinite(min)) value.min = min;
      if (Number.isFinite(max)) value.max = max;
      addStat('enchant.stat_3086156145', value);
    }
  } else if (passiveCount !== null) {
    unmatched.push(`${passiveCount} Passive Skills (unknown cluster size)`);
  }

  const grants = lines
    .filter((line) => /^Added Small Passive Skills grant:/i.test(line))
    .map((line) => ({
      full: line,
      text: line.replace(/^Added Small Passive Skills grant:\s*/i, '').trim()
    }))
    .filter((grant) => grant.text);
  for (const grantText of grants) {
    const grant = resolveGrant(stats, grantText.full);
    if (!grant) {
      unmatched.push(`Small Passive Skills grant: ${grantText.text}`);
      continue;
    }
    const id = `${grant.id}|${grant.option}`;
    const enabled = enabledFor(enabledIds, id, true);
    filters.push({
      id,
      text: 'Small Passive Grant',
      display: `Small Passives grant: ${grantText.text}`,
      enabled,
      min: null,
      max: null,
      bounds: null,
      implicit: false,
      fractured: false,
      pseudo: false,
      tier: null,
      cluster: true,
      clusterOption: grant.option
    });
    if (enabled) addStat(grant.id, { option: grant.option });
  }

  const notables = lines
    .map((line) => /^1 Added Passive Skill is\s+(.+)$/i.exec(line))
    .filter(Boolean)
    .map((match) => match[1].trim());
  for (const notableName of notables) {
    const notable = resolveNotable(stats, notableName);
    if (!notable) {
      unmatched.push(`Notable: ${notableName}`);
      continue;
    }
    const enabled = enabledFor(enabledIds, notable.id, true);
    filters.push({
      id: notable.id,
      text: 'Notable Passive Skill',
      display: notable.text,
      enabled,
      min: null,
      max: null,
      bounds: null,
      implicit: false,
      fractured: false,
      pseudo: false,
      tier: null,
      cluster: true,
      notable: true
    });
    if (enabled) addStat(notable.id, { min: 1 });
  }

  const effectLine = lines.find((line) => /^Added Small Passive Skills have \d+% increased Effect$/i.test(line));
  if (effectLine) {
    const roll = Number(/(\d+)%/.exec(effectLine)[1]);
    const id = 'explicit.stat_2618549697';
    const enabled = enabledFor(enabledIds, id, false);
    filters.push({
      id,
      text: 'Small Passive Effect',
      display: effectLine,
      enabled,
      min: roll,
      max: null,
      bounds: null,
      implicit: false,
      fractured: false,
      pseudo: false,
      tier: null,
      cluster: true
    });
    if (enabled) addStat(id, { min: roll });
  }

  const socketsLine = lines.find((line) => /^\d+ Added Passive Skills are Jewel Sockets$/i.test(line));
  if (socketsLine) {
    const count = Number(/^(\d+)/.exec(socketsLine)[1]);
    const id = 'explicit.stat_4079888060';
    const enabled = enabledFor(enabledIds, id, true);
    filters.push({
      id,
      text: 'Jewel Sockets',
      display: socketsLine,
      enabled,
      min: count,
      max: count,
      bounds: { roll: count, min: 0, max: 2 },
      implicit: false,
      fractured: false,
      pseudo: false,
      tier: null,
      cluster: true
    });
    if (enabled) addStat(id, { min: count, max: count });
  }

  // Cluster prefixes/suffixes ("also grant") are normal explicit stats on the
  // trade site. The older plan only looked at the enchant lines and lost the
  // actual rolled stats.
  const seenStats = new Set(filters.map((filter) => filter.id));
  for (const mod of item.mods || []) {
    if (mod.type !== 'explicit' && mod.type !== 'fractured') continue;
    const stat = resolveMod(mod, stats.index, mod.type);
    if (!stat || seenStats.has(stat.id)) continue;
    seenStats.add(stat.id);
    const value = Array.isArray(mod.values) && mod.values.length
      ? Number((mod.values.reduce((sum, entry) => sum + Number(entry || 0), 0) / mod.values.length).toFixed(2))
      : null;
    const enabled = enabledFor(enabledIds, stat.id, false);
    filters.push({
      id: stat.id,
      text: stat.text,
      display: mod.display || mod.text,
      enabled,
      min: Number.isFinite(value) ? value : null,
      max: null,
      bounds: mod.bounds
        ? { roll: value, min: Math.floor(mod.bounds.min), max: Math.floor(mod.bounds.max) }
        : null,
      implicit: false,
      fractured: mod.type === 'fractured',
      pseudo: false,
      tier: mod.tier || null,
      label: mod.label || null,
      cluster: true
    });
    if (enabled && Number.isFinite(value)) addStat(stat.id, { min: value });
  }

  // Voices: the number of small passives which grant nothing is the whole item.
  const voicesLine = lines.find((line) => /^Adds\s+\d+\s+Small Passive Skills? which grants? nothing$/i.test(line));
  if (voicesLine) {
    const count = Number(/(\d+)\s+Small Passive Skills/i.exec(voicesLine)[1]);
    const id = 'explicit.stat_1085446536';
    const enabled = enabledFor(enabledIds, id, true);
    filters.push({
      id,
      text: 'Small Passives grant nothing',
      display: `Adds ${count} Small Passive Skills which grant nothing`,
      enabled,
      min: count,
      max: count,
      bounds: { roll: count, min: 1, max: 7 },
      implicit: false,
      fractured: false,
      pseudo: false,
      tier: null,
      cluster: true
    });
    if (enabled) addStat(id, { min: count, max: count });
  }

  const ilvlEnabled = enabledFor(enabledIds, 'cluster_ilvl', pinIlvl);
  if (pinIlvl) {
    filters.push({
      id: 'cluster_ilvl',
      text: 'Item Level',
      display: `Item Level ≥ 84${ilvl === null ? ' (ilvl not printed)' : ''}`,
      enabled: ilvlEnabled,
      min: null,
      max: null,
      bounds: null,
      implicit: false,
      fractured: false,
      pseudo: false,
      tier: null,
      cluster: true
    });
  }

  const query = {
    status: { option: 'available' },
    type: item.baseType,
    stats: [{ type: 'and', filters: statFilters }],
    filters: {
      type_filters: { filters: { category: { option: 'jewel' } } }
    }
  };
  if (item.rarity === 'unique' && item.name) query.name = item.name;
  if (pinIlvl && ilvlEnabled) {
    query.filters.misc_filters = { filters: { ilvl: { min: 84 } } };
  }

  return {
    query,
    filters,
    unmatched,
    meta: {
      category: 'cluster',
      cluster: {
        size,
        passives: passiveCount,
        archetype: rule ? rule.archetype : null,
        ilvl,
        high: Boolean(rule && rule.high)
      }
    }
  };
}

module.exports = { isClusterJewel, buildClusterPlan, resolveGrant };
