import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';

const cache = process.env.SARN_TRADE_ITEMS || path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Sarn', 'cache', 'trade-items-poe1.json');
const output = path.resolve('data/poe1/db/unique-catalog.json');
const data = JSON.parse(fs.readFileSync(cache, 'utf8'));
const entries = [];
const seen = new Set();
for (const group of data.result || []) {
  for (const entry of group.entries || []) {
    if (!entry.flags || !entry.flags.unique || !entry.name || !entry.type) continue;
    const key = `${entry.name}\u0000${entry.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ name: entry.name, base: entry.type, class: group.label || '' });
  }
}
entries.sort((a, b) => a.name.localeCompare(b.name) || a.base.localeCompare(b.base));
fs.writeFileSync(output, JSON.stringify(entries, null, 2) + '\n');
console.log(`wrote ${entries.length} uniques to ${output}`);
