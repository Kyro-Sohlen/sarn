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
      return { ok: true, game, path: filePath, data: readCandidate(filePath) };
    } catch (error) {
      // A broken override must not hide the bundled copy.
      lastError = { path: filePath, message: error.message };
    }
  }

  return { ok: false, reason: lastError ? 'invalid-data' : 'missing', game, error: lastError };
}

module.exports = { load, GAME_FILES };
