#!/usr/bin/env node

/**
 * Rate limiter tests — pure logic, simulated clock, no network.
 *
 *   node scripts/rate-limit-test.mjs
 *
 * Exit code 1 on any failed expectation.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { RateLimiter, parseLimit, parseState } = require('../src/main/trade/limiter');

let now = 1_000_000;
const clock = () => now;

function make(rules = {}) {
  const limiter = new RateLimiter({ clock, floorMs: 0, safetyMs: 0 });
  for (const [policy, value] of Object.entries(rules)) {
    limiter.adopt(policy, { rules: ['Ip'], limits: { Ip: value }, states: {} });
  }
  return limiter;
}

const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

/* ---------- header parsing ---------- */

test('parses a limit header', () => {
  assert.deepEqual(parseLimit('5:10:60,15:60:300,30:300:1800'), [
    { hits: 5, period: 10, penalty: 60 },
    { hits: 15, period: 60, penalty: 300 },
    { hits: 30, period: 300, penalty: 1800 }
  ]);
});

test('parses a state header', () => {
  assert.deepEqual(parseState('1:10:0,3:60:0'), [
    { hits: 1, period: 10, restricted: 0 },
    { hits: 3, period: 60, restricted: 0 }
  ]);
});

test('ignores malformed headers', () => {
  assert.deepEqual(parseLimit('nonsense'), []);
  assert.deepEqual(parseState(''), []);
});

/* ---------- short window ---------- */

test('allows exactly the published hits, then waits a full window', () => {
  const limiter = make({ search: '5:10:60' });

  for (let index = 0; index < 5; index += 1) {
    assert.equal(limiter.waitFor('search'), 0, `request ${index + 1} should be free`);
    limiter.record('search');
  }

  assert.equal(limiter.waitFor('search'), 10_000, 'sixth request waits one 10s window');

  now += 10_000;
  assert.equal(limiter.waitFor('search'), 0, 'slot reopens after the window');
});

/* ---------- the bucket that actually bites ---------- */

test('15 per 60s is enforced even when the 10s window has room', () => {
  const limiter = make({ search: '5:10:60,15:60:300' });

  // Three bursts of five, each burst followed by enough idle time that the 10s
  // bucket is empty again. After 15 requests the minute bucket is full while the
  // short bucket has room — that is the case the limiter has to catch.
  for (let round = 0; round < 3; round += 1) {
    for (let index = 0; index < 5; index += 1) {
      assert.equal(limiter.waitFor('search'), 0, `round ${round + 1} request ${index + 1} should be free`);
      limiter.record('search');
      now += 500;
    }
    if (round < 2) now += 10_000;
  }

  const wait = limiter.waitFor('search');
  assert.ok(wait > 0, 'sixteenth request inside the minute must wait');
  assert.ok(wait <= 60_000, `wait ${wait} should be within a minute`);

  now += wait;
  assert.equal(limiter.waitFor('search'), 0);
});

/* ---------- floor ---------- */

test('a politeness floor spaces rapid identical calls', () => {
  const limiter = new RateLimiter({ clock, floorMs: 500, safetyMs: 0 });
  limiter.record('fetch');
  assert.equal(limiter.waitFor('fetch'), 500);
  now += 500;
  assert.equal(limiter.waitFor('fetch'), 0);
});

/* ---------- server-reported block ---------- */

test('429 blocks the policy for Retry-After', () => {
  const limiter = make({ search: '5:10:60' });
  limiter.block('search', 1_800_000);
  assert.equal(limiter.waitFor('search'), 1_800_000);

  now += 1_800_000;
  assert.equal(limiter.waitFor('search'), 0);
});

test('a restricted state header becomes a block', () => {
  const limiter = make({ search: '5:10:60' });
  limiter.adopt('search', { rules: ['Ip'], limits: { Ip: '5:10:60' }, states: { Ip: '6:10:1800' } });
  const blocked = limiter.remaining('search');
  assert.equal(blocked, 1_800_000);
  assert.equal(limiter.waitFor('search'), 1_800_000);
});

test('blocks survive a restart through snapshot/restore', () => {
  const limiter = make({ search: '5:10:60' });
  limiter.block('search', 600_000);
  const snapshot = limiter.snapshotBlocks();
  assert.ok(snapshot.search > now);

  const revived = make({ search: '5:10:60' });
  revived.restore(snapshot);
  assert.equal(revived.waitFor('search'), 600_000);

  now += 600_000;
  assert.deepEqual(revived.snapshotBlocks(), {}, 'expired blocks are not persisted');
});

test('restore ignores expired blocks', () => {
  const revived = make({ search: '5:10:60' });
  revived.restore({ search: now - 5_000 });
  assert.equal(revived.remaining('search'), 0);
});

/* ---------- independent policies ---------- */

test('search and fetch limits do not interfere', () => {
  const limiter = make({ search: '5:10:60', fetch: '12:4:10' });

  for (let index = 0; index < 12; index += 1) limiter.record('fetch');
  assert.equal(limiter.waitFor('search'), 0, 'search is untouched by fetch traffic');
  assert.ok(limiter.waitFor('fetch') > 0);
});

/* ---------- scopes: ip vs account ---------- */

test('adopts the account scope beside ip and waits on the stricter one', () => {
  const limiter = make({});
  limiter.adopt('search', {
    rules: ['Ip', 'Account'],
    limits: { Ip: '5:10:60', Account: '15:10:60' },
    states: {}
  });

  for (let index = 0; index < 5; index += 1) limiter.record('search');
  assert.ok(limiter.waitFor('search') > 0, 'the ip bucket binds first');

  now += 10_000;
  assert.equal(limiter.waitFor('search'), 0, 'both windows drain');
});

test('an account bucket can be the stricter one', () => {
  const limiter = make({});
  limiter.adopt('search', {
    rules: ['Ip', 'Account'],
    limits: { Ip: '100:10:60', Account: '2:10:60' },
    states: {}
  });

  limiter.record('search');
  limiter.record('search');
  assert.ok(limiter.waitFor('search') > 0, 'account limit is enforced even when ip has room');
});

test('a restricted account state blocks the policy', () => {
  const limiter = make({});
  limiter.adopt('search', {
    rules: ['Ip', 'Account'],
    limits: { Ip: '5:10:60', Account: '15:10:60' },
    states: { Ip: '0:10:0', Account: '15:10:600' }
  });
  assert.equal(limiter.remaining('search'), 600_000);
});

test('restored request history keeps the window warm across restarts', () => {
  const limiter = make({ search: '5:10:60' });
  for (let index = 0; index < 5; index += 1) limiter.record('search');

  const state = limiter.snapshotState();
  const revived = make({ search: '5:10:60' });
  revived.restore(state);

  assert.ok(revived.waitFor('search') > 0, 'a restart must not forget the last five requests');
});

/* ---------- run ---------- */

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
