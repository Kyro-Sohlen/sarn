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
const LEVEL_RE = /\]\s*:\s*(.+?) is now level (\d+)\s*$/;
const NOISE_ZONE = /^(\(null\)|\(unknown\)|Unknown)$/;

/** Act 6 starts around level 43 in normal play; 40 is a safe cut. */
const SECOND_HALF_LEVEL = 40;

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
    const value = Number(level[2]);
    if (!name || !Number.isFinite(value)) return null;
    return { type: 'level', name, level: value };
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
  return { byName, acts };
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
    characters[id] = {
      id,
      name,
      level: Number.isFinite(value.level) ? value.level : null,
      createdAt: Number(value.createdAt) || Date.now(),
      updatedAt: Number(value.updatedAt) || Date.now(),
      currentZone: typeof value.currentZone === 'string' ? value.currentZone : null,
      currentActId: typeof value.currentActId === 'string' ? value.currentActId : null,
      actCursor: Number.isFinite(value.actCursor) ? value.actCursor : 0,
      visits: sanitizeVisits(value.visits),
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
    this.onChange = null;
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

  #ensureCharacter(name, level) {
    const id = characterId(name);
    let character = this.store.characters[id];
    if (!character) {
      character = {
        id,
        name: String(name).trim(),
        level: Number.isFinite(level) ? level : null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        currentZone: null,
        currentActId: null,
        actCursor: 0,
        visits: [],
        done: []
      };
      this.store.characters[id] = character;
    }
    if (Number.isFinite(level)) character.level = level;
    return character;
  }

  /**
   * Pick the occurrence of a repeated zone name that fits this character.
   * Level chooses the campaign half; actCursor breaks ties inside one half.
   */
  resolveZone(zoneName, character = null) {
    const candidates = this.index.byName.get(normalizeZone(zoneName));
    if (!candidates || !candidates.length) return null;
    if (candidates.length === 1) return candidates[0];

    let list = candidates;
    const level = character ? character.level : null;
    if (Number.isFinite(level)) {
      const secondHalf = level >= SECOND_HALF_LEVEL;
      const filtered = candidates.filter((entry) => (entry.actIndex >= 5) === secondHalf);
      if (filtered.length) list = filtered;
    }

    const cursor = character && Number.isFinite(character.actCursor) ? character.actCursor : 0;
    return list.find((entry) => entry.actIndex >= cursor) || list[list.length - 1];
  }

  #visit(character, zoneName) {
    const key = normalizeZone(zoneName);
    if (!key) return null;
    const entry = this.resolveZone(zoneName, character);
    character.currentZone = zoneName;
    character.currentActId = entry ? entry.actId : null;
    if (entry && entry.actIndex > (character.actCursor || 0)) character.actCursor = entry.actIndex;
    const duplicate = character.visits.some(
      (visit) => normalizeZone(visit.zone) === key && (!entry || !visit.actId || visit.actId === entry.actId)
    );
    if (!duplicate) character.visits.push({ zone: zoneName, actId: entry ? entry.actId : null });
    if (character.visits.length > 250) character.visits.splice(0, character.visits.length - 250);
    return entry;
  }

  /** Apply one parsed event. Returns true when state changed. */
  applyLine(line) {
    const event = parseLogLine(line);
    if (!event) return false;

    if (event.type === 'level') {
      const character = this.#ensureCharacter(event.name, event.level);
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
    let zone = null;

    for (const line of lines) {
      const event = parseLogLine(line);
      if (!event) continue;
      if (event.type === 'level') {
        character = this.#ensureCharacter(event.name, event.level);
        this.store.activeId = character.id;
      } else if (event.type === 'zone') {
        zone = event.zone;
      }
    }

    if (character && zone) this.#visit(character, zone);
    else if (!character && zone) this.store.pendingZone = zone;

    this.#write();
    this.#notify();
    return { character: character ? character.name : null, zone };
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

  toggle(objectiveId, done, characterId = null) {
    const id = characterId || this.store.activeId;
    const character = id ? this.store.characters[id] : null;
    if (!character) return { ok: false, reason: 'no-character' };

    const set = new Set(character.done);
    if (done) set.add(objectiveId);
    else set.delete(objectiveId);
    character.done = [...set];
    this.#touch(character);
    return { ok: true, done: Boolean(done) };
  }

  state() {
    const active = this.store.activeId ? this.store.characters[this.store.activeId] : null;
    const done = new Set(active ? active.done : []);
    const zoneEntry = active && active.currentZone ? this.resolveZone(active.currentZone, active) : null;

    const here = zoneEntry
      ? zoneEntry.objectives.map((objective) => ({ ...objective, done: done.has(objective.id) }))
      : null;

    const seen = new Set();
    const forgotten = [];
    if (active) {
      for (const visit of active.visits) {
        if (active.currentZone && normalizeZone(visit.zone) === normalizeZone(active.currentZone)) continue;
        const candidates = this.index.byName.get(normalizeZone(visit.zone)) || [];
        const entry = visit.actId
          ? candidates.find((candidate) => candidate.actId === visit.actId) || null
          : this.resolveZone(visit.zone, active);
        if (!entry) continue;
        for (const objective of entry.objectives) {
          if (done.has(objective.id) || seen.has(objective.id)) continue;
          seen.add(objective.id);
          forgotten.push({ ...objective, done: false });
        }
      }
      // Zones the player never entered still matter once their act is behind them.
      if (zoneEntry) {
        for (const act of this.index.acts) {
          if (act.actIndex >= zoneEntry.actIndex) break;
          for (const objective of act.objectives) {
            if (done.has(objective.id) || seen.has(objective.id)) continue;
            seen.add(objective.id);
            forgotten.push({ ...objective, done: false });
          }
        }
      }

      forgotten.sort((a, b) => {
        const actA = this.index.acts.findIndex((act) => act.id === a.actId);
        const actB = this.index.acts.findIndex((act) => act.id === b.actId);
        return actA - actB || a.zone.localeCompare(b.zone);
      });
    }

    const acts = this.index.acts.map((act) => ({
      id: act.id,
      name: act.name,
      total: act.total,
      done: act.objectives.filter((objective) => done.has(objective.id)).length,
      current: Boolean(zoneEntry && zoneEntry.actId === act.id)
    }));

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
          level: character.level,
          zone: character.currentZone,
          done: character.done.length
        })),
      character: active
        ? {
            id: active.id,
            name: active.name,
            level: active.level,
            zone: active.currentZone,
            done: active.done.length
          }
        : null,
      pendingZone: active ? null : this.store.pendingZone,
      zone: zoneEntry
        ? { name: zoneEntry.name, actName: zoneEntry.actName, actId: zoneEntry.actId, known: true }
        : active && active.currentZone
          ? { name: active.currentZone, actName: null, actId: null, known: false }
          : null,
      here,
      forgotten,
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
