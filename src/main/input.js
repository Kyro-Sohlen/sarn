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
let altHeld = false;
const mouseHandlers = new Set();
const mouseUpHandlers = new Set();
const mouseMoveHandlers = new Set();
const ALT_KEYS = new Set(['Alt', 'AltRight']);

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
  if (!available()) return false;
  if (started) return true;

  try {
    const { uIOhook, UiohookKey } = hook();
    const isAlt = (event) => event.keycode === UiohookKey.Alt || event.keycode === UiohookKey.AltRight;
    uIOhook.on('keydown', (event) => {
      if (isAlt(event)) altHeld = true;
    });
    uIOhook.on('keyup', (event) => {
      if (isAlt(event)) altHeld = false;
    });
    uIOhook.on('mousedown', (event) => {
      for (const handler of mouseHandlers) {
        try {
          handler(event);
        } catch {
          /* a bad listener must not kill the hook */
        }
      }
    });
    uIOhook.on('mouseup', (event) => {
      for (const handler of mouseUpHandlers) {
        try {
          handler(event);
        } catch {
          /* a bad listener must not kill the hook */
        }
      }
    });
    uIOhook.on('mousemove', (event) => {
      for (const handler of mouseMoveHandlers) {
        try {
          handler(event);
        } catch {
          /* a bad listener must not kill the hook */
        }
      }
    });
    uIOhook.start();
    started = true;
  } catch {
    started = false;
  }
  return started;
}

/**
 * Start the hook at boot. Starting it lazily inside the hotkey handler loses the
 * very first synthetic keystroke while the hook thread spins up.
 */
function prepare() {
  return ensureStarted();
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

/**
 * Two ways to synthesise Ctrl+C. keyTap works most of the time; holding the keys
 * explicitly with a short gap survives clients that ignore very fast taps.
 */
function sendCtrlC(method = 0) {
  if (!ensureStarted()) return false;
  const { uIOhook, UiohookKey } = hook();

  if (method === 1) {
    uIOhook.keyToggle(UiohookKey.Ctrl, 'down');
    setTimeout(() => uIOhook.keyToggle(UiohookKey.C, 'down'), 30);
    setTimeout(() => uIOhook.keyToggle(UiohookKey.C, 'up'), 70);
    setTimeout(() => uIOhook.keyToggle(UiohookKey.Ctrl, 'up'), 100);
    return true;
  }

  uIOhook.keyTap(UiohookKey.C, [UiohookKey.Ctrl]);
  return true;
}

/** Focus the game search field (Ctrl+F), then paste into it. */
function sendCtrlF() {
  if (!ensureStarted()) return false;
  const { uIOhook, UiohookKey } = hook();
  uIOhook.keyTap(UiohookKey.F, [UiohookKey.Ctrl]);
  return true;
}

/** Paste once into the focused game field (used by the regex palette). */
function sendCtrlV() {
  if (!ensureStarted()) return false;
  const { uIOhook, UiohookKey } = hook();
  uIOhook.keyToggle(UiohookKey.Ctrl, 'down');
  setTimeout(() => uIOhook.keyToggle(UiohookKey.V, 'down'), 30);
  setTimeout(() => uIOhook.keyToggle(UiohookKey.V, 'up'), 70);
  setTimeout(() => uIOhook.keyToggle(UiohookKey.Ctrl, 'up'), 100);
  return true;
}

/**
 * With an Alt+… hotkey the Alt key is still physically down right after the
 * press, and the game then sees Ctrl+Alt+C and copies nothing. Wait for the user
 * to let go, never longer than the timeout. Only used before a retry, so the
 * common case stays instant.
 */
function waitForAltRelease(timeoutMs = 500) {
  if (!altHeld) return Promise.resolve();

  return new Promise((resolve) => {
    const { uIOhook, UiohookKey } = hook();
    const isAlt = (event) => event.keycode === UiohookKey.Alt || event.keycode === UiohookKey.AltRight;
    const finish = () => {
      clearTimeout(timer);
      uIOhook.off('keyup', onKeyup);
      resolve();
    };
    const onKeyup = (event) => {
      if (isAlt(event)) finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    uIOhook.on('keyup', onKeyup);
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Copy whatever item the game is hovering, then put the previous clipboard back.
 * Two attempts: a cold game can miss the first synthetic keystroke after a zone
 * load or when the client is mid-frame.
 *
 * @param {{pollMs?: number, timeoutMs?: number, restore?: boolean, settleMs?: number}} options
 * @returns {Promise<{ok: boolean, text?: string, reason?: string, attempts?: number}>}
 */
async function copyHoveredItem({ pollMs = 40, timeoutMs = 900, restore = true, settleMs = 90, attempts = 3 } = {}) {
  if (!available()) return { ok: false, reason: 'no-input' };

  const before = await readClipboardText();
  const hadItem = looksLikeItem(before);

  // Clear a stale item so the poll cannot mistake it for a fresh copy.
  if (hadItem) await writeClipboardText('');
  await sleep(settleMs);

  let captured = null;
  let usedMethod = null;
  const methods = [0, 1, 0].slice(0, Math.max(1, Math.min(3, attempts)));

  for (let attempt = 0; attempt < methods.length && !captured; attempt += 1) {
    const method = methods[attempt];
    if (!sendCtrlC(method)) return { ok: false, reason: 'no-input' };

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await sleep(pollMs);
      const text = await readClipboardText();
      if (looksLikeItem(text)) {
        captured = text;
        usedMethod = method;
        break;
      }
    }
    if (!captured && attempt < methods.length - 1) {
      // Retries: if Alt is still down the previous Ctrl+C was swallowed, and the
      // explicit key-hold variant covers clients that drop fast taps. Skipping
      // this wait after the last attempt keeps the no-item path fast.
      await waitForAltRelease(500);
      await sleep(80);
    }
  }

  if (restore && before) await writeClipboardText(before);
  if (!captured) return { ok: false, reason: 'nothing-copied', attempts: methods.length };
  return { ok: true, text: captured, attempts: methods.length, method: usedMethod };
}

/** Register a global mouse-down listener. Returns an unsubscribe function. */
function onMouseDown(handler) {
  if (typeof handler !== 'function') return () => {};
  mouseHandlers.add(handler);
  ensureStarted();
  return () => mouseHandlers.delete(handler);
}

function onMouseUp(handler) {
  if (typeof handler !== 'function') return () => {};
  mouseUpHandlers.add(handler);
  ensureStarted();
  return () => mouseUpHandlers.delete(handler);
}

function onMouseMove(handler) {
  if (typeof handler !== 'function') return () => {};
  mouseMoveHandlers.add(handler);
  ensureStarted();
  return () => mouseMoveHandlers.delete(handler);
}

module.exports = {
  available,
  prepare,
  sendCtrlC,
  sendCtrlF,
  sendCtrlV,
  copyHoveredItem,
  looksLikeItem,
  readClipboardText,
  onMouseDown,
  onMouseUp,
  onMouseMove,
  stop
};
