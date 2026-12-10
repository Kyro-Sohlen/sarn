import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('data/poe1/db/sarn-poe1.sqlite', { readOnly: true });
const dbKeys = new Set(
  db.prepare(`SELECT u.name, b.name AS base FROM unique_items u
              LEFT JOIN item_bases b ON b.id = u.base_id`).all()
    .map((row) => `${row.name}\u0000${row.base}`)
);
const catalog = JSON.parse(fs.readFileSync('data/poe1/db/unique-catalog.json', 'utf8'));
const catalogKeys = new Set(catalog.map((entry) => `${entry.name}\u0000${entry.base}`));
const onlyCatalog = catalog.filter((entry) => !dbKeys.has(`${entry.name}\u0000${entry.base}`));
const onlyDb = [...dbKeys].filter((key) => !catalogKeys.has(key));
console.log(`database uniques: ${dbKeys.size}`);
console.log(`catalog uniques:  ${catalog.length}`);
console.log(`catalog fallback: ${onlyCatalog.length}`);
console.log(`database only:    ${onlyDb.length}`);
for (const entry of onlyCatalog.slice(0, 30)) console.log(`  catalog: ${entry.name} (${entry.base})`);
