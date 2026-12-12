'use strict';

/**
 * Window factories.
 *
 * Three separate windows, on purpose:
 *   icon      always visible, 56×56, never takes focus from the game
 *   companion the 420×780 panel, hidden until asked for, remembers where it was
 *   price     appears at the cursor on the price-check hotkey, closes on blur/Esc
 *
 * Mouse behaviour (click-through) belongs to main.js; this module only builds
 * and positions windows.
 */

const { BrowserWindow, screen } = require('electron');
const path = require('node:path');
const { disableWindowAnimations } = require('./dwm');

const COMPANION = { width: 420, height: 780, minWidth: 360, minHeight: 460 };
const ICON_SIZE = 56;
const PRICE = { width: 460, height: 840, minHeight: 560 };
const REGEX_PALETTE = { width: 300, height: 390, minWidth: 210, minHeight: 150 };

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function webPreferences(preloadPath) {
  return {
    preload: preloadPath,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    spellcheck: false,
    backgroundThrottling: false
  };
}

/**
 * Keep a window on the display it belongs to. With no stored position, use the
 * primary display's work area.
 */
function placeOnDisplay({ x, y, width, height, fallback }) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    const { workArea } = screen.getPrimaryDisplay();
    return {
      x: Math.round(workArea.x + (fallback ? fallback(workArea).x : 24)),
      y: Math.round(workArea.y + (fallback ? fallback(workArea).y : 48))
    };
  }

  const display = screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) });
  const { workArea } = display;
  return {
    x: clamp(Math.round(x), workArea.x, workArea.x + workArea.width - width),
    y: clamp(Math.round(y), workArea.y, workArea.y + workArea.height - height)
  };
}

function rememberPosition(win, onChange, delay = 600) {
  let timer = null;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (win.isDestroyed()) return;
      const bounds = win.getBounds();
      onChange({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height });
    }, delay);
  };
  // 'moved' is only emitted on macOS; Windows reports continuous 'move' events, so
  // the position was never persisted there. Debounce both.
  win.on('move', schedule);
  win.on('moved', schedule);
  win.on('resized', schedule);
}

/* ---------------- companion ---------------- */

function createCompanionWindow({ preloadPath, settings, onBoundsChange }) {
  const stored = settings.window || {};
  const width = clamp(Math.round(stored.width || COMPANION.width), COMPANION.minWidth, 1600);
  const height = clamp(Math.round(stored.height || COMPANION.height), COMPANION.minHeight, 1600);
  const position = placeOnDisplay({
    x: stored.x,
    y: stored.y,
    width,
    height,
    fallback: (area) => ({ x: area.width - width - 24, y: 48 })
  });

  const win = new BrowserWindow({
    ...position,
    width,
    height,
    minWidth: COMPANION.minWidth,
    minHeight: COMPANION.minHeight,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    title: 'Sarn — Companion',
    webPreferences: webPreferences(preloadPath)
  });
  disableWindowAnimations(win.getNativeWindowHandle());

  // 'screen-saver' level keeps the panel above a borderless-fullscreen game; the
  // default 'floating' level loses that fight as soon as focus changes.
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  rememberPosition(win, onBoundsChange);

  return win;
}

/* ---------------- icon ---------------- */

/**
 * A true circular window region. On some Windows/driver combinations a transparent
 * frameless window paints its corners as an opaque rounded square, so the lens gets a
 * real shape instead of relying on alpha: the rectangle cannot appear if the window
 * does not have one.
 */
function lensShape(size) {
  const rects = [];
  const radius = (size - 10) / 2 + 1;
  const center = size / 2;
  for (let y = 0; y < size; y += 1) {
    const dy = y + 0.5 - center;
    const half = Math.sqrt(Math.max(0, radius * radius - dy * dy));
    if (half < 0.5) continue;
    const x = Math.max(0, Math.floor(center - half));
    const width = Math.min(size, Math.ceil(center + half)) - x;
    if (width > 0) rects.push({ x, y, width, height: 1 });
  }
  return rects;
}

