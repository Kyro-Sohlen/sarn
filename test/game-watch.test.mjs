import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { gameForProcess, captureForProcess } = require('../src/main/game-watch.js');

test('game process detection still separates PoE1 and PoE2', () => {
  assert.equal(gameForProcess('PathOfExile2'), 'poe2');
  assert.equal(gameForProcess('PathOfExile'), 'poe1');
  assert.equal(gameForProcess('PathOfExileLauncher'), '');
});

test('Windows snip front ends are treated as capture', () => {
  assert.equal(captureForProcess('SnippingTool', ''), true);
  assert.equal(captureForProcess('ScreenClippingHost', ''), true);
  assert.equal(captureForProcess('ScreenSketch', ''), true);
  assert.equal(captureForProcess('PathOfExile2', 'Path of Exile 2'), false);
});
