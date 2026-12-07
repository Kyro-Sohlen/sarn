'use strict';

/**
 * Optional trade session (POESESSID).
 *
 * This is a full login session token. It is therefore:
 *   - never written in plain text (Electron safeStorage → DPAPI on Windows),
 *   - never logged, never sent anywhere except pathofexile.com,
 *   - never baked into settings.json (which is plain JSON on disk),
 *   - removable in one click.
 *
 * With a session, GGG reports `Ip,Account` limits and the account bucket is the
 * user's own, instead of sharing the per-IP bucket with their browser.
 *
 * Electron 45 deprecates the synchronous safeStorage calls, so the async variants
 * are used where present with a sync fallback for older runtimes.
 */

const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const FILE = 'trade-session.bin';
const SESSION_PATTERN = /^[A-Za-z0-9]{16,128}$/;

let encryptionAvailable = null;
let token = null;

function filePath() {
  return path.join(app.getPath('userData'), FILE);
}

async function detectEncryption() {
  if (encryptionAvailable !== null) return encryptionAvailable;
  try {
    if (typeof safeStorage.isAsyncEncryptionAvailable === 'function') {
      encryptionAvailable = await safeStorage.isAsyncEncryptionAvailable();
    } else {
      encryptionAvailable = safeStorage.isEncryptionAvailable();
    }
  } catch {
    encryptionAvailable = false;
  }
  return encryptionAvailable;
}

async function encrypt(value) {
  if (typeof safeStorage.encryptStringAsync === 'function') {
    return safeStorage.encryptStringAsync(value);
  }
  return safeStorage.encryptString(value);
}

async function decrypt(buffer) {
  if (typeof safeStorage.decryptStringAsync === 'function') {
    return safeStorage.decryptStringAsync(buffer);
  }
  return safeStorage.decryptString(buffer);
}

function validate(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return { ok: false, reason: 'empty' };
  if (!SESSION_PATTERN.test(trimmed)) return { ok: false, reason: 'format' };
  return { ok: true, value: trimmed };
}

/** Decrypt the stored session into memory once, at startup. */
async function init() {
  await detectEncryption();
  token = null;
  try {
    if (await encryptionAvailable) {
      const encrypted = fs.readFileSync(filePath());
      token = (await decrypt(encrypted)) || null;
    }
  } catch {
    token = null;
  }
  return status();
}

/** In-memory copy for the HTTP layer. Never written back to disk. */
function getToken() {
  return token;
}

/** @returns {Promise<{ok: boolean, reason?: 'format'|'empty'|'no-encryption'|'io'}>} */
async function save(value) {
  const checked = validate(value);
  if (!checked.ok) return checked;
  if (!(await detectEncryption())) return { ok: false, reason: 'no-encryption' };

  try {
    const encrypted = await encrypt(checked.value);
    fs.mkdirSync(path.dirname(filePath()), { recursive: true });
    fs.writeFileSync(filePath(), encrypted, { mode: 0o600 });
    token = checked.value;
    return { ok: true };
  } catch {
    return { ok: false, reason: 'io' };
  }
}

async function clear() {
  token = null;
  try {
    fs.rmSync(filePath(), { force: true });
  } catch {
    /* nothing to remove */
  }
  return { ok: true };
}

function status() {
  let configured = false;
  try {
    configured = fs.existsSync(filePath());
  } catch {
    configured = false;
  }
  return { configured, encrypted: encryptionAvailable === true };
}

module.exports = { init, save, clear, status, getToken, validate };