function createIconWindow({ preloadPath, settings, onBoundsChange, autoShow = true }) {
  const stored = settings.icon || {};
  const position = placeOnDisplay({
    x: stored.x,
    y: stored.y,
    width: ICON_SIZE,
    height: ICON_SIZE,
    fallback: (area) => ({ x: 18, y: Math.round(area.height / 2 - ICON_SIZE / 2) })
  });

  const win = new BrowserWindow({
    ...position,
    width: ICON_SIZE,
    height: ICON_SIZE,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // WS_EX_NOACTIVATE: clicking the lens must not pull focus away from the game.
    focusable: false,
    show: false,
    title: 'Sarn',
    webPreferences: webPreferences(preloadPath)
  });
  disableWindowAnimations(win.getNativeWindowHandle());

  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile(path.join(__dirname, '..', 'renderer', 'icon.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  rememberPosition(win, (bounds) => onBoundsChange({ x: bounds.x, y: bounds.y }));

  const applyLensShape = () => {
    if (win.isDestroyed()) return;
    try {
      win.setShape(lensShape(ICON_SIZE));
    } catch {
      /* transparent corners already make it circular */
    }
  };

  // The lens appears by itself only when it should (a game is running, or smoke).
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    applyLensShape();
    if (autoShow) win.showInactive();
  });
  setTimeout(() => {
    if (autoShow && !win.isDestroyed() && !win.isVisible()) win.showInactive();
  }, 1500).unref?.();

  return win;
}

/* ---------------- price popup ---------------- */

const TASKS = { width: 312, height: 214 };

/**
 * The pinned task panel: a small, always-on-top window that survives click-away and
 * shows the current area's checklist. Position is remembered like the lens.
 */
function roundedRectShape(width, height, radius) {
  const rects = [];
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const r = Math.max(0, Math.min(radius, Math.floor(Math.min(w, h) / 2)));
  for (let y = 0; y < h; y += 1) {
    let inset = 0;
    if (y < r) {
      const dy = r - y - 0.5;
      inset = r - Math.sqrt(Math.max(0, r * r - dy * dy));
    } else if (y >= h - r) {
      const dy = y - (h - r) + 0.5;
      inset = r - Math.sqrt(Math.max(0, r * r - dy * dy));
    }
    const x = Math.floor(inset);
    const rowWidth = w - x * 2;
    if (rowWidth > 0) rects.push({ x, y, width: rowWidth, height: 1 });
  }
  return rects;
}

function createTasksWindow({ preloadPath, settings, onBoundsChange, anchor }) {
  const stored = settings.tasks || {};
  const { width, height } = TASKS;
  const position = placeOnDisplay({
    x: stored.x,
    y: stored.y,
    width,
    height,
    fallback: (area) => {
      // Sit next to the lens by default, not in a random screen corner.
      if (anchor) {
        let x = anchor.x - width - 12;
        if (x < area.x + 8) x = anchor.x + (anchor.width || 56) + 12;
        if (x + width > area.x + area.width - 8) x = area.x + area.width - width - 8;
        let y = anchor.y + Math.round(((anchor.height || 56) - height) / 2);
        y = Math.max(area.y + 8, Math.min(y, area.y + area.height - height - 8));
        return { x, y };
      }
      return { x: area.x + area.width - width - 24, y: area.y + 64 };
    }
  });

  const panel = new BrowserWindow({
    ...position,
    width,
    height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: true,
    show: false,
    title: 'Sarn — Tasks',
    webPreferences: webPreferences(preloadPath)
  });
  disableWindowAnimations(panel.getNativeWindowHandle());

  panel.setAlwaysOnTop(true, 'screen-saver');
  panel.loadFile(path.join(__dirname, '..', 'renderer', 'tasks.html'));
  panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  panel.webContents.on('will-navigate', (event) => event.preventDefault());
  panel.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});

  if (onBoundsChange) {
    const remember = () => {
      const [x, y] = panel.getPosition();
      onBoundsChange({ x, y });
    };
    panel.on('move', remember);
    panel.on('moved', remember);
  }

  return panel;
}

/* ---------------- note editor ---------------- */

const NOTE = { width: 680, height: 620, minWidth: 420, minHeight: 320 };

