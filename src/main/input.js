'use strict';

/**
 * Input synthesis + clipboard capture.
 *
 * Pressing the price-check hotkey while hovering an item should just work, the way
 * Awakened does it: synthesise Ctrl+C, then poll the clipboard until PoE has put the
 * item text there. No polling of the game, no reading of memory — one keystroke pair
 * per manual hotkey press, which is exactly what the overlay rules allow.
 *
 * Clipboard writes/reads are Promise-based on Electron 45 and plain values before
 * that, so both shapes are handled.
 */

const { clipboard } = require('electron');

let cachedHook;
let started = false;

function hook() {
  if (cachedHook !== undefined) return cachedHook;
  try {
    cachedHook = require('uiohook-napi');
  } catch {
    cachedHook = null;
  }
  return cachedHook;
}

function available() {
  return Boolean(hook() && hook().uIOhook);
}

/** The hook has to be running before it can synthesise events. */
function ensureStarted() {
  if (!available() || started) return available();
  try {
    hook().uIOhook.start();
    started = true;
  } catch {
    started = false;
  }
  return started;
}

function stop() {
  if (!started) return;
  try {
    hook().uIOhook.stop();
  } catch {
    /* already gone */
  }
  started = false;
}

function looksLikeItem(text) {
  return /^Item Class:/m.test(text || '') || /^Rarity:/m.test(text || '');
}

async function readClipboardText() {
  const value = clipboard.readText();
  return typeof value === 'string' ? value : await value;
}

async function writeClipboardText(value) {
  const result = clipboard.writeText(value);
  if (result && typeof result.then === 'function') await result;
}

/** Ctrl+C as one tap with a modifier. */
function sendCtrlC() {
  if (!ensureStarted()) return false;
  const { uIOhook, UiohookKey } = hook();
  uIOhook.keyTap(UiohookKey.C, [UiohookKey.Ctrl]);
  return true;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Copy whatever item the game is hovering, then put the previous clipboard back.
 *
 * @param {{pollMs?: number, timeoutMs?: number, restore?: boolean, settleMs?: number}} options
 * @returns {Promise<{ok: boolean, text?: string, reason?: string}>}
 */
async function copyHoveredItem({ pollMs = 40, timeoutMs = 1200, restore = true, settleMs = 90 } = {}) {
  if (!available()) return { ok: false, reason: 'no-input' };

  const before = await readClipboardText();
  const hadItem = looksLikeItem(before);

  // Clear a stale item so the poll cannot mistake it for a fresh copy.
  if (hadItem) await writeClipboardText('');
  await sleep(settleMs);

  if (!sendCtrlC()) return { ok: false, reason: 'no-input' };

  const deadline = Date.now() + timeoutMs;
  let captured = null;
  while (Date.now() < deadline) {
    await sleep(pollMs);
    const text = await readClipboardText();
    if (looksLikeItem(text)) {
      captured = text;
      break;
    }
  }

  if (restore && before) await writeClipboardText(before);
  if (!captured) return { ok: false, reason: 'nothing-copied' };
  return { ok: true, text: captured };
}

module.exports = { available, sendCtrlC, copyHoveredItem, looksLikeItem, readClipboardText, stop };
