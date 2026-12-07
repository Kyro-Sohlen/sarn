'use strict';

/**
 * Minimal HTTP client for the public Path of Exile trade API.
 *
 * Three jobs: identify ourselves, never hammer, and turn failures into messages
 * a player can act on. Requests are serialised and spaced out client-side, on
 * top of whatever the server reports.
 */

const USER_AGENT = 'Sarn/0.1.0 (PoE1 trade overlay; contact: local)';
const TIMEOUT_MS = 20_000;

/** Conservative client-side spacing, in ms, per policy. */
const MIN_GAP = { search: 2500, fetch: 1000, data: 250, leagues: 250 };

class HttpError extends Error {
  constructor(message, { status = 0, code = 'http', retryAfter = 0 } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const lastAt = new Map();
const blockedUntil = new Map();
let chain = Promise.resolve();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function serialize(task) {
  const run = chain.then(task, task);
  chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function readRateHeaders(headers) {
  return {
    policy: headers.get('x-rate-limit-policy') || '',
    rules: headers.get('x-rate-limit-rules') || '',
    limits: headers.get('x-rate-limit-ip') || headers.get('x-rate-limit-client') || '',
    state: headers.get('x-rate-limit-ip-state') || headers.get('x-rate-limit-client-state') || ''
  };
}

/** "5:10:60,15:60:300" → [{ hits, period, penalty }] */
function parseLimit(value) {
  return String(value || '')
    .split(',')
    .map((part) => part.split(':').map(Number))
    .filter((parts) => parts.length >= 3 && parts.every((n) => Number.isFinite(n)))
    .map(([hits, period, penalty]) => ({ hits, period, penalty }));
}

function parseState(value) {
  return String(value || '')
    .split(',')
    .map((part) => part.split(':').map(Number))
    .filter((parts) => parts.length >= 3 && parts.every((n) => Number.isFinite(n)));
}

/**
 * How long until this IP's slowest bucket has room again. A little pessimistic:
 * if a bucket is at its limit, wait one full period.
 */
function cooldownFromHeaders(rate, now) {
  const limits = parseLimit(rate.limits);
  const states = parseState(rate.state);
  let wait = 0;

  limits.forEach((limit, index) => {
    const state = states[index];
    if (!state) return;
    const [hits] = state;
    if (hits >= limit.hits) wait = Math.max(wait, limit.period * 1000);
  });

  return Math.max(0, wait);
}

/**
 * @param {string} url
 * @param {{method?: string, body?: object, policy?: keyof MIN_GAP}} options
 */
function request(url, { method = 'GET', body = null, policy = 'data' } = {}) {
  return serialize(async () => {
    const gap = MIN_GAP[policy] ?? 250;
    const sinceLast = Date.now() - (lastAt.get(policy) || 0);
    const untilFree = (blockedUntil.get(policy) || 0) - Date.now();
    const wait = Math.max(0, gap - sinceLast, untilFree);
    if (wait > 0) await sleep(wait);

    const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';

    let response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch (error) {
      const message = error.name === 'TimeoutError' ? 'The trade API did not answer in time.' : 'Could not reach pathofexile.com.';
      throw new HttpError(message, { code: 'network' });
    }

    lastAt.set(policy, Date.now());

    const rate = readRateHeaders(response.headers);

    if (response.status === 429) {
      const retryAfter = Number(response.headers.get('retry-after')) || 10;
      throw new HttpError(`Rate limited by GGG — try again in ${retryAfter}s.`, {
        status: 429,
        code: 'rate-limited',
        retryAfter
      });
    }

    if (!response.ok) {
      let detail = '';
      try {
        const parsed = await response.json();
        detail = parsed?.error?.message || '';
      } catch {
        /* not JSON, ignore */
      }
      throw new HttpError(detail || `Trade API returned ${response.status}.`, {
        status: response.status,
        code: 'http'
      });
    }

    const text = await response.text();
    const json = text ? JSON.parse(text) : {};
    const cooldown = cooldownFromHeaders(rate, Date.now());
    // If GGG's own counters say this IP is at the wall, sit the next request out
    // instead of walking into a 429.
    if (cooldown > 0) blockedUntil.set(policy, Date.now() + cooldown);
    return { json, rate, cooldown };
  });
}

module.exports = { request, HttpError, USER_AGENT, MIN_GAP, parseLimit, parseState };
