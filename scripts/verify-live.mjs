/**
 * Paced live verification: 6 items, sequential, with cooldowns between checks.
 * Designed to stay well inside GGG's sustained search budget (30 / 300 s).
 *
 * Usage: node scripts/verify-live.mjs
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { priceCheck } = require('../src/main/trade/client');
const { cooldownFor } = require('../src/main/trade/http');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cacheDir = `${process.env.APPDATA}\\Sarn\\cache`;
const league = process.argv[2] || 'Covens';

const cases = [
  ['Storm Prison (twice corrupted)', 'storm-prison.txt'],
  ['The Three Dragons', 'three-dragons.txt'],
  ["Foulborn Great Old One's Ward", 'foulborn-ward.txt'],
  ['The Unblinking Eye', 'unblinking-eye.txt'],
  ['Flaring Ezomyte Dagger (magic, fractured)', 'magic-fractured-dagger.txt'],
  ['Onslaught Brand (rare quiver)', 'quiver-real.txt']
];

for (const [label, file] of cases) {
  const itemText = readFileSync(new URL(`../test/fixtures/${file}`, import.meta.url), 'utf8');

  // Respect the limiter before spending a request.
  const wait = cooldownFor('search');
  if (wait > 0) {
    console.log(`… waiting ${Math.ceil(wait / 1000)}s for the search budget`);
    await sleep(wait + 500);
  }

  try {
    const result = await priceCheck({ itemText, league, cacheDir });
    if (!result.ok) {
      console.log(`${label.padEnd(40)} ${result.reason} ${result.message || ''}`);
      if (result.reason === 'rate-limited') break;
      continue;
    }
    const first = result.listings && result.listings[0];
    console.log(
      `${label.padEnd(40)} total ${String(result.total).padStart(6)}` +
        ` | fract ${result.fractured ? 'y' : 'n'}` +
        ` | offline ${result.offlineFallback ? 'y' : 'n'}` +
        ` | listings ${String((result.listings || []).length).padStart(2)}` +
        (first ? ` | first ${first.price.amount} ${first.price.currency}` : '')
    );
  } catch (error) {
    console.log(`${label.padEnd(40)} ERROR ${error.message}`);
    if (/rate limited/i.test(error.message)) break;
  }

  await sleep(2500);
}

console.log('done');
