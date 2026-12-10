'use strict';

/**
 * IPC surface. Every channel is explicit, validated, and narrow — the renderer
 * never gets a general-purpose bridge to the filesystem or the network.
 */

const { app, BrowserWindow, clipboard, ipcMain, screen, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { inspect } = require('./log/tail');
const campaigns = require('./data/campaigns');
const { priceCheck, getLeagues, resolveLeague, listingSearchUrl } = require('./trade/client');
const { loadItems } = require('./trade/items-data');
const { loadStats } = require('./trade/stats');
const { cooldownFor, lastRateFor } = require('./trade/http');
const library = require('./library');
const { getEngine: getMatrixEngine } = require('./data/matrix/engine');

function describePolicy(policy) {
  const rate = lastRateFor(policy);
  return {
    cooldown: cooldownFor(policy),
    scopes: rate ? rate.rules : [],
    limits: rate ? rate.limits : {},
    states: rate ? rate.states : {}
  };
}

/**
 * Electron 45 returns a Promise from clipboard.readText(). Older versions return
 * the string directly. Handle both so the app works either way.
 */
async function readClipboardText() {
  const value = clipboard.readText();
  return typeof value === 'string' ? value : await value;
}

const SETTING_KEYS = new Set(['gameProfile', 'clientLogPath', 'hotkeys', 'companion', 'ui', 'window', 'icon', 'progress', 'trade', 'tasks']);

function poe2UniqueList(items) {
  const list = [];
  for (const [base, names] of items.uniquesByBase || []) {
    const displayBase = items.baseDisplay?.get(base) || base;
    const meta = items.meta.get(base.toLowerCase());
    for (const name of names) {
      list.push({ name, base: displayBase, class: meta?.label || '' });
    }
  }
  list.sort((a, b) => a.name.localeCompare(b.name) || a.base.localeCompare(b.base));
  return list;
}

function poe2ManualCatalog(items) {
  return poe2UniqueList(items).map((entry, index) => ({
    id: -(index + 1),
    name: entry.name,
    base: entry.base,
    class: entry.class,
    hasCurrent: true
  }));
}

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

  ipcMain.handle('sarn:campaign:get', (_event, game) => {
    const target = game === 'poe1' || game === 'poe2' ? game : ctx.settings.get().gameProfile;
    return campaigns.load(target);
  });

  // Live campaign tracking (Client.txt watcher + per-character progress).
  const campaign = () => (ctx.campaign ? ctx.campaign() : null);
  ipcMain.handle('sarn:campaign:state', () => campaign()?.state() || { ok: false, reason: 'not-started' });
  ipcMain.handle('sarn:campaign:character', (_event, id) => campaign()?.setCharacter(id) || { ok: false });
  ipcMain.handle('sarn:campaign:create', (_event, name) => campaign()?.createCharacter(name) || { ok: false });
  ipcMain.handle('sarn:campaign:delete', (_event, id) => campaign()?.deleteCharacter(id) || { ok: false });
  ipcMain.handle('sarn:campaign:toggle', (_event, payload) => campaign()?.toggle(payload || {}) || { ok: false });
  ipcMain.handle('sarn:campaign:complete-before', () => campaign()?.completeBefore() || { ok: false });
  ipcMain.handle('sarn:campaign:refresh', () => campaign()?.refresh() || { ok: false });

  // Pinned mini task panel.
  ipcMain.handle('sarn:tasks:pin', (_event, value) => ctx.tasksPin?.(Boolean(value)) || { ok: false });
  ipcMain.handle('sarn:tasks:unpin', () => ctx.tasksUnpin?.() || { ok: false });
  ipcMain.handle('sarn:tasks:refresh', () => ctx.tasksRefresh?.() || { ok: false });
  ipcMain.handle('sarn:tasks:expand', () => ctx.tasksExpand?.() || { ok: false });
  ipcMain.on('sarn:tasks:fit', (_event, height) => ctx.fitTasks?.(height));

  ipcMain.handle('sarn:clipboard:read', async () => {
    const text = await readClipboardText();
    return { ok: true, text, length: text.length };
  });

  ipcMain.handle('sarn:open-external', (_event, url) => {
    if (typeof url !== 'string' || !/^https:\/\/[^\s]+$/i.test(url)) return { ok: false, reason: 'blocked' };
    shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.handle('sarn:window:hide', () => {
    // Route through the companion's own hide path so the lens comes back.
    if (ctx.hideCompanion) {
      ctx.hideCompanion();
      return true;
    }
    const win = getWindow();
    if (win && !win.isDestroyed()) win.hide();
    return true;
  });

  ipcMain.handle('sarn:companion:toggle', () => {
    ctx.toggleCompanion?.();
    return true;
  });

  ipcMain.handle('sarn:price:close', () => {
    ctx.closePrice?.();
    return true;
  });

  // Fit the popup to its content, clamped to the display under the cursor. The
  // renderer measures the rendered height; the window never grows off-screen.
  ipcMain.handle('sarn:price:fit', (_event, requested) => {
    const win = ctx.getPriceWindow?.();
    if (!win || win.isDestroyed()) return false;

    const height = Math.round(Number(requested));
    if (!Number.isFinite(height)) return false;

    const point = screen.getCursorScreenPoint();
    const { workArea } = screen.getDisplayNearestPoint(point);
    const maxHeight = Math.max(320, workArea.height - 56);
    const minHeight = Math.min(420, maxHeight);
    const nextHeight = Math.max(minHeight, Math.min(maxHeight, height));
    const maxWidth = Math.max(320, workArea.width - 16);
    const currentWidth = win.getSize()[0];
    const nextWidth = Math.min(currentWidth, maxWidth);

    const [x, y] = win.getPosition();
    const nextY = Math.max(workArea.y + 4, Math.min(y, workArea.y + workArea.height - nextHeight - 4));
    const nextX = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - nextWidth));
    // Ignore sub-6px changes: a warning line or a spinner appearing should not make
    // the whole window twitch.
    if (
      Math.abs(nextHeight - win.getSize()[1]) < 6 &&
      nextWidth === currentWidth &&
      nextY === y &&
      nextX === x
    ) {
      return true;
    }

    win.setBounds({ x: nextX, y: nextY, width: nextWidth, height: nextHeight });
    return true;
  });

  ipcMain.handle('sarn:library:list', (_event, kind) => library.list(kind));
  ipcMain.handle('sarn:library:save', (_event, payload) =>
    library.save(payload && payload.kind, payload || {})
  );
  ipcMain.handle('sarn:library:delete', (_event, payload) =>
    library.remove(payload && payload.kind, payload && payload.id)
  );
  ipcMain.handle('sarn:library:copy', (_event, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });
  ipcMain.handle('sarn:library:folder', async (_event, kind) => {
    const dir = library.folder(kind);
    const error = await shell.openPath(dir);
    return { ok: !error, path: dir, error: error || null };
  });

  for (const kind of ['notes', 'regex']) {
    library.watch(kind, (changed) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send('sarn:library:changed', { kind: changed });
      }
    });
  }

  ipcMain.handle('sarn:note:open', (_event, payload) => {
    ctx.openNote?.(payload || {});
    return true;
  });
  ipcMain.handle('sarn:window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) win.close();
    return true;
  });
  ipcMain.handle('sarn:window:toggle-max', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });

  ipcMain.on('sarn:icon:move', (_event, position) => ctx.moveIcon?.(position));

  ipcMain.handle('sarn:app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    userData: app.getPath('userData')
  }));

  ipcMain.on('sarn:renderer-error', (_event, payload) => {
    onRendererError?.(payload);
  });

  ipcMain.handle('sarn:trade:price-check', async (_event, payload = {}) => {
    const settings = ctx.settings.get();
    const itemText = typeof payload.itemText === 'string' ? payload.itemText : await readClipboardText();
    const enabledIds = Array.isArray(payload.enabledIds)
      ? payload.enabledIds.filter((id) => typeof id === 'string').slice(0, 30)
      : undefined;

    // Smoke runs render a captured API response instead of touching the network.
    if (ctx.mockPrice) {
      try {
        const fixture = path.join(app.getAppPath(), 'test', 'fixtures', 'price-result.json');
        return JSON.parse(fs.readFileSync(fixture, 'utf8'));
      } catch (error) {
        return { ok: false, reason: 'mock-missing', message: error.message };
      }
    }

    try {
      const requestedLeague =
        typeof payload.league === 'string' && payload.league.length <= 64 ? payload.league : null;
      const league = await resolveLeague(requestedLeague || settings.trade?.league, settings.gameProfile);
      if (league && league !== settings.trade?.league) {
        ctx.settings.update({ trade: { league } });
      }
      const cacheDir = path.join(app.getPath('userData'), 'cache');
      const widenLevel = Math.max(0, Math.min(4, Number(payload.widenLevel) || 0));
      const exactBase = payload.exactBase === true ? true : payload.exactBase === false ? false : undefined;
      const fracturedOnly = payload.fracturedOnly === true;
      const corruptedOnly = payload.corruptedOnly === true;
      const mins = {};
      if (payload.mins && typeof payload.mins === 'object') {
        for (const [id, value] of Object.entries(payload.mins).slice(0, 30)) {
          if (typeof id === 'string' && id.length <= 80 && Number.isFinite(value)) {
            mins[id] = Math.max(0, Math.round(value * 100) / 100);
          }
        }
      }
      const maxs = {};
      if (payload.maxs && typeof payload.maxs === 'object') {
        for (const [id, value] of Object.entries(payload.maxs).slice(0, 30)) {
          if (typeof id === 'string' && id.length <= 80 && Number.isFinite(value)) {
            maxs[id] = Math.max(0, Math.round(value * 100) / 100);
          }
        }
      }
      const listingLimit = Math.max(10, Math.min(30, Number(payload.listingLimit) || 20));
      const previewOnly = payload.previewOnly === true;
      // A ceiling below the floor is not a query GGG accepts; treat it as no ceiling.
      for (const id of Object.keys(maxs)) {
        if (Number.isFinite(mins[id]) && maxs[id] < mins[id]) delete maxs[id];
      }
      return await priceCheck({
        itemText,
        league,
        game: settings.gameProfile,
        cacheDir,
        fromOcr: payload.fromOcr === true,
        enabledIds,
        widenLevel,
        mins,
        maxs,
        listingLimit,
        exactBase,
        fracturedOnly,
        corruptedOnly,
        previewOnly,
        onParsed: (preview) => {
          if (event.sender && !event.sender.isDestroyed()) {
            event.sender.send('sarn:price:parsed', { ...preview, requestId: payload.requestId });
          }
        }
      });
    } catch (error) {
      return {
        ok: false,
        reason: error.code || 'error',
        message: error.message,
        retryAfter: error.retryAfter || 0
      };
    }
  });

  ipcMain.handle('sarn:manual:search', async (_event, payload = {}) => {
    const query = typeof payload.query === 'string' ? payload.query.slice(0, 80) : '';
    const settings = ctx.settings.get();
    try {
      if (settings.gameProfile === 'poe2') {
        const items = await loadItems({ cacheDir: path.join(app.getPath('userData'), 'cache'), game: 'poe2' });
        const catalog = poe2ManualCatalog(items);
        const text = query.trim().toLowerCase();
        const matches = text
          ? catalog.filter((entry) =>
              `${entry.name} ${entry.base} ${entry.class}`.toLowerCase().includes(text)
            )
          : catalog;
        return { ok: true, items: matches.slice(0, 16) };
      }
      return { ok: true, items: getMatrixEngine().searchUniques(query, 16) };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle('sarn:manual:bases', async (_event, payload = {}) => {
    const query = typeof payload.query === 'string' ? payload.query.slice(0, 80) : '';
    const settings = ctx.settings.get();
    try {
      if (settings.gameProfile === 'poe2') {
        const items = await loadItems({ cacheDir: path.join(app.getPath('userData'), 'cache'), game: 'poe2' });
        const text = query.trim().toLowerCase();
        const all = [...items.bases]
          .sort((a, b) => a.localeCompare(b))
          .map((name, index) => ({
            id: -(index + 1),
            name,
            class: items.meta.get(name.toLowerCase())?.label || ''
          }));
        const matches = text
          ? all.filter((entry) => `${entry.name} ${entry.class}`.toLowerCase().includes(text))
          : all;
        return { ok: true, items: matches.slice(0, 18) };
      }
      return { ok: true, items: getMatrixEngine().searchBases(query, 18) };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle('sarn:manual:mods', async (_event, payload = {}) => {
    const query = typeof payload.query === 'string' ? payload.query.slice(0, 80) : '';
    const settings = ctx.settings.get();
    try {
      if (settings.gameProfile === 'poe2') {
        const stats = await loadStats({ cacheDir: path.join(app.getPath('userData'), 'cache'), game: 'poe2' });
        const text = query.trim().toLowerCase();
        if (text.length < 2) return { ok: true, items: [] };
        const items = [];
        for (const group of stats.groups || []) {
          for (const entry of group.entries || []) {
            if (!entry.text || !entry.text.toLowerCase().includes(text)) continue;
            items.push({ text: entry.text, domains: [group.id], implicit: group.id === 'implicit' });
            if (items.length >= 30) break;
          }
          if (items.length >= 30) break;
        }
        return { ok: true, items };
      }
      return { ok: true, items: getMatrixEngine().manualMods(query, 30) };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle('sarn:manual:unique', async (_event, payload = {}) => {
    const id = Number(payload.id);
    if (!Number.isInteger(id) || id === 0) return { ok: false, reason: 'bad-id' };
    const settings = ctx.settings.get();
    try {
      if (settings.gameProfile === 'poe2') {
        if (id >= 0) return { ok: false, reason: 'not-found' };
        const items = await loadItems({ cacheDir: path.join(app.getPath('userData'), 'cache'), game: 'poe2' });
        const catalog = poe2ManualCatalog(items);
        const entry = catalog[-id - 1];
        if (!entry) return { ok: false, reason: 'not-found' };
        return {
          ok: true,
          unique: {
            id: entry.id,
            name: entry.name,
            base: entry.base,
            class: entry.class,
            variants: [
              {
                id: null,
                label: 'Current',
                current: true,
                base: entry.base,
                fixed: false,
                mods: []
              }
            ]
          }
        };
      }
      const unique = getMatrixEngine().manualUnique(id);
      return unique ? { ok: true, unique } : { ok: false, reason: 'not-found' };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle('sarn:manual:corruptions', async (_event, payload = {}) => {
    const query = typeof payload.query === 'string' ? payload.query.slice(0, 80) : '';
    if (ctx.settings.get().gameProfile === 'poe2') return { ok: true, items: [] };
    try {
      return { ok: true, items: getMatrixEngine().corruptionMods(query, 40) };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle('sarn:trade:leagues', async () => {
    if (ctx.mockPrice) {
      return {
        ok: true,
        leagues: [
          { id: 'Covens', text: 'Covens' },
          { id: 'Hardcore Covens', text: 'Hardcore Covens' },
          { id: 'Ruthless Covens', text: 'Ruthless Covens' },
          { id: 'HC Ruthless Covens', text: 'HC Ruthless Covens' },
          { id: 'Standard', text: 'Standard' },
          { id: 'Hardcore', text: 'Hardcore' },
          { id: 'Ruthless', text: 'Ruthless' },
          { id: 'Hardcore Ruthless', text: 'Hardcore Ruthless' }
        ]
      };
    }
    try {
      return { ok: true, leagues: await getLeagues(ctx.settings.get().gameProfile) };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });

  ipcMain.handle('sarn:trade:listing-url', async (_event, payload = {}) => {
    const settings = ctx.settings.get();
    const requestedLeague =
      typeof payload.league === 'string' && payload.league.length <= 64 ? payload.league : null;
    const listing = payload.listing && typeof payload.listing === 'object' ? payload.listing : null;
    if (!listing || typeof listing.baseType !== 'string') {
      return { ok: false, reason: 'bad-listing' };
    }
    try {
      const league = await resolveLeague(requestedLeague || settings.trade?.league, settings.gameProfile);
      const cacheDir = path.join(app.getPath('userData'), 'cache');
      const url = await listingSearchUrl(listing, { league, cacheDir, game: settings.gameProfile });
      return { ok: true, url };
    } catch (error) {
      return { ok: false, reason: error.code || 'error', message: error.message };
    }
  });

  ipcMain.handle('sarn:trade:cooldown', () => ({
    search: cooldownFor('search'),
    fetch: cooldownFor('fetch')
  }));

  ipcMain.handle('sarn:trade:limits', () => ({
    search: describePolicy('search'),
    fetch: describePolicy('fetch')
  }));
}

module.exports = { registerIpc };
