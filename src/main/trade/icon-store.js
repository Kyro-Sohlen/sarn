'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

/**
 * Local icon store.
 *
 * Icons are tiny PNGs that never change for an item, so downloading them once and
 * serving them from userData removes a CDN dependency from every popup and keeps
 * working offline. Entries are refreshed monthly; while a download is in flight the
 * caller gets the CDN URL so the first paint is never empty.
 */

const REMOTE = 'https://web.poecdn.com';
const TTL_MS = 30 * 24 * 60 * 60 * 1000;
const USER_AGENT = 'Sarn price checker (+https://github.com/Kyro-Sohlen/sarn)';

const manifests = new Map();
const inFlight = new Set();
let pendingSave = null;

function iconsDir(cacheDir) {
  return path.join(cacheDir, 'icons');
}

function manifestPath(cacheDir) {
  return path.join(cacheDir, 'icon-manifest.json');
}

function manifestFor(cacheDir) {
  const known = manifests.get(cacheDir);
  if (known) return known;
  let loaded = { icons: {} };
  try {
    const disk = JSON.parse(fs.readFileSync(manifestPath(cacheDir), 'utf8'));
    if (disk && disk.icons) loaded = disk;
  } catch {
    /* first run */
  }
  manifests.set(cacheDir, loaded);
  return loaded;
}

function saveManifest(cacheDir) {
  if (pendingSave) clearTimeout(pendingSave);
  pendingSave = setTimeout(() => {
    pendingSave = null;
    const manifest = manifestFor(cacheDir);
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(manifestPath(cacheDir), JSON.stringify(manifest), 'utf8');
    } catch {
      /* cache is best effort */
    }
  }, 400);
}

function fileFor(cacheDir, id) {
  return path.join(iconsDir(cacheDir), `${id}.png`);
}

function isCached(cacheDir, id) {
  const entry = manifestFor(cacheDir).icons[id];
  if (!entry) return false;
  if (Date.now() - entry.at > TTL_MS) return false;
  try {
    return fs.existsSync(fileFor(cacheDir, id));
  } catch {
    return false;
  }
}

function localUrl(id) {
  return `sarn-icon://icons/${encodeURIComponent(id)}.png`;
}

function download(url, destination) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { headers: { 'User-Agent': USER_AGENT } }, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`icon ${response.statusCode}`));
        return;
      }
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      const temporary = `${destination}.part`;
      const stream = fs.createWriteStream(temporary);
      response.pipe(stream);
      stream.on('finish', () => {
        try {
          fs.renameSync(temporary, destination);
          resolve();
        } catch (error) {
          reject(error);
        }
      });
      stream.on('error', reject);
    });
    request.on('error', reject);
    request.setTimeout(8000, () => request.destroy(new Error('icon timeout')));
  });
}

async function ensureIcon(id, image, { cacheDir } = {}) {
  if (!cacheDir || !id || !image) return false;
  if (isCached(cacheDir, id)) return true;
  if (inFlight.has(`${cacheDir}|${id}`)) return false;

  inFlight.add(`${cacheDir}|${id}`);
  try {
    await download(`${REMOTE}${image}`, fileFor(cacheDir, id));
    manifestFor(cacheDir).icons[id] = { at: Date.now() };
    saveManifest(cacheDir);
    return true;
  } catch {
    return false;
  } finally {
    inFlight.delete(`${cacheDir}|${id}`);
  }
}

/**
 * URL for a renderer <img>. Local when cached, remote otherwise; an uncached icon is
 * queued in the background so the next popup uses the local copy.
 */
function resolveIcon(id, image, options = {}) {
  if (!image) return null;
  if (isCached(options.cacheDir, id)) return localUrl(id);
  ensureIcon(id, image, options).catch(() => {});
  return `${REMOTE}${image}`;
}

/** Download every icon in the background, three at a time, skipping cached ones. */
async function warmIcons(entries, { cacheDir, concurrency = 3 } = {}) {
  if (!cacheDir) return 0;
  const queue = entries.filter((entry) => entry.id && entry.image && !isCached(cacheDir, entry.id));
  let done = 0;

  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) {
      const entry = queue.shift();
      if (await ensureIcon(entry.id, entry.image, { cacheDir })) done += 1;
    }
  });
  await Promise.all(workers);
  return done;
}

/** Write every pending manifest now (called on quit, never during teardown). */
function flushManifests() {
  for (const [cacheDir, manifest] of manifests) {
    try {
      fs.writeFileSync(manifestPath(cacheDir), JSON.stringify(manifest));
    } catch {
      /* best effort */
    }
  }
}

module.exports = { ensureIcon, resolveIcon, warmIcons, localUrl, isCached, iconsDir, flushManifests };
