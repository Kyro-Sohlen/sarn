#!/usr/bin/env node

/**
 * End-to-end price check from the command line, against the live trade API.
 *
 *   node scripts/price-test.mjs .smoke/fixtures/rare-boots.txt
 *
 * Prints the parsed item, every stat resolution with its confidence, the exact
 * query JSON that will be sent, and the resulting listings. This is how the
 * pipeline gets verified without clicking anything.
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const { parseItem } = require('../src/main/trade/item-parser');
const { loadStats, resolveMod, normalizeText } = require('../src/main/trade/stats');
const { buildQuery, tradeUrl } = require('../src/main/trade/query');
const { priceCheck, resolveLeague } = require('../src/main/trade/client');

const fixture = process.argv[2] || join(ROOT, '.smoke', 'fixtures', 'rare-boots.txt');
const cacheDir = join(ROOT, '.smoke', 'cache');

async function main() {
  const text = readFileSync(fixture, 'utf8');
  const parsed = parseItem(text);
  if (!parsed.ok) {
    console.error('parse failed:', parsed.reason);
    process.exit(1);
  }

  console.log('=== item ===');
  console.log(JSON.stringify({
    itemClass: parsed.item.itemClass,
    rarity: parsed.item.rarity,
    name: parsed.item.name,
    baseType: parsed.item.baseType,
    ilvl: parsed.item.itemLevel,
    corrupted: parsed.item.corrupted,
    mods: parsed.item.mods
  }, null, 2));

  const stats = await loadStats({ cacheDir });
  console.log(`\n=== stats ===\nentries=${stats.count} fromCache=${stats.fromCache}`);

  const resolutions = parsed.item.mods.map((mod) => {
    const stat = resolveMod(mod, stats.index, mod.type);
    return { mod, stat };
  });

  console.log('\n=== resolution ===');
  for (const { mod, stat } of resolutions) {
    console.log(
      `${stat ? stat.confidence.padEnd(6) : 'MISS  '} ${mod.type.padEnd(8)} "${mod.text}"` +
        (stat ? `  ->  ${stat.id}  "${stat.text}"` : '')
    );
  }

  const active = parsed.item.rarity === 'unique' ? [] : resolutions.filter((entry) => entry.stat);
  const body = buildQuery(parsed.item, active);
  console.log('\n=== query ===');
  console.log(JSON.stringify(body, null, 2));

  const league = await resolveLeague('Covens', cacheDir);
  console.log('\n=== live check === league=' + league);

  const started = Date.now();
  const result = await priceCheck({
    itemText: text,
    league,
    cacheDir,
    onProgress: (step) => console.log('  step:', step)
  });

  console.log('ms=' + (Date.now() - started));
  if (!result.ok) {
    console.error('failed:', result.reason, result.message || '');
    process.exit(1);
  }

  console.log(JSON.stringify({
    total: result.total,
    filters: result.filters,
    unmatched: result.unmatched,
    url: result.url
  }, null, 2));

  console.log('\n=== listings ===');
  for (const listing of result.listings) {
    const deltas = listing.mods.filter((mod) => mod.delta !== null && mod.delta !== 0);
    console.log(
      `${String(listing.price.amount).padStart(6)} ${listing.price.currency.padEnd(8)} ` +
        `${listing.corrupted ? '[corr] ' : ''}ilvl ${listing.ilvl}  ${listing.name || listing.typeLine}`
    );
    for (const mod of deltas) {
      console.log(`        ${mod.delta > 0 ? '+' : ''}${mod.delta}  ${mod.text}   (mine: ${mod.mine})`);
    }
  }

  console.log('\nurl:', result.url);
}

main().catch((error) => {
  console.error('price-test failed:', error);
  process.exit(1);
});
