'use strict';

/**
 * The only bridge between the renderer and the main process.
 * Nothing here exposes Node, the filesystem, or fetch — only named operations.
 */

const { contextBridge, ipcRenderer } = require('electron');

function listen(channel) {
  return (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  };
}

contextBridge.exposeInMainWorld('sarn', {
  platform: process.platform || 'win32',
  getState: () => ipcRenderer.invoke('sarn:get-state'),
  setClickThrough: (value) => ipcRenderer.invoke('sarn:set-click-through', Boolean(value)),
  updateSettings: (patch) => ipcRenderer.invoke('sarn:settings:update', patch),
  inspectLog: () => ipcRenderer.invoke('sarn:log:inspect'),
  getCampaign: (game) => ipcRenderer.invoke('sarn:campaign:get', game),
  libraryList: (kind) => ipcRenderer.invoke('sarn:library:list', String(kind || '')),
  librarySave: (payload) => ipcRenderer.invoke('sarn:library:save', payload || {}),
  libraryDelete: (payload) => ipcRenderer.invoke('sarn:library:delete', payload || {}),
  libraryCopy: (text) => ipcRenderer.invoke('sarn:library:copy', String(text || '')),
  libraryFolder: (kind) => ipcRenderer.invoke('sarn:library:folder', String(kind || '')),
  libraryRoot: () => ipcRenderer.invoke('sarn:library:root'),
  libraryChoose: () => ipcRenderer.invoke('sarn:library:choose'),
  regexList: () => ipcRenderer.invoke('sarn:regex:list'),
  regexPaste: (id) => ipcRenderer.invoke('sarn:regex:paste', String(id || '')),
  regexHide: () => ipcRenderer.invoke('sarn:regex:hide'),
  onRegexRefresh: listen('sarn:regex:refresh'),
  onLibraryChanged: listen('sarn:library:changed'),
  openNote: (payload) => ipcRenderer.invoke('sarn:note:open', payload || {}),
  onNoteData: listen('sarn:note:data'),
  closeSelf: () => ipcRenderer.invoke('sarn:window:close'),
  toggleMaximize: () => ipcRenderer.invoke('sarn:window:toggle-max'),
  campaignState: () => ipcRenderer.invoke('sarn:campaign:state'),
  campaignSetCharacter: (id) => ipcRenderer.invoke('sarn:campaign:character', String(id || '')),
  campaignCreateCharacter: (name) => ipcRenderer.invoke('sarn:campaign:create', String(name || '')),
  campaignDeleteCharacter: (id) => ipcRenderer.invoke('sarn:campaign:delete', String(id || '')),
  campaignToggle: (payload) => ipcRenderer.invoke('sarn:campaign:toggle', payload || {}),
  campaignCompleteBefore: () => ipcRenderer.invoke('sarn:campaign:complete-before'),
  pinTasks: (value) => ipcRenderer.invoke('sarn:tasks:pin', Boolean(value)),
  tasksUnpin: () => ipcRenderer.invoke('sarn:tasks:unpin'),
  tasksRefresh: () => ipcRenderer.invoke('sarn:tasks:refresh'),
  tasksExpand: () => ipcRenderer.invoke('sarn:tasks:expand'),
  fitTasks: (height) => ipcRenderer.send('sarn:tasks:fit', height),
  campaignRefresh: () => ipcRenderer.invoke('sarn:campaign:refresh'),
  onCampaign: listen('sarn:campaign:changed'),
  readClipboard: () => ipcRenderer.invoke('sarn:clipboard:read'),
  openExternal: (url) => ipcRenderer.invoke('sarn:open-external', url),
  hideWindow: () => ipcRenderer.invoke('sarn:window:hide'),
  toggleCompanion: () => ipcRenderer.invoke('sarn:companion:toggle'),
  moveIcon: (position) => ipcRenderer.send('sarn:icon:move', position),
  closePrice: () => ipcRenderer.invoke('sarn:price:close'),
  fitPrice: (height, compact = false) => ipcRenderer.invoke('sarn:price:fit', height, compact === true),
  appInfo: () => ipcRenderer.invoke('sarn:app:info'),
  priceCheck: (payload) => ipcRenderer.invoke('sarn:trade:price-check', payload || {}),
  onPriceParsed: listen('sarn:price:parsed'),
  getLeagues: () => ipcRenderer.invoke('sarn:trade:leagues'),
  manualSearch: (payload) => ipcRenderer.invoke('sarn:manual:search', payload || {}),
  manualBases: (payload) => ipcRenderer.invoke('sarn:manual:bases', payload || {}),
  manualGems: (payload) => ipcRenderer.invoke('sarn:manual:gems', payload || {}),
  manualMods: (payload) => ipcRenderer.invoke('sarn:manual:mods', payload || {}),
  manualUnique: (payload) => ipcRenderer.invoke('sarn:manual:unique', payload || {}),
  manualCorruptions: (payload) => ipcRenderer.invoke('sarn:manual:corruptions', payload || {}),
  listingUrl: (payload) => ipcRenderer.invoke('sarn:trade:listing-url', payload || {}),
  tradeCooldown: () => ipcRenderer.invoke('sarn:trade:cooldown'),
  tradeLimits: () => ipcRenderer.invoke('sarn:trade:limits'),
  updateState: () => ipcRenderer.invoke('sarn:update:get'),
  updateCheck: () => ipcRenderer.invoke('sarn:update:check'),
  updateDownload: () => ipcRenderer.invoke('sarn:update:download'),
  updateInstall: () => ipcRenderer.invoke('sarn:update:install'),
  onUpdate: listen('sarn:update:state'),
  onState: listen('sarn:state'),
  onHome: listen('sarn:companion:home'),
  onRefresh: listen('sarn:refresh'),
  onPriceBegin: listen('sarn:price-begin'),
  priceReady: () => ipcRenderer.send('sarn:price-ready'),
  reportError: (payload) => ipcRenderer.send('sarn:renderer-error', payload)
});
