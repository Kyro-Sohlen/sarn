'use strict';

/**
 * Settings store.
 *
 * Lives in %APPDATA%/Sarn/settings.json — never next to the executable, because
 * Program Files is read-only and the app may be packed into an asar archive.
 * Writes are atomic (tmp file + rename) so a crash mid-write cannot corrupt the
 * user's configuration.
 */

const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  gameProfile: 'poe1',
  clientLogPath: '',
  libraryPath: '',
  hotkeys: {
    toggleClickThrough: 'Control+Shift+Space',
    toggleVisibility: 'Control+Shift+H',
    refresh: 'Control+Shift+R',
    priceCheck: 'Alt+Q',
    screenCheck: 'Alt+S',
    regexSearch: 'Alt+G'
  },
  // Companion panel behaviour. closeOnClickAway: clicking in the game hides it.
  companion: { closeOnClickAway: true, tasksPinned: false },
  // Pinned mini task panel position (per machine).
  tasks: { x: null, y: null },
  // Price popup, note editor and regex palette remember their last screen position.
  price: { x: null, y: null },
  regexPalette: { x: null, y: null, width: 300, height: 390 },
  note: { x: null, y: null, width: 680, height: 620 },
  window: { width: 420, height: 780, x: null, y: null },
  // Where the always-visible lens button sits. Per-machine, per-user.
  icon: { x: null, y: null },
  ui: { notes: '', lastView: 'feed' },
  // Quest ids the player has ticked off, per game. Survives restarts.
  progress: { poe1: {}, poe2: {} },
  trade: {
    league: '',
    game: '',
    leagues: { poe1: '', poe2: '' },
    restoreClipboard: true,
    hideOnBlur: true
  },
  updates: { manifestUrl: '', checkedAt: null }
};

const GAMES = new Set(['poe1', 'poe2']);

/** Paths worth probing per game, in order of likelihood. */
const LOG_CANDIDATES = {
  poe2: [
    'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
    'C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt',
    'D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
    'E:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt'
  ],
  poe1: [
    'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile\\logs\\Client.txt',
    'C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile\\logs\\Client.txt',
    'D:\\SteamLibrary\\steamapps\\common\\Path of Exile\\logs\\Client.txt',
    'E:\\SteamLibrary\\steamapps\\common\\Path of Exile\\logs\\Client.txt'
  ]
};

let cache = null;
let filePath = null;

