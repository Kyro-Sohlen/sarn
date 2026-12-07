'use strict';

/**
 * The overlay window.
 *
 * Frameless, transparent, always-on-top, and shown *inactive* so it never steals
 * focus from the game. Mouse behaviour is owned by main.js (click-through), not
 * here — this module only builds and restores the window.
 */

const { BrowserWindow, screen } = require('electron');
const path = require('node:path');

const MIN_WIDTH = 360;
const MIN_HEIGHT = 460;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function resolveBounds(settings) {
  const { workArea } = screen.getPrimaryDisplay();
  const stored = settings.window || {};
  const width = clamp(Math.round(stored.width || 420), MIN_WIDTH, workArea.width);
  const height = clamp(Math.round(stored.height || 780), MIN_HEIGHT, workArea.height);

  const x = Number.isFinite(stored.x)
    ? clamp(Math.round(stored.x), workArea.x, workArea.x + workArea.width - width)
    : workArea.x + workArea.width - width - 24;
  const y = Number.isFinite(stored.y)
    ? clamp(Math.round(stored.y), workArea.y, workArea.y + workArea.height - height)
    : workArea.y + 48;

  return { width, height, x, y };
}

function createOverlayWindow({ preloadPath, settings, onBoundsChange }) {
  const bounds = resolveBounds(settings);

  const options = {
    ...bounds,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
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
    title: 'Sarn',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
      devTools: true
    }
  };

  let win = null;

  // Native acrylic is opt-in: with transparent:true it may sample the game, or
  // it may do nothing at all, or it may refuse to construct. Never let the
  // experiment take the window down with it.
  if (settings.appearance && settings.appearance.nativeAcrylic) {
    try {
      win = new BrowserWindow({ ...options, backgroundMaterial: 'acrylic' });
    } catch (error) {
      console.warn('[sarn] native acrylic rejected by this system:', error.message);
    }
  }
  if (!win) win = new BrowserWindow(options);

  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  // Safety net: a transparent window occasionally never emits ready-to-show.
  const reveal = () => {
    if (win.isDestroyed() || win.isVisible()) return;
    win.showInactive();
  };
  win.once('ready-to-show', reveal);
  setTimeout(reveal, 1500).unref?.();

  let boundsTimer = null;
  const rememberBounds = () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (win.isDestroyed()) return;
      onBoundsChange?.(win.getBounds());
    }, 600);
  };
  win.on('moved', rememberBounds);
  win.on('resized', rememberBounds);

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});

  return win;
}

module.exports = { createOverlayWindow, resolveBounds, MIN_WIDTH, MIN_HEIGHT };
