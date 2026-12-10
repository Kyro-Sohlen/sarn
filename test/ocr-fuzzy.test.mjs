import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { resolveMod, normalizeText } = require('../src/main/trade/stats.js');

const candidate = {
  id: 'explicit.stat_test',
  text: '+#% increased Fire Resistance',
  type: 'explicit'
};
const index = new Map([[normalizeText(candidate.text), [candidate]]]);

test('OCR typo is matched only when restricted to the base pool', () => {
  const mod = { text: '+24% increased f1re resistance', type: 'explicit' };
  const fuzzy = resolveMod(mod, index, 'explicit', {
    ocr: true,
    fuzzyPool: new Set([normalizeText(candidate.text)])
  });
  assert.equal(fuzzy?.id, candidate.id);
  assert.equal(fuzzy?.confidence, 'ocr-fuzzy');

  const clipboard = resolveMod(mod, index, 'explicit', {});
  assert.equal(clipboard, null);
});

test('ambiguous OCR matches are rejected', () => {
  const other = { id: 'explicit.stat_other', text: '+#% increased Cold Resistance', type: 'explicit' };
  const pool = new Set([normalizeText(candidate.text), normalizeText(other.text)]);
  const ambiguous = new Map([
    [normalizeText(candidate.text), [candidate]],
    [normalizeText(other.text), [other]]
  ]);
  const mod = { text: '+24% increased resistance', type: 'explicit' };
  assert.equal(resolveMod(mod, ambiguous, 'explicit', { ocr: true, fuzzyPool: pool }), null);
});
