/**
 * Verifies unique handling against the live trade API.
 * Run after the rate-limit window has cleared: node scripts/verify-uniques.mjs
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { priceCheck } = require('../src/main/trade/client');

const fixtures = [
  ['The Three Dragons', 'three-dragons.txt'],
  ["Foulborn Great Old One's Ward", 'foulborn-ward.txt'],
  ['The Unblinking Eye', 'unblinking-eye.txt'],
  ['Onslaught Brand (rare)', 'quiver-real.txt']
];

const cacheDir = `${process.env.APPDATA}\\Sarn\\cache`;
const league = process.argv[2] || 'Covens';

for (const [label, file] of fixtures) {
  const itemText = readFileSync(new URL(`../test/fixtures/${file}`, import.meta.url), 'utf8');
  try {
    const result = await priceCheck({ itemText, league, cacheDir });
    const first = result.listings && result.listings[0];
    console.log(
      `${label.padEnd(32)} total ${String(result.total).padStart(6)}` +
        ` | offline ${result.offlineFallback ? 'yes' : 'no '}` +
        ` | listings ${String((result.listings || []).length).padStart(2)}` +
        (first ? ` | first ${first.price.amount} ${first.price.currency}` : ''),
      result.ok ? '' : `| ${result.reason}`
    );
  } catch (error) {
    console.log(`${label.padEnd(32)} FAILED: ${error.message}`);
  }
}
