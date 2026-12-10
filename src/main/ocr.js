'use strict';

const { app, desktopCapturer, nativeImage, screen } = require('electron');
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
      ['-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-File', OCR_SCRIPT, ...args],
      { windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const raw = (stderr || stdout || error.message).trim();
          const match = /OCR (?:async operation failed|image not found):\s*(.+)/i.exec(raw);
          reject(new Error(match ? match[1] : raw.slice(0, 400)));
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

  const base = String(name || 'ocr-screen').replace(/\.png$/i, '');
  const file = path.join(
    app.getPath('userData'),
    `${base}-${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 7)}.png`
  );
  fs.writeFileSync(file, image.toPNG());
  return file;
}

async function ocrImageDetailed(file) {
  let stdout = null;
  let lastError = null;
  // Windows OCR occasionally faults one WinRT operation even though the same
  // bitmap reads fine immediately after. Retry once before surfacing the error.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      stdout = await runPowerShell(['-Path', path.resolve(file)]);
      break;
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 140));
    }
  }
  if (stdout === null) throw lastError || new Error('OCR failed.');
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
  const lines = Array.isArray(payload.lines)
    ? payload.lines
        .map((line) => {
          if (typeof line === 'string') return { text: line.trim(), x: 0, y: 0, w: 0, h: 0 };
          return {
            text: String(line.text || '').trim(),
            x: Number(line.x) || 0,
            y: Number(line.y) || 0,
            w: Number(line.w) || 0,
            h: Number(line.h) || 0
          };
        })
        .filter((line) => line.text)
    : [];
  if (!lines.length) throw new Error('No text recognised on screen.');
  return lines;
}

async function ocrImage(file) {
  const lines = await ocrImageDetailed(file);
  return lines.map((line) => line.text);
}

const COLOR_GROUPS = new Set(['armour', 'weapon', 'accessory', 'flask', 'jewel']);

/** Classify the item-name colour: white/blue/yellow/orange. */
function classifyColor(file, box) {
  if (!box || !box.w || !box.h) return null;
  const image = nativeImage.createFromPath(file);
  if (!image || image.isEmpty()) return null;
  const size = image.getSize();
  const bitmap = image.toBitmap ? image.toBitmap() : image.getBitmap();
  const left = Math.max(0, Math.min(size.width - 1, Math.round(box.x)));
  const top = Math.max(0, Math.min(size.height - 1, Math.round(box.y)));
  const right = Math.min(size.width, Math.round(box.x + box.w));
  const bottom = Math.min(size.height, Math.round(box.y + box.h));

  const counts = { unique: 0, rare: 0, magic: 0, normal: 0 };
  for (let y = top; y < bottom; y += 2) {
    for (let x = left; x < right; x += 2) {
      const offset = (y * size.width + x) * 4;
      const blue = bitmap[offset];
      const green = bitmap[offset + 1];
      const red = bitmap[offset + 2];
      const alpha = bitmap[offset + 3];
      if (alpha < 100) continue;
      const max = Math.max(red, green, blue);
      const min = Math.min(red, green, blue);
      const value = max / 255;
      if (value < 0.28) continue;
      const delta = max - min;
      const saturation = max ? delta / max : 0;
      if (saturation < 0.18) {
        if (value > 0.55) counts.normal += 1;
        continue;
      }
      let hue;
      if (max === red) hue = 60 * (((green - blue) / delta) % 6);
      else if (max === green) hue = 60 * ((blue - red) / delta + 2);
      else hue = 60 * ((red - green) / delta + 4);
      if (hue < 0) hue += 360;
      const weight = saturation * value;
      if (hue >= 15 && hue < 47) counts.unique += weight;
      else if (hue >= 47 && hue < 72) counts.rare += weight;
      else if (hue >= 185 && hue < 265) counts.magic += weight;
    }
  }

  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const [kind, score] = entries[0];
  const total = entries.reduce((sum, [, value]) => sum + value, 0);
  if (!score || total < 8) return null;
  if (score / Math.max(1, total) < 0.35) return null;
  return kind;
}

