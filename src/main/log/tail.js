'use strict';

/**
 * Reads the tail of Path of Exile's Client.txt.
 *
 * Deliberately pull-only: nothing here watches the file, nothing polls it on a
 * timer, and nothing reacts to changes on its own. The user presses Refresh and
 * this runs once. That is the distinction GGG's overlay rules care about.
 */

const fs = require('node:fs');
const path = require('node:path');

const TAIL_BYTES = 96 * 1024;

/**
 * Zone transitions.
 *
 * PoE 1 logs them as ": You have entered <Area>."
 * PoE 2 does NOT log that line at all (verified against a real 0.5.x log:
 * zero "You have entered" lines in 6,977 lines) — it logs
 * "[SCENE] Set Source [<Area>]" instead, plus a [LOADING SCREEN] line.
 */
const ZONE_PATTERNS = {
  poe1: /: You have entered (.+?)\.?\s*$/,
  poe2: /\[SCENE\] Set Source \[(.+?)\]/
};

/** Values that are technically "set source" but are not places. */
const ZONE_IGNORES = /^(\(null\)|\(unknown\)|Act \d+|.*\bHideout)$/i;

function findLastZone(lines, game = 'poe1') {
  const order = game === 'poe2' ? ['poe2', 'poe1'] : ['poe1', 'poe2'];

  for (const pattern of order) {
    const regex = ZONE_PATTERNS[pattern];
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const match = regex.exec(lines[index]);
      if (!match) continue;
      const zone = match[1].trim();
      if (!zone || ZONE_IGNORES.test(zone)) continue;
      return { zone, pattern, index, line: lines[index] };
    }
  }
  return null;
}

/**
 * @param {string} filePath
 * @returns {Promise<{ok: boolean, reason?: string, path?: string, sizeBytes?: number,
 *   mtime?: string, lastLine?: string, lines?: string[]}>}
 */
async function readTail(filePath, maxBytes = TAIL_BYTES) {
  if (!filePath) return { ok: false, reason: 'no-path' };

  let handle;
  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) return { ok: false, reason: 'not-a-file', path: filePath };

    const start = Math.max(0, stat.size - maxBytes);
    const length = stat.size - start;
    const buffer = Buffer.alloc(length);

    handle = await fs.promises.open(filePath, 'r');
    await handle.read(buffer, 0, length, start);

    let text = buffer.toString('utf8');
    // When we cut into the middle of a line, drop the partial first one.
    if (start > 0) text = text.slice(text.indexOf('\n') + 1);

    const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
    return {
      ok: true,
      path: filePath,
      sizeBytes: stat.size,
      mtime: stat.mtime.toISOString(),
      lastLine: lines[lines.length - 1] || '',
      lines
    };
  } catch (error) {
    const reason = error.code === 'ENOENT' ? 'missing' : error.code === 'EACCES' ? 'denied' : 'read-error';
    return { ok: false, reason, path: filePath, message: error.message };
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

/** Cheap health check used by the Refresh button. */
async function inspect(filePath, game = 'poe1') {
  const tail = await readTail(filePath);
  if (!tail.ok) return tail;

  const zone = findLastZone(tail.lines, game);
  return {
    ok: true,
    path: tail.path,
    sizeBytes: tail.sizeBytes,
    mtime: tail.mtime,
    lastLine: tail.lastLine,
    lineCount: tail.lines.length,
    lastZone: zone ? zone.zone : null,
    lastZonePattern: zone ? zone.pattern : null,
    lastZoneLine: zone ? zone.line : null
  };
}

function looksLikeClientLog(filePath) {
  return path.basename(filePath || '').toLowerCase() === 'client.txt';
}

module.exports = { readTail, inspect, findLastZone, looksLikeClientLog, TAIL_BYTES };
