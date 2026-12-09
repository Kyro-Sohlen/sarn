import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DB = path.resolve('data/poe1/db/sarn-poe1.sqlite');
const db = new DatabaseSync(DB, { readOnly: true });
const problems = [];
const count = (sql) => db.prepare(sql).get().n;
const meta = Object.fromEntries(db.prepare('SELECT key, value FROM dataset_meta').all().map((row) => [row.key, row.value]));

const tables = {
  item_bases: count('SELECT COUNT(*) n FROM item_bases'),
  modifiers: count('SELECT COUNT(*) n FROM modifiers'),
  modifier_texts: count('SELECT COUNT(*) n FROM modifier_texts'),
  modifier_trade_stats: count('SELECT COUNT(*) n FROM modifier_trade_stats'),
  trade_stat_texts: count('SELECT COUNT(*) n FROM trade_stat_texts'),
  unique_items: count('SELECT COUNT(*) n FROM unique_items'),
  unique_mods: count('SELECT COUNT(*) n FROM unique_mods'),
  classification_aliases: count('SELECT COUNT(*) n FROM classification_aliases'),
  base_mod_pools: count('SELECT COUNT(*) n FROM base_mod_pools'),
  base_influences: count('SELECT COUNT(*) n FROM base_influences')
};

if (Number(meta.count_items) !== tables.item_bases) problems.push('item count meta mismatch');
if (Number(meta.count_mods) !== tables.modifiers) problems.push('mod count meta mismatch');
for (const check of db.prepare('PRAGMA foreign_key_check').all()) problems.push(`foreign key: ${JSON.stringify(check)}`);

const unknown = count("SELECT COUNT(*) n FROM modifiers m JOIN modifier_domains d ON d.id=m.domain_id WHERE d.code='unknown_unclassified'");
const noText = count('SELECT COUNT(*) n FROM modifiers m LEFT JOIN modifier_texts t ON t.modifier_id=m.id WHERE t.id IS NULL');
const basesWithoutPools = count('SELECT COUNT(*) n FROM item_bases b LEFT JOIN base_mod_pools p ON p.base_id=b.id WHERE b.is_synthetic = 0 AND p.base_id IS NULL');
const uniquesWithoutStats = count('SELECT COUNT(*) n FROM unique_items u LEFT JOIN unique_signatures s ON s.unique_id=u.id WHERE s.unique_id IS NULL');
const syntheticBases = count('SELECT COUNT(*) n FROM item_bases WHERE is_synthetic = 1');
if (noText) problems.push(`${noText} modifiers without text`);
if (basesWithoutPools) problems.push(`${basesWithoutPools} bases without pool rows`);

const critical = {
  uniqueMissingBase: count('SELECT COUNT(*) n FROM unique_items WHERE base_id IS NULL'),
  baseMissingRequirement: count('SELECT COUNT(*) n FROM item_bases WHERE req_level IS NULL'),
  duplicateUniqueBase: count('SELECT COUNT(*) n FROM (SELECT name, base_id, COUNT(*) c FROM unique_items GROUP BY name, base_id HAVING c > 1)'),
  variantWithoutMods: count('SELECT COUNT(*) n FROM unique_variants v LEFT JOIN unique_mods m ON m.variant_id=v.id WHERE m.variant_id IS NULL'),
  variableWithoutRange: count('SELECT COUNT(*) n FROM unique_mods WHERE variable=1 AND (min_value IS NULL OR max_value IS NULL)'),
  fixedWithRange: count("SELECT COUNT(*) n FROM unique_mods WHERE variable=0 AND (text LIKE '%(%-%)%' OR text LIKE '%–%')")
};
for (const [name, value] of Object.entries(critical)) {
  if (value) problems.push(`${name}: ${value}`);
}

const structured = {
  variable: count('SELECT COUNT(*) n FROM unique_mods WHERE variable = 1'),
  conditioned: count('SELECT COUNT(*) n FROM unique_mods WHERE condition IS NOT NULL'),
  fixedUniques: count(
    'SELECT COUNT(*) n FROM (SELECT unique_id FROM unique_mods GROUP BY unique_id HAVING SUM(variable) = 0)'
  )
};

const domains = db.prepare('SELECT d.code, COUNT(*) n FROM modifiers m JOIN modifier_domains d ON d.id=m.domain_id GROUP BY d.code ORDER BY n DESC').all();
console.log(`database ${DB}`);
console.log(`source ${meta.source_repository}@${meta.source_commit}`);
for (const [table, value] of Object.entries(tables)) console.log(`${table} ${value}`);
console.log(`unknown_unclassified ${unknown}`);
console.log(`unique_mods structured variable ${structured.variable}, conditioned ${structured.conditioned}, fixed unique defs ${structured.fixedUniques}`);
console.log(`synthetic bases ${syntheticBases}; uniques without signatures ${uniquesWithoutStats} (expected for no-mod uniques)`);
console.log('domains');
for (const row of domains) console.log(`  ${row.code} ${row.n}`);
console.log(`problems ${problems.length}`);
for (const problem of problems.slice(0, 20)) console.log(' !', problem);

db.close();
process.exitCode = problems.length ? 1 : 0;
