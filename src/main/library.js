'use strict';

/**
 * User-authored companion files.
 *
 * Plain files under a single library root:
 *   Notes/<name>.txt
 *   Regex/<name>.json
 *
 * The default root is Documents/Sarn, and the user can point it elsewhere from
 * Settings. Existing files from the old %APPDATA%/Sarn location are copied on
 * the first default run; they are never deleted.
 */

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const watchers = new Map();
let rootPath = null;

const KINDS = {
  notes: { dir: 'Notes', extension: '.txt', json: false },
  regex: { dir: 'Regex', extension: '.json', json: true }
};

function config(kind) {
  const entry = KINDS[kind];
  if (!entry) throw new Error('unknown library kind');
  return entry;
}

function folder(kind) {
  const entry = config(kind);
  const dir = path.join(rootPath || path.join(app.getPath('documents'), 'Sarn'), entry.dir);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function root() {
  return rootPath || path.join(app.getPath('documents'), 'Sarn');
}

function copyLegacy(kind) {
  const entry = config(kind);
  const legacy = path.join(app.getPath('userData'), entry.dir);
  if (!fs.existsSync(legacy)) return;
  const target = folder(kind);
  if (fs.existsSync(target) && fs.readdirSync(target).length) return;
  fs.mkdirSync(target, { recursive: true });
  for (const file of fs.readdirSync(legacy)) {
    if (!file.toLowerCase().endsWith(entry.extension)) continue;
    try {
      fs.copyFileSync(path.join(legacy, file), path.join(target, file));
    } catch {
      /* a hand-broken file must not stop the rest of the copy */
    }
  }
}

function stopWatching() {
  for (const watcher of watchers.values()) {
    try {
      watcher.close();
    } catch {
      /* already gone */
    }
  }
  watchers.clear();
}

/**
 * Point the library at a folder. An empty path means Documents/Sarn.
 * Legacy AppData files are copied only for that default, never for a custom
 * folder the user explicitly picked.
 */
function configure(nextPath, { migrateLegacy = false } = {}) {
  const requested = String(nextPath || '').trim();
  const next = requested ? path.resolve(requested) : path.join(app.getPath('documents'), 'Sarn');
  fs.mkdirSync(next, { recursive: true });
  rootPath = next;
  stopWatching();
  if (migrateLegacy) {
    for (const kind of Object.keys(KINDS)) copyLegacy(kind);
  }
  return rootPath;
}

function safeBase(value, fallback) {
  const base = String(value || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 80)
    .trim();
  return base || fallback;
}

function idFromName(value) {
  return String(value || '').replace(/[\\/]/g, '').trim();
}

function uniquePath(dir, extension, base, ignoreId = null) {
  let candidate = `${base}${extension}`;
  let index = 2;
  while (fs.existsSync(path.join(dir, candidate)) && candidate !== ignoreId) {
    candidate = `${base} (${index})${extension}`;
    index += 1;
  }
  return candidate;
}

function readEntry(kind, dir, file) {
  const full = path.join(dir, file);
  const stat = fs.statSync(full);
  if (!stat.isFile()) return null;

  if (kind === 'regex') {
    let payload = {};
    try {
      payload = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch {
      /* a hand-edited file should still be recoverable */
    }
    return {
      id: file,
      name: String(payload.name || file.replace(/\.json$/i, '')),
      body: String(payload.code || ''),
      updated: stat.mtimeMs
    };
  }

  return {
    id: file,
    name: file.replace(/\.txt$/i, ''),
    body: fs.readFileSync(full, 'utf8'),
    updated: stat.mtimeMs
  };
}

function list(kind) {
  const entry = config(kind);
  const dir = folder(kind);
  const items = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.toLowerCase().endsWith(entry.extension)) continue;
    try {
      const item = readEntry(kind, dir, file);
      if (item) items.push(item);
    } catch {
      /* skip unreadable/hand-broken files */
    }
  }
  return items.sort((a, b) => b.updated - a.updated);
}

function save(kind, payload = {}) {
  const entry = config(kind);
  const dir = folder(kind);
  const requestedId = idFromName(payload.id);
  const fallback = kind === 'notes' ? 'Note' : 'Regex';
  const base = safeBase(payload.name, fallback);
  const body = String(payload.body ?? '');
  if (body.length > 2 * 1024 * 1024) throw new Error('file is too large');

  const existing = requestedId && fs.existsSync(path.join(dir, requestedId)) ? requestedId : null;
  let target = existing ? uniquePath(dir, entry.extension, base, existing) : uniquePath(dir, entry.extension, base);

  if (existing && target !== existing) {
    fs.renameSync(path.join(dir, existing), path.join(dir, target));
  }
  const full = path.join(dir, target);
  if (entry.json) {
    fs.writeFileSync(full, JSON.stringify({ name: base, code: body }, null, 2), 'utf8');
  } else {
    fs.writeFileSync(full, body, 'utf8');
  }

  return readEntry(kind, dir, target);
}

function remove(kind, id) {
  const entry = config(kind);
  const dir = folder(kind);
  const file = idFromName(id);
  if (!file || !file.toLowerCase().endsWith(entry.extension)) return false;
  const full = path.join(dir, file);
  if (!full.startsWith(dir + path.sep)) return false;
  if (!fs.existsSync(full)) return false;
  fs.unlinkSync(full);
  return true;
}

/**
 * Watch a library folder so files added, edited, renamed or deleted outside Sarn
 * show up in the companion too. Debounced because editors often write twice.
 */
function watch(kind, onChange) {
  const dir = folder(kind);
  if (watchers.has(kind)) return;
  try {
    let timer = null;
    const watcher = fs.watch(dir, { persistent: false }, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        try {
          onChange?.(kind);
        } catch {
          /* a closed window must not kill the watcher */
        }
      }, 250);
    });
    watcher.on('error', () => {
      watchers.delete(kind);
    });
    watchers.set(kind, watcher);
  } catch {
    /* watching is an enhancement; the manual refresh still works */
  }
}

module.exports = { list, save, remove, folder, watch, configure, root, stopWatching };
