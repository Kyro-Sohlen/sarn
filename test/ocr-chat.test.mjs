import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildItemText } = require('../src/main/ocr/item-text.js');

test('chat lines behind a tooltip are not promoted to the item name', () => {
  const bases = new Set(['Eternal Sword']);
  const uniques = new Set(['Dreamfeather', 'Replica Dreamfeather']);
  const uniquesByBase = new Map([
    ['eternal sword', ['Dreamfeather', 'Replica Dreamfeather']]
  ]);
  const lines = [
    '19 @From IOnyPayHim: / Replica Dreamfeather, Eternal Sword',
    'Replica Dreamfeather',
    'Eternal Sword',
    'Physical Damage: 125-235',
    '+46 to Strength',
    '157% increased Physical Damage'
  ];
  const text = buildItemText(lines, { bases, uniques, uniquesByBase });
  assert.match(text, /Replica Dreamfeather/);
  assert.match(text, /Eternal Sword/);
  assert.doesNotMatch(text, /IOnyPayHim|@From/);
});
