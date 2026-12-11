'use strict';

/**
 * HTTP client for the public Path of Exile trade API.
 *
 * Uses Node's https module rather than fetch on purpose: inside Electron the
 * global fetch runs on Chromium's network stack, where a cross-origin JSON POST
 * went unanswered indefinitely (GETs were fine). Node's stack has no CORS or
 * preflight semantics, so the same code path works in the app and in scripts.
 *
 * Every request goes through the sliding-window limiter (see limiter.js). If the
 * next legal slot is too far away the call fails fast with `rate-limited`
 * instead of parking a promise for minutes.
 */

const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const { URL } = require('node:url');
const { RateLimiter } = require('./limiter');

/**
 * Inside Electron, use net.request: it runs on Chromium's network service, which
 * has its own threads and proxy/cert handling. Node's https in the Electron main
 * process stalled indefinitely on requests that a plain Node process completed in
 * 200 ms, which is exactly the kind of environment-specific failure this switch
 * exists to avoid.
 */
function electronNet() {
  try {
    const electron = require('electron');
    return electron.net && typeof electron.net.request === 'function' ? electron.net : null;
  } catch {
    return null;
  }
}

const USER_AGENT = 'Sarn/0.3.0 (PoE1 trade overlay; contact: local)';
const TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 3;

/** Beyond this, do not hold the request open — tell the user how long it is. */
const MAX_SLEEP_MS = 90_000;

const limiter = new RateLimiter({ floorMs: 400, safetyMs: 300 });

let statePath = process.env.APPDATA
  ? path.join(process.env.APPDATA, 'Sarn', 'rate-limit.json')
  : null;
let chain = Promise.resolve();
const lastRates = new Map();

/** The most recent rate-limit description a policy returned, for diagnostics. */
function lastRateFor(policy) {
  return lastRates.get(policy) || null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class HttpError extends Error {
  constructor(message, { status = 0, code = 'http', retryAfter = 0 } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

/**
 * Optional persistence: a 30-minute block survived a restart is still true.
 * @param {{stateFile?: string}} options
 */
function configure({ stateFile } = {}) {
  // Scripts and the app must share one limiter history, or a probe run starts with
  // a clean slate and bursts straight into GGG's long bans.
  statePath =
    stateFile ||
    (process.env.APPDATA ? path.join(process.env.APPDATA, 'Sarn', 'rate-limit.json') : null);
  if (!statePath) return;
  try {
    const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    limiter.restore(saved);
  } catch {
    /* no saved state yet */
  }
}

function persist() {
  if (!statePath) return;
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(
      statePath,
      JSON.stringify({ ...limiter.snapshotState(), savedAt: Date.now() }, null, 2),
      'utf8'
    );
  } catch {
    /* persistence is best effort */
  }
}

/** Milliseconds until the next request on this policy would be legal. */
function cooldownFor(policy) {
  return limiter.waitFor(policy);
}

function serialize(task) {
  const run = chain.then(task, task);
  chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * GGG reports the applicable scopes in x-rate-limit-rules (e.g. "Ip,Account")
 * with one header pair per scope.
 */
function readRateHeaders(headers) {
  const ruleHeader = headers['x-rate-limit-rules'] || '';
  const rules = ruleHeader
    .split(',')
    .map((rule) => rule.trim())
    .filter(Boolean);

  const limits = {};
  const states = {};
  for (const rule of rules) {
    const key = rule.toLowerCase();
    limits[rule] = headers[`x-rate-limit-${key}`] || '';
    states[rule] = headers[`x-rate-limit-${key}-state`] || '';
  }

  return { rules, limits, states };
}

/** One HTTPS round trip. Resolves with status, headers and decoded text. */
function send(url, { method, headers, body }) {
  const net = electronNet();
  return net ? netSend(net, url, { method, headers, body }) : nodeSend(url, { method, headers, body });
}

function netSend(net, url, { method, headers, body }) {
  return new Promise((resolve, reject) => {
    const request = net.request({ method, url, redirect: 'follow' });
    for (const [name, value] of Object.entries(headers)) {
      try {
        request.setHeader(name, value);
      } catch {
        /* restricted header in Chromium's stack; leave it out */
      }
    }

    const timer = setTimeout(() => {
      request.abort();
      reject(new HttpError('The trade API did not answer in time.', { code: 'network' }));
    }, TIMEOUT_MS);

    request.on('response', (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        clearTimeout(timer);
        resolve({
          status: response.statusCode,
          headers: response.headers,
          text: Buffer.concat(chunks).toString('utf8')
        });
      });
      response.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });

    request.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });

    if (body) request.write(body);
    request.end();
  });
}

