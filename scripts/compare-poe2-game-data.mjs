import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const gameDir = path.resolve(process.argv[2] || '.tools/poe2-data-current');
const db = new DatabaseSync(path.resolve('data/poe2/db/sarn-poe2.sqlite'), { readOnly: true });
const read = (name) => JSON.parse(fs.readFileSync(path.join(gameDir, name), 'utf8'));

const baseItems = read('base_items.min.json');
const itemClasses = read('item_classes.min.json');
const mods = read('mods.min.json');
const uniques = read('uniques.min.json');

const dbBases = new Set(db.prepare('SELECT name FROM item_bases').all().map((row) => row.name));
const dbGems = new Set(db.prepare('SELECT name FROM poe2_gems').all().map((row) => row.name));
const dbUniques = new Set(db.prepare('SELECT name FROM unique_items').all().map((row) => row.name));

const className = (id) => itemClasses[id]?.name || id;
const missingByClass = new Map();
let released = 0;
let missing = 0;
let gems = 0;
let missingGems = 0;
for (const [metadataId, base] of Object.entries(baseItems)) {
  if (base.release_state === 'unreleased') continue;
  released += 1;
  const cls = className(base.item_class);
  if (/gem/i.test(cls) && base.name && !dbGems.has(base.name)) missingGems += 1;
  if (/gem/i.test(cls)) gems += 1;
  if (!base.name || dbBases.has(base.name)) continue;
  missing += 1;
  missingByClass.set(cls, (missingByClass.get(cls) || 0) + 1);
}

const expected = JSON.parse(fs.readFileSync('data/poe2/expected/1.0-uniques.json', 'utf8'));
const gameUniqueNames = new Set(Object.values(uniques).map((entry) => entry.name).filter(Boolean));

const report = {
  gameDir,
  database: {
    bases: dbBases.size,
    gems: dbGems.size,
    uniqueItems: dbUniques.size,
    modifiers: db.prepare('SELECT COUNT(*) AS n FROM modifiers').get().n
  },
  game: {
    releasedBases: released,
    gemBaseItems: gems,
    uniqueDefinitions: gameUniqueNames.size,
    modifiers: Object.keys(mods).length
  },
  missing: {
    bases: missing,
    gems: missingGems,
    byClass: [...missingByClass.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)
  },
  expectedUniques: {
    expected: expected.length,
    inGameData: expected.filter((name) => gameUniqueNames.has(name)).length,
    inDatabase: expected.filter((name) => dbUniques.has(name)).length
  }
};
console.log(JSON.stringify(report, null, 2));
db.close();
