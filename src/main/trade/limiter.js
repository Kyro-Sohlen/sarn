'use strict';

/**
 * Sliding-window rate limiter for the trade API.
 *
 * GGG publishes its rules in response headers and they differ by scope:
 *
 *   x-rate-limit-rules: Ip,Account
 *   x-rate-limit-ip: 5:10:60,15:60:300,30:300:1800
 *   x-rate-limit-account: 15:10:60,...
 *
 * A request counts against every scope at once, so the limiter keeps one bucket per
 * (policy, rule) and waits for the strictest one. With a POESESSID the account
 * bucket is the user's own; without it only the IP bucket exists.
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
  exchange: [
    { hits: 5, period: 15, penalty: 60 },
    { hits: 10, period: 90, penalty: 300 },
    { hits: 30, period: 300, penalty: 1800 }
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
  constructor({ floorMs = 400, safetyMs = 300, clock = () => Date.now() } = {}) {
    this.clock = clock;
    this.floorMs = floorMs;
    this.safetyMs = safetyMs;
    this.buckets = new Map(); // policy -> Map(rule -> bucket)
    this.seedDefaults();
  }

  seedDefaults() {
    for (const [policy, rules] of Object.entries(DEFAULT_RULES)) {
      if (!rules.length) continue;
      this.bucket(policy, 'Ip').rules = rules.map((rule) => ({ ...rule }));
    }
  }

  bucket(policy, rule) {
    if (!this.buckets.has(policy)) this.buckets.set(policy, new Map());
    const byRule = this.buckets.get(policy);
    if (!byRule.has(rule)) {
      byRule.set(rule, { rules: [], times: [], blockedUntil: 0, lastAt: 0 });
    }
    return byRule.get(rule);
  }

  bucketsFor(policy) {
    const byRule = this.buckets.get(policy);
    return byRule ? [...byRule.values()] : [];
  }

  rulesFor(policy) {
    return this.bucketsFor(policy)[0]?.rules || [];
  }

  /**
   * Adopt the server's declared scopes and limits.
   * @param {string} policy
   * @param {{rules?: string[], limits?: Record<string,string>, states?: Record<string,string>}} rate
   */
  adopt(policy, rate = {}) {
    const scopes = rate.rules && rate.rules.length ? rate.rules : ['Ip'];

    for (const scope of scopes) {
      const bucket = this.bucket(policy, scope);
      const limits = parseLimit((rate.limits || {})[scope]);
      if (limits.length) bucket.rules = limits.map(({ hits, period }) => ({ hits, period }));

      const restricted = parseState((rate.states || {})[scope]).reduce(
        (max, state) => Math.max(max, state.restricted),
        0
      );
      if (restricted > 0) this.block(policy, restricted * 1000);
    }
  }

  bucketWait(bucket, now) {
    let wait = Math.max(0, bucket.blockedUntil - now);

    const sinceLast = now - bucket.lastAt;
    if (sinceLast < this.floorMs) wait = Math.max(wait, this.floorMs - sinceLast);

    for (const rule of bucket.rules) {
      const windowMs = rule.period * 1000;
      const recent = [];
      for (const timestamp of bucket.times) {
        if (now - timestamp < windowMs) recent.push(timestamp);
      }
      if (recent.length >= rule.hits) {
        // The (length - hits + 1)-th oldest must age out for a slot to open.
        const stamp = recent[recent.length - rule.hits];
        if (stamp !== undefined) wait = Math.max(wait, stamp + windowMs - now + this.safetyMs);
      }
    }

    return wait;
  }

  /** Milliseconds to wait before the next request on this policy is legal. */
  waitFor(policy) {
    const now = this.clock();
    let wait = 0;
    for (const bucket of this.bucketsFor(policy)) {
      wait = Math.max(wait, this.bucketWait(bucket, now));
    }
    return Math.max(0, Math.ceil(wait));
  }

  /** Record a request attempt against every scope for this policy. */
  record(policy) {
    const now = this.clock();
    for (const bucket of this.bucketsFor(policy)) {
      bucket.times.push(now);
      const longest = bucket.rules.reduce((max, rule) => Math.max(max, rule.period), 0) || 60;
      const cutoff = now - longest * 1000 - 1000;
      bucket.times = bucket.times.filter((timestamp) => timestamp >= cutoff);
      bucket.lastAt = now;
    }
  }

  /** Hard block, e.g. after a 429 with Retry-After. Applies to every scope. */
  block(policy, ms) {
    const until = this.clock() + Math.max(0, ms);
    for (const bucket of this.bucketsFor(policy)) {
      bucket.blockedUntil = Math.max(bucket.blockedUntil, until);
    }
    // A policy with no bucket yet still needs the block remembered.
    if (!this.bucketsFor(policy).length) this.bucket(policy, 'Ip').blockedUntil = until;
    return until;
  }

  /** Remaining block in ms. */
  remaining(policy) {
    const now = this.clock();
    return Math.max(0, ...this.bucketsFor(policy).map((bucket) => bucket.blockedUntil - now), 0);
  }

  /** Restore blocks and request history persisted from a previous run. */
  restore(state) {
    if (!state || typeof state !== 'object') return;
    const now = this.clock();

    // Backwards compatible: a bare { policy: until } map is treated as blocks.
    const blocks = state.blocks && typeof state.blocks === 'object' ? state.blocks : state;
    for (const [policy, until] of Object.entries(blocks)) {
      if (Number.isFinite(until) && until > now) this.block(policy, until - now);
    }

    if (state.history && typeof state.history === 'object') {
      for (const [policy, times] of Object.entries(state.history)) {
        if (!Array.isArray(times)) continue;
        const recent = times.filter((timestamp) => Number.isFinite(timestamp) && timestamp <= now);
        for (const bucket of this.bucketsFor(policy)) bucket.times = [...recent];
      }
    }
  }

  /** Blocks worth persisting (only ones still in the future). */
  snapshotBlocks() {
    const now = this.clock();
    const out = {};
    for (const [policy, byRule] of this.buckets) {
      let latest = 0;
      for (const bucket of byRule.values()) latest = Math.max(latest, bucket.blockedUntil);
      if (latest > now) out[policy] = latest;
    }
    return out;
  }

  /** Recent request timestamps, so a restart does not forget the open windows. */
  snapshotHistory(limit = 400) {
    const out = {};
    for (const [policy, byRule] of this.buckets) {
      const first = byRule.values().next().value;
      if (first && first.times.length) out[policy] = first.times.slice(-limit);
    }
    return out;
  }

  snapshotState() {
    return { blocks: this.snapshotBlocks(), history: this.snapshotHistory() };
  }
}

module.exports = { RateLimiter, parseLimit, parseState, DEFAULT_RULES };
