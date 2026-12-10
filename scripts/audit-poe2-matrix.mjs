import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const dbFile = path.resolve('data/poe2/db/sarn-poe2.sqlite');
const manifestFile = path.resolve('data/poe2/db/build-manifest.json');
const db = new DatabaseSync(dbFile, { readOnly: true });
const one = (sql) => db.prepare(sql).get();
const all = (sql) => db.prepare(sql).all();
const meta = Object.fromEntries(all('SELECT key, value FROM dataset_meta').map((row) => [row.key, row.value]));
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const expected = JSON.parse(fs.readFileSync(path.resolve('data/poe2/expected/1.0-uniques.json'), 'utf8'));
const knownUniques = new Set(
  all(`
    SELECT DISTINCT u.name
    FROM unique_items u
    WHERE EXISTS (SELECT 1 FROM unique_mods m WHERE m.unique_id = u.id)
  `).map((row) => row.name)
);
const missingExpected = expected.filter((name) => !knownUniques.has(name));

const report = {
  game: meta.game,
  dataEra: meta.data_era,
  schemaVersion: meta.schema_version,
  source: `${meta.source_repository}@${meta.source_commit?.slice(0, 8)}`,
  sourceDate: meta.source_commit_date,
  databaseSha256: crypto.createHash('sha256').update(fs.readFileSync(dbFile)).digest('hex'),
  manifestSha256: manifest.databaseSha256,
  integrity: one('PRAGMA integrity_check').integrity_check,
  items: one('SELECT COUNT(*) AS n FROM item_bases').n,
  gems: one('SELECT COUNT(*) AS n FROM poe2_gems').n,
  uniqueItems: one('SELECT COUNT(*) AS n FROM unique_items').n,
  uniqueVariants: one('SELECT COUNT(*) AS n FROM unique_variants').n,
  uniqueMods: one('SELECT COUNT(*) AS n FROM unique_mods').n,
  modifiers: one('SELECT COUNT(*) AS n FROM modifiers').n,
  modifierTexts: one('SELECT COUNT(*) AS n FROM modifier_texts').n,
  tradeMappings: one('SELECT COUNT(*) AS n FROM modifier_trade_stats').n,
  unmappedMods: one('SELECT COUNT(*) AS n FROM modifiers m WHERE NOT EXISTS (SELECT 1 FROM modifier_trade_stats t WHERE t.modifier_id = m.id)').n,
  basesWithoutClass: one('SELECT COUNT(*) AS n FROM item_bases WHERE class_id IS NULL').n,
  uniquesWithoutBase: one('SELECT COUNT(*) AS n FROM unique_items u LEFT JOIN item_bases b ON b.id = u.base_id WHERE b.id IS NULL').n,
  modifiersWithoutText: one('SELECT COUNT(*) AS n FROM modifiers m WHERE NOT EXISTS (SELECT 1 FROM modifier_texts t WHERE t.modifier_id = m.id)').n,
  gameIds: all('SELECT kind, COUNT(*) AS n FROM poe2_game_ids GROUP BY kind ORDER BY kind'),
  expectedUniques: {
    expected: expected.length,
    found: expected.length - missingExpected.length,
    missing: missingExpected
  },
  classes: all('SELECT c.name, COUNT(b.id) AS bases FROM item_classes c LEFT JOIN item_bases b ON b.class_id = c.id GROUP BY c.id ORDER BY bases DESC, c.name'),
  domains: all('SELECT d.code, COUNT(m.id) AS mods FROM modifier_domains d LEFT JOIN modifiers m ON m.domain_id = d.id GROUP BY d.id ORDER BY mods DESC')
};

console.log(JSON.stringify(report, null, 2));
if (report.integrity !== 'ok') process.exitCode = 1;
if (report.databaseSha256 !== report.manifestSha256) process.exitCode = 1;
if (report.basesWithoutClass || report.uniquesWithoutBase || report.modifiersWithoutText) process.exitCode = 1;
if (report.dataEra === '1.0' && report.expectedUniques.missing.length) process.exitCode = 1;
db.close();
