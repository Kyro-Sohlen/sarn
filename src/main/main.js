'use strict';

/**
 * Sarn — campaign companion & price lens for Path of Exile 1 & 2.
 *
 * M0 scope: overlay shell, global hotkeys, click-through toggle, settings
 * persistence, Client.txt health check, and a smoke harness that proves the
 * window actually renders. No trade API, no log parsing yet.
 */

const { app, Menu, globalShortcut } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const settingsStore = require('./settings');
const { createOverlayWindow } = require('./window');
const { registerIpc } = require('./ipc');

const SMOKE = process.argv.includes('--smoke');
const SMOKE_DIR = path.join(app.getAppPath(), '.smoke');

let mainWindow = null;
let clickThrough = false;
let hotkeyFailures = [];
let lastHotkeySignature = null;
const rendererErrors = [];

function snapshot() {
  const settings = settingsStore.get();
  return {
    version: app.getVersion(),
    electron: process.versions.electron,
    clickThrough,
    hotkeyFailures,
    platform: process.platform,
    settings
  };
}

function broadcast() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('sarn:state', snapshot());
}

function setClickThrough(value) {
  clickThrough = Boolean(value);
  if (!mainWindow || mainWindow.isDestroyed()) return clickThrough;

  // forward:true keeps mouse move events flowing while click-through is on, so
  // hover affordances can still be added later without leaving this mode.
  mainWindow.setIgnoreMouseEvents(clickThrough, { forward: true });
  if (!clickThrough) {
    if (!mainWindow.isVisible()) mainWindow.showInactive();
    mainWindow.focus();
  }
  broadcast();
  return clickThrough;
}

function toggleVisibility() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible()) mainWindow.hide();
  else {
    mainWindow.showInactive();
    if (!clickThrough) mainWindow.focus();
  }
  broadcast();
}

function reportRendererError(payload) {
  const entry = { at: new Date().toISOString(), ...payload };
  rendererErrors.push(entry);
  console.error('[sarn] renderer error:', JSON.stringify(entry));
}

function registerHotkeys() {
  const hotkeys = settingsStore.get().hotkeys;
  const signature = JSON.stringify(hotkeys);

  // Window-drag and note saves also land here; re-registering global shortcuts
  // on every keystroke would be pointless churn.
  if (signature === lastHotkeySignature) {
    broadcast();
    return;
  }
  lastHotkeySignature = signature;

  globalShortcut.unregisterAll();
  hotkeyFailures = [];

  const actions = {
    toggleClickThrough: () => setClickThrough(!clickThrough),
    toggleVisibility,
    refresh: () => mainWindow?.webContents.send('sarn:refresh'),
    priceCheck: () => mainWindow?.webContents.send('sarn:price-check')
  };

  for (const [action, accelerator] of Object.entries(hotkeys)) {
    const run = actions[action];
    if (!run || !accelerator) continue;
    try {
      if (!globalShortcut.register(accelerator, run)) {
        hotkeyFailures.push({ action, accelerator, error: 'already in use' });
      }
    } catch (error) {
      hotkeyFailures.push({ action, accelerator, error: error.message });
    }
  }

  if (hotkeyFailures.length) {
    console.warn('[sarn] hotkey conflicts:', hotkeyFailures);
  }
  broadcast();
}

function createWindow() {
  mainWindow = createOverlayWindow({
    preloadPath: path.join(__dirname, '..', 'preload', 'preload.js'),
    settings: settingsStore.get(),
    onBoundsChange: (bounds) => settingsStore.update({ window: bounds })
  });

  mainWindow.setIgnoreMouseEvents(clickThrough, { forward: true });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    reportRendererError({ type: 'preload', preloadPath, message: error.message, stack: error.stack });
  });
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    reportRendererError({ type: 'render-process-gone', ...details });
  });
  mainWindow.webContents.on('did-fail-load', (_event, code, description) => {
    reportRendererError({ type: 'did-fail-load', code, description });
  });
  mainWindow.webContents.on('console-message', (...args) => {
    const [event, level, message] = args;
    const text = typeof message === 'string' ? message : event?.message;
    const severity = typeof level === 'number' ? level : event?.level;
    if (severity === 'error' || severity === 3 || severity >= 2) {
      console.error('[renderer]', text);
      reportRendererError({ type: 'console', message: text });
    }
  });

  if (SMOKE) mainWindow.webContents.once('did-finish-load', () => runSmoke());
}

