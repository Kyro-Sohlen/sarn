'use strict';

/**
 * Builds data/poe1-campaign.json from data/poe1-act-steps.json.
 *
 * Source of the steps: Exile Companion's act walkthroughs (zone → steps → reward
 * tags), fetched once and committed as data/poe1-act-steps.json so the build is
 * deterministic. Zone names are canonicalised against the Path of Exile wiki's
 * act zone lists (the navbox on each Act page).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const steps = JSON.parse(fs.readFileSync(path.join(root, 'data', 'poe1-act-steps.json'), 'utf8'));

const ZONES = {
  1: [
    'The Twilight Strand', "Lioneye's Watch", 'The Coast', 'The Tidal Island', 'The Mud Flats',
    'The Fetid Pool', 'The Submerged Passage', 'The Flooded Depths', 'The Ledge', 'The Climb',
    'The Lower Prison', 'The Upper Prison', "Prisoner's Gate", 'The Ship Graveyard',
    'The Ship Graveyard Cave', 'The Cavern of Wrath', 'The Cavern of Anger', "Merveil's Lair"
  ],
  2: [
    'The Southern Forest', 'The Forest Encampment', 'The Old Fields', 'The Den', 'The Crossroads',
    'The Broken Bridge', 'The Fellshrine Ruins', 'The Crypt Level 1', 'The Crypt Level 2',
    'The Chamber of Sins Level 1', 'The Chamber of Sins Level 2', 'The Riverways',
    'The Western Forest', "The Weaver's Chambers", 'The Wetlands', 'The Vaal Ruins',
    'The Northern Forest', 'The Dread Thicket', 'The Caverns', 'The Ancient Pyramid'
  ],
  3: [
    'The City of Sarn', 'The Sarn Encampment', 'The Slums', 'The Crematorium', 'The Sewers',
    'The Marketplace', 'The Catacombs', 'The Battlefront', 'The Solaris Temple Level 1',
    'The Solaris Temple Level 2', 'The Docks', 'The Ebony Barracks', 'The Lunaris Temple Level 1',
    'The Lunaris Temple Level 2', 'The Imperial Gardens', 'The Library', 'The Archives',
    'The Sceptre of God', 'The Upper Sceptre of God', "The Aspirants' Plaza"
  ],
  4: [
    'The Aqueduct', 'Highgate', 'The Dried Lake', 'The Mines Level 1', 'The Mines Level 2',
    'The Crystal Veins', "Kaom's Dream", "Kaom's Stronghold", "Daresso's Dream", 'The Grand Arena',
    'The Belly of the Beast Level 1', 'The Belly of the Beast Level 2', 'The Harvest', 'The Black Core', 'The Ascent'
  ],
  5: [
    'The Slave Pens', "Overseer's Tower", 'The Control Blocks', 'Oriath Square', 'The Templar Courts',
    'The Chamber of Innocence', 'The Torched Courts', 'The Ruined Square', 'The Reliquary',
    'The Ossuary', 'The Cathedral Rooftop'
  ],
  6: [
    "Lioneye's Watch", 'The Twilight Strand', 'The Coast', 'The Tidal Island', 'The Mud Flats',
    'The Karui Fortress', 'The Ridge', 'The Lower Prison', "Shavronne's Tower", "Prisoner's Gate",
    'The Western Forest', 'The Riverways', 'The Wetlands', 'The Southern Forest',
    'The Cavern of Anger', 'The Beacon', 'The Valley of the Fire Drinker', "The Brine King's Reef"
  ],
  7: [
    'The Bridge Encampment', 'The Broken Bridge', 'The Crossroads', 'The Fellshrine Ruins',
    'The Crypt', 'The Chamber of Sins Level 1', 'The Chamber of Sins Level 2',
    "Maligaro's Sanctum", 'The Den', 'The Ashen Fields', 'The Northern Forest', 'The Dread Thicket',
    'The Causeway', 'The Vaal City', 'The Temple of Decay Level 1', 'The Temple of Decay Level 2'
  ],
  8: [
    'The Sarn Ramparts', 'The Sarn Encampment', 'The Toxic Conduits', "Doedre's Cesspool",
    'The Quay', 'The Grain Gate', 'The Hidden Underbelly', 'The Imperial Fields',
    'The Solaris Concourse', 'The Solaris Temple Level 1', 'The Solaris Temple Level 2',
    'The Harbour Bridge', 'The Grand Promenade', 'The Bath House', 'The High Gardens',
    'The Lunaris Concourse', 'The Lunaris Temple Level 1', 'The Lunaris Temple Level 2'
  ],
  9: [
    'The Blood Aqueduct', 'Highgate', 'The Descent', 'The Vastiri Desert', 'The Oasis',
    'The Foothills', 'The Boiling Lake', 'The Tunnel', 'The Quarry', 'The Refinery',
    'The Belly of the Beast', 'The Rotting Core'
  ],
  10: [
    'Oriath Docks', 'The Cathedral Rooftop', 'The Ravaged Square', 'The Control Blocks',
    'The Reliquary', 'The Ossuary', 'The Torched Courts', 'The Desecrated Chambers',
    'The Canals', 'The Feeding Trough', "Kitava's Arena"
  ]
};

const norm = (value) =>
  String(value || '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/[’']/g, "'")
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const slug = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

const canonical = new Map();
for (const [act, zones] of Object.entries(ZONES)) {
  canonical.set(Number(act), new Map(zones.map((zone) => [norm(zone), zone])));
}

function canonicalZone(raw, act) {
  let name = String(raw || '')
    .replace(/\s*\((?:Town|optional|return|Deal with the Bandits)\)\s*$/i, '')
    .trim();
  name = name.replace(/^Return to\s+/i, '');
  const map = canonical.get(act) || new Map();
  return map.get(norm(name)) || name;
}

const TRAVEL = /^(cross|descend|navigate|follow|continue|climb|return|hub|from |wp back|get to|travel|take |head |enter |pass through|reach |fight |escape|talk to )/i;
const KEEP_TITLE = /^(kill|defeat|free|find|get |use both eyes|light the beacon|retrieve|collect|open the path|complete)/i;
const USEFUL_REWARD = /(passive (?:skill )?points?|respec point|\btrial\b|quest item|pantheon|progression quest|skill gem reward|flask reward|jewel reward|all gems|reward)/i;

function numberFrom(text, pattern) {
  const match = pattern.exec(text);
  return match ? Number(match[1]) : 0;
}

const labFor = (act) => (act <= 3 ? 'normal' : act <= 7 ? 'cruel' : 'merciless');

function buildObjective(act, zone, step, index) {
  const reward = String(step.rewardText || '')
    .replace(/\bWaypoint\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const title = step.title.trim();
  const useful = USEFUL_REWARD.test(reward);
  const keep = useful || KEEP_TITLE.test(title);
  if (!keep) return null;
  if (!useful && TRAVEL.test(title)) return null;

  const points = numberFrom(reward, /(\d+)\s+passive (?:skill )?points?/i);
  const respec = numberFrom(reward, /(\d+)\s+respec points?/i);
  const isTrial =
    /\btrial\b/i.test(`${title} ${reward}`) && /ascendancy|trial \d/i.test(`${title} ${reward}`);
  const lab = isTrial ? labFor(act) : null;
  const pantheon = /pantheon|soul of /i.test(reward);
  const questItem = /quest item/i.test(reward);
  const permanent = points > 0 || respec > 0 || isTrial || pantheon || questItem;

  // Loot-only stops: random flasks, rare amulet/belt, jewels, gems. Keep them as
  // optional tasks and say what they give.
  const loot = [];
  const addLoot = (label, pattern) => {
    if (!pattern.test(reward)) return;
    if (label === 'all gems' && /gems/i.test(title)) return;
    if (title.toLowerCase().includes(label.toLowerCase())) return;
    if (!loot.includes(label)) loot.push(label);
  };
  addLoot('starting skill gem', /starting skill gem/i);
  addLoot('support gem', /support gem/i);
  addLoot('Quicksilver Flask', /quicksilver flask/i);
  addLoot('random flask', /flask reward|random flask/i);
  addLoot('rare amulet or belt', /rare amulet or belt/i);
  if (!loot.some((label) => /gem/i.test(label))) addLoot('skill gem', /skill gem/i);
  addLoot('jewel', /jewel reward/i);
  addLoot('all gems', /all gems/i);
  addLoot('Sun Orb', /Sun Orb/i);
  addLoot('Moon Orb', /Moon Orb/i);
  if (!loot.some((label) => /Orb/i.test(label))) addLoot('progression item', /progression item/i);

  // Loot is not a reason to call a main boss optional; these two are optional side
  // quests whose only reward is a flask.
  const sideLoot = /Great White Beast|Hailrake/i.test(title);

  if (TRAVEL.test(title) && !permanent && !/use both eyes|light the beacon/i.test(title)) return null;
  const optional =
    /\(optional\)|- optional/i.test(`${zone} ${title} ${reward}`) ||
    isTrial ||
    respec > 0 ||
    pantheon ||
    sideLoot;

  const rewards = [];
  if (points) rewards.push(`${points} skill point${points === 1 ? '' : 's'}`);
  if (respec) rewards.push(`${respec} respec point${respec === 1 ? '' : 's'}`);
  if (isTrial && !/trial/i.test(title)) rewards.push('Trial of Ascendancy');
  if (pantheon) {
    const soul = /(Soul of [A-Za-z' ]+|Pantheon power \([^)]+\))/i.exec(reward);
    rewards.push(soul ? soul[1].trim() : 'pantheon');
  }
  if (questItem) {
    const item = /([A-Z][^()·]+?) \(quest item\)/.exec(reward);
    const itemName = item ? item[1].replace(/^Waypoint\s+/i, '').trim() : null;
    if (itemName && !title.toLowerCase().includes(itemName.toLowerCase())) rewards.push(itemName);
  }
  if (loot.length) rewards.push(`reward: ${loot.join(' · ')}`);

  let type = 'quest';
  if (isTrial) type = 'trial';
  else if (points) type = 'skill';
  else if (respec) type = 'respec';
  else if (pantheon) type = 'pantheon';

  const base = title.replace(/\s*\((?:[^)]*optional[^)]*)\)\s*$/i, '').trim();
  const text = rewards.length ? `${base} — ${rewards.join(' · ')}` : base;

  return {
    id: `a${act}-${slug(zone)}-${slug(title)}-${index}`,
    type,
    text,
    ...(optional ? { optional: true } : {}),
    ...(lab ? { lab } : {})
  };
}

const acts = [];

for (let act = 1; act <= 10; act += 1) {
  const zoneOrder = [];
  const byZone = new Map();

  const actZones = steps.filter((entry) => entry.act === act);
  for (const entry of actZones) {
    const zone = canonicalZone(entry.zone, act);
    if (!byZone.has(zone)) {
      byZone.set(zone, []);
      zoneOrder.push(zone);
    }
    entry.steps.forEach((step, index) => {
      const objective = buildObjective(act, zone, step, index);
      if (objective) byZone.get(zone).push(objective);
    });
  }

  for (const zone of ZONES[act]) {
    if (!byZone.has(zone)) {
      byZone.set(zone, []);
      zoneOrder.push(zone);
    }
  }

  // Labs live in the Aspirants' Plaza and are optional.
  if (act === 3) {
    const plaza = byZone.get("The Aspirants' Plaza") || [];
    plaza.push(
      { id: 'lab-normal', type: 'lab', text: 'Normal Labyrinth', optional: true },
      { id: 'lab-cruel', type: 'lab', text: 'Cruel Labyrinth', optional: true },
      { id: 'lab-merciless', type: 'lab', text: 'Merciless Labyrinth', optional: true }
    );
    byZone.set("The Aspirants' Plaza", plaza);
  }

  if (act === 4) {
    const harvest = byZone.get('The Harvest') || [];
    const malachaiIndex = harvest.findIndex((objective) => /Defeat Malachai/i.test(objective.text));
    const malachai = malachaiIndex >= 0 ? harvest.splice(malachaiIndex, 1)[0] : null;
    if (malachai) byZone.set('The Black Core', [malachai]);
    if (!zoneOrder.includes('The Black Core')) zoneOrder.push('The Black Core');
    const blackCore = zoneOrder.indexOf('The Black Core');
    const ascent = zoneOrder.indexOf('The Ascent');
    if (blackCore >= 0 && ascent >= 0 && blackCore > ascent) {
      zoneOrder.splice(blackCore, 1);
      zoneOrder.splice(ascent, 0, 'The Black Core');
    }
  }

  const zones = zoneOrder.map((name) => ({
    name,
    objectives: (byZone.get(name) || []).sort((a, b) => {
      const rank = (objective) => {
        if (objective.type === 'lab') return 0;
        if (objective.type === 'trial') return 1;
        return 2;
      };
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      if (a.type === 'lab' && b.type === 'lab') {
        const order = ['lab-normal', 'lab-cruel', 'lab-merciless'];
        return order.indexOf(a.id) - order.indexOf(b.id);
      }
      return a.id.localeCompare(b.id);
    })
  }));

  const actNames = {
    1: 'Act 1', 2: 'Act 2', 3: 'Act 3', 4: 'Act 4', 5: 'Act 5',
    6: 'Act 6', 7: 'Act 7', 8: 'Act 8', 9: 'Act 9', 10: 'Act 10'
  };
  const towns = {
    1: "Lioneye's Watch", 2: 'The Forest Encampment', 3: 'The Sarn Encampment',
    4: 'Highgate', 5: "Overseer's Tower", 6: "Lioneye's Watch", 7: 'The Bridge Encampment',
    8: 'The Sarn Encampment', 9: 'Highgate', 10: 'Oriath Docks'
  };
  acts.push({ id: `act${act}`, name: actNames[act], town: towns[act], zones });
}

// Multi-area quest stages the walkthrough keeps implicit: where the item is handed in.
// Added explicitly so every stage has a home.
const EXTRA_STAGES = [
  { act: 3, zone: 'The Solaris Temple Level 2', id: 'a3-dialla-deliver', type: 'quest', text: 'Deliver the Ribbon Spool and Thaumetic Sulphite to Lady Dialla' },
  { act: 7, zone: 'The Bridge Encampment', id: 'a7-venom-yeena', type: 'quest', text: 'Bring the Black Venom to Yeena' },
  { act: 8, zone: 'The Sarn Encampment', id: 'a8-ankh-clarissa', type: 'quest', text: 'Return the Ankh of Eternity to Clarissa' }
];

for (const stage of EXTRA_STAGES) {
  const act = acts.find((entry) => entry.id === 'act' + stage.act);
  const zone = act && act.zones.find((entry) => entry.name === stage.zone);
  if (zone) zone.objectives.push({ id: stage.id, type: stage.type, text: stage.text, optional: false });
}

// Progression proofs: entering one of these areas is only possible after the step,
// so the log proves it without a manual tick.
// The walkthrough combines Piety, the organ gate and Malachai. Split them so the
// tracker can advance after Piety (her transformation line is logged) and show the
// organ step explicitly.
{
  const act4 = acts.find((entry) => entry.id === 'act4');
  const harvest = act4 && act4.zones.find((entry) => entry.name === 'The Harvest');
  if (harvest) {
    const index = harvest.objectives.findIndex((objective) =>
      /Kill Piety \(Abomination\), then Malachai/i.test(objective.text)
    );
    if (index >= 0) {
      harvest.objectives.splice(index, 1);
      harvest.objectives.push(
        {
          id: 'a4-harvest-1-piety',
          type: 'quest',
          text: 'Defeat Piety (Abomination)',
          dialogue: { speaker: 'Piety', text: "You've just earned yourself some bigger prey" }
        },
        {
          id: 'a4-harvest-2-lungs',
          type: 'quest',
          text: "Defeat Doedre Darktongue — collect Malachai's Lungs",
          dialogue: { speaker: 'Mora of Umbra', text: 'Doedre dies' }
        },
        {
          id: 'a4-harvest-3-heart',
          type: 'quest',
          text: "Defeat Maligaro, the Inquisitor — collect Malachai's Heart",
          dialogues: [
            {
              speaker: 'Maligaro, the Inquisitor',
              text: 'You have murdered... an artist'
            },
            {
              speaker: 'Maligaro, the Inquisitor',
              text: 'I could have made you... into a wonder'
            }
          ]
        },
        {
          id: 'a4-harvest-4-entrails',
          type: 'quest',
          text: "Defeat Shavronne of Umbra — collect Malachai's Entrails",
          dialogue: { speaker: 'Mora of Umbra', text: 'So ends a traitor' }
        },
        {
          id: 'a4-harvest-5-deliver',
          type: 'quest',
          text: 'Deliver the organs to Piety to open the Black Core'
        }
      );
      harvest.objectives.sort((a, b) => a.id.localeCompare(b.id));

      // Malachai is fought in The Black Core, not in the organ arena.
      let core = act4.zones.find((entry) => entry.name === 'The Black Core');
      if (!core) {
        core = { name: 'The Black Core', objectives: [] };
        act4.zones.push(core);
      }
      core.objectives.push({
        id: 'a4-black-core-malachai',
        type: 'quest',
        text: 'Defeat Malachai',
        provenBy: ['The Slave Pens']
      });
      const coreIndex = act4.zones.indexOf(core);
      const ascentIndex = act4.zones.findIndex((entry) => entry.name === 'The Ascent');
      if (ascentIndex >= 0 && coreIndex > ascentIndex) {
        act4.zones.splice(coreIndex, 1);
        act4.zones.splice(ascentIndex, 0, core);
      }
    }
  }
}

const PROOFS = [
  { match: /Kill King Kaom|Kill Daresso|Use both Eyes/i, provenBy: ['The Belly of the Beast Level 1'] },
  { match: /Kill Merveil/i, provenBy: ['The Southern Forest'] },
  { match: /Kill the Vaal Oversoul/i, provenBy: ['The City of Sarn'] },
  { match: /Kill Dominus/i, provenBy: ['The Aqueduct'] },
  { match: /Defeat Malachai/i, provenBy: ['The Slave Pens'] },
  { match: /Kill the Brine King/i, provenBy: ['The Bridge Encampment'] },
  { match: /Kill Arakaali/i, provenBy: ['The Sarn Ramparts'] },
  { match: /Kill Solaris & Lunaris/i, provenBy: ['The Blood Aqueduct'] },
  { match: /Kill the Depraved Trinity/i, provenBy: ['Oriath Docks'] }
];

for (const act of acts) {
  for (const zone of act.zones) {
    for (const objective of zone.objectives) {
      const proof = PROOFS.find((entry) => entry.match.test(objective.text));
      if (proof) objective.provenBy = proof.provenBy;
    }
  }
}

const DIALOGUE_TRIGGERS = [
  { match: /Kill Tukohama/i, speaker: 'Sin', text: 'Tukohama!' },
  { match: /Kill Abberath/i, speaker: 'Sin', text: 'Abberath!' },
  { match: /Kill the Brine King/i, speaker: 'Sin', text: 'Tsoagoth!' },
  { match: /Kill Ralakesh/i, speaker: 'Sin', text: 'Ralakesh!' },
  { match: /Kill Gruthkul/i, speaker: 'Sin', text: 'Gruthkul!' },
  { match: /Kill Arakaali/i, speaker: 'Sin', text: 'Arakaali!' },
  { match: /Kill Yugul/i, speaker: 'Sin', text: 'Yugul!' },
  { match: /Kill Solaris & Lunaris/i, speaker: 'Sin', text: 'Solaris! Lunaris!' }
];

for (const act of acts) {
  for (const zone of act.zones) {
    for (const objective of zone.objectives) {
      const trigger = DIALOGUE_TRIGGERS.find((entry) => entry.match.test(objective.text));
      if (trigger) objective.dialogue = { speaker: trigger.speaker, text: trigger.text };
    }
  }
}

const QUEST_DIALOGUE = JSON.parse(
  fs.readFileSync(path.join(root, 'data', 'poe1-quest-dialogue.json'), 'utf8')
);

const STOP = new Set(['the', 'and', 'of', 'to', 'in', 'a', 'an', 'for', 'with', 'by', 'on']);
const words = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 3 && !STOP.has(word));

const normalizeDialogue = (value) =>
  String(value || '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

let dialogueMatched = 0;
for (const entry of QUEST_DIALOGUE) {
  const act = acts.find((item) => item.id === 'act' + entry.act);
  if (!act) continue;
  const boss = String(entry.boss || '').split(',')[0].replace(/\([^)]*\)/g, '').trim();
  const npc = (/\[\[([^\]|]+)/.exec(entry.completion || '') || [])[1] || null;
  const questWords = words(entry.quest);

  let best = null;
  let bestScore = 0;
  for (const zone of act.zones) {
    for (const objective of zone.objectives) {
      if (objective.dialogue || objective.id.startsWith('a4-harvest')) continue;
      const text = objective.text.toLowerCase();
      let score = 0;
      if (text.includes(entry.quest.toLowerCase())) score += 8;
      if (boss.length > 2 && text.includes(boss.toLowerCase())) score += 6;
      if (npc && text.includes(npc.toLowerCase())) score += 3;
      for (const word of questWords) if (text.includes(word)) score += 1;
      if (score > bestScore) {
        best = objective;
        bestScore = score;
      }
    }
  }

  if (best && bestScore >= 4) {
    best.dialogue = {
      speaker: entry.speaker,
      text: normalizeDialogue(entry.quote).slice(0, 90)
    };
    dialogueMatched += 1;
  }
}
console.log('quest dialogue attached:', dialogueMatched, '/', QUEST_DIALOGUE.length);

// Corrections from the wiki's canonical reward tables:
//  - Passive skill: 23 quest points + 1 for killing all bandits = 24
//  - Passive refund: 10 quests x 2 = 20 (Through Sacred Ground also gives a skill point)
// https://www.poewiki.net/wiki/Passive_skill#Passive_skill_points_as_quest_rewards
const REWARD_FIXES = [
  {
    match: /Return to Eramir with bandit quest complete/i,
    text: 'Return to Eramir with the bandit quest complete — 1 skill point',
    type: 'skill'
  },
  {
    match: /Kill Alira \(or help\), find Waypoint/i,
    text: 'The Way Forward — 1 skill point',
    type: 'skill'
  },
  {
    match: /Through Sacred Ground quest - kill Archbishop Geofri/i,
    text: 'Through Sacred Ground — 1 skill point · 2 respec points',
    type: 'skill'
  }
];

for (const act of acts) {
  for (const zone of act.zones) {
    for (const objective of zone.objectives) {
      const fix = REWARD_FIXES.find((entry) => entry.match.test(objective.text));
      if (!fix) continue;
      objective.text = fix.text;
      objective.type = fix.type;
    }
  }
}

// Quest name (as printed by /passives) -> objective text.
const SKILL_QUEST_MATCH = [
  ['The Dweller of the Deep', /Dweller of the Deep/i],
  ['The Marooned Mariner', /Fairgraves/i],
  ['The Way Forward', /The Way Forward/i],
  ['Through Sacred Ground', /Through Sacred Ground/i],
  ['Deal with the Bandits', /bandit quest complete/i],
  ["Victario's Secrets", /Victario's Secrets/i],
  ["Piety's Pets", /Kill Piety \(again\)/i],
  ['An Indomitable Spirit', /Deshret/i],
  ['In Service to Science', /Miasmeter/i],
  ["Kitava's Torments", /Kitava's Torments/i],
  ['The Father of War', /Tukohama/i],
  ['The Cloven One', /Abberath/i],
  ['The Puppet Mistress', /Puppet Mistress/i],
  ['The Master of a Million Faces', /Ralakesh/i],
  ['Queen of Despair', /Gruthkul/i],
  ["Kishara's Star", /Causeway/i],
  ['Love is Dead', /Ankh of Eternity/i],
  ['Reflection of Terror', /Yugul/i],
  ['The Gemling Legion', /Gemling/i],
  ['Queen of the Sands', /Shakari/i],
  ['The Ruler of Highgate', /Garukhan/i],
  ["Vilenta's Vengeance", /Vilenta/i],
  ['An End to Hunger', /Kill Kitava \(final encounter\)/i]
];

for (const act of acts) {
  for (const zone of act.zones) {
    for (const objective of zone.objectives) {
      if (objective.quest) continue;
      const match = SKILL_QUEST_MATCH.find(([, pattern]) => pattern.test(objective.text));
      if (match) objective.quest = match[0];
    }
  }
}

const data = {
  schemaVersion: 2,
  game: 'poe1',
  dataVersion: '3.27-campaign.6',
  league: 'Covens',
  verified: false,
  updated: '2026-12-08',
  notes:
    'Zone route and steps parsed from Exile Companion act walkthroughs (data/poe1-act-steps.json). ' +
    'Zone names canonicalised against the Path of Exile wiki act zone lists; trials from the wiki ' +
    'Trial of Ascendancy page. Overridable from %APPDATA%/Sarn/data/poe1-campaign.json.',
  labs: [
    { id: 'normal', name: 'Normal Labyrinth', trials: 6, requires: [] },
    { id: 'cruel', name: 'Cruel Labyrinth', trials: 3, requires: ['normal'] },
    { id: 'merciless', name: 'Merciless Labyrinth', trials: 3, requires: ['cruel'] }
  ],
  acts
};

fs.writeFileSync(
  path.join(root, 'data', 'poe1-campaign.json'),
  `${JSON.stringify(data, null, 2)}\n`,
  'utf8'
);

const objectives = acts.flatMap((act) => act.zones.flatMap((zone) => zone.objectives));
const points = objectives
  .filter((objective) => objective.type === 'skill')
  .reduce((sum, objective) => {
    const match = /(\d+) skill points?/.exec(objective.text);
    return sum + (match ? Number(match[1]) : 1);
  }, 0);
const trials = objectives.filter((objective) => objective.type === 'trial');
const counts = {
  normal: trials.filter((objective) => objective.lab === 'normal').length,
  cruel: trials.filter((objective) => objective.lab === 'cruel').length,
  merciless: trials.filter((objective) => objective.lab === 'merciless').length
};
console.log(
  `acts ${acts.length} | zones ${acts.reduce((sum, act) => sum + act.zones.length, 0)} | ` +
    `objectives ${objectives.length} | skill points ${points} | trials ${counts.normal}/${counts.cruel}/${counts.merciless}`
);