function createNoteWindow({ preloadPath, settings = {}, onBoundsChange = null }) {
  const stored = settings.note || {};
  const width = clamp(Math.round(stored.width || NOTE.width), NOTE.minWidth, 1800);
  const height = clamp(Math.round(stored.height || NOTE.height), NOTE.minHeight, 1600);
  const position = placeOnDisplay({
    x: stored.x,
    y: stored.y,
    width,
    height,
    fallback: (area) => ({ x: area.x + 80, y: area.y + 80 })
  });

  const win = new BrowserWindow({
    ...NOTE,
    ...position,
    width,
    height,
    frame: false,
    transparent: false,
    backgroundColor: '#0d0f14',
    resizable: true,
    minimizable: true,
    maximizable: true,
    fullscreenable: false,
    show: false,
    title: 'Sarn — Note',
    webPreferences: webPreferences(preloadPath)
  });
  disableWindowAnimations(win.getNativeWindowHandle());

  win.loadFile(path.join(__dirname, '..', 'renderer', 'note.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  if (onBoundsChange) rememberPosition(win, onBoundsChange);
  return win;
}

function createPriceWindow({ preloadPath, settings = {}, onBoundsChange = null }) {
  const stored = settings.price || {};
  const position =
    Number.isFinite(stored.x) && Number.isFinite(stored.y)
      ? placeOnDisplay({
          x: stored.x,
          y: stored.y,
          width: PRICE.width,
          height: PRICE.height
        })
      : {};
  const win = new BrowserWindow({
    width: PRICE.width,
    height: PRICE.height,
    ...position,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    title: 'Sarn — Price check',
    webPreferences: webPreferences(preloadPath)
  });
  disableWindowAnimations(win.getNativeWindowHandle());

  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile(path.join(__dirname, '..', 'renderer', 'price.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  if (onBoundsChange) {
    const remember = () => {
      const [x, y] = win.getPosition();
      onBoundsChange({ x, y });
    };
    win.on('move', remember);
    win.on('moved', remember);
  }

  return win;
}

function createRegexPaletteWindow({ preloadPath, settings = {}, onBoundsChange = null }) {
  const stored = settings.regexPalette || {};
  const width = clamp(Math.round(stored.width || REGEX_PALETTE.width), REGEX_PALETTE.minWidth, 1200);
  const height = clamp(Math.round(stored.height || REGEX_PALETTE.height), REGEX_PALETTE.minHeight, 1200);
  const position =
    Number.isFinite(stored.x) && Number.isFinite(stored.y)
      ? placeOnDisplay({
          x: stored.x,
          y: stored.y,
          width,
          height
        })
      : {};
  const win = new BrowserWindow({
    width,
    height,
    ...position,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: true,
    resizable: true,
    minWidth: REGEX_PALETTE.minWidth,
    minHeight: REGEX_PALETTE.minHeight,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    title: 'Sarn — Regex',
    webPreferences: webPreferences(preloadPath)
  });
  disableWindowAnimations(win.getNativeWindowHandle());

  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile(path.join(__dirname, '..', 'renderer', 'regex-palette.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  if (onBoundsChange) rememberPosition(win, onBoundsChange);
  return win;
}

/**
 * Show a window as one direct visual step. No opacity animation: the content is
 * already loaded, so invalidate first and let Windows show the real frame.
 */
function revealWindow(win, { focus = false } = {}) {
  if (!win || win.isDestroyed()) return;
  if (!win.isVisible()) {
    if (focus) win.show();
    else win.showInactive();
  } else if (focus) {
    win.focus();
  }
}

/** Put the popup beside the cursor, flipped if it would leave the screen. */
function positionNearCursor(win, margin = 24) {
  const point = screen.getCursorScreenPoint();
  const { workArea } = screen.getDisplayNearestPoint(point);
  const [winWidth, winHeight] = win.getSize();
  const width = Math.min(winWidth, Math.max(320, workArea.width - 16));
  const height = Math.min(winHeight, Math.max(320, workArea.height - 16));
  if (width !== winWidth || height !== winHeight) win.setSize(width, height);

  let x = point.x + margin;
  let y = point.y + margin;

  if (x + width > workArea.x + workArea.width) x = point.x - width - margin;
  if (y + height > workArea.y + workArea.height) y = workArea.y + workArea.height - height;

  const maxX = Math.max(workArea.x, workArea.x + workArea.width - width);
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - height);
  x = clamp(x, workArea.x, maxX);
  y = clamp(y, workArea.y, maxY);

  win.setPosition(Math.round(x), Math.round(y));
}

/**
 * Size the popup to the display under the cursor: tall enough for the item, its
 * affixes and a screenful of listings, never taller than the screen allows.
 * Electron sizes are DIPs, so this is already DPI-independent; the only failure
 * mode is a work area smaller than our preferred minimums.
 */
function fitPriceWindow(win, compact = false) {
  const point = screen.getCursorScreenPoint();
  const { workArea } = screen.getDisplayNearestPoint(point);
  const available = Math.max(320, workArea.height - 72);
  // The manual fallback starts as a small card and grows with its content. A
  // normal price result still opens at the full working height.
  const minHeight = compact ? Math.min(240, available) : Math.min(PRICE.minHeight, available);
  const preferred = compact ? minHeight : PRICE.height;
  const height = Math.round(Math.max(minHeight, Math.min(preferred, available)));
  const width = Math.round(Math.min(PRICE.width, Math.max(320, workArea.width - 24)));
  const [currentWidth, currentHeight] = win.getSize();
  // Only resize when it actually changes: a setSize on every hotkey forces the
  // compositor to rebuild the window surface.
  if (currentWidth !== width || currentHeight !== height) win.setSize(width, height);
}

module.exports = {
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
  COMPANION,
  PRICE,
  ICON_SIZE
};
