'use strict';

/**
 * Clipboard item parser (Path of Exile 1 text format).
 *
 * Two flavours of clipboard text exist depending on whether "Advanced Mod
 * Descriptions" is enabled:
 *
 *   +49(43-50) to Strength
 *   { Prefix Modifier "of the Titan" (Tier: 2) — Attribute }
 *   +49(43-50) to Strength
 *
 * The second is gold: it carries the affix's real roll range and tier, which is
 * exactly what the sliders should be bounded by. Both are parsed here.
 */

const SEPARATOR = /^-{4,}$/;
const MOD_SUFFIX = /\((implicit|crafted|enchant|fractured|scourge|veiled|delve|perfect|rune|augment|sanctified|desecrated|soul\s*core)\)\s*$/i;
const RANGE = /^(.*?)\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)(.*)$/;
const ADVANCED_HEADER = /^\{.*\}$/;
const { classifyModHeader } = require('./mod-headers');
const poeDb = require('../data/poe-db');

// Numberless modifiers are legitimate ("Cannot be Frozen", the Ceinture of
// Benevolence flask line). Flavour text is excluded by requiring modifier-ish
// words rather than a digit.
const NUMBERLESS_MOD =
  /\b(cannot|can not|immune|ignores?|apply|applies|linked|non-unique|utility|you use|reach|always|never|grants?|counts as|treated as|instead|no |all |enemies|enemy|skills?|attacks?|spells?|projectiles?|movement|aura|curse|charges?|flasks?|totems?|minions?|trigger|maximum|minimum)\b/i;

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
  /^Has \d+ /i,
  /^Take this to /i
];

function isMetadata(line) {
  return METADATA.some((pattern) => pattern.test(line));
}

function extractValues(text) {
  const values = [];
  const regex = /-?\d+(?:\.\d+)?/g;
  let match;
  while ((match = regex.exec(text)) !== null) values.push(Number(match[0]));
  return values;
}

function parseSockets(line) {
  const body = line.replace(/^Sockets:\s*/i, '').trim();
  if (!body) return [];
  return body.split(/\s+/).filter(Boolean);
}

/** Socket groups are space-separated; links use '-' inside a group. */
function parseSocketGroups(line) {
  return parseSockets(line).map((group) => group.split('-').filter(Boolean));
}

/** "{ Fractured Prefix Modifier "of the Titan" (Tier: 2) — Attribute }" */
function parseAdvancedHeader(line) {
  const tier = /\(Tier:\s*(\d+)\)/i.exec(line);
  const affix = /Modifier\s+"([^"]+)"/i.exec(line);
  const affixType = /\bprefix modifier\b/i.test(line)
    ? 'prefix'
    : /\bsuffix modifier\b/i.test(line)
      ? 'suffix'
      : null;

  let type = 'explicit';
  let label = 'explicit';
  const classified = classifyModHeader(line);
  if (classified.type !== 'unknown') {
    type = classified.type;
    label = classified.label;
  } else if (/searing exarch|eater of worlds/i.test(line)) {
    // Eldritch implicits are implicit stats on the trade site, but the item card
    // should say which influence they came from.
    type = 'implicit';
    label = 'eldritch';
  } else if (/\bimplicit\b/i.test(line)) {
    type = 'implicit';
    label = 'implicit';
  } else if (/\bfractured\b/i.test(line)) {
    type = 'fractured';
    label = 'fractured';
  } else if (/master crafted|crafted/i.test(line)) {
    type = 'crafted';
    label = 'crafted';
  } else if (/\benchant\b/i.test(line)) {
    type = 'enchant';
    label = 'enchant';
  } else if (/\bscourge\b/i.test(line)) {
    type = 'scourge';
    label = 'scourge';
  } else if (/\bveiled\b/i.test(line)) {
    type = 'veiled';
    label = 'veiled';
  } else if (/\bdelve\b/i.test(line)) {
    type = 'delve';
    label = 'delve';
  } else if (ADVANCED_HEADER.test(line)) {
    // A new client header we have never seen. Keep it visible, but never turn
    // it into an explicit trade filter until its type is known.
    type = 'unknown';
    label = 'unknown';
  }

  return {
    tier: tier ? Number(tier[1]) : null,
    affix: affix ? affix[1] : null,
    affixType,
    type,
    label
  };
}