function settingsPath() {
  if (!filePath) filePath = path.join(app.getPath('userData'), 'settings.json');
  return filePath;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Shallow-per-section merge: stored values win, unknown keys are dropped. */
function merge(base, patch) {
  const out = clone(base);
  for (const [key, value] of Object.entries(patch || {})) {
    if (!(key in out)) continue;
    const current = out[key];
    if (current && typeof current === 'object' && !Array.isArray(current) && value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (k in current) current[k] = v;
      }
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** Coerce a patch into something safe to persist. Unknown keys are ignored. */
function sanitize(patch) {
  const clean = {};
  if (!patch || typeof patch !== 'object') return clean;

  if (GAMES.has(patch.gameProfile)) clean.gameProfile = patch.gameProfile;

  if (typeof patch.clientLogPath === 'string' && patch.clientLogPath.length <= 4096) {
    clean.clientLogPath = patch.clientLogPath;
  }

  if (typeof patch.libraryPath === 'string') {
    const libraryPath = patch.libraryPath.trim().slice(0, 4096);
    if (!libraryPath || path.isAbsolute(libraryPath)) clean.libraryPath = libraryPath;
  }

  if (patch.hotkeys && typeof patch.hotkeys === 'object') {
    const hotkeys = {};
    for (const key of Object.keys(DEFAULTS.hotkeys)) {
      const value = patch.hotkeys[key];
      if (typeof value === 'string' && /^[A-Za-z0-9+]{1,64}$/.test(value)) hotkeys[key] = value;
    }
    if (Object.keys(hotkeys).length) clean.hotkeys = hotkeys;
  }

  if (patch.companion && typeof patch.companion === 'object') {
    const companion = {};
    if (typeof patch.companion.closeOnClickAway === 'boolean') {
      companion.closeOnClickAway = patch.companion.closeOnClickAway;
    }
    if (typeof patch.companion.tasksPinned === 'boolean') {
      companion.tasksPinned = patch.companion.tasksPinned;
    }
    if (Object.keys(companion).length) clean.companion = companion;
  }

  if (patch.tasks && typeof patch.tasks === 'object') {
    const tasks = {};
    for (const key of ['x', 'y']) {
      const value = patch.tasks[key];
      if (typeof value === 'number' && Number.isFinite(value)) tasks[key] = Math.round(value);
    }
    if (Object.keys(tasks).length) clean.tasks = tasks;
  }

  if (patch.price && typeof patch.price === 'object') {
    const price = {};
    for (const key of ['x', 'y']) {
      const value = patch.price[key];
      if (typeof value === 'number' && Number.isFinite(value)) price[key] = Math.round(value);
    }
    if (Object.keys(price).length) clean.price = price;
  }

  if (patch.regexPalette && typeof patch.regexPalette === 'object') {
    const regexPalette = {};
    for (const key of ['x', 'y', 'width', 'height']) {
      const value = patch.regexPalette[key];
      if (typeof value === 'number' && Number.isFinite(value)) regexPalette[key] = Math.round(value);
    }
    if (Object.keys(regexPalette).length) clean.regexPalette = regexPalette;
  }

  if (patch.note && typeof patch.note === 'object') {
    const note = {};
    for (const key of ['x', 'y', 'width', 'height']) {
      const value = patch.note[key];
      if (typeof value === 'number' && Number.isFinite(value)) note[key] = Math.round(value);
    }
    if (Object.keys(note).length) clean.note = note;
  }

  if (patch.ui && typeof patch.ui === 'object') {
    const ui = {};
    if (typeof patch.ui.notes === 'string') ui.notes = patch.ui.notes.slice(0, 200_000);
    if (['feed', 'price', 'settings'].includes(patch.ui.lastView)) ui.lastView = patch.ui.lastView;
    if (Object.keys(ui).length) clean.ui = ui;
  }

  if (patch.progress && typeof patch.progress === 'object') {
    const progress = {};
    for (const game of ['poe1', 'poe2']) {
      const source = patch.progress[game];
      if (!source || typeof source !== 'object') continue;
      const clean = {};
      for (const [id, value] of Object.entries(source).slice(0, 600)) {
        if (typeof value === 'boolean' && id.length <= 90) clean[id] = value;
      }
      progress[game] = clean;
    }
    if (Object.keys(progress).length) clean.progress = progress;
  }

  if (patch.trade && typeof patch.trade === 'object') {
    const trade = {};
    if (typeof patch.trade.league === 'string' && patch.trade.league.length <= 64) trade.league = patch.trade.league;
    if (GAMES.has(patch.trade.game)) trade.game = patch.trade.game;
    if (patch.trade.leagues && typeof patch.trade.leagues === 'object') {
      const leagues = {};
      for (const game of ['poe1', 'poe2']) {
        const value = patch.trade.leagues[game];
        if (typeof value === 'string' && value.length <= 64) leagues[game] = value;
      }
      if (Object.keys(leagues).length) trade.leagues = leagues;
    }
    if (typeof patch.trade.restoreClipboard === 'boolean') trade.restoreClipboard = patch.trade.restoreClipboard;
    if (typeof patch.trade.hideOnBlur === 'boolean') trade.hideOnBlur = patch.trade.hideOnBlur;
    if (Object.keys(trade).length) clean.trade = trade;
  }

  if (patch.window && typeof patch.window === 'object') {
    const win = {};
    for (const key of ['width', 'height', 'x', 'y']) {
      const value = patch.window[key];
      if (typeof value === 'number' && Number.isFinite(value)) win[key] = Math.round(value);
    }
    if (Object.keys(win).length) clean.window = win;
  }

  if (patch.icon && typeof patch.icon === 'object') {
    const icon = {};
    for (const key of ['x', 'y']) {
      const value = patch.icon[key];
      if (typeof value === 'number' && Number.isFinite(value)) icon[key] = Math.round(value);
    }
    if (Object.keys(icon).length) clean.icon = icon;
  }

  return clean;
}

function probeLogPaths(game = 'poe1') {
  for (const candidate of LOG_CANDIDATES[game] || []) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      /* unreadable drive, keep probing */
    }
  }
  return '';
}

/**
 * Which game a log path belongs to, from the install folder name.
 * Returns null for custom paths so a hand-picked file is never overridden.
 */
function gameOfPath(filePath) {
  const lower = String(filePath || '').toLowerCase();
  if (!lower) return null;
  if (lower.includes('path of exile 2')) return 'poe2';
  if (lower.includes('path of exile')) return 'poe1';
  return null;
}

function load() {
  if (cache) return cache;
  let stored = {};
  let existed = false;
  try {
    stored = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    existed = true;
  } catch {
    stored = {};
  }
  cache = merge(DEFAULTS, stored);
  if (!cache.clientLogPath) cache.clientLogPath = probeLogPaths(cache.gameProfile);
  // Materialise the defaults on first launch so the file is there to look at.
  if (!existed) save();
  return cache;
}

function get() {
  return load();
}

function save() {
  const target = settingsPath();
  const tmp = `${target}.tmp`;
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8');
    fs.renameSync(tmp, target);
    return true;
  } catch (error) {
    console.error('[sarn] could not persist settings:', error.message);
    return false;
  }
}

function update(patch) {
  const clean = sanitize(patch);
  const previous = load();
  cache = merge(previous, clean);

  // Leagues are per game; never carry a PoE1 league into PoE2 or vice versa.
  if (previous.gameProfile !== cache.gameProfile) cache.trade.league = '';

  // Switching game profile should not leave the other game's log wired up.
  const detected = gameOfPath(cache.clientLogPath);
  if (detected && detected !== cache.gameProfile) {
    const probed = probeLogPaths(cache.gameProfile);
    if (probed) cache.clientLogPath = probed;
    else cache.clientLogPath = '';
  }

  save();
  return cache;
}

function reset() {
  cache = clone(DEFAULTS);
  cache.clientLogPath = probeLogPaths(cache.gameProfile);
  save();
  return cache;
}

module.exports = {
  DEFAULTS,
  get,
  update,
  reset,
  save,
  sanitize,
  settingsPath,
  probeLogPaths,
  gameOfPath
};
