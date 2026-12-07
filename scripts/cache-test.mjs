#!/usr/bin/env node

/**
 * TTL cache tests — simulated clock, no network.
 *   node scripts/cache-test.mjs
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TtlCache } = require('../src/main/trade/cache');

let now = 1_000_000;
const clock = () => now;
const cases = [];
const test = (name, fn) => cases.push({ name, fn });

test('returns a stored value before expiry', () => {
  const cache = new TtlCache({ clock });
  cache.set('a', { total: 1 });
  assert.deepEqual(cache.get('a'), { total: 1 });
});

test('expires after the TTL', () => {
  const cache = new TtlCache({ clock, ttlMs: 1_000 });
  cache.set('a', 42);
  now += 999;
  assert.equal(cache.get('a'), 42);
  now += 2;
  assert.equal(cache.get('a'), undefined);
});

test('a per-entry TTL overrides the default', () => {
  const cache = new TtlCache({ clock, ttlMs: 10_000 });
  cache.set('short', 1, 500);
  now += 600;
  assert.equal(cache.get('short'), undefined);
});

test('evicts the oldest entry past the cap', () => {
  const cache = new TtlCache({ clock, max: 2 });
  cache.set('a', 1);
  cache.set('b', 2);
  cache.set('c', 3);
  assert.equal(cache.size, 2);
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.get('c'), 3);
});

test('keys distinguish different payloads', () => {
  const cache = new TtlCache({ clock });
  const k1 = TtlCache.key('Covens', { type: 'Two-Toned Boots' });
  const k2 = TtlCache.key('Covens', { type: 'Sapphire Ring' });
  assert.notEqual(k1, k2);
  cache.set(k1, 'boots');
  assert.equal(cache.get(k2), undefined);
});

test('expired entries do not count as hits', () => {
  const cache = new TtlCache({ clock, ttlMs: 100 });
  cache.set('a', 1);
  now += 101;
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.size, 0);
});

let failed = 0;
for (const { name, fn } of cases) {
  try {
    fn();
    console.log(`ok    ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL  ${name}\n      ${error.message}`);
  }
}
console.log(`\n${cases.length - failed}/${cases.length} passed`);
process.exit(failed ? 1 : 0);
