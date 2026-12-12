'use strict';

/**
 * Sarn — campaign companion & price lens for Path of Exile 1 & 2.
 *
 * Three windows: a small always-visible lens (icon), the companion panel it
 * opens, and a price popup that only exists while the price-check hotkey is in
 * use. All state lives here; renderers get snapshots.
 */

const { app, Menu, globalShortcut, BrowserWindow, clipboard, ipcMain, net, protocol, screen, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const snip = require('./snip');
const { focusGame, warmFocus, stopFocus } = require('./focus');
const { loadStats } = require('./trade/stats');
const { loadItems } = require('./trade/items-data');
const { initUpdater } = require('./updater');
const { startGameWatch } = require('./game-watch');
const { createTray, updateTray, destroyTray } = require('./tray');

// Overlays over a fullscreen game should not run through the GPU compositor:
// transparent always-on-top windows plus D3D swap chains can make the display
// driver flip modes, which shows up as both monitors blanking for a moment.
// Sarn has no GPU-heavy content, so software compositing costs nothing.
app.disableHardwareAcceleration();

// Some Windows/driver combinations still reset the GPU when transparent
// always-on-top windows go through DirectComposition. Opt-in compatibility mode
// removes that path entirely.
const COMPAT = process.argv.includes('--compat') || process.env.SARN_COMPAT === '1';
if (COMPAT) {
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-gpu-compositing');
  app.commandLine.appendSwitch('disable-direct-composition');
  app.commandLine.appendSwitch('disable-features', 'DirectComposition');
  console.log('[sarn] compatibility mode: GPU/DirectComposition disabled');
}

// Custom scheme for locally cached item icons (see trade/icon-store.js). It must be
// registered before the app is ready, and only the icon cache directory is served.
protocol.registerSchemesAsPrivileged([
  { scheme: 'sarn-icon', privileges: { standard: true, secure: true, supportFetchAPI: true } }
]);

const settingsStore = require('./settings');
const library = require('./library');
const tradeHttp = require('./trade/http');
const { copyHoveredItem, sendCtrlF, sendCtrlV, stop: stopInput, available: inputAvailable, prepare: prepareInput, onMouseDown, onMouseUp, onMouseMove } = require('./input');
const {
  createCompanionWindow,
  createIconWindow,
  createNoteWindow,
  createPriceWindow,
  createRegexPaletteWindow,
  createTasksWindow,
  positionNearCursor,
  fitPriceWindow,
  placeOnDisplay,
  revealWindow,
  ICON_SIZE
} = require('./window');
const { registerIpc } = require('./ipc');
const { createCampaignService } = require('./game/service');

const SMOKE = process.argv.includes('--smoke');

// Inside a packaged app the code lives in a read-only asar, so smoke output has
// to go somewhere writable. Keeping this working means the shipped binary can be
// smoke-tested exactly like the dev tree.
const SMOKE_DIR = (() => {
  try {
    const dir = path.join(app.getAppPath(), '.smoke');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  } catch {
    return path.join(app.getPath('temp'), 'sarn-smoke');
  }
})();

const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');

function readPoe2MatrixManifest() {
  const candidates = [
    path.join(__dirname, '..', '..', 'data', 'poe2', 'db', 'build-manifest.json'),
    path.join(app.getAppPath(), 'data', 'poe2', 'db', 'build-manifest.json')
  ].flatMap((file) => [file, file.replace('app.asar', 'app.asar.unpacked')]);
  for (const file of candidates) {
    try {
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
      return {
        dataEra: manifest.dataEra || 'unknown',
        builtAt: manifest.builtAt || null,
        sourceDate: manifest.source?.commitDate || null,
        counts: manifest.counts || null
      };
    } catch {
      /* try the next packaged location */
    }
  }
  return null;
}

const POE2_MATRIX = readPoe2MatrixManifest();

let companionWindow = null;
let iconWindow = null;
let gameRunning = SMOKE;
let gameFocused = SMOKE;
let stopGameWatch = null;
let campaignService = null;
let tasksWindow = null;
let noteWindow = null;
let tasksPinned = Boolean(settingsStore.get().companion && settingsStore.get().companion.tasksPinned);
let priceWindow = null;
let regexPaletteWindow = null;

let clickThrough = false;
let lensDrag = null;
let hotkeyFailures = [];
let lastHotkeySignature = null;
const rendererErrors = [];

/* ---------------- state ---------------- */

function snapshot() {
  return {
    version: app.getVersion(),
    electron: process.versions.electron,
    clickThrough,
    companionOpen: Boolean(companionWindow && !companionWindow.isDestroyed() && companionWindow.isVisible()),
    inputAvailable: inputAvailable(),
    hotkeyFailures,
    platform: process.platform,
    poe2Matrix: POE2_MATRIX,
    settings: settingsStore.get()
  };
}

function liveWindows() {
  return [companionWindow, iconWindow, priceWindow].filter((win) => win && !win.isDestroyed());
}

function broadcast() {
  const state = snapshot();
  for (const win of liveWindows()) {
    win.webContents.send('sarn:state', state);
  }
}

/**
 * The running game owns the profile. Switching clears the other game's league,
 * reloads its campaign and Client.txt, and closes any price result from the old
 * game so the two cannot visually mix.
 */
function adoptDetectedGame(game) {
  if (game !== 'poe1' && game !== 'poe2') return;
  if (settingsStore.get().gameProfile === game) return;
  settingsStore.update({ gameProfile: game });
  registerHotkeys();
  campaignService?.restartIfNeeded();
  if (priceWindow && !priceWindow.isDestroyed() && priceWindow.isVisible()) closePrice();
  broadcast();
  writeHotkeyDebug({ event: 'game-profile-auto', game });
}

function reportRendererError(payload) {
  const entry = { at: new Date().toISOString(), ...payload };
  rendererErrors.push(entry);
  console.error('[sarn] renderer error:', JSON.stringify(entry));
}

/* ---------------- companion ---------------- */

/** Small append-only diagnostic for the auto-copy path. No clipboard contents. */
function writeCopyDebug(entry) {
  if (SMOKE) return;
  try {
    const file = path.join(app.getPath('userData'), 'copy-debug.log');
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, 'utf8');
    // Keep the file short.
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    if (lines.length > 40) fs.writeFileSync(file, `${lines.slice(-40).join('\n')}\n`, 'utf8');
  } catch {
    /* diagnostics must never break the app */
  }
}

/**
 * Display reconfiguration log. A monitor blanking for a second is either a driver
 * reset (visible in Event Viewer) or the OS re-arranging displays — this records
 * the second case, with timestamps to compare against what the user saw.
 */
function writeDisplayDebug(entry) {
  if (SMOKE) return;
  try {
    const file = path.join(app.getPath('userData'), 'display-debug.log');
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, 'utf8');
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    if (lines.length > 200) fs.writeFileSync(file, `${lines.slice(-200).join('\n')}\n`, 'utf8');
  } catch {
    /* diagnostics must never break the app */
  }
}