function nodeSend(url, { method, headers, body, redirects = 0 }) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const request = https.request(
      {
        method,
        hostname: target.hostname,
        path: `${target.pathname}${target.search}`,
        port: target.port || 443,
        headers: {
          ...headers,
          ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {})
        }
      },
      (response) => {
        const status = response.statusCode || 0;
        const location = response.headers.location;

        if (status >= 300 && status < 400 && location && redirects < MAX_REDIRECTS) {
          response.resume();
          const next = new URL(location, url).toString();
          nodeSend(next, { method, headers, body, redirects: redirects + 1 }).then(resolve, reject);
          return;
        }

        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          resolve({
            status,
            headers: response.headers,
            text: Buffer.concat(chunks).toString('utf8')
          });
        });
        response.on('error', reject);
      }
    );

    request.setTimeout(TIMEOUT_MS, () => {
      request.destroy(new HttpError('The trade API did not answer in time.', { code: 'network' }));
    });
    request.on('error', reject);
    if (body) request.write(body);
    request.end();
  });
}

/**
 * @param {string} url
 * @param {{method?: string, body?: object, policy?: 'search'|'fetch'|'data'|'leagues'}} options
 */
function requestOnce(url, { method = 'GET', body = null, policy = 'data' } = {}) {
  return serialize(async () => {
    const wait = cooldownFor(policy);
    if (wait > MAX_SLEEP_MS) {
      const seconds = Math.ceil(wait / 1000);
      throw new HttpError(`Rate limited by GGG — ${seconds}s to go.`, {
        code: 'rate-limited',
        retryAfter: seconds
      });
    }
    if (wait > 0) await sleep(wait);

    const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
    const payload = body ? JSON.stringify(body) : null;
    if (payload) headers['Content-Type'] = 'application/json';

    limiter.record(policy);

    let response;
    try {
      response = await send(url, { method, headers, body: payload });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError('Could not reach pathofexile.com.', { code: 'network' });
    }

    const rate = readRateHeaders(response.headers);
    lastRates.set(policy, rate);
    limiter.adopt(policy, rate);

    if (response.status === 429) {
      const retryAfter = Number(response.headers['retry-after']) || 10;
      limiter.block(policy, retryAfter * 1000);
      persist();
      throw new HttpError(`Rate limited by GGG — try again in ${retryAfter}s.`, {
        status: 429,
        code: 'rate-limited',
        retryAfter
      });
    }

    persist();

    if (response.status < 200 || response.status >= 300) {
      let detail = '';
      try {
        const parsed = JSON.parse(response.text);
        detail = parsed?.error?.message || '';
      } catch {
        /* not JSON */
      }
      throw new HttpError(detail || `Trade API returned ${response.status}.`, {
        status: response.status,
        code: 'http'
      });
    }

    let json = {};
    if (response.text) {
      try {
        json = JSON.parse(response.text);
      } catch {
        throw new HttpError('Trade API returned a response that is not JSON.', { code: 'parse' });
      }
    }
    return { json, rate };
  });
}

/**
 * A 502/503 during a GGG deployment is worth one quiet retry. The request body
 * is replayed unchanged; the limiter still records both attempts.
 */
function request(url, options = {}) {
  return (async () => {
    try {
      return await requestOnce(url, options);
    } catch (error) {
      if (![502, 503, 504].includes(error.status)) throw error;
      await sleep(1200);
      try {
        return await requestOnce(url, options);
      } catch (retryError) {
        if (retryError.status === 502) {
          retryError.message = 'Path of Exile trade is restarting (502). Try again shortly.';
        }
        throw retryError;
      }
    }
  })();
}

// Restore the persisted limiter history at load time. Scripts and the app then
// share the same budget instead of each starting clean and bursting.
if (statePath) {
  try {
    limiter.restore(JSON.parse(fs.readFileSync(statePath, 'utf8')));
  } catch {
    /* no history yet */
  }
}

module.exports = {
  request,
  configure,
  cooldownFor,
  lastRateFor,
  HttpError,
  USER_AGENT,
  MAX_SLEEP_MS
};
