import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { uniqueDefaultMin } = require('../src/main/trade/client.js');

test('unique minimum never goes below the modifier minimum', () => {
  assert.equal(uniqueDefaultMin(15, { min: 15, max: 20 }), 15);
  assert.equal(uniqueDefaultMin(16, { min: 15, max: 20 }), 15);
});

test('unique minimum follows the roll inside the range', () => {
  assert.equal(uniqueDefaultMin(74, { min: 50, max: 75 }), 71);
  assert.equal(uniqueDefaultMin(695, { min: 500, max: 700 }), 674);
});

test('unique minimum never exceeds the modifier maximum', () => {
  assert.equal(uniqueDefaultMin(74, { min: 50, max: 70 }), 70);
  assert.equal(uniqueDefaultMin(50, null), 50);
});