function watchDisplays() {
  const snapshot = () =>
    screen.getAllDisplays().map((display) => ({
      id: display.id,
      bounds: display.bounds,
      scale: display.scaleFactor,
      refresh: display.displayFrequency || null
    }));

  writeDisplayDebug({ at: new Date().toISOString(), event: 'start', displays: snapshot() });

  screen.on('display-metrics-changed', (_event, display, changedMetrics) => {
    writeDisplayDebug({
      at: new Date().toISOString(),
      event: 'metrics-changed',
      display: display.id,
      changed: changedMetrics,
      displays: snapshot()
    });
  });
  screen.on('display-added', (_event, display) => {
    writeDisplayDebug({ at: new Date().toISOString(), event: 'display-added', display: display.id });
  });
  screen.on('display-removed', (_event, display) => {
    writeDisplayDebug({ at: new Date().toISOString(), event: 'display-removed', display: display.id });
  });
}

function setClickThrough(value, { focus = true } = {}) {
  clickThrough = Boolean(value);
  if (!companionWindow || companionWindow.isDestroyed()) return clickThrough;

  // forward:true keeps mouse move events flowing while click-through is on.
  companionWindow.setIgnoreMouseEvents(clickThrough, { forward: true });
  if (!clickThrough && focus) {
    presentCompanion();
  // Opening S always lands on the Companion, never a panel the user left open.
  if (companionWindow && !companionWindow.isDestroyed()) {
    companionWindow.webContents.send('sarn:companion:home');
  }
    companionWindow.focus();
  }
  broadcast();
  return clickThrough;
}

/**
 * Bring the panel on screen without activating it. showInactive() alone can fail to
 * resurrect a hidden always-on-top window on Windows (the same quirk that lost the
 * lens). The fallback shows the window with focusable temporarily off: a window that
 * cannot be focused cannot steal the game's foreground.
 */
function presentCompanion() {
  if (!companionWindow || companionWindow.isDestroyed()) return;
  if (!companionWindow.isVisible()) {
    revealWindow(companionWindow, { focus: false });
    if (!companionWindow.isVisible()) {
      companionWindow.setFocusable(false);
      revealWindow(companionWindow, { focus: false });
      companionWindow.setFocusable(true);
    }
  }
  // The window is created screen-saver-top; do not moveTop() again here. That
  // extra native call makes Windows replay the show transition.
}

function overlayVisible() {
  return [companionWindow, tasksWindow, priceWindow, noteWindow, regexPaletteWindow].some(
    (win) => win && !win.isDestroyed() && win.isVisible()
  );
}

function pointInWindow(win, event, pad = 0) {
  if (!win || win.isDestroyed() || !win.isVisible()) return false;
  const [x, y] = win.getPosition();
  const [width, height] = win.getSize();
  return (
    event.x >= x - pad &&
    event.x <= x + width + pad &&
    event.y >= y - pad &&
    event.y <= y + height + pad
  );
}

let lensHideTimer = null;
let gameBlurTimer = null;

function sarnWindowFocused() {
  return [companionWindow, tasksWindow, priceWindow, noteWindow, regexPaletteWindow].some(
    (win) => win && !win.isDestroyed() && win.isFocused()
  );
}

function clearGameBlurTimer() {
  if (!gameBlurTimer) return;
  clearTimeout(gameBlurTimer);
  gameBlurTimer = null;
}

function hideSurfacesForGameBlur() {
  if (gameRunning && !gameFocused && !sarnWindowFocused()) {
    for (const win of [companionWindow, tasksWindow, priceWindow, noteWindow, regexPaletteWindow]) {
      if (win && !win.isDestroyed() && win.isVisible()) win.hide();
    }
    hideLensNow();
  }
}

function scheduleGameBlurHide() {
  clearGameBlurTimer();
  gameBlurTimer = setTimeout(() => {
    gameBlurTimer = null;
    hideSurfacesForGameBlur();
  }, 350);
}

function hideLensNow() {
  if (lensHideTimer) {
    clearTimeout(lensHideTimer);
    lensHideTimer = null;
  }
  if (iconWindow && !iconWindow.isDestroyed() && iconWindow.isVisible()) iconWindow.hide();
}

// Windows' snipping overlay must own the mouse. While a capture front end is
// foreground, suspend every Sarn surface so neither the lens nor the companion
// can eat the click that starts the snip.
let captureSuspended = null;

function suspendForCapture() {
  if (captureSuspended) return;
  captureSuspended = {};
  const surfaces = [
    ['companion', companionWindow],
    ['tasks', tasksWindow],
    ['price', priceWindow],
    ['note', noteWindow],
    ['regex', regexPaletteWindow],
    ['icon', iconWindow]
  ];
  for (const [name, win] of surfaces) {
    if (!win || win.isDestroyed() || !win.isVisible()) continue;
    captureSuspended[name] = true;
    win.hide();
  }
}

function resumeAfterCapture() {
  if (!captureSuspended) return;
  const previous = captureSuspended;
  captureSuspended = null;
  const restore = [
    ['companion', companionWindow],
    ['tasks', tasksWindow],
    ['price', priceWindow],
    ['note', noteWindow],
    ['regex', regexPaletteWindow]
  ];
  for (const [name, win] of restore) {
    if (!previous[name] || !win || win.isDestroyed()) continue;
    revealWindow(win, { focus: false });
    if (name !== 'note') win.setAlwaysOnTop(true, 'screen-saver');
  }
  if (previous.icon || gameFocused || overlayVisible()) revealLens();
}

/**
 * The lens lives while the game is focused or while a Sarn panel is open. It must
 * never disappear simply because opening the companion took focus from the game.
 */
function keepLensOnTop() {
  if (captureSuspended) return;
  if (!iconWindow || iconWindow.isDestroyed() || !iconWindow.isVisible()) return;
  if (!iconWindow.isAlwaysOnTop()) iconWindow.setAlwaysOnTop(true, 'screen-saver');
}

/** Transparent always-on-top windows can lose their first frame after show/focus. */
function repaintLens() {
  if (!iconWindow || iconWindow.isDestroyed()) return;
  try {
    iconWindow.webContents.invalidate();
  } catch {
    /* not fatal */
  }
}

function revealLens(force = false) {
  if (captureSuspended) return;
  if (!force && (!gameRunning || !gameFocused) && !overlayVisible()) return;
  if (!iconWindow || iconWindow.isDestroyed()) return;
  if (lensHideTimer) {
    clearTimeout(lensHideTimer);
    lensHideTimer = null;
  }
  if (!iconWindow.isVisible()) iconWindow.showInactive();
  // Force a fresh frame after showInactive; Windows can otherwise present the
  // transparent lens as an empty white circle until the next paint.
  repaintLens();
  // The game's mouse capture can swallow Chromium's pointer events; the global
  // hook owns lens clicks, but the window itself must still accept hit testing.
  try {
    iconWindow.setIgnoreMouseEvents(false);
  } catch {
    /* not fatal */
  }
  keepLensOnTop();
}

/**
 * Hide only when the game is not active and no Sarn surface is open. The short
 * delay absorbs stash/loading focus blips without leaving the S on the desktop.
 */
function syncLensVisibility({ delayHide = 0 } = {}) {
  if (captureSuspended) {
    hideLensNow();
    return;
  }
  if (lensHideTimer) {
    clearTimeout(lensHideTimer);
    lensHideTimer = null;
  }
  if ((gameRunning && gameFocused) || overlayVisible()) {
    revealLens();
    return;
  }
  if (delayHide > 0) {
    lensHideTimer = setTimeout(() => {
      lensHideTimer = null;
      if ((!gameRunning || !gameFocused) && !overlayVisible()) hideLensNow();
    }, delayHide);
  } else {
    hideLensNow();
  }
}

