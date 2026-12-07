'use strict';

/**
 * Small TTL cache for trade responses.
 *
 * Awakened PoE Trade caches search and fetch results for 300 seconds, which is why
 * re-checking the same item costs nothing. Same idea here: identical query bodies
 * and identical fetch id-sets are served from memory until they expire, and a
 * cache hit never touches the rate limiter.
 */

class TtlCache {
  constructor({ ttlMs = 300_000, max = 200, clock = () => Date.now() } = {}) {
    this.ttlMs = ttlMs;
    this.max = max;
    this.clock = clock;
    this.entries = new Map(); // key -> { value, expiresAt }
  }

  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.clock()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key, value, ttlMs = this.ttlMs) {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.clock() + ttlMs });

    // Map preserves insertion order; drop the oldest entries over the cap.
    while (this.entries.size > this.max) {
      const oldest = this.entries.keys().next().value;
      this.entries.delete(oldest);
    }
    return value;
  }

  clear() {
    this.entries.clear();
  }

  get size() {
    return this.entries.size;
  }

  static key(...parts) {
    return JSON.stringify(parts);
  }
}

module.exports = { TtlCache };
