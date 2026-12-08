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

async function captureScreen({ crop = 'focus', scale = 2, name = 'ocr-screen.png' } = {}) {
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  const scaleFactor = display.scaleFactor || 1;
  const width = Math.round(display.size.width * scaleFactor);
  const height = Math.round(display.size.height * scaleFactor);

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width, height }
  });
  if (!sources.length) throw new Error('No screen source available.');
  const source =
    sources.find((entry) => String(entry.display_id) === String(display.id)) || sources[0];

  let image = source.thumbnail;
  if (!image || image.isEmpty()) throw new Error('Screen capture came back empty.');

  if (crop !== 'full') {
    const size = image.getSize();
    const cursorX = Math.round((point.x - display.bounds.x) * (size.width / display.size.width));
    const cursorY = Math.round((point.y - display.bounds.y) * (size.height / display.size.height));

    let cropWidth;
    let cropHeight;
    let x;
    let y;
    if (crop === 'wide') {
      // Wide tooltips (uniques) extend far left of the cursor. Keep the full width
      // and a tall band above the cursor.
      cropWidth = size.width;
      cropHeight = Math.min(1100, size.height);
      x = 0;
      y = Math.max(0, Math.min(size.height - cropHeight, Math.round(cursorY - cropHeight * 0.75)));
      scale = Math.min(scale, 1.5);
    } else {
      cropWidth = Math.min(1300, size.width);
      cropHeight = Math.min(1000, size.height);
      x = Math.max(0, Math.min(size.width - cropWidth, Math.round(cursorX - cropWidth / 2)));
      y = Math.max(0, Math.min(size.height - cropHeight, Math.round(cursorY - cropHeight * 0.7)));
    }
    image = image.crop({ x, y, width: cropWidth, height: cropHeight });
    if (scale > 1) {
      image = image.resize({
        width: Math.round(cropWidth * scale),
        height: Math.round(cropHeight * scale),
        quality: 'best'
      });
    }
  }

  const file = path.join(app.getPath('userData'), name);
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

async function loadCatalog() {
  try {
    const { loadItems } = require('./trade/items-data');
    return await loadItems({ cacheDir: path.join(app.getPath('userData'), 'cache') });
  } catch {
    return null;
  }
}

async function readImageItemText(file) {
  const catalog = await loadCatalog();
  const lines = await ocrImage(path.resolve(file));
  return buildItemText(lines, {
    bases: catalog ? catalog.bases : new Set(),
    uniques: catalog ? catalog.uniques : new Set(),
    meta: catalog ? catalog.meta : new Map()
  });
}

async function readScreenItemText() {
  const catalog = await loadCatalog();
  const { parseItem } = require('./trade/item-parser');

  const attempt = async (options) => {
    const file = await captureScreen(options);
    try {
      const lines = await ocrImage(file);
      const text = buildItemText(lines, {
        bases: catalog ? catalog.bases : new Set(),
        uniques: catalog ? catalog.uniques : new Set(),
        meta: catalog ? catalog.meta : new Map()
      });
      const parsed = parseItem(text);
      const score = parsed.ok
        ? parsed.item.mods.length + (parsed.item.name ? 3 : 0) + (parsed.item.rarity === 'unique' ? 2 : 0)
        : 0;
      return { text, score };
    } finally {
      try {
        fs.unlinkSync(file);
      } catch {
        /* the screenshot is disposable */
      }
    }
  };

  let best = null;
  let error = null;
  const attempts = [
    { crop: 'focus', scale: 2, name: 'ocr-focus.png' },
    { crop: 'wide', scale: 1.5, name: 'ocr-wide.png' },
    { crop: 'full', scale: 1.5, name: 'ocr-full.png' }
  ];

  for (const options of attempts) {
    try {
      const result = await attempt(options);
      if (!best || result.score > best.score) best = result;
      // A name plus a handful of mods is a confident read; stop early.
      if (best.score >= 6) break;
    } catch (caught) {
      if (!error) error = caught;
    }
  }

  if (!best) throw error || new Error('No item tooltip found on screen.');
  return best.text;
}

module.exports = { captureScreen, ocrImage, buildItemText, readImageItemText, readScreenItemText };