function showCompanion() {
  if (!companionWindow || companionWindow.isDestroyed()) return;
  // Opening the panel on purpose must hand the mouse back, but it must NOT take the
  // foreground: activating a window over the game makes Windows drop out of the
  // game's fullscreen state and reveal the taskbar/Start menu. showInactive() draws
  // the panel; the first real click inside it focuses it as usual.
  if (clickThrough) setClickThrough(false, { focus: false });
  if (tasksPinned) hideTasks();
  presentCompanion();
  if (companionWindow && !companionWindow.isDestroyed()) {
    writeHotkeyDebug({
      event: 'companion-show',
      visible: companionWindow.isVisible(),
      focused: companionWindow.isFocused(),
      gameFocused,
      bounds: companionWindow.getBounds()
    });
  }
  // The lens stays as the way back in while the panel is open, even though the
  // panel now owns focus and gameFocused is false.
  syncLensVisibility();
  broadcast();
}

/** Show the lens if something hid it; never destroys the only way back in. */
function hideCompanion({ refocusGame = true } = {}) {
  if (!companionWindow || companionWindow.isDestroyed()) return;
  // The game-focus watcher may have queued a hide when the companion took focus.
  // That timer must not fire after we deliberately close the panel.
  clearGameBlurTimer();
  companionWindow.hide();
  // Pinned mode: closing the full panel hands over to the mini task panel.
  if (tasksPinned) showTasks();
  // Closing the panel returns you to the game; the S must not vanish while
  // Windows is still handing focus back. The blur watcher will hide it only if
  // focus actually goes to another app.
  if (gameRunning) {
    revealLens(true);
  } else {
    syncLensVisibility({ delayHide: 900 });
  }
  // Closing the panel always hands focus back to the game when it is running.
  // Click-away used to pass refocusGame:false, but the click can be consumed before
  // Windows gives the game focus, leaving an invisible Sarn window as foreground
  // and the lens hidden forever.
  if (refocusGame && !SMOKE && gameRunning && !gameFocused) {
    focusGame().then((result) => {
      if (!result.ok) return;
      gameFocused = true;
      syncLensVisibility();
    });
  }
  broadcast();
}

function openNoteWindow(payload = {}) {
  const note = {
    id: typeof payload.id === 'string' ? payload.id : null,
    name: typeof payload.name === 'string' ? payload.name : '',
    body: typeof payload.body === 'string' ? payload.body : ''
  };

  if (noteWindow && !noteWindow.isDestroyed()) {
    if (noteWindow.isMinimized()) noteWindow.restore();
    noteWindow.webContents.send('sarn:note:data', note);
    revealWindow(noteWindow, { focus: true });
    return noteWindow;
  }

  noteWindow = createNoteWindow({
    preloadPath: PRELOAD,
    settings: settingsStore.get(),
    onBoundsChange: (bounds) => settingsStore.update({ note: bounds })
  });
  watchRenderer(noteWindow, 'note');
  // The companion is intentionally screen-saver-top above the game. While a
  // note is focused, temporarily demote it so the note (and its resize edge)
  // can sit above the companion.
  noteWindow.on('focus', () => {
    if (companionWindow && !companionWindow.isDestroyed() && companionWindow.isVisible()) {
      companionWindow.setAlwaysOnTop(false);
    }
  });
  noteWindow.on('blur', () => {
    if (companionWindow && !companionWindow.isDestroyed() && companionWindow.isVisible()) {
      companionWindow.setAlwaysOnTop(true, 'screen-saver');
    }
  });
  noteWindow.once('ready-to-show', () => {
    if (!noteWindow || noteWindow.isDestroyed()) return;
    revealWindow(noteWindow, { focus: true });
  });
  noteWindow.webContents.once('did-finish-load', () => {
    if (noteWindow && !noteWindow.isDestroyed()) noteWindow.webContents.send('sarn:note:data', note);
  });
  noteWindow.on('closed', () => {
    noteWindow = null;
    if (companionWindow && !companionWindow.isDestroyed() && companionWindow.isVisible()) {
      companionWindow.setAlwaysOnTop(true, 'screen-saver');
    }
  });
  return noteWindow;
}

function ensureTasksWindow() {  if (tasksWindow && !tasksWindow.isDestroyed()) return tasksWindow;
  tasksWindow = createTasksWindow({
    preloadPath: PRELOAD,
    settings: settingsStore.get(),
    onBoundsChange: (bounds) => settingsStore.update({ tasks: bounds }),
    anchor: iconWindow && !iconWindow.isDestroyed() ? iconWindow.getBounds() : null
  });
  watchRenderer(tasksWindow, 'tasks');
  for (const event of ['move', 'focus', 'show']) tasksWindow.on(event, keepLensOnTop);
  tasksWindow.on('closed', () => {
    tasksWindow = null;
  });
  return tasksWindow;
}

function pushTasksState() {
  if (!tasksWindow || tasksWindow.isDestroyed()) return;
  tasksWindow.webContents.send('sarn:campaign:changed', campaignService ? campaignService.state() : null);
}

function showTasks() {
  const panel = ensureTasksWindow();
  pushTasksState();
  revealWindow(panel, { focus: false });
  revealLens();
}

function hideTasks() {
  if (tasksWindow && !tasksWindow.isDestroyed()) tasksWindow.hide();
  clearGameBlurTimer();
  syncLensVisibility({ delayHide: 260 });
}

function setTasksPinned(value) {
  tasksPinned = Boolean(value);
  settingsStore.update({ companion: { tasksPinned } });
  if (tasksPinned) {
    showTasks();
    if (companionWindow && !companionWindow.isDestroyed() && companionWindow.isVisible()) {
      companionWindow.hide();
    }
    syncLensVisibility();
  } else {
    hideTasks();
  }
  broadcast();
  return snapshot();
}

function fitTasksWindow(height) {
  if (!tasksWindow || tasksWindow.isDestroyed()) return;
  const value = Math.round(Number(height));
  if (!Number.isFinite(value)) return;
  const [width] = tasksWindow.getSize();
  const [x, y] = tasksWindow.getPosition();
  const next = Math.max(140, Math.min(540, value));
  const bounds = tasksWindow.getBounds();
  if (bounds.height === next) return;
  tasksWindow.setBounds({ x, y, width, height: next });
}

/** Move the lens to a screen position, clamped to the display under the pointer. */
function moveIcon(position) {
  if (!iconWindow || iconWindow.isDestroyed() || !position) return;
  const x = Math.round(Number(position.x));
  const y = Math.round(Number(position.y));
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const display = screen.getDisplayNearestPoint({ x: x + ICON_SIZE / 2, y: y + ICON_SIZE / 2 });
  const area = display.workArea;
  const nextX = Math.max(area.x, Math.min(x, area.x + area.width - ICON_SIZE));
  const nextY = Math.max(area.y, Math.min(y, area.y + area.height - ICON_SIZE));
  iconWindow.setPosition(nextX, nextY);
}

function toggleCompanion() {
  if (!companionWindow || companionWindow.isDestroyed()) return;
  // With the task panel pinned, the lens toggles between the full panel and the mini.
  if (companionWindow.isVisible()) hideCompanion();
  else showCompanion();
}

/* ---------------- price popup ---------------- */

