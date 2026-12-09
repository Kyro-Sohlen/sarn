import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve('data/poe1/pob/db');
const schema = JSON.parse(fs.readFileSync(path.join(DIR, 'schema.json'), 'utf8'));
const items = JSON.parse(fs.readFileSync(path.join(DIR, 'items.json'), 'utf8'));
const uniques = JSON.parse(fs.readFileSync(path.join(DIR, 'uniques.json'), 'utf8'));
const mods = JSON.parse(fs.readFileSync(path.join(DIR, 'mods.json'), 'utf8'));
const clusters = JSON.parse(fs.readFileSync(path.join(DIR, 'clusters.json'), 'utf8'));
const rarities = JSON.parse(fs.readFileSync(path.join(DIR, 'rarities.json'), 'utf8'));
const pools = JSON.parse(fs.readFileSync(path.join(DIR, 'pools.json'), 'utf8'));

const problems = [];
if (items.length !== schema.counts.items) problems.push('item count mismatch');
if (uniques.length !== schema.counts.uniques) problems.push('unique count mismatch');
if (mods.length !== schema.counts.mods) problems.push('mod count mismatch');
if (Object.keys(pools).length !== schema.counts.basePools) problems.push('pool count mismatch');
for (const rarity of ['normal', 'magic', 'rare']) {
  if (!rarities[rarity] || !Number.isFinite(rarities[rarity].prefixes)) {
    problems.push(`missing rarity rules: ${rarity}`);
  }
}

const allowed = new Set(schema.modDomains);
const modKeys = new Set();
const domains = new Set();
for (const mod of mods) {
  if (!mod.domain || !allowed.has(mod.domain)) problems.push(`bad mod domain: ${mod.key}`);
  domains.add(mod.domain);
  const key = `${mod.domain}:${mod.key}`;
  if (modKeys.has(key)) problems.push(`duplicate mod key: ${key}`);
  modKeys.add(key);
  if (!Array.isArray(mod.texts) || !mod.texts.length) problems.push(`mod has no text: ${key}`);
}
const baseNames = new Set();
for (const item of items) {
  if (!item.name || !item.class) problems.push(`item missing name/class: ${JSON.stringify(item)}`);
  if (baseNames.has(item.name)) problems.push(`duplicate base: ${item.name}`);
  baseNames.add(item.name);
}
for (const unique of uniques) {
  if (!unique.name || !unique.base) problems.push(`unique missing name/base: ${unique.name}`);
}

console.log(`schema v${schema.schemaVersion} source ${schema.source.repository}@${schema.source.commit}`);
console.log(`items ${items.length}`);
console.log(`uniques ${uniques.length}`);
console.log(`mods ${mods.length} across ${domains.size} domains`);
console.log(`clusters ${Object.keys(clusters.jewels || {}).length}`);
console.log(`base pools ${Object.keys(pools).length}`);
console.log(`rarities ${Object.keys(rarities).join(', ')}`);
console.log(`problems ${problems.length}`);
for (const problem of problems.slice(0, 20)) console.log(' !', problem);
process.exitCode = problems.length ? 1 : 0;
