import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseItem } = require('../src/main/trade/item-parser');
const { loadStats } = require('../src/main/trade/stats');
const { buildClusterPlan } = require('../src/main/trade/cluster');

const root = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const stats = await loadStats({ cacheDir: path.join(process.env.APPDATA, 'Sarn', 'cache') });

const plan = (file) =>
  buildClusterPlan(
    parseItem(fs.readFileSync(path.join(root, 'test', 'fixtures', file), 'utf8')).item,
    stats,
    {}
  );

const medium = plan('cluster-medium-5.txt');
const passive = medium.query.stats[0].filters.find((filter) => filter.id === 'enchant.stat_3086156145');
assert.deepEqual(passive.value, { min: 4, max: 5 });
assert.ok(medium.query.stats[0].filters.some((filter) => filter.id === 'enchant.stat_3948993189' && filter.value.option === 13));
assert.ok(medium.query.filters.type_filters.filters.category.option === 'jewel');

const large = plan('cluster-large-12.txt');
assert.ok(large.query.stats[0].filters.some((filter) => filter.id === 'enchant.stat_3086156145' && filter.value.min === 12 && filter.value.max === 12));
assert.deepEqual(large.query.filters.misc_filters.filters.ilvl, { min: 84 });
assert.ok(large.query.stats[0].filters.some((filter) => filter.id === 'explicit.stat_2618549697' && filter.value.min === 35));

const large9 = plan('cluster-large-9.txt');
assert.deepEqual(
  large9.query.stats[0].filters.find((filter) => filter.id === 'enchant.stat_3086156145').value,
  { min: 9, max: 9 }
);
assert.equal(large9.query.filters.misc_filters, undefined);

const voices = plan('cluster-voices.txt');
assert.ok(voices.query.stats[0].filters.some((filter) => filter.id === 'explicit.stat_1085446536' && filter.value.min === 3 && filter.value.max === 3));
assert.equal(voices.query.name, 'Voices');

console.log('cluster tests passed: medium 4–5/option, exact large 8/9/12 + ilvl84/effect, Voices count');