function ensurePriceWindow() {
  if (priceWindow && !priceWindow.isDestroyed()) return Promise.resolve(priceWindow);

  priceWindow = createPriceWindow({
    preloadPath: PRELOAD,
    settings: settingsStore.get(),
    onBoundsChange: (bounds) => settingsStore.update({ price: bounds })
  });
  watchRenderer(priceWindow, 'price');
  for (const event of ['move', 'focus', 'show']) priceWindow.on(event, keepLensOnTop);

  priceWindow.on('blur', () => {
    // Smoke runs keep it open so screenshots are deterministic.
    if (SMOKE) return;
    const { hideOnBlur } = settingsStore.get().trade || {};
    if (hideOnBlur !== false) closePrice();
  });
  priceWindow.on('closed', () => {
    priceWindow = null;
  });

  const loaded = new Promise((resolve) => {
    priceWindow.webContents.once('did-finish-load', () => resolve(priceWindow));
  });
  return loaded;
}

async function openPriceCheck(options = {}) {
  const win = await ensurePriceWindow();
  if (!win || win.isDestroyed()) return;
  // Drop the previous item immediately, before the clipboard/keyboard work.
  // Otherwise the old card stays on screen for the whole copy delay.
  if (win.isVisible()) win.hide();

  const settings = settingsStore.get();
  const fromScreen = Boolean(options.fromScreen);
  let itemText = typeof options.itemText === 'string' && options.itemText ? options.itemText : null;
  let copyFailed = false;

  // Copy first, show second. Showing the popup before the copy — even with
  // showInactive — can pull focus off the game, and the synthetic Ctrl+C then
  // lands nowhere. The screen path never touches the clipboard.
  const focused = BrowserWindow.getFocusedWindow();
  const ownWindow =
    focused && [iconWindow, companionWindow, tasksWindow, priceWindow].includes(focused);
  if (!fromScreen && !itemText && settings.trade && !SMOKE) {
    // On the normal Alt+D path the game is already foreground; calling the Win32
    // focus helper anyway costs ~100ms. Only focus when the watcher says the game
    // is not focused (or a Sarn window is active, e.g. after Alt+S).
    let restored = { ok: false, skipped: false };
    try {
      restored =
        gameFocused && !ownWindow
          ? { ok: true, skipped: true }
          : await focusGame(settings.gameProfile);
    } catch (error) {
      restored = { ok: false, skipped: false, error: error.message };
    }
    writeHotkeyDebug({ event: 'focus-game', restored: restored.ok, skipped: Boolean(restored.skipped) });

    if (ownWindow) {
      // A Sarn window was focused; blur it before sending Ctrl+C.
      focused.blur();
      await new Promise((resolve) => setTimeout(resolve, 120));
    }

    const started = Date.now();
    // Fast path: a real item copy lands in ~150 ms. Waiting 4 s + retry made a
    // no-item press feel hung. One or two short attempts is enough; if there is
    // no item, the window opens on the manual screen immediately afterwards.
    let captured = { ok: false, reason: 'copy-error', attempts: 0 };
    try {
      captured = await Promise.race([
        copyHoveredItem({
          restore: settings.trade.restoreClipboard !== false,
          timeoutMs: 250,
          attempts: 1,
          settleMs: 40
        }),
        new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: 'timeout', attempts: 0 }), 700))
      ]);
    } catch (error) {
      captured = { ok: false, reason: error.message || 'copy-error', attempts: 0 };
    }
    if (captured.ok) itemText = captured.text;
    else {
      copyFailed = true;
      if (!restored.ok) {
        options.errorText =
          options.errorText ||
          'Sarn could not bring the game to the foreground. Click the game window, hover the item, and press the hotkey again.';
      }
    }
    writeCopyDebug({
      at: new Date().toISOString(),
      ok: captured.ok,
      reason: captured.reason || null,
      attempts: captured.attempts || 0,
      method: captured.method === undefined ? null : captured.method,
      elapsedMs: Date.now() - started,
      itemChars: captured.text ? captured.text.length : 0
    });
  }

  // Alt+D stays the exact clipboard path. Screen OCR is a deliberate Alt+S action.
  fitPriceWindow(win, copyFailed);
  const savedPrice = settingsStore.get().price || {};
  if (Number.isFinite(savedPrice.x) && Number.isFinite(savedPrice.y)) {
    const [width, height] = win.getSize();
    const restored = placeOnDisplay({ x: savedPrice.x, y: savedPrice.y, width, height });
    win.setPosition(restored.x, restored.y);
  } else {
    positionNearCursor(win);
  }

  // Send the item first and show only after the renderer has painted it, so the
  // window never appears empty and then re-draws (that read as "opening twice").
  const painted = new Promise((resolve) => {
    const done = () => {
      ipcMain.removeListener('sarn:price-ready', done);
      resolve();
    };
    ipcMain.once('sarn:price-ready', done);
    setTimeout(done, 600);
  });

  // A visible popup still shows the previous item until the renderer paints the
  // new one. It was hidden at the top of the hotkey; handing over the new item
  // now keeps the copy/search path unblocked.
  win.webContents.send('sarn:price-begin', {
    itemText,
    copyFailed: copyFailed || (fromScreen && !itemText),
    errorText: options.errorText || null,
    fromScreen
  });
  writeHotkeyDebug({ event: 'begin-sent', itemChars: itemText ? itemText.length : 0, copyFailed });
  await painted;
  revealWindow(win, { focus: true });
  revealLens();
  // Do not call moveTop() here: on Windows it can activate the popup and take focus
  // from the game, which makes a second Alt+D fail to copy. alwaysOnTop already
  // keeps it above the game.
  writeHotkeyDebug({
    event: 'shown',
    visible: win.isVisible(),
    focused: win.isFocused(),
    top: win.isAlwaysOnTop(),
    bounds: win.getBounds()
  });
}

async function openSnipCheck() {
  writeHotkeyDebug({ event: 'fired', action: 'screenCheck' });
  let itemText = null;
  let errorText = null;
  try {
    // Alt+S is strictly the selected-area path. Never fall back to a full-screen
    // capture: that would read chat/UI outside the user's selection.
    itemText = await snip.readSnipItemText();
    writeHotkeyDebug({ event: 'snip-selected', chars: itemText ? itemText.length : 0 });
  } catch (snipError) {
    writeHotkeyDebug({ event: 'snip-error', error: snipError.message });
    errorText =
      `Selected area could not be read: ${snipError.message}. ` +
      'Select the item name, base type and modifiers together.';
  }
  await focusGame(settingsStore.get().gameProfile).catch(() => {});
  await openPriceCheck({ itemText: itemText || '', errorText, fromScreen: true });
}

function closePrice() {
  if (!priceWindow || priceWindow.isDestroyed()) return;
  clearGameBlurTimer();
  priceWindow.hide();
  syncLensVisibility({ delayHide: 260 });
}

/* ---------------- regex palette ---------------- */

function ensureRegexPalette() {
  if (regexPaletteWindow && !regexPaletteWindow.isDestroyed()) return regexPaletteWindow;
  regexPaletteWindow = createRegexPaletteWindow({
    preloadPath: PRELOAD,
    settings: settingsStore.get(),
    onBoundsChange: (bounds) => settingsStore.update({ regexPalette: bounds })
  });
  watchRenderer(regexPaletteWindow, 'regex-palette');
  for (const event of ['move', 'focus', 'show']) regexPaletteWindow.on(event, keepLensOnTop);
  regexPaletteWindow.on('closed', () => {
    regexPaletteWindow = null;
  });
  return regexPaletteWindow;
}

