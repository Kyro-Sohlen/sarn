import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const gameDir = path.resolve(process.argv[2] || '.tools/poe1-data-current');
const db = new DatabaseSync(path.resolve('data/poe1/db/sarn-poe1.sqlite'), { readOnly: true });
const read = (name) => JSON.parse(fs.readFileSync(path.join(gameDir, name), 'utf8'));

const baseItems = read('base_items.min.json');
const itemClasses = read('item_classes.min.json');
const uniques = read('uniques.min.json');

const dbBases = new Map(
  db.prepare('SELECT b.name, c.name AS class_name FROM item_bases b LEFT JOIN item_classes c ON c.id = b.class_id')
    .all()
    .map((row) => [row.name, row])
);
const dbUniqueNames = new Set(db.prepare('SELECT DISTINCT name FROM unique_items').all().map((row) => row.name));
const catalog = JSON.parse(fs.readFileSync('data/poe1/db/unique-catalog.json', 'utf8'));
for (const entry of catalog) dbUniqueNames.add(entry.name);

const className = (id) => itemClasses[id]?.name || id;
const missingByClass = new Map();
const classMismatch = [];
let released = 0;
let missing = 0;
for (const base of Object.values(baseItems)) {
  if (base.release_state === 'unreleased' || !base.name) continue;
  released += 1;
  const cls = className(base.item_class);
  const row = dbBases.get(base.name);
  if (!row) {
    missing += 1;
    missingByClass.set(cls, (missingByClass.get(cls) || 0) + 1);
    continue;
  }
  if (row.class_name && cls && row.class_name.toLowerCase() !== cls.toLowerCase()) {
    classMismatch.push({ name: base.name, database: row.class_name, game: cls });
  }
}

const expectedUniqueNames = new Set(
  Object.values(uniques).map((entry) => entry.name).filter(Boolean)
);
const missingUniques = [...expectedUniqueNames].filter((name) => !dbUniqueNames.has(name));

const report = {
  gameDir,
  database: {
    bases: dbBases.size,
    uniqueNames: dbUniqueNames.size,
    modifiers: db.prepare('SELECT COUNT(*) AS n FROM modifiers').get().n
  },
  game: {
    releasedBases: released,
    uniqueNames: expectedUniqueNames.size,
    modifiers: Object.keys(read('mods.min.json')).length
  },
  missing: {
    bases: missing,
    byClass: [...missingByClass.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20),
    uniques: missingUniques
  },
  classMismatch: {
    count: classMismatch.length,
    sample: classMismatch.slice(0, 20)
  }
};
console.log(JSON.stringify(report, null, 2));
db.close();
