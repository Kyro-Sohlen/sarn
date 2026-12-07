'use strict';

/**
 * Sliding-window rate limiter for the trade API.
 *
 * GGG publishes its rules in response headers (e.g. "5:10:60,15:60:300" = 5 hits
 * per 10s, 15 per 60s, 30 per 300s). Those rules are the contract, so the limiter
 * tracks its own request history per policy against them and computes the exact
 * wait before the next call would be legal.
 *
 * Pure logic, injectable clock — no I/O, no Electron. Tested by
 * scripts/rate-limit-test.mjs.
 */

/** Conservative seeds for the first request, before headers have been seen. */
const DEFAULT_RULES = {
  search: [
    { hits: 5, period: 10 },
    { hits: 15, period: 60 },
    { hits: 30, period: 300 }
  ],
  fetch: [
    { hits: 12, period: 4 },
    { hits: 16, period: 12 }
  ],
  data: [],
  leagues: []
};

/** "5:10:60,15:60:300" → [{ hits: 5, period: 10, penalty: 60 }, …] */
function parseLimit(value) {
  return String(value || '')
    .split(',')
    .map((part) => part.split(':').map(Number))
    .filter((parts) => parts.length >= 3 && parts.every((n) => Number.isFinite(n)))
    .map(([hits, period, penalty]) => ({ hits, period, penalty }));
}

/** "1:10:0,1:60:0" → [{ hits:1, period:10, restricted:0 }, …] */
function parseState(value) {
  return String(value || '')
    .split(',')
    .map((part) => part.split(':').map(Number))
    .filter((parts) => parts.length >= 3 && parts.every((n) => Number.isFinite(n)))
    .map(([hits, period, restricted]) => ({ hits, period, restricted }));
}

class RateLimiter {
  /**
   * @param {{floorMs?: number, safetyMs?: number, clock?: () => number}} options
   */
  constructor({ floorMs = 400, safetyMs = 250, clock = () => Date.now() } = {}) {
    this.clock = clock;
    this.floorMs = floorMs;
    this.safetyMs = safetyMs;
    this.history = new Map(); // policy -> ascending timestamps
    this.blockedUntil = new Map(); // policy -> timestamp
    this.rules = new Map(Object.entries(DEFAULT_RULES).map(([key, value]) => [key, [...value]]));
    this.lastAt = new Map();
  }

  rulesFor(policy) {
    return this.rules.get(policy) || [];
  }

  /** Adopt the server's declared limits for a policy. */
  adoptRules(policy, rate) {
    const parsed = parseLimit(rate && rate.limits);
    if (!parsed.length) return;
    this.rules.set(
      policy,
      parsed.map(({ hits, period }) => ({ hits, period }))
    );
  }

  /**
   * Honour a "restricted" state the server reports, and set a hard block if it
   * says this IP is already limited.
   */
  adoptState(policy, rate) {
    const states = parseState(rate && rate.state);
    if (!states.length) return 0;

    let blockFor = 0;
    for (const state of states) {
      if (state.restricted > 0) blockFor = Math.max(blockFor, state.restricted * 1000);
    }
    if (blockFor > 0) this.block(policy, blockFor);
    return blockFor;
  }

  /** Milliseconds to wait before the next request on this policy is legal. */
  waitFor(policy) {
    const now = this.clock();
    let wait = Math.max(0, (this.blockedUntil.get(policy) || 0) - now);

    const sinceLast = now - (this.lastAt.get(policy) || 0);
    if (sinceLast < this.floorMs) wait = Math.max(wait, this.floorMs - sinceLast);

    const times = this.history.get(policy) || [];
    for (const rule of this.rulesFor(policy)) {
      const windowMs = rule.period * 1000;
      let inWindow = 0;
      const recent = [];
      for (const timestamp of times) {
        if (now - timestamp < windowMs) {
          inWindow += 1;
          recent.push(timestamp);
        }
      }
      if (inWindow >= rule.hits) {
        // The (inWindow - hits + 1)-th oldest must age out for a slot to open.
        const overflow = inWindow - rule.hits;
        const stamp = recent[overflow];
        if (stamp !== undefined) {
          wait = Math.max(wait, stamp + windowMs - now + this.safetyMs);
        }
      }
    }

    return Math.max(0, Math.ceil(wait));
  }

  /** Record a completed request attempt (sent or rejected by the network). */
  record(policy) {
    const now = this.clock();
    const times = this.history.get(policy) || [];
    times.push(now);

    const longest = this.rulesFor(policy).reduce((max, rule) => Math.max(max, rule.period), 0) || 60;
    const cutoff = now - longest * 1000 - 1000;
    this.history.set(
      policy,
      times.filter((timestamp) => timestamp >= cutoff)
    );
    this.lastAt.set(policy, now);
  }

  /** Hard block, e.g. after a 429 with Retry-After. */
  block(policy, ms) {
    const until = this.clock() + Math.max(0, ms);
    this.blockedUntil.set(policy, Math.max(this.blockedUntil.get(policy) || 0, until));
    return until;
  }

  /** Remaining block in ms. */
  remaining(policy) {
    return Math.max(0, (this.blockedUntil.get(policy) || 0) - this.clock());
  }

  /** Restore blocks persisted from a previous run. */
  restore(blocks) {
    if (!blocks || typeof blocks !== 'object') return;
    const now = this.clock();
    for (const [policy, until] of Object.entries(blocks)) {
      if (Number.isFinite(until) && until > now) this.blockedUntil.set(policy, until);
    }
  }

  /** Blocks worth persisting (only ones still in the future). */
  snapshotBlocks() {
    const now = this.clock();
    const out = {};
    for (const [policy, until] of this.blockedUntil) {
      if (until > now) out[policy] = until;
    }
    return out;
  }
}

module.exports = { RateLimiter, parseLimit, parseState, DEFAULT_RULES };