function closeRegexPalette() {
  if (!regexPaletteWindow || regexPaletteWindow.isDestroyed()) return;
  clearGameBlurTimer();
  regexPaletteWindow.hide();
  syncLensVisibility({ delayHide: 220 });
}

function openRegexPalette() {
  if (!gameRunning) return;
  if (regexPaletteWindow && !regexPaletteWindow.isDestroyed() && regexPaletteWindow.isVisible()) {
    closeRegexPalette();
    return;
  }
  const win = ensureRegexPalette();
  const stored = settingsStore.get().regexPalette || {};
  if (!Number.isFinite(stored.x) || !Number.isFinite(stored.y)) positionNearCursor(win, 14);
  revealWindow(win, { focus: true });
  win.webContents.send('sarn:regex:refresh');
  writeHotkeyDebug({ event: 'regex-palette' });
}

async function pasteRegex(id) {
  const entry = library.list('regex').find((item) => item.id === id);
  if (!entry) return { ok: false, reason: 'not-found' };
  const written = clipboard.writeText(entry.body);
  if (written && typeof written.then === 'function') await written;
  // Clicking the palette made it focused. Return to the game, then explicitly
  // focus its search field before pasting.
  await focusGame(settingsStore.get().gameProfile).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 70));
  sendCtrlF();
  await new Promise((resolve) => setTimeout(resolve, 55));
  const sent = sendCtrlV();
  writeHotkeyDebug({ event: 'regex-paste', name: entry.name, sent });
  return { ok: sent, name: entry.name };
}

/* ---------------- hotkeys ---------------- */

/**
 * Hotkey trace. "Alt+D does nothing" has three very different causes — the shortcut
 * never registered, it fired but the window failed, or it fired and the window opened
 * without being visible — and this file tells them apart.
 */