async function buildFromFile(file, catalog) {
  const detailed = await ocrImageDetailed(file);
  const lines = detailed.map((line) => line.text);
  const options = {
    bases: catalog ? catalog.bases : new Set(),
    uniques: catalog ? catalog.uniques : new Set(),
    uniquesByBase: catalog ? catalog.uniquesByBase : new Map(),
    meta: catalog ? catalog.meta : new Map()
  };
  const info = {};
  let text = buildItemText(lines, { ...options, info });

  let forcedRarity = '';
  let forcedName = '';
  if (COLOR_GROUPS.has(info.group)) {
    const baseBox = detailed[info.baseIndex];
    const nameBox = info.nameIndex >= 0 ? detailed[info.nameIndex] : null;
    const aboveBox = baseBox
      ? {
          x: Math.max(0, baseBox.x - 30),
          y: Math.max(0, baseBox.y - 70),
          w: baseBox.w + 60,
          h: 65
        }
      : null;
    const color = classifyColor(file, nameBox) || classifyColor(file, aboveBox);
    if (color === 'unique') {
      const candidates = (info.uniquesByBase || new Map()).get(String(info.base).toLowerCase()) || [];
      if (candidates.length >= 1 || info.rarity === 'unique') {
        forcedRarity = 'unique';
        // OCR may read a chat line behind the tooltip as the item name. Gold +
        // known base lets us recover the real unique from an exact name match.
        const norm = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const matched = candidates
          .filter((candidate) => lines.some((line) => norm(line).includes(norm(candidate))))
          .sort((a, b) => norm(b).length - norm(a).length)[0];
        if (matched) forcedName = matched;
        else if (candidates.length === 1) forcedName = candidates[0];
        else if (info.name) {
          const exact = candidates.find((candidate) => norm(candidate) === norm(info.name));
          if (exact) forcedName = exact;
        }
      }
    } else if (color === 'magic' && info.rarity !== 'unique') {
      forcedRarity = 'magic';
    } else if (color === 'rare' && info.rarity === 'normal') {
      forcedRarity = 'rare';
    }
  }

  if (forcedRarity || forcedName) {
    text = buildItemText(lines, { ...options, forcedRarity, forcedName, info });
  }
  return text;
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
  return buildFromFile(path.resolve(file), catalog);
}

/** OCR several encodings of the same tooltip and keep the most complete parse. */
async function readImageItemTexts(files, { debugDir = null } = {}) {
  const { parseItem } = require('./trade/item-parser');
  const catalog = await loadCatalog();
  let best = null;
  let lastError = null;
  const attempts = [];
  for (const file of files) {
    try {
      const text = await buildFromFile(path.resolve(file), catalog);
      const parsed = parseItem(text);
      const score = parsed.ok
        ? parsed.item.mods.length + (parsed.item.name ? 3 : 0) + (parsed.item.rarity === 'unique' ? 2 : 0)
        : 0;
      attempts.push({ file: path.basename(file), score, text });
      if (!best || score > best.score) best = { text, score };
    } catch (error) {
      lastError = error;
      attempts.push({ file: path.basename(file), score: 0, error: error.message });
    }
  }
  if (debugDir) {
    try {
      fs.mkdirSync(debugDir, { recursive: true });
      fs.writeFileSync(path.join(debugDir, 'attempts.json'), JSON.stringify(attempts, null, 2), 'utf8');
    } catch {
      /* debug output is optional */
    }
  }
  if (!best) throw lastError || new Error('No item tooltip found in the selection.');
  return best.text;
}

async function readScreenItemText() {
  const { parseItem } = require('./trade/item-parser');
  const attempts = [
    { crop: 'wide', scale: 1.5, name: 'ocr-wide.png' },
    { crop: 'focus', scale: 2, name: 'ocr-focus.png' },
    { crop: 'full', scale: 1, name: 'ocr-full.png' }
  ];

  // Grab all frames before loading the catalog. The Alt tooltip can disappear
  // within a frame or two of the hotkey, so capture first and OCR after.
  const files = [];
  try {
    for (const options of attempts) {
      files.push({ options, file: await captureScreen(options) });
    }
    const catalog = await loadCatalog();

    let best = null;
    let error = null;
    for (const { file } of files) {
      try {
        const text = await buildFromFile(file, catalog);
        const parsed = parseItem(text);
        const score = parsed.ok
          ? parsed.item.mods.length + (parsed.item.name ? 3 : 0) + (parsed.item.rarity === 'unique' ? 2 : 0)
          : 0;
        if (!best || score > best.score) best = { text, score };
      } catch (caught) {
        if (!error) error = caught;
      }
    }

    if (!best) throw error || new Error('No item tooltip found on screen.');
    return best.text;
  } finally {
    for (const { file } of files) {
      try {
        fs.unlinkSync(file);
      } catch {
        /* the screenshot is disposable */
      }
    }
  }
}

module.exports = {
  captureScreen,
  ocrImage,
  ocrImageDetailed,
  buildItemText,
  readImageItemText,
  readImageItemTexts,
  readScreenItemText
};
