#!/usr/bin/env node

/**
 * Why did a search return nothing? Runs the same query with progressively more
 * filters and prints the total for each step.
 *
 *   node scripts/probe-query.mjs
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const { request } = require('../src/main/trade/http');
const { loadStats, resolveMod } = require('../src/main/trade/stats');

const LEAGUE = 'Covens';
const BASE_TYPE = 'Two-Toned Boots';
const LIFE = 'explicit.stat_3299347043';

async function search(label, query) {
  const { json } = await request(`https://www.pathofexile.com/api/trade/search/${LEAGUE}`, {
    method: 'POST',
    body: { query, sort: { price: 'asc' } },
    policy: 'search'
  });
  console.log(`${String(json.total ?? '?').padStart(8)}  ${label}${json.error ? '  ERROR ' + json.error.message : ''}`);
  return json;
}

async function main() {
  await search('type only', { status: { option: 'online' }, type: BASE_TYPE });
  await search('type + rarity', {
    status: { option: 'online' },
    type: BASE_TYPE,
    filters: { type_filters: { filters: { rarity: { option: 'rare' } } } }
  });
  await search('type + rarity + life 84', {
    status: { option: 'online' },
    type: BASE_TYPE,
    stats: [{ type: 'and', filters: [{ id: LIFE, value: { min: 84 } }] }],
    filters: { type_filters: { filters: { rarity: { option: 'rare' } } } }
  });
  await search('type + rarity + corrupted', {
    status: { option: 'online' },
    type: BASE_TYPE,
    filters: {
      type_filters: { filters: { rarity: { option: 'rare' } } },
      misc_filters: { filters: { corrupted: { option: 'true' } } }
    }
  });
  await search('corrupted as bool true', {
    status: { option: 'online' },
    type: BASE_TYPE,
    filters: { misc_filters: { filters: { corrupted: { option: true } } } }
  });
  await search('6 stat filters, no corrupted, no rarity', {
    status: { option: 'online' },
    type: BASE_TYPE,
    stats: [{
      type: 'and',
      filters: [
        { id: 'implicit.stat_2915988346', value: { min: 9 } },
        { id: 'explicit.stat_3372524247', value: { min: 37 } },
        { id: 'explicit.stat_4220027924', value: { min: 34 } },
        { id: 'explicit.stat_3299347043', value: { min: 84 } },
        { id: 'explicit.stat_2250533757', value: { min: 27 } },
        { id: 'explicit.stat_2923486259', value: { min: 13 } }
      ]
    }]
  });
  await search('6 stats with no implicit', {
    status: { option: 'online' },
    type: BASE_TYPE,
    stats: [{
      type: 'and',
      filters: [
        { id: 'explicit.stat_3372524247', value: { min: 37 } },
        { id: 'explicit.stat_4220027924', value: { min: 34 } },
        { id: 'explicit.stat_3299347043', value: { min: 84 } },
        { id: 'explicit.stat_2250533757', value: { min: 27 } },
        { id: 'explicit.stat_2923486259', value: { min: 13 } }
      ]
    }]
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
