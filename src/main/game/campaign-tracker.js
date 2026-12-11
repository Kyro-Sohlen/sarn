'use strict';

/**
 * Campaign tracking.
 *
 * The Client.txt is append-only in normal play, but the player can clear it,
 * truncate it, or delete the file. Nothing in this module assumes otherwise:
 * progress lives in its own store, and log lines only *advance* it.
 *
 * Character identity: PoE prints "You have entered <Area>" with no name, but
 * level-up lines are ": <Character> is now level N" and those are yours. The
 * most recent level-up names the active character. A party member's join line
 * is ignored, and death lines are ignored too (they can be other players).
 *
 * Act disambiguation: area names repeat between the two campaign halves (The
 * Lower Prison is Act 1 and Act 6). A zone is resolved with the character's
 * level (>= 40 means the second half) and an act cursor that only moves forward,
 * and the resolved act is stored with the visit so "forgotten" cannot drift.
 */

const fs = require('node:fs');
const path = require('node:path');

const AREA_RE = /\]\s*:\s*You have entered (.+?)\.?\s*$/;
const SCENE_RE = /\[SCENE\] Set Source \[(.+?)\]/;
const LEVEL_RE = /\]\s*:\s*(.+?)(?: \(([A-Za-z ]+)\))? is now level (\d+)\s*$/;
const DIALOGUE_RE = /\]\s*([A-Z][A-Za-z'.,() -]{1,48}):\s+(.+)$/;
const DIALOGUE_SKIP = /^(Failed to|Card drawn|Using backend|Single Buffered|Unable|Cannot|Error|Item |You )/;
const NOISE_ZONE = /^(\(null\)|\(unknown\)|Unknown)$/;

/** Rough level bands, used only as a tiebreak when a repeated zone name has no
 * sequence to resolve it (fresh log, no stored position). */

const ACT_LEVELS = [1, 13, 23, 32, 41, 48, 54, 60, 65, 69];

function inferActIndex(level) {
  if (!Number.isFinite(level)) return null;
  let index = 0;
  for (const [act, minimum] of ACT_LEVELS.entries()) {
    if (level >= minimum) index = act;
  }
  return index;
}

function normalizeZone(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function characterId(name) {
  return normalizeZone(name).replace(/\s+/g, '-');
}

function cleanZone(name) {
  return String(name || '').trim().replace(/\.$/, '');
}

function normalizeDialogue(value) {
  return String(value || '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function parseLogLine(line) {
  if (!line) return null;
  const zone = AREA_RE.exec(line) || SCENE_RE.exec(line);
  if (zone) {
    const name = cleanZone(zone[1]);
    if (!name || NOISE_ZONE.test(name)) return null;
    return { type: 'zone', zone: name };
  }
  const level = LEVEL_RE.exec(line);
  if (level) {
    const name = String(level[1]).trim();
    const value = Number(level[3]);
    if (!name || !Number.isFinite(value)) return null;
    const className = level[2] ? String(level[2]).trim() : null;
    return { type: 'level', name, className, level: value };
  }

  const passiveQuest = /\]\s*:\s*\((\d+) from (.+?)\)\s*$/i.exec(line);
  if (passiveQuest) {
    return {
      type: 'passive-quest',
      quest: passiveQuest[2].trim(),
      points: Number(passiveQuest[1])
    };
  }

  const points = /\]\s*:\s*You have received (a|\d+) Passive (Skill|Respec) Points?\./i.exec(line);
  if (points) {
    return {
      type: 'points',
      kind: points[2].toLowerCase(),
      count: points[1].toLowerCase() === 'a' ? 1 : Number(points[1])
    };
  }

  const dialogue = DIALOGUE_RE.exec(line);
  if (dialogue && !DIALOGUE_SKIP.test(dialogue[1])) {
    return {
      type: 'dialogue',
      speaker: dialogue[1].trim(),
      text: dialogue[2].trim()
    };
  }

  return null;
}

/**
 * Zone lookup. A normalized name can map to several acts, so byName holds an
 * array in campaign order.
 */
function buildZoneIndex(campaign) {
  const byName = new Map();
  const acts = [];

  for (const [actIndex, act] of (campaign.acts || []).entries()) {
    const actEntry = {
      id: act.id,
      name: act.name,
      town: act.town || null,
      actIndex,
      objectives: []
    };
    acts.push(actEntry);

    for (const [zoneIndex, zone] of (act.zones || []).entries()) {
      const key = normalizeZone(zone.name);
      if (!key) continue;
      const entry = {
        name: zone.name,
        actId: act.id,
        actName: act.name,
        actIndex,
        zoneIndex,
        town: act.town || null,
        guide: Array.isArray(zone.guide) ? zone.guide : [],
        objectives: (zone.objectives || []).map((objective) => ({
          ...objective,
          actId: act.id,
          actName: act.name,
          zone: zone.name
        }))
      };
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(entry);
      actEntry.objectives.push(...entry.objectives);
    }
  }

  for (const act of acts) act.total = act.objectives.length;

  const zonesByAct = new Map();
  for (const entry of [...byName.values()].flat()) {
    const list = zonesByAct.get(entry.actId) || [];
    list.push(entry);
    zonesByAct.set(entry.actId, list);
  }
  for (const list of zonesByAct.values()) list.sort((a, b) => a.zoneIndex - b.zoneIndex);

  const entries = [];
  for (const list of zonesByAct.values()) entries.push(...list);
  for (const entry of entries) entry.proven = Boolean(entry.provenBy);

  return { byName, acts, zonesByAct, entries };
}

function emptyStore() {
  return { version: 1, activeId: null, pendingZone: null, characters: {} };
}

function sanitizeVisits(value) {
  if (!Array.isArray(value)) return [];
  const visits = [];
  for (const item of value) {
    if (typeof item === 'string') {
      if (item.trim()) visits.push({ zone: item, actId: null });
      continue;
    }
    if (item && typeof item === 'object' && typeof item.zone === 'string' && item.zone.trim()) {
      visits.push({ zone: item.zone, actId: typeof item.actId === 'string' ? item.actId : null });
    }
  }
  return visits;
}

function sanitize(store) {
  if (!store || typeof store !== 'object' || !store.characters || typeof store.characters !== 'object') {
    return emptyStore();
  }
  const characters = {};
  for (const [id, value] of Object.entries(store.characters)) {
    if (!value || typeof value !== 'object') continue;
    const name = typeof value.name === 'string' ? value.name.trim() : '';
    if (!name) continue;
    const legacyClass = /\(([A-Za-z ]+)\)$/.exec(name);
    const cleanName = legacyClass ? name.replace(/\s*\([A-Za-z ]+\)$/, '').trim() : name;
    characters[id] = {
      id,
      name: cleanName,
      className:
        typeof value.className === 'string'
          ? value.className
          : (/\(([A-Za-z ]+)\)$/.exec(name) || [])[1] || null,
      level: Number.isFinite(value.level) ? value.level : null,
      createdAt: Number(value.createdAt) || Date.now(),
      updatedAt: Number(value.updatedAt) || Date.now(),
      currentZone: typeof value.currentZone === 'string' ? value.currentZone : null,
      currentActId: typeof value.currentActId === 'string' ? value.currentActId : null,
      actCursor: Number.isFinite(value.actCursor) ? value.actCursor : 0,
      position:
        value.position && Number.isFinite(value.position.actIndex) && Number.isFinite(value.position.zoneIndex)
          ? { actIndex: value.position.actIndex, zoneIndex: value.position.zoneIndex }
          : null,
      visits: sanitizeVisits(value.visits),
      auto: Array.isArray(value.auto) ? value.auto.filter((item) => typeof item === 'string') : [],
      triggers: Array.isArray(value.triggers)
        ? value.triggers.filter((item) => typeof item === 'string')
        : [],
      proofs: Array.isArray(value.proofs) ? value.proofs.filter((item) => typeof item === 'string') : [],
      done: Array.isArray(value.done) ? value.done.filter((item) => typeof item === 'string') : []
    };
  }
  const activeId = store.activeId && characters[store.activeId] ? store.activeId : null;
  return {
    version: 1,
    activeId,
    pendingZone: typeof store.pendingZone === 'string' ? store.pendingZone : null,
    characters
  };
}

class CampaignTracker {
  constructor({ storePath, campaign }) {
    this.storePath = storePath;
    this.campaign = campaign;
    this.index = buildZoneIndex(campaign);
    this.store = this.#read();
    this.#migrate();
    this.onChange = null;
  }

  /**
   * Bring older stores up to date: derive a position from the last known zone, and
   * repair a stored position that the character's level makes impossible.
   */
  #migrate() {
    let changed = false;
    for (const character of Object.values(this.store.characters)) {
      if (!character.currentZone) continue;

      // The logged area is the ground truth at load: if the stored position points at
      // another zone (old data version, hand-edited store), move it here.
      const candidates = this.index.byName.get(normalizeZone(character.currentZone)) || [];
      const byAct = character.currentActId
        ? candidates.find((entry) => entry.actId === character.currentActId)
        : null;
      const entry = byAct || this.resolveZone(character.currentZone, character);
      if (entry) {
        const same =
          character.position &&
          character.position.actIndex === entry.actIndex &&
          character.position.zoneIndex === entry.zoneIndex;
        if (!same) {
          character.position = { actIndex: entry.actIndex, zoneIndex: entry.zoneIndex };
          character.actCursor = entry.actIndex;
          changed = true;
        }
        if (character.currentActId !== entry.actId) {
          character.currentActId = entry.actId;
          changed = true;
        }
      }

      const guess = inferActIndex(character.level);
      const implausible =
        character.position && guess !== null && character.position.actIndex - guess >= 2;
      if (!character.position || implausible) {
        character.position = null;
        character.currentActId = null;
        const fallback = this.resolveZone(character.currentZone, { ...character, position: null });
        if (fallback) {
          character.position = { actIndex: fallback.actIndex, zoneIndex: fallback.zoneIndex };
          character.currentActId = fallback.actId;
          character.actCursor = fallback.actIndex;
        }
        changed = true;
      }
    }
    if (changed) this.#write();
  }

  #read() {
    try {
      const raw = fs.readFileSync(this.storePath, 'utf8');
      return sanitize(JSON.parse(raw));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        try {
          fs.renameSync(this.storePath, `${this.storePath}.bad`);
        } catch {
          /* best effort */
        }
      }
      return emptyStore();
    }
  }

  #write() {
    const dir = path.dirname(this.storePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.storePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.store, null, 2), 'utf8');
    fs.renameSync(tmp, this.storePath);
  }

  #notify() {
    if (this.onChange) this.onChange();
  }

  #touch(character) {
    character.updatedAt = Date.now();
    this.store.activeId = character.id;
    this.#write();
    this.#notify();
  }

  #ensureCharacter(name, level, className = null) {
    const parsed = /^(.*?)\s*\(([A-Za-z ]+)\)$/.exec(String(name || '').trim());
    const displayName = parsed ? parsed[1].trim() : String(name).trim();
    const classLabel = className || (parsed ? parsed[2] : null);
    const id = characterId(displayName);
    let character = this.store.characters[id];
    if (!character) {
      character = {
        id,
        name: displayName,
        className: classLabel,
        level: Number.isFinite(level) ? level : null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        currentZone: null,
        currentActId: null,
        actCursor: 0,
        position: null,
        visits: [],
        done: [],
        auto: [],
        proofs: [],
        triggers: []
      };
      this.store.characters[id] = character;
    }
    if (className || parsed) character.className = classLabel;
    if (Number.isFinite(level)) character.level = level;

    // A stored position far ahead of the level band is impossible in normal play
    // (e.g. level 40 recorded as Act 9); drop it and re-resolve from the level.
    const guess = inferActIndex(character.level);
    if (
      character.position &&
      guess !== null &&
      character.position.actIndex - guess >= 2
    ) {
      character.position = null;
      character.currentActId = null;
    }
    return character;
  }

  /**
   * Resolve a zone name that can exist in more than one act.
   *
   * The log is a sequence, so sequence wins: pick the next occurrence after the
   * character's stored position. If there is none, this is a step backwards (town,
   * waypoint) and the closest previous occurrence is right. Only when the character
   * has no position yet (fresh install, log cleared) does the level band decide,
   * and it only picks the closest act — it never marks anything as done.
   */
  resolveZone(zoneName, character = null) {
    const candidates = this.index.byName.get(normalizeZone(zoneName));
    if (!candidates || !candidates.length) return null;
    if (candidates.length === 1) return candidates[0];

    const key = (entry) => entry.actIndex * 1000 + entry.zoneIndex;
    const position = character && character.position ? character.position : null;
    if (position) {
      // Stay in the current act when the name exists there: going back to town must
      // not teleport the tracker to the same-named zone of a later act.
      const sameAct = candidates.filter((entry) => entry.actIndex === position.actIndex);
      if (sameAct.length) {
        const current = position.actIndex * 1000 + position.zoneIndex;
        return sameAct.find((entry) => key(entry) >= current) || sameAct[sameAct.length - 1];
      }

      // Otherwise advance at most one act (normal progression), then any later act.
      const nextAct = candidates.filter((entry) => entry.actIndex === position.actIndex + 1);
      if (nextAct.length) return nextAct[0];
      const forward = candidates
        .filter((entry) => entry.actIndex > position.actIndex)
        .sort((a, b) => a.actIndex - b.actIndex || a.zoneIndex - b.zoneIndex);
      if (forward.length) return forward[0];
      const backward = candidates
        .filter((entry) => entry.actIndex < position.actIndex)
        .sort((a, b) => b.actIndex - a.actIndex || b.zoneIndex - a.zoneIndex);
      return backward[0] || candidates[0];
    }

    // No sequence to lean on: nearest act to the rough level band. This only picks
    // the occurrence; it never marks objectives done.
    const level = character ? character.level : null;
    const guess = inferActIndex(level);
    if (guess === null) return candidates[0];
    return candidates.reduce((best, entry) =>
      Math.abs(entry.actIndex - guess) < Math.abs(best.actIndex - guess) ? entry : best
    );
  }

  #visit(character, zoneName) {
    const key = normalizeZone(zoneName);
    if (!key) return null;
    const entry = this.resolveZone(zoneName, character);
    character.currentZone = zoneName;
    character.currentActId = entry ? entry.actId : null;
    if (entry) {
      character.position = { actIndex: entry.actIndex, zoneIndex: entry.zoneIndex };
      character.actCursor = entry.actIndex;
    }
    const duplicate = character.visits.some(
      (visit) => normalizeZone(visit.zone) === key && (!entry || !visit.actId || visit.actId === entry.actId)
    );
    if (!duplicate) character.visits.push({ zone: zoneName, actId: entry ? entry.actId : null });
    if (character.visits.length > 250) character.visits.splice(0, character.visits.length - 250);
    this.#applyProofs(character, entry ? entry.name : zoneName);
    return entry;
  }

  /**
   * Objectives with a provenBy list are proven by entering that area. The proof zone is
   * recorded once; unticking the objective afterwards sticks.
   */
  /**
   * Dialogue trigger: only lines that the game prints on quest completion (Sin naming
   * a defeated god) are used. Boss intro taunts live in the same log and prove nothing.
   */
  /**
   * "You have received a Passive Skill Point." comes from quest turn-ins. It does not
   * name the quest, so it ticks the next undone skill/respec objective in the current
   * act, in campaign order. Wrong-act points are left untouched rather than guessed.
   */
  /** "/passives" names the exact quest; tick its objective directly. */
  #applyPassiveQuest(character, event) {
    let target = null;
    for (const zones of this.index.zonesByAct.values()) {
      for (const entry of zones) {
        target = entry.objectives.find((objective) => objective.quest === event.quest) || target;
      }
    }
    if (!target) return false;
    if (character.done.includes(target.id)) return false;

    character.done.push(target.id);
    if (!character.auto.includes(target.id)) character.auto.push(target.id);
    this.#touch(character);
    return true;
  }

  #applyPoints(character, event) {
    const actIndex = character.position
      ? character.position.actIndex
      : inferActIndex(character.level);
    if (actIndex === null) return false;

    const act = this.index.acts[actIndex];
    if (!act) return false;
    const targets = [];
    for (const zone of this.index.zonesByAct.get(act.id) || []) {
      for (const objective of zone.objectives) {
        if (objective.type === (event.kind === 'skill' ? 'skill' : 'respec')) targets.push(objective);
      }
    }

    const done = new Set(character.done);
    const auto = new Set(character.auto);
    let remaining = event.count;
    let changed = false;
    for (const objective of targets) {
      if (remaining <= 0) break;
      if (done.has(objective.id)) continue;
      const cost = Number((/(\d+) (?:skill|respec) points?/i.exec(objective.text) || [])[1]) || 1;
      if (cost > remaining) continue;
      done.add(objective.id);
      auto.add(objective.id);
      remaining -= cost;
      changed = true;
    }
    if (!changed) return false;

    character.done = [...done];
    character.auto = [...auto];
    this.#touch(character);
    return true;
  }

  #applyDialogue(character, event) {
    const key = `${event.speaker}:${event.text}`;
    if (character.triggers.includes(key)) return false;

    let matched = false;
    const done = new Set(character.done);
    const auto = new Set(character.auto);
    for (const zoneEntry of this.index.zonesByAct.values()) {
      for (const entry of zoneEntry) {
        for (const objective of entry.objectives) {
          const dialogues = objective.dialogues || (objective.dialogue ? [objective.dialogue] : []);
          const match = dialogues.find(
            (dialogue) =>
              dialogue.speaker.toLowerCase() === event.speaker.toLowerCase() &&
              normalizeDialogue(event.text).startsWith(normalizeDialogue(dialogue.text))
          );
          if (!match) continue;
          matched = true;
          if (!done.has(objective.id)) {
            done.add(objective.id);
            auto.add(objective.id);
          }
        }
      }
    }
    if (!matched) return false;

    character.done = [...done];
    character.auto = [...auto];
    character.triggers.push(key);
    this.#touch(character);
    return true;
  }

  #applyProofs(character, zoneName) {
    const proofKey = normalizeZone(zoneName);
    if (!proofKey) return;
    const done = new Set(character.done);
    const auto = new Set(character.auto);
    const proofs = new Set(character.proofs);
    if (proofs.has(proofKey)) return;

    let matched = false;
    for (const entry of this.index.entries) {
      for (const objective of entry.objectives) {
        if (!objective.provenBy) continue;
        if (!objective.provenBy.some((zone) => normalizeZone(zone) === proofKey)) continue;
        matched = true;
        if (!done.has(objective.id)) {
          done.add(objective.id);
          auto.add(objective.id);
        }
      }
    }
    if (!matched) return;
    proofs.add(proofKey);
    character.done = [...done];
    character.auto = [...auto];
    character.proofs = [...proofs];
  }

  /** Apply one parsed event. Returns true when state changed. */
  applyLine(line) {
    const event = parseLogLine(line);
    if (!event) return false;

    if (event.type === 'passive-quest') {
      const active = this.store.activeId ? this.store.characters[this.store.activeId] : null;
      if (!active) return false;
      return this.#applyPassiveQuest(active, event);
    }

    if (event.type === 'points') {
      const active = this.store.activeId ? this.store.characters[this.store.activeId] : null;
      if (!active) return false;
      return this.#applyPoints(active, event);
    }

    if (event.type === 'dialogue') {
      const active = this.store.activeId ? this.store.characters[this.store.activeId] : null;
      if (!active) return false;
      return this.#applyDialogue(active, event);
    }

    if (event.type === 'level') {
      const character = this.#ensureCharacter(event.name, event.level, event.className);
      if (this.store.pendingZone && !character.currentZone) {
        this.#visit(character, this.store.pendingZone);
        this.store.pendingZone = null;
      }
      this.store.activeId = character.id;
      this.#touch(character);
      return true;
    }

    const active = this.store.activeId ? this.store.characters[this.store.activeId] : null;
    if (!active) {
      this.store.pendingZone = event.zone;
      this.#write();
      this.#notify();
      return true;
    }
    this.#visit(active, event.zone);
    this.#touch(active);
    return true;
  }

  /**
   * Initial tail scan: infer the character and the current area, but do not
   * replay every zone in the log as "visited this run".
   */
  prime(lines) {
    let character = this.store.activeId ? this.store.characters[this.store.activeId] : null;
    let lastLevelAt = -1;
    let lastLevelName = null;

    for (const [index, line] of lines.entries()) {
      const event = parseLogLine(line);
      if (!event || event.type !== 'level') continue;
      lastLevelAt = index;
      lastLevelName = event.name;
      character = this.#ensureCharacter(event.name, event.level, event.className);
      this.store.activeId = character.id;
    }

    // Replay events in order. Zones move the position; dialogue and point rewards can
    // also prove steps that happened just before the app started. Dialogue is replayed
    // from the current area's entry so a level-up after a boss kill does not hide it.
    let cutoff = lastLevelAt;
    if (character && character.currentZone) {
      for (let index = lines.length - 1; index >= 0; index -= 1) {
        const event = parseLogLine(lines[index]);
        if (event && event.type === 'zone' && event.zone === character.currentZone) {
          cutoff = Math.min(cutoff, index);
          break;
        }
      }
    }

    let lastZone = null;
    if (character) {
      for (const [index, line] of lines.entries()) {
        const event = parseLogLine(line);
        if (!event) continue;
        const afterLevel = index > lastLevelAt || !lastLevelName;

        if (event.type === 'zone') {
          if (!afterLevel) continue;
          this.#visit(character, event.zone);
          lastZone = event.zone;
        } else if (event.type === 'dialogue') {
          if (index >= cutoff) this.#applyDialogue(character, event);
        } else if (event.type === 'points') {
          if (index >= cutoff) this.#applyPoints(character, event);
        } else if (event.type === 'passive-quest') {
          // /passives names claimed quests explicitly; replay it regardless of where
          // in the tail it appears.
          this.#applyPassiveQuest(character, event);
        }
      }
    } else {
      const zones = [];
      for (const [index, line] of lines.entries()) {
        if (index <= lastLevelAt && lastLevelName) continue;
        const event = parseLogLine(line);
        if (event && event.type === 'zone') zones.push(event.zone);
      }
      if (zones.length) {
        this.store.pendingZone = zones[zones.length - 1];
        lastZone = this.store.pendingZone;
      }
    }

    this.#write();
    this.#notify();
    return { character: character ? character.name : null, zone: lastZone };
  }

  setActive(id) {
    if (!this.store.characters[id]) return false;
    this.store.activeId = id;
    this.#write();
    this.#notify();
    return true;
  }

  createCharacter(name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) return { ok: false, reason: 'empty' };
    if (trimmed.length > 40) return { ok: false, reason: 'too-long' };
    const character = this.#ensureCharacter(trimmed);
    if (this.store.pendingZone && !character.currentZone) {
      this.#visit(character, this.store.pendingZone);
      this.store.pendingZone = null;
    }
    this.store.activeId = character.id;
    this.#touch(character);
    return { ok: true, id: character.id };
  }

  deleteCharacter(id) {
    if (!this.store.characters[id]) return false;
    delete this.store.characters[id];
    if (this.store.activeId === id) {
      this.store.activeId = Object.keys(this.store.characters)[0] || null;
    }
    this.#write();
    this.#notify();
    return true;
  }

  /**
   * "I started using Sarn mid-campaign": mark everything before the current position
   * done, so the checklist starts from here instead of listing old acts.
   */
  completeBefore(characterId = null) {
    const id = characterId || this.store.activeId;
    const character = id ? this.store.characters[id] : null;
    if (!character || !character.position) return { ok: false, reason: 'no-position' };

    const current = character.position.actIndex * 1000 + character.position.zoneIndex;
    const done = new Set(character.done);
    let added = 0;
    for (const act of this.index.acts) {
      for (const zone of this.index.zonesByAct.get(act.id) || []) {
        if (zone.actIndex * 1000 + zone.zoneIndex >= current) continue;
        for (const objective of zone.objectives) {
          if (done.has(objective.id)) continue;
          done.add(objective.id);
          added += 1;
        }
      }
    }
    character.done = [...done];
    this.#touch(character);
    return { ok: true, added };
  }

  toggle(objectiveId, done, characterId = null) {
    const id = characterId || this.store.activeId;
    const character = id ? this.store.characters[id] : null;
    if (!character) return { ok: false, reason: 'no-character' };

    const set = new Set(character.done);
    if (done) set.add(objectiveId);
    else set.delete(objectiveId);
    character.done = [...set];
    if (!done) character.auto = character.auto.filter((id) => id !== objectiveId);
    this.#touch(character);
    return { ok: true, done: Boolean(done) };
  }

  state() {
    const active = this.store.activeId ? this.store.characters[this.store.activeId] : null;
    const done = new Set(active ? active.done : []);
    const zoneCandidates =
      active && active.currentZone ? this.index.byName.get(normalizeZone(active.currentZone)) || [] : [];
    const zoneEntry =
      active && active.currentZone
        ? (active.currentActId
            ? zoneCandidates.find((entry) => entry.actId === active.currentActId) || null
            : this.resolveZone(active.currentZone, active)) || null
        : null;
    const position = active ? active.position : null;
    const actIndex = position ? position.actIndex : null;

    const here = zoneEntry
      ? zoneEntry.objectives.map((objective) => ({
          ...objective,
          done: done.has(objective.id),
          auto: Boolean(active && active.auto && active.auto.includes(objective.id))
        }))
      : null;

    // Missed = objectives in earlier areas of the current act that are still undone.
    // Earlier acts are history, not a to-do list, and are not shown here.
    const missed = [];
    const seen = new Set();
    if (active && position) {
      const act = this.index.acts[position.actIndex];
      if (act) {
        for (const zone of this.index.zonesByAct.get(act.id) || []) {
          if (zone.zoneIndex >= position.zoneIndex) break;
          for (const objective of zone.objectives) {
            if (done.has(objective.id) || seen.has(objective.id)) continue;
            seen.add(objective.id);
            missed.push({
        ...objective,
        done: false,
        visited: active.visits.some((visit) => normalizeZone(visit.zone) === normalizeZone(zone.name)),
        auto: Boolean(active && active.auto && active.auto.includes(objective.id))
      });
          }
        }
      }
    }

    // Next = the first undone objective after the current position.
    // How many objectives sit before the current position (drives the catch-up button).
    let earlierUndone = 0;
    if (active && position) {
      const current = position.actIndex * 1000 + position.zoneIndex;
      for (const act of this.index.acts) {
        for (const zone of this.index.zonesByAct.get(act.id) || []) {
          if (zone.actIndex * 1000 + zone.zoneIndex >= current) continue;
          for (const objective of zone.objectives) {
            if (!done.has(objective.id)) earlierUndone += 1;
          }
        }
      }
    }

    let next = null;
    if (position) {
      const current = position.actIndex * 1000 + position.zoneIndex;
      outer: for (const act of this.index.acts.slice(position.actIndex)) {
        for (const zone of this.index.zonesByAct.get(act.id) || []) {
          if (zone.actIndex * 1000 + zone.zoneIndex <= current) continue;
          for (const objective of zone.objectives) {
            if (done.has(objective.id) || objective.optional) continue;
            next = {
              ...objective,
              done: false,
              auto: Boolean(active && active.auto && active.auto.includes(objective.id))
            };
            break outer;
          }
        }
      }
    }

    // Guidance follows zone order, not quest completion. Anchor it to the
    // furthest area this character has actually visited, so returning to town
    // does not rewind "next" to an area already cleared.
    let nextZone = null;
    let furthest = zoneEntry || null;
    if (active && active.currentZone) {
      const actId = zoneEntry ? zoneEntry.actId : active.currentActId;
      for (const visit of active.visits || []) {
        const candidates = this.index.byName.get(normalizeZone(visit.zone)) || [];
        const entry =
          (actId ? candidates.find((candidate) => candidate.actId === actId) : null) ||
          candidates.find((candidate) => candidate.actIndex === (position ? position.actIndex : -1)) ||
          null;
        if (!entry) continue;
        if (
          !furthest ||
          entry.actIndex * 1000 + entry.zoneIndex > furthest.actIndex * 1000 + furthest.zoneIndex
        ) {
          furthest = entry;
        }
      }
    }
    if (furthest) {
      const current = furthest.actIndex * 1000 + furthest.zoneIndex;
      const ordered = [];
      for (const act of this.index.acts) {
        for (const zone of this.index.zonesByAct.get(act.id) || []) ordered.push(zone);
      }
      for (const zone of ordered) {
        if (zone.actIndex * 1000 + zone.zoneIndex <= current) continue;
        nextZone = {
          name: zone.name,
          actName: zone.actName,
          actId: zone.actId,
          guide: zone.guide
        };
        break;
      }
    }

    const acts = this.index.acts.map((act) => ({
      id: act.id,
      name: act.name,
      total: act.total,
      done: act.objectives.filter((objective) => done.has(objective.id)).length,
      current: Boolean(position && position.actIndex === act.actIndex)
    }));

    const inferred = actIndex !== null ? this.index.acts[actIndex] : null;

    return {
      ok: true,
      dataVersion: this.campaign.dataVersion || null,
      verified: this.campaign.verified !== false,
      activeId: this.store.activeId,
      characters: Object.values(this.store.characters)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((character) => ({
          id: character.id,
          name: character.name,
          className: character.className || null,
          level: character.level,
          zone: character.currentZone,
          done: character.done.length
        })),
      character: active
        ? {
            id: active.id,
            name: active.name,
            className: active.className || null,
            level: active.level,
            zone: active.currentZone,
            done: active.done.length,
            auto: active.auto.length
          }
        : null,
      pendingZone: active ? null : this.store.pendingZone,
      zone: zoneEntry
        ? {
            name: zoneEntry.name,
            actName: zoneEntry.actName,
            actId: zoneEntry.actId,
            town: zoneEntry.town,
            isTown: Boolean(zoneEntry.town && zoneEntry.name === zoneEntry.town),
            known: true
          }
        : active && active.currentZone
          ? {
              name: active.currentZone,
              actName: inferred ? inferred.name : null,
              actId: inferred ? inferred.id : null,
              known: false
            }
          : null,
      here,
      guide: zoneEntry ? zoneEntry.guide : [],
      forgotten: missed,
      earlierUndone,
      next,
      nextZone,
      acts,
      reason: !active ? 'no-character' : !zoneEntry ? (active.currentZone ? 'unknown-zone' : 'no-zone') : null
    };
  }

}

module.exports = {
  CampaignTracker,
  parseLogLine,
  buildZoneIndex,
  normalizeZone,
  characterId
};
