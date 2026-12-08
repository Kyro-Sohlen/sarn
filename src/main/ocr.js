'use strict';

const { app, desktopCapturer, screen } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { buildItemText } = require('./ocr/item-text');

const moduleDir = __dirname.includes('app.asar')
  ? __dirname.replace('app.asar', 'app.asar.unpacked')
  : __dirname;
const OCR_SCRIPT = path.join(moduleDir, 'ocr', 'ocr.ps1');

function runPowerShell(args) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', OCR_SCRIPT, ...args],
      { windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error((stderr || stdout || error.message).trim()));
          return;
        }
        resolve(stdout);
      }
    );
  });
}

async function captureScreen() {
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  const scale = display.scaleFactor || 1;
  const width = Math.round(display.size.width * scale);
  const height = Math.round(display.size.height * scale);

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width, height }
  });
  if (!sources.length) throw new Error('No screen source available.');
  const source =
    sources.find((entry) => String(entry.display_id) === String(display.id)) || sources[0];

  const image = source.thumbnail;
  if (!image || image.isEmpty()) throw new Error('Screen capture came back empty.');

  const file = path.join(app.getPath('userData'), 'ocr-screen.png');
  fs.writeFileSync(file, image.toPNG());
  return file;
}

async function ocrImage(file) {
  const stdout = await runPowerShell(['-Path', path.resolve(file)]);
  let payload;
  try {
    const raw = stdout
      .replace(/^\uFEFF/, '')
      // Windows PowerShell's ConvertTo-Json leaves raw control characters in strings.
      .replace(/[\u0000-\u001F]/g, ' ')
      .trim();
    const start = raw.indexOf('{');
    payload = JSON.parse(start >= 0 ? raw.slice(start) : raw);
  } catch (error) {
    throw new Error(
      `OCR returned an unreadable response (${error.message}): ${JSON.stringify(stdout.slice(0, 160))}`
    );
  }
  const lines = Array.isArray(payload.lines) ? payload.lines.map((line) => String(line).trim()).filter(Boolean) : [];
  if (!lines.length) throw new Error('No text recognised on screen.');
  return lines;
}

async function readScreenItemText() {
  const file = await captureScreen();
  try {
    const lines = await ocrImage(file);
    let catalog = null;
    try {
      const { loadItems } = require('./trade/items-data');
      catalog = await loadItems({ cacheDir: path.join(app.getPath('userData'), 'cache') });
    } catch {
      /* item index is optional; suffix detection still works */
    }
    return buildItemText(lines, {
      bases: catalog ? catalog.bases : new Set(),
      uniques: catalog ? catalog.uniques : new Set()
    });
  } finally {
    try {
      fs.unlinkSync(file);
    } catch {
      /* the screenshot is disposable */
    }
  }
}

module.exports = { captureScreen, ocrImage, buildItemText, readScreenItemText };
