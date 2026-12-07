'use strict';

/**
 * IPC surface. Every channel is explicit, validated, and narrow — the renderer
 * never gets a general-purpose bridge to the filesystem or the network.
 */

const { app, clipboard, dialog, ipcMain, shell } = require('electron');
const { inspect } = require('./log/tail');
const campaigns = require('./data/campaigns');

const SETTING_KEYS = new Set(['gameProfile', 'clientLogPath', 'hotkeys', 'appearance', 'ui', 'window', 'progress']);

function registerIpc(ctx) {
  const { getWindow, getState, setClickThrough, onSettingsChanged, onRendererError } = ctx;

  ipcMain.handle('sarn:get-state', () => getState());

  ipcMain.handle('sarn:set-click-through', (_event, value) => setClickThrough(Boolean(value)));

  ipcMain.handle('sarn:settings:update', (_event, patch) => {
    if (!patch || typeof patch !== 'object') return getState();
    const known = {};
    for (const key of Object.keys(patch)) {
      if (SETTING_KEYS.has(key)) known[key] = patch[key];
    }
    ctx.settings.update(known);
    onSettingsChanged?.();
    return getState();
  });

  ipcMain.handle('sarn:log:inspect', () => {
    const settings = ctx.settings.get();
    return inspect(settings.clientLogPath, settings.gameProfile);
  });

  ipcMain.handle('sarn:log:pick', async () => {
    const result = await dialog.showOpenDialog(getWindow(), {
      title: 'Select Path of Exile Client.txt',
      defaultPath: ctx.settings.get().clientLogPath || undefined,
      properties: ['openFile'],
      filters: [
        { name: 'Client log', extensions: ['txt'] },
        { name: 'All files', extensions: ['*'] }
      ]
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, reason: 'canceled' };
    const picked = result.filePaths[0];
    ctx.settings.update({ clientLogPath: picked });
    onSettingsChanged?.();
    return { ok: true, path: picked };
  });

  ipcMain.handle('sarn:campaign:get', (_event, game) => {
    const target = game === 'poe1' || game === 'poe2' ? game : ctx.settings.get().gameProfile;
    return campaigns.load(target);
  });

  ipcMain.handle('sarn:clipboard:read', () => {
    const text = clipboard.readText();
    return { ok: true, text, length: text.length };
  });

  ipcMain.handle('sarn:open-external', (_event, url) => {
    if (typeof url !== 'string' || !/^https:\/\/[^\s]+$/i.test(url)) return { ok: false, reason: 'blocked' };
    shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.handle('sarn:window:hide', () => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.hide();
    return true;
  });

  ipcMain.handle('sarn:app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    userData: app.getPath('userData')
  }));

  ipcMain.on('sarn:renderer-error', (_event, payload) => {
    onRendererError?.(payload);
  });
}

module.exports = { registerIpc };
