#!/usr/bin/env node

/**
 * Live probe of the public PoE 1 trade API.
 *
 * Not part of the app — a development tool to check reachability, response
 * shapes and rate-limit headers before wiring anything into the UI.
 *
 * Usage: node scripts/probe-api.mjs
 */

const UA = 'Sarn/0.1.0 (PoE1 trade overlay; contact: local)';
const HEADERS = { 'User-Agent': UA, Accept: 'application/json' };
const BASE = 'https://www.pathofexile.com';

function rateHeaders(response) {
  const out = {};
  for (const [key, value] of response.headers.entries()) {
    if (/^x-rate-limit|^retry-after/i.test(key)) out[key] = value;
  }
  return out;
}

async function get(path) {
  const started = Date.now();
  const response = await fetch(BASE + path, { headers: HEADERS });
  const text = await response.text();
  return { status: response.status, ms: Date.now() - started, headers: rateHeaders(response), text };
}

async function main() {
  console.log('--- stats ---');
  const stats = await get('/api/trade/data/stats');
  const parsed = JSON.parse(stats.text);
  const groups = parsed.result || [];
  const total = groups.reduce((sum, group) => sum + (group.entries?.length || 0), 0);
  console.log(JSON.stringify({
    status: stats.status,
    ms: stats.ms,
    bytes: stats.text.length,
    groups: groups.map((g) => `${g.id}:${g.entries.length}`),
    totalEntries: total,
    sample: groups.find((g) => g.id === 'explicit')?.entries.slice(0, 3)
  }, null, 2));

  console.log('--- search: Tabula Rasa ---');
  const query = {
    query: { status: { option: 'online' }, name: 'Tabula Rasa', stats: [{ type: 'and', filters: [] }] },
    sort: { price: 'asc' }
  };
  const started = Date.now();
  const response = await fetch(`${BASE}/api/trade/search/Covens`, {
    method: 'POST',
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(query)
  });
  const body = await response.json();
  console.log(JSON.stringify({
    status: response.status,
    ms: Date.now() - started,
    rate: rateHeaders(response),
    id: body.id,
    total: body.total,
    resultCount: body.result?.length,
    firstIds: body.result?.slice(0, 3)
  }, null, 2));

  if (!body.id || !body.result?.length) return;

  console.log('--- fetch 3 ---');
  const ids = body.result.slice(0, 3).join(',');
  const fetched = await get(`/api/trade/fetch/${ids}?query=${body.id}`);
  const items = JSON.parse(fetched.text).result || [];
  console.log(JSON.stringify({
    status: fetched.status,
    rate: fetched.headers,
    count: items.length,
    samples: items.map((entry) => ({
      name: entry.item?.name,
      typeLine: entry.item?.typeLine,
      price: entry.listing?.price,
      mods: entry.item?.explicitMods,
      ilvl: entry.item?.ilvl,
      corrupted: entry.item?.corrupted
    }))
  }, null, 2));
}

main().catch((error) => {
  console.error('probe failed:', error.message);
  process.exit(1);
});