async function runSmoke() {
  const shots = [];
  try {
    const capture = async (name) => {
      const image = await mainWindow.webContents.capturePage();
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

    const click = (selector) =>
      mainWindow.webContents.executeJavaScript(`document.querySelector('${selector}').click(); true;`);
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    await new Promise((resolve) => setTimeout(resolve, 1200));

    // The app deliberately restores the last view; a smoke run must not depend
    // on what the previous run left behind.
    await mainWindow.webContents.executeJavaScript(
      "document.querySelector('[data-view=\"feed\"]').click(); true;"
    );
    await new Promise((resolve) => setTimeout(resolve, 250));

    await capture('feed');

    // Full chain: click Refresh -> IPC -> Client.txt tail -> zone -> campaign match.
    await mainWindow.webContents.executeJavaScript(
      "document.getElementById('btn-refresh').click(); true;"
    );
    await new Promise((resolve) => setTimeout(resolve, 900));
    await capture('refreshed');

    // Exercise the click-through path the same way the UI does.
    await mainWindow.webContents.executeJavaScript('window.sarn.setClickThrough(true)');
    await new Promise((resolve) => setTimeout(resolve, 350));
    await capture('clickthrough');
    await mainWindow.webContents.executeJavaScript('window.sarn.setClickThrough(false)');
    await new Promise((resolve) => setTimeout(resolve, 250));

    // Price view, driven through the real button. In smoke mode the trade IPC
    // returns a captured API response, so this exercises the whole render path
    // without touching GGG's rate limit.
    await click('[data-view="price"]');
    await wait(250);
    await click('[data-action="price-check"]');
    await wait(1200);
    await capture('price');
    await click('[data-listing-toggle]');
    await wait(250);
    await capture('price-expanded');

    await click('[data-view="settings"]');
    await wait(250);
    await capture('settings');

    // Profile switch, end to end: campaign reload, log path re-probe, PoE 2 zone
    // detection through the real [SCENE] parser, empty-data handling.
    await click('[data-game="poe2"]');
    await wait(700);
    await click('[data-view="feed"]');
    await wait(300);
    await click('#btn-refresh');
    await wait(900);
    await capture('poe2');

    await click('[data-view="settings"]');
    await wait(250);
    await click('[data-game="poe1"]');
    await wait(600);
    await click('[data-view="feed"]');
    await wait(250);

    const report = {
      shots,
      clickThrough,
      hotkeyFailures,
      rendererErrors
    };
    console.log('SMOKE_CAPTURE ' + JSON.stringify(report, null, 2));

    for (const shot of shots) {
      if (shot.size.width < 300 || shot.size.height < 300) {
        throw new Error(`${shot.name}: captured too small (${shot.size.width}x${shot.size.height})`);
      }
      if (shot.opaquePixels < 1000) throw new Error(`${shot.name}: window appears blank`);
    }
    if (rendererErrors.length) throw new Error(`renderer reported ${rendererErrors.length} error(s)`);

    console.log('SMOKE_OK');
    app.exit(0);
  } catch (error) {
    console.error('SMOKE_FAIL ' + error.message);
    console.error(error.stack);
    app.exit(1);
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    setClickThrough(false);
    mainWindow.showInactive();
  });

  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => globalShortcut.unregisterAll());

  app
    .whenReady()
    .then(() => {
      app.setAppUserModelId('net.sarn.overlay');
      Menu.setApplicationMenu(null);

      registerIpc({
        settings: settingsStore,
        getState: snapshot,
        getWindow: () => mainWindow,
        setClickThrough,
        onSettingsChanged: registerHotkeys,
        onRendererError: reportRendererError,
        mockPrice: SMOKE
      });

      createWindow();
      registerHotkeys();
    })
    .catch((error) => {
      console.error('[sarn] fatal startup error:', error);
      app.exit(1);
    });
}