/**
 * "+49(43-50) to Strength" → clean text "+49 to Strength", bounds {43,50}
 */
/**
 * "+49(43-50) to Strength" → clean text "+49 to Strength", bounds {43,50}
 * "Adds 6(5-6) to 9(9-10) Physical Damage" → "Adds 6 to 9 Physical Damage",
 * bounds {5,10}. Every rolled range is stripped, not just the first.
 */
function splitRange(text) {
  const bands = [];
  const clean = String(text)
    // Signed ranges exist: "applies an extra -5(-6--4)% to Fire Resistance".
    .replace(/\(\s*(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)\s*\)/g, (_match, low, high) => {
      const min = Number(low);
      const max = Number(high);
      if (Number.isFinite(min) && Number.isFinite(max)) {
        bands.push({ min: Math.min(min, max), max: Math.max(min, max) });
      }
      return '';
    })
    // A single parenthesised number is an annotation, not a range:
    // "+1(50)% Surpassing chance…" prints the roll followed by the threshold.
    .replace(/\(\s*\d+(?:\.\d+)?\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!bands.length) return { text: clean, bounds: null, bands: [] };
  return {
    text: clean,
    bounds: {
      min: bands.reduce((sum, band) => Math.min(sum, band.min), Number.POSITIVE_INFINITY),
      max: bands.reduce((sum, band) => Math.max(sum, band.max), Number.NEGATIVE_INFINITY)
    },
    bands
  };
}

/**
 * Trade filters for "Adds X to Y" use the average damage, so its range is the
 * average of the per-endpoint bands. A single band on the high endpoint (the
 * common "Adds 1 to 230(210-250)" print) must not become a minimum of 210.
 */
function effectiveStatBounds(bands, values, text) {
  if (!Array.isArray(bands) || !bands.length) return null;
  if (values.length === 1) return bands[0];
  if (values.length === 2 && /^Adds\b/i.test(text)) {
    if (bands.length >= 2) {
      return {
        min: (bands[0].min + bands[1].min) / 2,
        max: (bands[0].max + bands[1].max) / 2
      };
    }
    return {
      min: (values[0] + bands[0].min) / 2,
      max: (values[0] + bands[0].max) / 2
    };
  }
  return {
    min: bands.reduce((sum, band) => Math.min(sum, band.min), Number.POSITIVE_INFINITY),
    max: bands.reduce((sum, band) => Math.max(sum, band.max), Number.NEGATIVE_INFINITY)
  };
}

/**
 * @param {string} raw clipboard text
 * @returns {{ok: boolean, reason?: string, item?: object}}
 */
function parseItem(raw, { game = 'poe1' } = {}) {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, reason: 'empty' };

  const lines = raw.split(/\r?\n/).map((line) => line.trimEnd());
  const firstLine = lines.find((line) => line.trim().length > 0) || '';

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
    socketGroups: [],
    links: 0,
    mods: [],
    influences: [],
    flags: [],
    grantedSkills: [],
    blueprint: null,
    defences: null,
    weapon: null
  };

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
    else if (/^Rarity:/i.test(trimmed)) item.rarity = trimmed.replace(/^Rarity:\s*/i, '').trim().toLowerCase();
    else nameLines.push(trimmed);
  }

  if (item.rarity === 'rare' || item.rarity === 'unique' || item.rarity === 'magic') {
    // Magic items print the affixed name and then the base type, exactly like
    // rares. Using the magic name as a trade base type is always wrong.
    item.name = nameLines[0] || '';
    item.baseType = nameLines[1] || item.name;
  } else {
    item.baseType = nameLines[0] || '';
  }

  // Variant prefixes are not part of the unique's trade name: "Foulborn Great
  // Old One's Ward" is listed on the trade site as "Great Old One's Ward" with a
  // variant flag. Searching the prefixed name returns nothing.
  if (item.rarity === 'unique' && item.name) {
    const variant = /^(Foulborn|Vestigial)\s+(.+)$/i.exec(item.name);
    if (variant) {
      item.variant = variant[1].toLowerCase();
      item.name = variant[2];
    }
  }

  // Viscera print a slot line ("Upper Limb") instead of a base type, and their trade
  // type drops the tier word: "Lesser Pocked Arm" is listed as "Pocked Arm".
  if (/^viscera$/i.test(item.itemClass || '')) {
    const slot = sections
      .flat()
      .map((line) => line.trim())
      .find((line) => /^(Head|Upper Limb|Lower Limb|Body|Torso|Arm|Leg)$/i.test(line));
    if (slot) {
      const key = /head/i.test(slot)
        ? 'head'
        : /upper limb|arm/i.test(slot)
          ? 'arm'
          : /lower limb|leg/i.test(slot)
            ? 'leg'
            : 'body';
      item.visceraSlot = key;
      item.visceraSlotLabel = slot;
    }
    const tiered = /^(?:Lesser|Greater|Grand|Superior|Exceptional)\s+(.+)$/i.exec(item.baseType || '');
    item.tradeBase = tiered ? tiered[1] : item.baseType;
  }

  item.typeLine = item.baseType || item.name;

  // Gems: the gem's own level is in the property block (section 2), before the
  // "Requirements:" block which may also print a bare "Level: N". Equipment has
  // no property block; section 2 is Requirements, so only gems may read this.
  const isGem = /\bgems?\b/i.test(String(item.itemClass || ''));
  const properties = sections[1] || [];
  if (isGem) {
    for (const line of properties) {
      const trimmed = line.trim();
      const level = /^Level:\s*(\d+)(\s*\(Max\))?$/i.exec(trimmed);
      if (level) {
        item.gemLevel = Number(level[1]);
        if (level[2]) item.gemLevelMax = true;
      }
    }
  }
  if (/^Transfigured$/im.test(raw)) item.gemTransfigured = true;
  if (/^Vaal$/im.test(raw) || /^Vaal\s+/i.test(item.name || '') || /^Vaal\s+/i.test(item.baseType || '')) {
    item.gemVaal = true;
  }
  const supportLines = [...raw.matchAll(/^Supported by Level (\d+) (.+)$/gim)];
  if (supportLines.length) {
    item.gemImbued = true;
    item.gemSupports = supportLines.map((match) => ({
      level: Number(match[1]),
      name: match[2].trim()
    }));
    item.gemSupport = item.gemSupports[0];
  }
  const gemMaxLevel = /^Gem Max Level:\s*(\d+)/im.exec(raw);
  if (gemMaxLevel) item.gemMaxLevel = Number(gemMaxLevel[1]);
  const experience = /^(?:Gem\s+)?Experience:\s*(\d+(?:\.\d+)?)\s*%/im.exec(raw);  if (experience) item.gemExperience = Number(experience[1]);

  // Item property block: defences for armour and the damage line for weapons.
  // These are not mods, so the trade stat resolver never sees them.
  const integer = (text) => Number(String(text).replace(/,/g, ''));
  const damagePairs = (text) => {
    const pairs = [];
    for (const match of String(text).matchAll(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g)) {
      const min = Number(match[1]);
      const max = Number(match[2]);
      if (Number.isFinite(min) && Number.isFinite(max)) pairs.push([min, max]);
    }
    return pairs;
  };
  const defences = {};
  const weapon = { physical: [], elemental: [], chaos: [], aps: null, crit: null };

  for (const line of properties) {
    const trimmed = line.trim();
    let match = /^Armour:\s*([\d,]+)/i.exec(trimmed);
    if (match) defences.armour = integer(match[1]);
    match = /^Evasion Rating:\s*([\d,]+)/i.exec(trimmed);
    if (match) defences.evasion = integer(match[1]);
    match = /^Energy Shield:\s*([\d,]+)/i.exec(trimmed);
    if (match) defences.energyShield = integer(match[1]);
    match = /^Ward:\s*([\d,]+)/i.exec(trimmed);
    if (match) defences.ward = integer(match[1]);
    match = /^(?:Chance to Block|Block):\s*(\d+(?:\.\d+)?)/i.exec(trimmed);
    if (match) defences.block = Number(match[1]);
    match = /^Physical Damage:\s*(.+)$/i.exec(trimmed);
    if (match) weapon.physical.push(...damagePairs(match[1]));
    match = /^Elemental Damage:\s*(.+)$/i.exec(trimmed);
    if (match) weapon.elemental.push(...damagePairs(match[1]));
    match = /^Chaos Damage:\s*(.+)$/i.exec(trimmed);
    if (match) weapon.chaos.push(...damagePairs(match[1]));
    match = /^Attacks per Second:\s*(\d+(?:\.\d+)?)/i.exec(trimmed);
    if (match) weapon.aps = Number(match[1]);
    match = /^Critical Strike Chance:\s*(\d+(?:\.\d+)?)%/i.exec(trimmed);
    if (match) weapon.crit = Number(match[1]);
  }

  if (Object.keys(defences).length) item.defences = defences;
  if (weapon.physical.length || weapon.elemental.length || weapon.chaos.length) {
    const pairSum = (pairs) =>
      pairs.reduce((sum, [min, max]) => sum + (min + max) / 2, 0);
    const physical = pairSum(weapon.physical);
    const elemental = pairSum(weapon.elemental);
    const chaos = pairSum(weapon.chaos);
    const aps = weapon.aps;
    if (Number.isFinite(aps) && aps > 0) {
      const round = (value) => Math.round(value * 10) / 10;
      item.weapon = {
        physical: weapon.physical,
        elemental: weapon.elemental,
        chaos: weapon.chaos,
        aps,
        crit: weapon.crit,
        dps: round((physical + elemental) * aps),
        pdps: round(physical * aps),
        edps: round(elemental * aps),
        cdps: round(chaos * aps)
      };
    }
  }

  for (const line of lines) {
    const trimmed = line.trim();
    const influence = /^(Shaper|Elder|Crusader|Hunter|Redeemer|Warlord|Searing Exarch|Eater of Worlds) Item$/i.exec(trimmed);
    if (influence) {
      const name = influence[1].toLowerCase().replace(/\s+/g, '_');
      if (!item.influences.includes(name)) item.influences.push(name);
      continue;
    }
    if (/^Item Level:/i.test(trimmed)) item.itemLevel = Number(trimmed.replace(/^Item Level:\s*/i, '')) || null;
    // Maps print their tier inside the type line: "Ceremonial Map (Tier 11)".
    const mapTier = /\(Tier (\d+)\)/i.exec(trimmed);
    if (mapTier && /map/i.test(item.itemClass || '')) item.mapTier = Number(mapTier[1]);
    const stack = /^Stack Size:\s*(\d+)\s*\/\s*(\d+)$/i.exec(trimmed);
    if (stack) {
      item.stackSize = Number(stack[1]);
      item.stackMax = Number(stack[2]);
    }
    if (/^Mercenary Level:/i.test(trimmed)) {
      item.mercenaryLevel = Number(trimmed.replace(/^Mercenary Level:\s*/i, '')) || null;
    }
    if (/^Build:/i.test(trimmed)) item.mercenaryBuild = trimmed.replace(/^Build:\s*/i, '').trim();
    if (!item.blueprint && /blueprint/i.test(item.itemClass || '')) {
      item.blueprint = { jobs: {} };
    }
    if (/^Blueprints?$/i.test(trimmed)) {
      item.blueprint = item.blueprint || { jobs: {} };
    }
    const reveal = /^(Wings Revealed|Escape Routes Revealed|Reward Rooms Revealed):\s*(\d+)\s*\/\s*(\d+)/i.exec(
      trimmed
    );
    if (reveal) {
      item.blueprint = item.blueprint || { jobs: {} };
      const key = {
        'wings revealed': 'wings',
        'escape routes revealed': 'escapeRoutes',
        'reward rooms revealed': 'rewardRooms'
      }[reveal[1].toLowerCase()];
      if (key) item.blueprint[key] = { revealed: Number(reveal[2]), max: Number(reveal[3]) };
    }
    const job = /^Requires\s+(Lockpicking|Brute Force|Perception|Demolition|Counter-Thaumaturgy|Trap Disarmament|Agility|Deception|Engineering)(?:\s*\(Level\s*(\d+))?/i.exec(
      trimmed
    );
    if (job) {
      item.blueprint = item.blueprint || { jobs: {} };
      const key = job[1].toLowerCase().replace(/[^a-z]+/g, '_');
      item.blueprint.jobs[key] = Number(job[2]) || 0;
    }
    if (/^Quality:/i.test(trimmed)) {
      const match = trimmed.match(/([+-]?\d+)%/);
      if (match) item.quality = Number(match[1]);
    }
    if (/^Sockets:/i.test(trimmed)) {
      const groups = parseSocketGroups(trimmed);
      item.socketGroups = groups;
      item.sockets = groups.flat();
      item.links = groups.reduce((max, group) => Math.max(max, group.length), 0);
    }
    const granted = /^Grants Skill:\s*(?:Level\s+(\d+)\s+)?(.+)$/i.exec(trimmed);
    if (granted) {
      const skill = {
        name: granted[2].trim(),
        level: granted[1] ? Number(granted[1]) : null
      };
      if (!item.grantedSkills.some((entry) => entry.name === skill.name && entry.level === skill.level)) {
        item.grantedSkills.push(skill);
      }
    }
    if (/^Corrupted$/i.test(trimmed)) item.corrupted = true;
    if (/^Twice Corrupted$/i.test(trimmed)) {
      item.corrupted = true;
      item.twiceCorrupted = true;
    }
    if (/^Mirrored$/i.test(trimmed)) item.mirrored = true;
    const hiveblood = /^Requires\s+(\d+)\s*(?:\(unmet\)\s*)?Hiveblood/i.exec(trimmed);
    if (hiveblood) item.hiveblood = Number(hiveblood[1]);
    const grows = /Can grow into an? (.+?) item on the Genesis Tree/i.exec(trimmed);
    if (grows) item.growsInto = grows[1];
    const mapProp = /^(Item Quantity|Item Rarity|Monster Pack Size|Atlas Drops):\s*([+-]?\d+(?:\.\d+)?)%/i.exec(
      trimmed
    );
    if (mapProp) {
      item.mapBonus = item.mapBonus || {};
      const key = {
        'item quantity': 'map_iiq',
        'item rarity': 'map_iir',
        'monster pack size': 'map_packsize',
        'atlas drops': 'map_bonus'
      }[mapProp[1].toLowerCase()];
      if (key) item.mapBonus[key] = Number(mapProp[2]);
    }
    const mapArea = /^Map Area:\s*(.+)$/i.exec(trimmed);
    if (mapArea) item.mapArea = mapArea[1].trim();
    const reward = /^Reward:\s*(.+)$/i.exec(trimmed);
    if (reward) item.reward = reward[1].trim();
    if (/^(Split|Unidentified|Synthesised Item|Unmodifiable)$/i.test(trimmed)) item.flags.push(trimmed);
    if (/^Unidentified$/i.test(trimmed)) item.unidentified = true;
    if (/^Fractured Item$/i.test(trimmed)) item.fractured = true;
  }

  const levelIndex = sections.findIndex((section) => section.some((line) => /^Item Level:/i.test(line.trim())));
  const modStart = levelIndex >= 0 ? levelIndex + 1 : sections.length - 1;

  // If advanced descriptions are present, every mod has a label above it. Then
  // only labelled lines are mods — flavour text, flask descriptions and the
  // parenthetical explanations are ignored instead of being searched for.
  const advanced = sections
    .slice(modStart)
    .some((section) => section.some((line) => ADVANCED_HEADER.test(line.trim())));

  // Without advanced headers PoE still prints the base implicit as the very first
  // mod line. Everything after it is the unique's or the rare's own modifier —
  // marking the whole first block implicit (as an earlier version did) turned
  // unique mods into implicit stats the trade site does not have.
  //
  // Some bases print more than one implicit line (Breach rings, special rings,
  // amulets). Use the base database's implicit count instead of assuming one.
  const baseInfo = game === 'poe1' ? poeDb.baseInfo(item.baseType) : null;
  const baseImplicitKnown = Boolean(baseInfo);
  const baseImplicitCount = baseInfo && baseInfo.implicit
    ? String(baseInfo.implicit).split(/\r?\n/).filter((line) => line.trim()).length
    : 0;
  let implicitLeft = baseImplicitCount;
  let firstModLine = !advanced;
  let affixGroup = 0;
  let pendingCondition = null;
  let inParenthetical = false;

  for (let index = modStart; index < sections.length; index += 1) {
    let currentHeader = null;
    const sectionHasNumber = sections[index].some((line) => /\d/.test(line));

    for (const line of sections[index]) {
      const trimmed = line.trim();
      if (!trimmed || isMetadata(trimmed)) continue;
      if (/^(Shaper|Elder|Crusader|Hunter|Redeemer|Warlord|Searing Exarch|Eater of Worlds) Item$/i.test(trimmed)) continue;
      if (/^(Place into|Right click|Can be exchanged|This item|Grand Spectrum)/i.test(trimmed)) continue;
      const socketedSupport = /^Socketed Gems are Supported by Level \d+/i.test(trimmed);
      // Rune lines can sit before the first advanced header (a socketed rune's
      // explicit stat, e.g. "48% increased Physical Damage (rune)").
      const socketedRune = /\(rune\)\s*$/i.test(trimmed);

      if (ADVANCED_HEADER.test(trimmed)) {
        currentHeader = { ...parseAdvancedHeader(trimmed), group: affixGroup++ };
        pendingCondition = null;
        inParenthetical = false;
        continue;
      }

      if (inParenthetical) {
        if (/\)\s*$/.test(trimmed)) inParenthetical = false;
        continue;
      }
      if (/^\(/.test(trimmed)) {
        inParenthetical = !/\)\s*$/.test(trimmed);
        continue;
      }

      // Conditional unique modifiers print a condition line followed by the
      // actual stat (Pure Talent). The condition is context, not a filter.
      if (/^While your Passive Skill Tree connects to .+ starting location, you gain:$/i.test(trimmed)) {
        pendingCondition = trimmed;
        continue;
      }

      // Socketed support lines are printed without an advanced header even in
      // advanced item text. Keep them; they are real trade stats.
      if (advanced && !currentHeader && !socketedSupport && !socketedRune) continue;
      if (/^["']/.test(trimmed)) continue;

      // Without advanced descriptions there is no reliable way to tell a mod
      // from a description line ("Right click to drink…", flavour text). Mods
      // carry a number/leading sign, or match a known numberless-mod pattern.
      if (
        !advanced &&
        !/\d/.test(trimmed) &&
        !/^[+-]/.test(trimmed) &&
        (!sectionHasNumber || !NUMBERLESS_MOD.test(trimmed))
      ) {
        continue;
      }

      const suffixMatch = trimmed.match(MOD_SUFFIX);
      const withoutSuffix = suffixMatch ? trimmed.replace(MOD_SUFFIX, '').trim() : trimmed;
      if (!withoutSuffix) continue;

      // "Enemies ... are Intimidated — Unscalable Value" cannot be filtered.
      // Socketed supports also print that suffix but do have a real level filter.
      const hasUnscalableSuffix = /—\s*Unscalable Value\s*$/i.test(withoutSuffix);
      const unscalable =
        (!socketedSupport && hasUnscalableSuffix) ||
        /random Passive Skills|when Anointed/i.test(withoutSuffix);
      const cleanedBase =
        hasUnscalableSuffix || socketedSupport
          ? withoutSuffix.replace(/—\s*Unscalable Value\s*$/i, '').trim()
          : withoutSuffix;
      const cleaned = cleanedBase.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();

      const { text, bands } = splitRange(cleaned);
      const values = unscalable ? [] : extractValues(text);
      const bounds = unscalable ? null : effectiveStatBounds(bands, values, text);
      // A twice-corrupted item prints both corruption outcomes in the first mod
      // block. They are both implicit, not one implicit followed by an explicit.
      const implicitSection = !advanced && index === modStart;
      // Breach rings print two base implicits; the second one is the
      // "Cannot roll Modifiers of Non-… Damage Types" line. Without advanced
      // headers it would otherwise be taken for an explicit modifier.
      const specialImplicit = /^Cannot roll Modifiers of Non-.+Damage Types$/i.test(text);
      const useBaseImplicit = !advanced && index === modStart && baseImplicitKnown;
      const sectionType =
        (item.twiceCorrupted && implicitSection) ||
        specialImplicit ||
        (useBaseImplicit ? implicitLeft > 0 : firstModLine)
          ? 'implicit'
          : null;
      if (useBaseImplicit && implicitLeft > 0) implicitLeft -= 1;
      const suffixLabel = suffixMatch ? suffixMatch[1].toLowerCase().replace(/\s+/g, '') : null;
      const suffixType =
        suffixLabel === 'soulcore' || suffixLabel === 'augment' ? 'rune' : suffixLabel;
      if (firstModLine) firstModLine = false;
      item.mods.push({
        text,
        display: cleaned,
        condition: pendingCondition,
        type:
          suffixType ||
          sectionType ||
          (socketedSupport ? 'support' : currentHeader ? currentHeader.type : 'explicit'),
        values,
        bounds,
        unscalable,
        tier: currentHeader ? currentHeader.tier : null,
        affix: currentHeader ? currentHeader.affix : null,
        affixType: currentHeader ? currentHeader.affixType : null,
        affixId: currentHeader && currentHeader.group !== undefined ? currentHeader.group : null,
        label: currentHeader ? currentHeader.label : suffixLabel
      });
    }
  }

  // A single modifier can wrap onto a second printed line (The Taming's
  // "…for / each type of Elemental Ailment…"). Join only obvious continuation
  // lines; hybrid affixes keep their separate numeric stat lines.
  const mergedMods = [];
  for (const mod of item.mods) {
    const previous = mergedMods[mergedMods.length - 1];
    const sameAffix =
      previous &&
      mod.affixId !== null &&
      previous.affixId === mod.affixId &&
      previous.type === mod.type &&
      previous.label === mod.label;
    const startsLower = /^[a-z]/.test(String(mod.text || '').trim());
    const previousOpen = /(?:for|with|and|or|to|of|in|on|per|when|while|if|that|by|from)$/i.test(
      String(previous?.text || '').trim()
    );
    if (sameAffix && (startsLower || previousOpen) && !/^[+-]/.test(String(mod.text || '').trim())) {
      previous.text = `${previous.text}\n${mod.text}`;
      previous.display = `${previous.display} ${mod.display}`;
      previous.values = [...(previous.values || []), ...(mod.values || [])];
      if (!previous.bounds && mod.bounds) previous.bounds = mod.bounds;
      continue;
    }
    mergedMods.push(mod);
  }
  item.mods = mergedMods;

  item.fractured = item.mods.some((mod) => mod.type === 'fractured');

  // Open affix slots matter for rares and magics. Only advanced headers name the
  // prefix/suffix, so leave this unknown when the copy has no affix metadata.
  if (item.rarity === 'rare' || item.rarity === 'magic') {
    const known = new Map();
    for (const mod of item.mods) {
      if ((mod.affixType !== 'prefix' && mod.affixType !== 'suffix') || mod.affixId === null) continue;
      known.set(`${mod.affixType}:${mod.affixId}`, mod.affixType);
    }
    if (known.size) {
      const isJewel = /jewel/i.test(item.itemClass || '') || /cluster jewel/i.test(item.baseType || '');
      const max = item.rarity === 'magic' ? 1 : isJewel ? 2 : item.rarity === 'rare' ? 3 : 1;
      const prefixes = [...known.values()].filter((type) => type === 'prefix').length;
      const suffixes = [...known.values()].filter((type) => type === 'suffix').length;
      item.affixes = {
        prefixes,
        suffixes,
        maxPrefixes: max,
        maxSuffixes: max,
        emptyPrefixes: Math.max(0, max - prefixes),
        emptySuffixes: Math.max(0, max - suffixes)
      };
    }
  }

  // Gems, currency, cards and fragments carry their information in properties and
  // description blocks, not in mod lines — an empty mod list is normal for them.
  const emptyModsAllowed =
    item.unidentified ||
    ['unique', 'normal', 'gem', 'currency', 'divination card'].includes(item.rarity) ||
    /currency|fragment|divination|map item|gem/i.test(item.itemClass || '') ||
    /^(Large|Medium|Small) Cluster Jewel$/i.test(item.baseType || '');
  if (!item.mods.length && !emptyModsAllowed) {
    return { ok: false, reason: 'no-mods', item };
  }

  item.rawText = raw;
  return { ok: true, item };
}

function isMercenaryWarrant(item) {
  return /mercenary warrant/i.test((item && item.baseType) || '');
}

/**
 * Warrants print "Item Class: Map Fragments" but must never take the bulk-currency
 * route; keep this decision in one place so routing order cannot regress silently.
 */
function shouldPriceAsCurrency(item, game = 'poe1') {
  if (isMercenaryWarrant(item)) return false;
  if (item.rarity === 'currency' || item.rarity === 'divination card') return true;
  if (/^(map fragments|misc map items)$/i.test(item.itemClass || '')) return true;
  // Runes, soul cores and augments are PoE2 item classes. Never let those rules
  // claim a PoE1 weapon such as a Rune Dagger.
  if (game === 'poe2') {
    return /^(?:augments?|runes?|omens?|essences?|delirium|soul\s*cores?)$/i.test(item.itemClass || '');
  }
  return false;
}

module.exports = {
  parseItem,
  extractValues,
  isMetadata,
  splitRange,
  isMercenaryWarrant,
  shouldPriceAsCurrency
};
