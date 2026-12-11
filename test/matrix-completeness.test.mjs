import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(new URL('../data/poe1/db/sarn-poe1.sqlite', import.meta.url), { readOnly: true });
const count = (sql) => db.prepare(sql).get().n;

test.after(() => db.close());

test('every unique has a base and every base has requirements', () => {
  assert.equal(count('SELECT COUNT(*) n FROM unique_items WHERE base_id IS NULL'), 0);
  assert.equal(count('SELECT COUNT(*) n FROM item_bases WHERE req_level IS NULL'), 0);
});

test('every real base has a modifier pool', () => {
  assert.equal(
    count('SELECT COUNT(*) n FROM item_bases b LEFT JOIN base_mod_pools p ON p.base_id=b.id WHERE b.is_synthetic=0 AND p.base_id IS NULL'),
    0
  );
});

test('structured unique ranges are parsed', () => {
  assert.equal(
    count("SELECT COUNT(*) n FROM unique_mods WHERE variable=0 AND (text LIKE '%(%-%)%' OR text LIKE '%–%')"),
    0
  );
  assert.equal(count('SELECT COUNT(*) n FROM unique_mods WHERE variable=1 AND (min_value IS NULL OR max_value IS NULL)'), 0);
});

test('synthetic bases are explicit, not silent', () => {
  const bases = db.prepare('SELECT name FROM item_bases WHERE is_synthetic=1 ORDER BY name').all().map((row) => row.name);
  const listed = JSON.parse(
    db.prepare("SELECT value FROM dataset_meta WHERE key='synthetic_bases'").get()?.value || '[]'
  ).sort();
  assert.deepEqual(bases, listed);
});

test('no duplicate unique name/base rows', () => {
  assert.equal(
    count('SELECT COUNT(*) n FROM (SELECT name, base_id, COUNT(*) c FROM unique_items GROUP BY name, base_id HAVING c > 1)'),
    0
  );
});

test('every unique variant has its own modifier rows', () => {
  assert.equal(
    count('SELECT COUNT(*) n FROM unique_variants v LEFT JOIN unique_mods m ON m.variant_id=v.id WHERE m.variant_id IS NULL'),
    0
  );
});

test('exact base eligibility view is populated', () => {
  assert.equal(count('SELECT COUNT(*) n FROM (SELECT 1 FROM base_eligible_mods WHERE base_id=1 LIMIT 1)'), 1);
  assert.equal(count('SELECT COUNT(*) n FROM modifier_weight_tags'), 73992);
});

test('every experimental base has its implicit stored', () => {
  const experimental = count("SELECT COUNT(*) n FROM item_bases WHERE json_extract(tags_json,'$.experimental_base')=1");
  assert.equal(experimental, 63);
  assert.equal(
    count("SELECT COUNT(*) n FROM item_bases WHERE json_extract(tags_json,'$.experimental_base')=1 AND (implicit IS NULL OR implicit='')"),
    0
  );
});