function writeHotkeyDebug(entry) {
  if (SMOKE) return;
  try {
    const file = path.join(app.getPath('userData'), 'hotkey-debug.log');
    fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`, 'utf8');
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    if (lines.length > 300) fs.writeFileSync(file, `${lines.slice(-300).join('\n')}\n`, 'utf8');
  } catch {
    /* diagnostics must never break the app */
  }
}

function registerHotkeys() {
  const hotkeys = settingsStore.get().hotkeys;
  const signature = JSON.stringify(hotkeys);

  if (signature === lastHotkeySignature && hotkeyFailures.length === 0) {
    broadcast();
    return;
  }
  lastHotkeySignature = signature;

  globalShortcut.unregisterAll();
  hotkeyFailures = [];

  const actions = {
    toggleClickThrough: () => setClickThrough(!clickThrough),
    toggleVisibility: toggleCompanion,
    refresh: () => companionWindow?.webContents.send('sarn:refresh'),
    priceCheck: () => {
      writeHotkeyDebug({ event: 'fired', action: 'priceCheck' });
      openPriceCheck().catch((error) => writeHotkeyDebug({ event: 'fired-error', error: error.message }));
    },
    screenCheck: () => {
      openSnipCheck().catch((error) => writeHotkeyDebug({ event: 'fired-error', error: error.message }));
    },
    regexSearch: () => openRegexPalette()
  };

  for (const [action, accelerator] of Object.entries(hotkeys)) {
    const run = actions[action];
    if (!run || !accelerator) continue;
    try {
      const ok = globalShortcut.register(accelerator, run);
      writeHotkeyDebug({ event: 'register', action, accelerator, ok });
      if (!ok) {
        hotkeyFailures.push({ action, accelerator, error: 'already in use' });
      }
    } catch (error) {
      writeHotkeyDebug({ event: 'register', action, accelerator, ok: false, error: error.message });
      hotkeyFailures.push({ action, accelerator, error: error.message });
    }
  }

  if (hotkeyFailures.length) console.warn('[sarn] hotkey conflicts:', hotkeyFailures);
  broadcast();
}

/* ---------------- boot ---------------- */

function watchRenderer(win, label) {
  win.webContents.on('preload-error', (_event, preloadPath, error) => {
    reportRendererError({ type: 'preload', label, preloadPath, message: error.message, stack: error.stack });
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    reportRendererError({ type: 'render-process-gone', label, ...details });
  });
  win.webContents.on('did-fail-load', (_event, code, description) => {
    reportRendererError({ type: 'did-fail-load', label, code, description });
  });
  win.webContents.on('console-message', (...args) => {
    const [event, level, message] = args;
    const text = typeof message === 'string' ? message : event?.message;
    const severity = typeof level === 'number' ? level : event?.level;
    if (severity === 'error' || severity === 3 || severity >= 2) {
      console.error(`[renderer:${label}]`, text);
      reportRendererError({ type: 'console', label, message: text });
    }
  });
}

function shutdownCleanly() {
  try {
    if (tasksWindow && !tasksWindow.isDestroyed()) tasksWindow.destroy();
  } catch {
    /* closing is best effort */
  }
  try {
    campaignService?.stop();
  } catch {
    /* stopping is best effort */
  }
  try {
    protocol.unhandle('sarn-icon');
  } catch {
    /* not registered */
  }
  try {
    require('./trade/icon-store').flushManifests();
  } catch {
    /* best effort */
  }
}

function registerIconProtocol() {
  const { iconsDir } = require('./trade/icon-store');
  protocol.handle('sarn-icon', async (request) => {
    try {
      const { pathname } = new URL(request.url);
      const name = path.basename(decodeURIComponent(pathname));
      if (!/^[a-z0-9._-]+\.png$/i.test(name)) return new Response('bad request', { status: 400 });
      const target = path.join(iconsDir(path.join(app.getPath('userData'), 'cache')), name);
      const data = await fs.promises.readFile(target);
      return new Response(data, {
        headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }
      });
    } catch (error) {
      console.error('[sarn-icon] failed', request.url, error.message);
      return new Response('not found', { status: 404 });
    }
  });
}

app.on('before-quit', shutdownCleanly);

async function start() {
  app.setAppUserModelId('net.sarn.overlay');
  // Electron keeps file:// CSS/JS in its disk cache across updates. A new
  // installer can then show the previous build's styles until the cache is
  // manually cleared. Start each run with a clean renderer cache.
  try {
    await session.defaultSession.clearCache();
  } catch {
    /* cache cleanup is best effort */
  }
  registerIconProtocol();
  Menu.setApplicationMenu(null);
  initUpdater();
  warmFocus();

  // Parse the 2 MB stat index and item catalog once, off the hotkey path. The
  // first Alt+D used to pay this cost while the player was waiting.
  const warmCache = path.join(app.getPath('userData'), 'cache');
  Promise.all([loadStats({ cacheDir: warmCache }), loadItems({ cacheDir: warmCache })]).catch(() => {
    /* warm-up is best effort; the real request retries */
  });

  // A GGG rate-limit block is per IP and outlives the process; remember it.
  tradeHttp.configure({ stateFile: path.join(app.getPath('userData'), 'rate-limit.json') });
  try {
    fs.rmSync(path.join(app.getPath('userData'), 'trade-session.bin'), { force: true });
  } catch {
    /* no stored session */
  }

  // Start the input hook now, not inside the hotkey handler: the first
  // synthetic keystroke is lost while the hook thread spins up.
  prepareInput();

  // Record display reconfigurations so a "monitors blink" report has evidence.
  watchDisplays();

  // The popup is shown without focus (so the game keeps keyboard focus), which
  // means it never receives a blur. Watch the global mouse instead: any click
  // outside its bounds dismisses it, exactly like clicking away from a tooltip.
  onMouseDown((event) => {
    if (SMOKE) return;
    // The game can hold the mouse capture while focused, so Chromium sees hover
    // but never a click. Drive the lens from the global hook instead. Use the
    // Electron cursor point so hit testing stays in DIPs on scaled displays.
    const cursor = screen.getCursorScreenPoint();
    if (event.button === 1 && pointInWindow(iconWindow, cursor)) {
      const [winX, winY] = iconWindow.getPosition();
      lensDrag = {
        startX: cursor.x,
        startY: cursor.y,
        winX,
        winY,
        moved: false
      };
      return;
    }
    const insideWindow = (win, pad = 0) => pointInWindow(win, cursor, pad);

    // The companion is shown without activation so opening it over a fullscreen
    // game does not drop the game out of fullscreen. A real click inside it must
    // still activate it; otherwise the first X/check/ESC interaction is lost.
    if (companionWindow && !companionWindow.isDestroyed() && companionWindow.isVisible() &&
        insideWindow(companionWindow) && !companionWindow.isFocused()) {
      companionWindow.focus();
    }

    // Frameless drag regions can swallow the X before Chromium receives it.
    // Treat a top-right corner click as close regardless of app-region hit testing.
    if (regexPaletteWindow && !regexPaletteWindow.isDestroyed() && regexPaletteWindow.isVisible()) {
      const [wx, wy] = regexPaletteWindow.getPosition();
      const [ww] = regexPaletteWindow.getSize();
      if (cursor.x >= wx + ww - 34 && cursor.x <= wx + ww && cursor.y >= wy && cursor.y <= wy + 31) {
        closeRegexPalette();
        return;
      }
    }
    if (companionWindow && !companionWindow.isDestroyed() && companionWindow.isVisible()) {
      const [wx, wy] = companionWindow.getPosition();
      const [ww] = companionWindow.getSize();
      if (cursor.x >= wx + ww - 34 && cursor.x <= wx + ww && cursor.y >= wy && cursor.y <= wy + 34) {
        hideCompanion();
        return;
      }
    }

    // Price popup: clicking outside dismisses it.
    if (priceWindow && !priceWindow.isDestroyed() && priceWindow.isVisible()) {
      const { hideOnBlur } = settingsStore.get().trade || {};
      if (hideOnBlur !== false && !insideWindow(priceWindow)) closePrice();
    }

    // Companion: clicking in the game hides the panel. Clicks on the lens are not
    // "away" — the lens toggle handler owns those, otherwise S would hide then reopen.
    if (companionWindow && !companionWindow.isDestroyed() && companionWindow.isVisible()) {
      const { closeOnClickAway } = settingsStore.get().companion || {};
      const noteActive =
        noteWindow && !noteWindow.isDestroyed() && noteWindow.isVisible();
      if (
        closeOnClickAway !== false &&
        !noteActive &&
        !insideWindow(companionWindow) &&
        !insideWindow(iconWindow, 2) &&
        !insideWindow(noteWindow)
      ) {
        hideCompanion();
      }
    }
  });

  onMouseMove(() => {
    if (!lensDrag) return;
    const cursor = screen.getCursorScreenPoint();
    const dx = cursor.x - lensDrag.startX;
    const dy = cursor.y - lensDrag.startY;
    if (!lensDrag.moved && Math.hypot(dx, dy) < 4) return;
    lensDrag.moved = true;
    moveIcon({ x: Math.round(lensDrag.winX + dx), y: Math.round(lensDrag.winY + dy) });
  });

  onMouseUp((event) => {
    if (!lensDrag) return;
    if (event.button !== 1) return;
    const moved = lensDrag.moved;
    lensDrag = null;
    if (!moved) toggleCompanion();
  });

  registerIpc({
    settings: settingsStore,
    getState: snapshot,
    getWindow: () => companionWindow,
    getPriceWindow: () => priceWindow,
    setClickThrough,
    toggleCompanion,
    hideCompanion,
    openNote: openNoteWindow,
    moveIcon,
    closePrice,
    campaign: () => campaignService,
    tasksPin: setTasksPinned,
    tasksRefresh: () => {
      campaignService?.refresh();
      pushTasksState();
      return campaignService ? campaignService.state() : null;
    },
    tasksExpand: () => {
      showCompanion();
    },
    tasksUnpin: () => setTasksPinned(false),
    fitTasks: fitTasksWindow,
    regexPaste: (id) => pasteRegex(String(id || '')),
    regexHide: () => closeRegexPalette(),
    onSettingsChanged: () => {
      registerHotkeys();
      campaignService?.restartIfNeeded();
    },
    onRendererError: reportRendererError,
    mockPrice: SMOKE && !process.argv.includes('--live')
  });

  companionWindow = createCompanionWindow({
    preloadPath: PRELOAD,
    settings: settingsStore.get(),
    onBoundsChange: (bounds) => settingsStore.update({ window: bounds })
  });
  watchRenderer(companionWindow, 'companion');
  for (const event of ['move', 'focus', 'show']) companionWindow.on(event, keepLensOnTop);
  companionWindow.setIgnoreMouseEvents(clickThrough, { forward: true });
  companionWindow.on('focus', () => {
    if (companionWindow && !companionWindow.isDestroyed()) {
      companionWindow.setAlwaysOnTop(true, 'screen-saver');
      companionWindow.moveTop();
    }
  });
  // The lens is the permanent way in: every panel transition re-asserts it.
  companionWindow.on('show', revealLens);
  companionWindow.on('hide', revealLens);
  companionWindow.on('closed', () => {
    companionWindow = null;
  });

  // Campaign tracking: Client.txt is watched for area/level lines, progress is per
  // character. Smoke runs do not tail the real log so screenshots stay deterministic.
  campaignService = createCampaignService({
    settings: settingsStore,
    userDataDir: app.getPath('userData'),
    tail: !SMOKE,
    onChanged: (state) => {
      if (companionWindow && !companionWindow.isDestroyed()) {
        companionWindow.webContents.send('sarn:campaign:changed', state);
      }
      if (tasksWindow && !tasksWindow.isDestroyed()) {
        tasksWindow.webContents.send('sarn:campaign:changed', state);
      }
    }
  });
  campaignService.start();
  if (tasksPinned) showTasks();

  iconWindow = createIconWindow({
    preloadPath: PRELOAD,
    settings: settingsStore.get(),
    autoShow: gameRunning,
    onBoundsChange: (position) => settingsStore.update({ icon: position })
  });
  watchRenderer(iconWindow, 'icon');
  iconWindow.on('show', repaintLens);
  iconWindow.once('ready-to-show', () => {
    if (gameFocused) revealLens();
  });
  iconWindow.on('closed', () => {
    iconWindow = null;
  });

  if (!SMOKE) {
    stopGameWatch = startGameWatch((status) => {
      gameRunning = status.running;
      gameFocused = status.focused;
      if (status.game) adoptDetectedGame(status.game);
      writeHotkeyDebug({
        event: 'game-focus',
        running: gameRunning,
        focused: gameFocused,
        game: status.game || null,
        capture: Boolean(status.capture),
        profile: settingsStore.get().gameProfile
      });
      if (status.capture) {
        suspendForCapture();
        return;
      }
      if (captureSuspended) resumeAfterCapture();
      updateTray(status, { onOpen: showCompanion, onExit: () => app.quit() });

      if (gameRunning && !gameFocused) {
        scheduleGameBlurHide();
      } else {
        clearGameBlurTimer();
      }

      if (!gameRunning) {
        // When the game exits entirely, clear the panel surfaces and the lens.
        if (companionWindow && !companionWindow.isDestroyed() && companionWindow.isVisible()) {
          companionWindow.hide();
        }
        if (tasksWindow && !tasksWindow.isDestroyed() && tasksWindow.isVisible()) tasksWindow.hide();
        if (priceWindow && !priceWindow.isDestroyed() && priceWindow.isVisible()) priceWindow.hide();
        if (regexPaletteWindow && !regexPaletteWindow.isDestroyed() && regexPaletteWindow.isVisible()) {
          regexPaletteWindow.hide();
        }
        hideLensNow();
      } else {
        // Stash/loading focus blips should not make the S flicker.
        syncLensVisibility({ delayHide: 420 });
      }
    });
    createTray({
      onOpen: showCompanion,
      onExit: () => app.quit(),
      getStatus: () => ({ running: gameRunning, focused: gameFocused })
    });
  }

  registerHotkeys();

  if (SMOKE) {
    companionWindow.webContents.once('did-finish-load', () => runSmoke());
  }
}

/* ---------------- smoke harness ---------------- */

async function runSmoke() {
  const shots = [];
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let priceListings = false;
  let homeReady = false;
  let tasksShown = false;
  let taskToggleWorks = false;
  let regexShown = false;
  let manualClickWorks = false;

  const capture = async (win, name) => {
    const image = await win.webContents.capturePage();
    const size = image.getSize();
    const bitmap = image.toBitmap();
    let opaquePixels = 0;
    for (let i = 3; i < bitmap.length; i += 4) {
      if (bitmap[i] > 8) opaquePixels += 1;
    }
    fs.mkdirSync(SMOKE_DIR, { recursive: true });
    const file = path.join(SMOKE_DIR, `sarn-${name}.png`);
    fs.writeFileSync(file, image.toPNG());
    const shot = { name, file, size, opaquePixels };
    shots.push(shot);
    return shot;
  };

  const click = async (win, selector) => {
    const clicked = await win.webContents.executeJavaScript(
      `(() => { const el = document.querySelector('${selector}'); if (!el) return false; el.click(); return true; })()`
    );
    if (!clicked) throw new Error(`selector not found: ${selector}`);
  };

  try {
    await wait(1200);
    await capture(iconWindow, 'icon');

    showCompanion();
    await wait(600);

    await click(companionWindow, '[data-view="feed"]');
    await wait(250);
    await capture(companionWindow, 'feed');

    homeReady = await companionWindow.webContents.executeJavaScript(
      "!!document.querySelector('#view-feed .guide-area-card')"
    );

    // Manual tick path: IPC toggle must round-trip and persist, then be undone.
    taskToggleWorks = await companionWindow.webContents.executeJavaScript(`(async () => {
      const before = await window.sarn.campaignState();
      const target = (before.here || []).find((objective) => !objective.done) || before.next;
      if (!target) return true;
      const after = await window.sarn.campaignToggle({ objectiveId: target.id, done: true });
      const worked = Boolean(after.character && after.character.done > before.character.done);
      await window.sarn.campaignToggle({ objectiveId: target.id, done: false });
      return worked;
    })()`);

    // Pinned mini task panel: opens, renders, and unpins again.
    setTasksPinned(true);
    await wait(700);
    tasksShown = Boolean(tasksWindow && !tasksWindow.isDestroyed() && tasksWindow.isVisible());
    if (tasksShown) await capture(tasksWindow, 'tasks');
    setTasksPinned(false);
    await wait(250);

    openRegexPalette();
    await wait(500);
    regexShown = Boolean(
      regexPaletteWindow && !regexPaletteWindow.isDestroyed() && regexPaletteWindow.isVisible()
    );
    if (regexShown) await capture(regexPaletteWindow, 'regex');
    closeRegexPalette();
    await wait(150);

    await click(companionWindow, '#btn-refresh');
    await wait(900);
    await capture(companionWindow, 'refreshed');

    await companionWindow.webContents.executeJavaScript('window.sarn.setClickThrough(true)');
    await wait(350);
    await capture(companionWindow, 'clickthrough');
    await companionWindow.webContents.executeJavaScript('window.sarn.setClickThrough(false)');
    await wait(250);

    await click(companionWindow, '[data-view="settings"]');
    await wait(300);
    await capture(companionWindow, 'settings');

    const closeAwayToggleWorks = await companionWindow.webContents.executeJavaScript(`(() => {
      const el = document.querySelector('#close-on-click-away');
      if (!el) return false;
      el.checked = false;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await wait(400);
    const closeAwayStored = settingsStore.get().companion?.closeOnClickAway === false;
    settingsStore.update({ companion: { closeOnClickAway: true } });
    await wait(200);

    // A rebind must replace the live global shortcut, not only the saved text.
    const originalHotkey = settingsStore.get().hotkeys.refresh;
    await click(companionWindow, '[data-rebind="refresh"]');
    await wait(150);
    await companionWindow.webContents.executeJavaScript(
      "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F9', code: 'F9', ctrlKey: true, shiftKey: true, bubbles: true }))"
    );
    await wait(500);
    const hotkeyStored = settingsStore.get().hotkeys.refresh === 'Control+Shift+F9';
    const hotkeyRegistered = globalShortcut.isRegistered('Control+Shift+F9');
    settingsStore.update({ hotkeys: { refresh: originalHotkey } });
    registerHotkeys();
    await wait(150);

    await click(companionWindow, '[data-game="poe2"]');
    await wait(700);
    await click(companionWindow, '[data-view="feed"]');
    await wait(300);
    await click(companionWindow, '#btn-refresh');
    await wait(900);
    await capture(companionWindow, 'poe2');
    await click(companionWindow, '[data-view="settings"]');
    await wait(250);
    await click(companionWindow, '[data-game="poe1"]');
    await wait(600);

    // Price popup: same code path as the hotkey, mock response in smoke mode.
    await openPriceCheck();
    const priceWin = priceWindow;

    // Wait for the check to settle instead of guessing a delay: a live run may
    // need to download the 2 MB stat list first. Note: do NOT poll the renderer
    // with executeJavaScript while its priceCheck invoke is pending — that can
    // starve the reply and look exactly like a hung network request.
    await wait(6000);
    await capture(priceWin, 'price');

    // Manual picker: async result repaint must keep its click handlers. A dead
    // list here looks like an unresponsive popup to the player.
    await click(priceWin, '#btn-manual');
    await wait(300);
    await priceWin.webContents.executeJavaScript(`(() => {
      const input = document.querySelector('[data-manual-query]');
      if (!input) return false;
      input.value = 'head';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await wait(900);
    const manualResult = await priceWin.webContents.executeJavaScript(
      "Boolean(document.querySelector('.manual-result'))"
    );
    if (manualResult) {
      await click(priceWin, '.manual-result');
      await wait(500);
      manualClickWorks = await priceWin.webContents.executeJavaScript(
        "Boolean(document.querySelector('.manual-item-head'))"
      );
      if (manualClickWorks) await capture(priceWin, 'manual-edit');
      await priceWin.webContents.executeJavaScript(
        "document.querySelector('[data-manual-back]')?.click(); true"
      );
      await wait(250);
    }

    // Local icon cache: only assert when the file exists on this machine, so a fresh
    // checkout does not fail the smoke run.
    const chaosIconFile = path.join(app.getPath('userData'), 'cache', 'icons', 'chaos.png');
    if (fs.existsSync(chaosIconFile)) {
      const served = await priceWin.webContents.executeJavaScript(
        "new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img.naturalWidth > 0); img.onerror = () => resolve(false); img.src = 'sarn-icon://icons/chaos.png'; })"
      );
      if (!served) throw new Error('sarn-icon protocol did not serve chaos.png');
    }


    // The league switcher is a real dropdown; capture it open so the menu and its
    // animation are covered by the screenshot check too.
    await click(priceWin, '#league-chip');
    await wait(300);
    const leagueMenuState = await priceWin.webContents.executeJavaScript(
      "(() => { const m = document.getElementById('league-menu'); const r = m.getBoundingClientRect(); return { hidden: m.hidden, open: m.classList.contains('is-open'), items: m.children.length, width: r.width, height: r.height }; })()"
    );
    await capture(priceWin, 'league-menu');
    await priceWin.webContents.executeJavaScript(
      "document.getElementById('league-chip').click(); true"
    );
    await wait(250);
    if (leagueMenuState.items < 1) throw new Error('league menu did not populate');
    if (!leagueMenuState.open || leagueMenuState.width < 80) throw new Error('league menu did not open');

    await priceWin.webContents.executeJavaScript(
      "document.getElementById('league-chip').click(); true"
    );
    await wait(250);
    if (leagueMenuState.items < 1) throw new Error('league menu did not populate');

    // A live market may have zero listings for a given item; that is a valid
    // result, not a harness failure.
    const hasListing = await priceWin.webContents.executeJavaScript(
      "Boolean(document.querySelector('[data-listing-toggle]'))"
    );
    priceListings = hasListing;
    if (hasListing) {
      await click(priceWin, '[data-listing-toggle]');
      await wait(300);
      await capture(priceWin, 'price-expanded');
    }

    // The lens must disappear with the panel and come back when the panel closes,
    // whichever path closed it.
    // Real path: the rail's "Hide overlay" button, then reopening from the lens.
    hideCompanion();
    await wait(250);
    showCompanion();
    await wait(300);
    await click(companionWindow, '#btn-hide');
    await wait(350);
    const panelHiddenByButton = !companionWindow.isVisible();
    showCompanion();
    await wait(350);
    const panelReopened = companionWindow.isVisible();
    const panelTopmost = companionWindow.isAlwaysOnTop();
    const lensVisibleWithPanel = iconWindow.isVisible();
    const panelStaysInactive = !companionWindow.isFocused();
    hideCompanion();
    await wait(300);
    const lensRestored = iconWindow.isVisible();

    // Position memory: Windows only reports 'move', so this regressed silently before.
    // The drag path from the renderer ends in moveIcon(); exercise it directly too.
    const moveBase = iconWindow.getPosition();
    moveIcon({ x: moveBase[0] + 37, y: moveBase[1] + 19 });
    const movedPos = iconWindow.getPosition();
    const moveIconWorks = movedPos[0] === moveBase[0] + 37 && movedPos[1] === moveBase[1] + 19;
    iconWindow.setPosition(moveBase[0], moveBase[1]);
    await wait(900);

    const startPos = iconWindow.getPosition();
    iconWindow.setPosition(startPos[0] + 24, startPos[1] + 24);
    await wait(900);
    const storedIcon = settingsStore.get().icon || {};
    const iconMovedPersisted = storedIcon.x === startPos[0] + 24 && storedIcon.y === startPos[1] + 24;
    iconWindow.setPosition(startPos[0], startPos[1]);
    await wait(900);

    // Opening the panel while click-through is on must hand the mouse back, or the
    // panel cannot be closed and the lens stays hidden — the "S disappeared" bug.
    setClickThrough(true);
    showCompanion();
    await wait(200);
    const clickThroughRecovered = !clickThrough && companionWindow.isVisible();
    hideCompanion();
    await wait(200);

    const report = {
      shots,
      priceListings,
      lensVisibleWithPanel,
      panelHiddenByButton,
      panelReopened,
      panelTopmost,
      panelStaysInactive,
      homeReady,
      tasksShown,
      taskToggleWorks,
      regexShown,
      manualClickWorks,
      lensRestored,
      iconMovedPersisted,
      moveIconWorks,
      closeAwayToggleWorks,
      closeAwayStored,
      hotkeyStored,
      hotkeyRegistered,
      clickThroughRecovered,
      inputAvailable: inputAvailable(),
      clickThrough,
      hotkeyFailures,
      rendererErrors
    };
    fs.writeFileSync(path.join(SMOKE_DIR, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
    console.log('SMOKE_CAPTURE ' + JSON.stringify(report, null, 2));

    for (const shot of shots) {
      if (shot.size.width < 40 || shot.size.height < 40) {
        throw new Error(`${shot.name}: captured too small (${shot.size.width}x${shot.size.height})`);
      }
      if (shot.opaquePixels < 500) throw new Error(`${shot.name}: window appears blank`);
    }
    if (rendererErrors.length) throw new Error(`renderer reported ${rendererErrors.length} error(s)`);
    if (!lensVisibleWithPanel) throw new Error('lens disappeared when the panel opened');
    if (!panelStaysInactive) throw new Error('opening the panel stole focus from the game');
    if (!panelHiddenByButton) throw new Error('hide button did not hide the panel');
    if (!panelReopened) throw new Error('panel did not reopen after Hide overlay');
    if (!panelTopmost) throw new Error('panel is not always-on-top after reopening');
    if (!homeReady) throw new Error('companion home did not render');
    if (!tasksShown) throw new Error('pinned task panel did not show');
    if (!taskToggleWorks) throw new Error('manual task toggle did not round-trip');
    if (!regexShown) throw new Error('regex palette did not show');
    if (!manualClickWorks) throw new Error('manual result click did not open the editor');
    if (!iconMovedPersisted) throw new Error('lens position was not persisted');
    if (!moveIconWorks) throw new Error('moveIcon did not move the lens');
    if (!closeAwayToggleWorks || !closeAwayStored) throw new Error('close-on-click-away toggle failed');
    if (!hotkeyStored || !hotkeyRegistered) throw new Error('hotkey rebind did not apply');
    if (!lensRestored) throw new Error('lens did not come back after the panel closed');
    if (!clickThroughRecovered) throw new Error('opening the panel left click-through on');

    console.log('SMOKE_OK');
    shutdownCleanly();
    setTimeout(() => app.exit(0), 4000).unref();
    app.quit();
  } catch (error) {
    console.error('SMOKE_FAIL ' + error.message);
    console.error(error.stack);
    shutdownCleanly();
    setTimeout(() => app.exit(1), 4000).unref();
    app.quit();
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!companionWindow) return;
    setClickThrough(false);
    showCompanion();
  });

  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    stopInput();
    stopFocus();
    if (stopGameWatch) stopGameWatch();
    destroyTray();
  });

  app.whenReady().then(start).catch((error) => {
    console.error('[sarn] fatal startup error:', error);
    app.exit(1);
  });
}
