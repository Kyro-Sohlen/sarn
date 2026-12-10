'use strict';

const { nativeImage } = require('electron');

/**
 * Add a white border so Windows OCR does not clip glyphs at the crop edge.
 * Electron bitmaps are BGRA.
 */
function padImage(image, padding = 20) {
  const size = image.getSize();
  if (!size.width || !size.height) return image;
  const source = image.toBitmap();
  const width = size.width + padding * 2;
  const height = size.height + padding * 2;
  const target = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < size.height; y += 1) {
    source.copy(
      target,
      ((y + padding) * width + padding) * 4,
      y * size.width * 4,
      (y + 1) * size.width * 4
    );
  }
  return nativeImage.createFromBitmap(target, { width, height, scaleFactor: 1 });
}

/** Grayscale + inversion + a mild contrast lift. No hard threshold. */
function invertedImage(image, padding = 20) {
  const size = image.getSize();
  if (!size.width || !size.height) return image;
  const source = image.toBitmap();
  const width = size.width + padding * 2;
  const height = size.height + padding * 2;
  const target = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < size.height; y += 1) {
    for (let x = 0; x < size.width; x += 1) {
      const from = (y * size.width + x) * 4;
      const alpha = source[from + 3];
      let value = 255;
      if (alpha > 20) {
        const blue = source[from];
        const green = source[from + 1];
        const red = source[from + 2];
        const luminance = 0.114 * blue + 0.587 * green + 0.299 * red;
        // Dark game background becomes light paper; light glyphs become dark.
        value = 255 - luminance;
        value = Math.max(0, Math.min(255, 128 + (value - 128) * 1.18));
      }
      const to = ((y + padding) * width + padding + x) * 4;
      target[to] = value;
      target[to + 1] = value;
      target[to + 2] = value;
      target[to + 3] = 255;
    }
  }
  return nativeImage.createFromBitmap(target, { width, height, scaleFactor: 1 });
}

module.exports = { padImage, invertedImage };
