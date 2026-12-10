'use strict';

const { app, clipboard, nativeImage } = require('electron');
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ocr = require('./ocr');
const { padImage, invertedImage } = require('./ocr/preprocess');

/**
 * Electron 45 removed clipboard.readImage(); the async clipboard.read() returns
 * ClipboardItem entries whose image payload is a Blob.
 */
async function readClipboardImage() {
  if (typeof clipboard.readImage === 'function') {
    const image = clipboard.readImage();
    if (image && !image.isEmpty()) return image;
  }

  const items = await clipboard.read();
  for (const item of items || []) {
    const type = (item.types || []).find((entry) => entry.startsWith('image/'));
    if (!type) continue;
    const payload = await item.getType(type);
    if (!payload || typeof payload.arrayBuffer !== 'function') continue;
    const buffer = Buffer.from(await payload.arrayBuffer());
    const image = nativeImage.createFromBuffer(buffer);
    if (image && !image.isEmpty()) return image;
  }
  return null;
}

async function imageSignature() {
  const image = await readClipboardImage();
  if (!image) return { hash: '', image: null };
  const png = image.toPNG();
  return { hash: crypto.createHash('sha1').update(png).digest('hex'), image };
}

function waitForModifiersReleased(timeoutMs = 2500) {
  const script = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class SarnKeys {
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
}
"@
$deadline = [DateTime]::UtcNow.AddMilliseconds(${Number(timeoutMs)})
while ([DateTime]::UtcNow -lt $deadline) {
  $held = $false
  foreach ($key in @(0x12, 0x10, 0x11)) {
    if (([SarnKeys]::GetAsyncKeyState($key) -band 0x8000) -ne 0) { $held = $true }
  }
  if (-not $held) { 'ok'; exit 0 }
  Start-Sleep -Milliseconds 40
}
'ok'
`;
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: timeoutMs + 2000 },
      () => resolve()
    );
  });
}

function launchSnippingTool() {
  return new Promise((resolve) => {
    execFile('explorer.exe', ['ms-screenclip:'], { windowsHide: true }, () => resolve());
  });
}

async function waitForSnip(beforeHash, timeoutMs = 25000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const current = await imageSignature();
    if (current.image && current.hash !== beforeHash) return current.image;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('No screenshot was selected (or Snipping Tool is unavailable).');
}

/**
 * Opens the Windows snipping overlay, waits for the selected image and returns a
 * 2× PNG path so the OCR sees the same enlarged pixels as the auto capture.
 */
async function captureSnipFiles() {
  // Launch first. Reading the clipboard image before this took long enough for
  // the game to lose focus and collapse the advanced tooltip before Windows
  // froze the screen.
  await launchSnippingTool();
  const before = await imageSignature();
  const image = await waitForSnip(before.hash);
  // Let the clipboard image settle before OCR.
  await new Promise((resolve) => setTimeout(resolve, 700));
  const size = image.getSize();
  const files = [];
  const variants = [
    { image: padImage(image), scale: 2, name: 'padded-2x' },
    { image: padImage(image), scale: 3, name: 'padded-3x' },
    { image: padImage(image), scale: 1.5, name: 'padded-1.5x' },
    { image: invertedImage(image), scale: 2, name: 'inverted-2x' }
  ];
  for (const variant of variants) {
    const variantSize = variant.image.getSize();
    const larger = variant.image.resize({
      width: Math.round(variantSize.width * variant.scale),
      height: Math.round(variantSize.height * variant.scale),
      quality: 'best'
    });
    const file = path.join(
      app.getPath('userData'),
      `ocr-snip-${variant.name}-${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 6)}.png`
    );
    fs.writeFileSync(file, larger.toPNG());
    files.push(file);
  }
  return files;
}

async function captureSnip() {
  const files = await captureSnipFiles();
  return files[0];
}

function debugRoot() {
  return path.join(app.getPath('userData'), 'ocr-debug');
}

function keepRecentDebugDirs(limit = 10) {
  try {
    const root = debugRoot();
    const entries = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({
        name: entry.name,
        at: fs.statSync(path.join(root, entry.name)).mtimeMs
      }))
      .sort((a, b) => b.at - a.at);
    for (const entry of entries.slice(limit)) {
      fs.rmSync(path.join(root, entry.name), { recursive: true, force: true });
    }
  } catch {
    /* debug cleanup is best effort */
  }
}

function copyDebugFiles(files, debugDir) {
  try {
    fs.mkdirSync(debugDir, { recursive: true });
    for (const file of files) {
      fs.copyFileSync(file, path.join(debugDir, path.basename(file)));
    }
  } catch {
    /* debug output is optional */
  }
}

async function readSnipItemText() {
  const files = await captureSnipFiles();
  const debugDir = path.join(debugRoot(), new Date().toISOString().replace(/[:.]/g, '-'));
  const keepDebug = process.env.SARN_OCR_DEBUG === '1';
  try {
    const text = await ocr.readImageItemTexts(files, { debugDir });
    if (keepDebug) {
      copyDebugFiles(files, debugDir);
      fs.writeFileSync(path.join(debugDir, 'result.txt'), text, 'utf8');
      fs.writeFileSync(path.join(debugDir, 'mode.txt'), 'success', 'utf8');
      keepRecentDebugDirs();
    } else {
      fs.rmSync(debugDir, { recursive: true, force: true });
    }
    return text;
  } catch (error) {
    copyDebugFiles(files, debugDir);
    try {
      fs.writeFileSync(path.join(debugDir, 'error.txt'), error.message, 'utf8');
      fs.writeFileSync(path.join(debugDir, 'mode.txt'), 'failure', 'utf8');
      keepRecentDebugDirs();
    } catch {
      /* ignore */
    }
    throw error;
  } finally {
    for (const file of files) {
      try {
        fs.unlinkSync(file);
      } catch {
        /* disposable */
      }
    }
  }
}

module.exports = { captureSnip, captureSnipFiles, readSnipItemText, readClipboardImage };

