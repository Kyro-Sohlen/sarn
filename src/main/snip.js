'use strict';

const { app, clipboard, nativeImage } = require('electron');
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ocr = require('./ocr');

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
  for (const scale of [2, 3, 1.5]) {
    const larger = image.resize({
      width: Math.round(size.width * scale),
      height: Math.round(size.height * scale),
      quality: 'best'
    });
    const file = path.join(app.getPath('userData'), `ocr-snip-${scale}x-${Date.now()}-${process.pid}.png`);
    fs.writeFileSync(file, larger.toPNG());
    files.push(file);
  }
  return files;
}

async function captureSnip() {
  const files = await captureSnipFiles();
  return files[0];
}

async function readSnipItemText() {
  const files = await captureSnipFiles();
  try {
    return await ocr.readImageItemTexts(files);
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

