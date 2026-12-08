'use strict';

const { app, Tray, Menu, nativeImage } = require('electron');
const path = require('node:path');

let tray = null;

function iconPath() {
  const base = __dirname.includes('app.asar')
    ? __dirname.replace('app.asar', 'app.asar.unpacked')
    : __dirname;
  return path.join(base, 'assets', 'tray.ico');
}

function label(gameRunning) {
  return `Sarn ${app.getVersion()} — ${gameRunning ? 'Path of Exile running' : 'Path of Exile not running'}`;
}

function createTray({ onOpen, onExit, isGameRunning }) {
  if (tray) return tray;
  const image = nativeImage.createFromPath(iconPath());
  tray = new Tray(image.isEmpty() ? iconPath() : image);
  tray.setToolTip(label(Boolean(isGameRunning())));
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Sarn', click: onOpen },
      { type: 'separator' },
      { label: 'Exit Sarn', click: onExit }
    ])
  );
  tray.on('click', onOpen);
  tray.on('double-click', onOpen);
  return tray;
}

function updateTray(gameRunning) {
  if (!tray) return;
  tray.setToolTip(label(Boolean(gameRunning)));
}

function destroyTray() {
  if (!tray) return;
  tray.destroy();
  tray = null;
}

module.exports = { createTray, updateTray, destroyTray };
