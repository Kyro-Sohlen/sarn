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

async function captureScreen({ crop = true, scale = 2, name = 'ocr-screen.png' } = {}) {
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

  if (crop) {
    const size = image.getSize();
    const cropWidth = Math.min(1300, size.width);
    const cropHeight = Math.min(1000, size.height);
    const cursorX = Math.round((point.x - display.bounds.x) * (size.width / display.size.width));
    const cursorY = Math.round((point.y - display.bounds.y) * (size.height / display.size.height));
    // PoE opens tooltips toward the screen centre; around the cursor, biased
    // upward, keeps the whole tooltip and little else.
    const x = Math.max(0, Math.min(size.width - cropWidth, Math.round(cursorX - cropWidth / 2)));
    const y = Math.max(0, Math.min(size.height - cropHeight, Math.round(cursorY - cropHeight * 0.7)));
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

async function readScreenItemText() {
  let catalog = null;
  try {
    const { loadItems } = require('./trade/items-data');
    catalog = await loadItems({ cacheDir: path.join(app.getPath('userData'), 'cache') });
  } catch {
    /* item index is optional; suffix detection still works */
  }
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
  try {
    best = await attempt({ crop: true, scale: 2, name: 'ocr-crop.png' });
  } catch (caught) {
    error = caught;
  }

  // If the cursor-centred crop missed the tooltip, retry the full display.
  if (!best || best.score < 3) {
    try {
      const full = await attempt({ crop: false, scale: 1, name: 'ocr-full.png' });
      if (!best || full.score > best.score) best = full;
    } catch (caught) {
      if (!best) throw caught;
    }
  }

  if (!best) throw error || new Error('No item tooltip found on screen.');
  return best.text;
}

module.exports = { captureScreen, ocrImage, buildItemText, readScreenItemText };
