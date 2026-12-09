'use strict';

/**
 * Campaign data loader.
 *
 * Two layers, always in this order:
 *   1. %APPDATA%/Sarn/data/<file>   — downloaded by the updater (M5), wins
 *   2. <app>/data/<file>            — bundled with the build, fallback
 *
 * League updates therefore mean swapping one JSON file in userData, never
 * touching the installed application.
 */

const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const GAME_FILES = {
  poe1: 'poe1-campaign.json',
  poe2: 'poe2-campaign.json'
};

const GUIDE_FILES = {
  poe1: ['poe1-area-guide.json', 'poe1-act-steps.json']
};

function normalizeZone(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\((?:town|return)\)/gi, ' ')
    .replace(/^return to\s+/, '')
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function readGuide(files) {
  for (const file of files || []) {
    for (const dir of searchDirs()) {
      const filePath = path.join(dir, file);
      if (!fs.existsSync(filePath)) continue;
      try {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const steps = Array.isArray(data) ? data : Array.isArray(data.steps) ? data.steps : [];
        if (steps.length) return steps;
      } catch {
        /* ignore an unreadable guide; try the fallback */
      }
    }
  }
  return [];
}

/**
 * Attach concise per-area steps. These are guidance, not tracked progress: a zone
 * always shows what to do there, independent of which quest objective was ticked.
 */
function attachGuides(campaign, game) {
  const files = GUIDE_FILES[game];
  if (!files) return campaign;
  const steps = readGuide(files);
  if (!steps.length) return campaign;

  const byZone = new Map();
  for (const entry of steps) {
    if (!entry || !entry.zone || !Array.isArray(entry.steps)) continue;
    const key = `${entry.act}|${normalizeZone(entry.zone)}`;
    if (!byZone.has(key)) byZone.set(key, []);
    byZone.get(key).push(...entry.steps);
  }

  for (const [index, act] of (campaign.acts || []).entries()) {
    const actNumber = Number(String(act.id || '').replace(/^act/i, '')) || index + 1;
    for (const zone of act.zones || []) {
      const guide = byZone.get(`${actNumber}|${normalizeZone(zone.name)}`);
      if (guide && guide.length) zone.guide = guide;
    }
  }
  return campaign;
}

function searchDirs() {
  return [
    path.join(app.getPath('userData'), 'data'),
    path.join(app.getAppPath(), 'data')
  ];
}

function readCandidate(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object' || !Array.isArray(data.acts)) {
    throw new Error('missing "acts" array');
  }
  return data;
}

function load(game) {
  const file = GAME_FILES[game];
  if (!file) return { ok: false, reason: 'unknown-game', game };

  let lastError = null;
  for (const dir of searchDirs()) {
    const filePath = path.join(dir, file);
    if (!fs.existsSync(filePath)) continue;
    try {
      const data = attachGuides(readCandidate(filePath), game);
      return { ok: true, game, path: filePath, data };
    } catch (error) {
      // A broken override must not hide the bundled copy.
      lastError = { path: filePath, message: error.message };
    }
  }

  return { ok: false, reason: lastError ? 'invalid-data' : 'missing', game, error: lastError };
}

module.exports = { load, GAME_FILES };
