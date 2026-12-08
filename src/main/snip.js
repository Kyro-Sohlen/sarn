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
async function captureSnip() {
  const before = await imageSignature();
  await launchSnippingTool();
  const image = await waitForSnip(before.hash);
  const size = image.getSize();
  const larger = image.resize({
    width: Math.round(size.width * 2),
    height: Math.round(size.height * 2),
    quality: 'best'
  });
  const file = path.join(app.getPath('userData'), 'ocr-snip.png');
  fs.writeFileSync(file, larger.toPNG());
  return file;
}

async function readSnipItemText() {
  const file = await captureSnip();
  try {
    return await ocr.readImageItemText(file);
  } finally {
    try {
      fs.unlinkSync(file);
    } catch {
      /* disposable */
    }
  }
}

module.exports = { captureSnip, readSnipItemText, readClipboardImage };

