import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DB = path.resolve('data/poe1/db/sarn-poe1.sqlite');
const db = new DatabaseSync(DB, { readOnly: true });
const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);

const report = {};

report.schema = Object.fromEntries(all('SELECT key, value FROM dataset_meta').map((row) => [row.key, row.value]));
report.counts = Object.fromEntries(
  ['item_bases', 'item_classes', 'tags', 'item_base_tags', 'rarity_slot_rules', 'modifier_domains', 'modifiers', 'modifier_texts', 'modifier_trade_stats', 'base_mod_pools', 'base_influences', 'unique_items', 'unique_variants', 'unique_mods', 'unique_signatures', 'cluster_rules']
    .map((table) => [table, one(`SELECT COUNT(*) n FROM ${table}`).n])
);

report.baseGaps = {
  missingClass: one('SELECT COUNT(*) n FROM item_bases WHERE class_id IS NULL').n,
  missingReqLevel: one('SELECT COUNT(*) n FROM item_bases WHERE req_level IS NULL').n,
  missingDropLevel: one('SELECT COUNT(*) n FROM item_bases WHERE drop_level IS NULL').n,
  missingTags: one('SELECT COUNT(*) n FROM item_bases b LEFT JOIN item_base_tags t ON t.base_id=b.id WHERE t.base_id IS NULL').n,
  missingPools: one('SELECT COUNT(*) n FROM item_bases b LEFT JOIN base_mod_pools p ON p.base_id=b.id WHERE b.is_synthetic=0 AND p.base_id IS NULL').n,
  syntheticBases: one('SELECT COUNT(*) n FROM item_bases WHERE is_synthetic=1').n,
  sourceMissingDropLevel: true,
  propertyKinds: all("SELECT json_type(properties_json) t, COUNT(*) n FROM item_bases GROUP BY t")
};

report.classes = all('SELECT c.name, COUNT(b.id) bases FROM item_classes c LEFT JOIN item_bases b ON b.class_id=c.id GROUP BY c.id ORDER BY bases DESC');

report.uniqueGaps = {
  missingBase: one('SELECT COUNT(*) n FROM unique_items WHERE base_id IS NULL').n,
  noMods: one('SELECT COUNT(*) n FROM unique_items u LEFT JOIN unique_mods m ON m.unique_id=u.id WHERE m.unique_id IS NULL').n,
  noSignatures: one('SELECT COUNT(*) n FROM unique_items u LEFT JOIN unique_signatures s ON s.unique_id=u.id WHERE s.unique_id IS NULL').n,
  duplicateNameBase: one('SELECT COUNT(*) n FROM (SELECT name, base_id, COUNT(*) c FROM unique_items GROUP BY name, base_id HAVING c > 1)').n,
  namesWithMultipleBases: one('SELECT COUNT(*) n FROM (SELECT name, COUNT(DISTINCT base_id) c FROM unique_items GROUP BY name HAVING c > 1)').n,
  variants: one('SELECT COUNT(*) n FROM unique_variants').n,
  variantsWithoutMods: one('SELECT COUNT(*) n FROM unique_variants v LEFT JOIN unique_mods m ON m.variant_id=v.id WHERE m.variant_id IS NULL').n
};

report.uniqueModGaps = {
  variantAssigned: one('SELECT COUNT(*) n FROM unique_mods WHERE variant_id IS NOT NULL').n,
  sharedOrNoVariant: one('SELECT COUNT(*) n FROM unique_mods WHERE variant_id IS NULL').n,
  variableNoRange: one('SELECT COUNT(*) n FROM unique_mods WHERE variable=1 AND (min_value IS NULL OR max_value IS NULL)').n,
  fixedWithRangeText: one("SELECT COUNT(*) n FROM unique_mods WHERE variable=0 AND (text LIKE '%(%-%)%' OR text LIKE '%–%')").n,
  conditioned: one('SELECT COUNT(*) n FROM unique_mods WHERE condition IS NOT NULL').n,
  missingModsByUnique: all('SELECT u.name, COUNT(m.id) n FROM unique_items u LEFT JOIN unique_mods m ON m.unique_id=u.id GROUP BY u.id HAVING n=0 ORDER BY u.name LIMIT 25')
};

report.modifierGaps = {
  noText: one('SELECT COUNT(*) n FROM modifiers m LEFT JOIN modifier_texts t ON t.modifier_id=m.id WHERE t.id IS NULL').n,
  noTrade: one('SELECT COUNT(*) n FROM modifiers m LEFT JOIN modifier_trade_stats s ON s.modifier_id=m.id WHERE s.modifier_id IS NULL').n,
  unknown: one("SELECT COUNT(*) n FROM modifiers m JOIN modifier_domains d ON d.id=m.domain_id WHERE d.code='unknown_unclassified'").n,
  byDomain: all('SELECT d.code, d.kind, COUNT(*) n FROM modifiers m JOIN modifier_domains d ON d.id=m.domain_id GROUP BY d.id ORDER BY n DESC')
};

report.rarity = all('SELECT item_category, rarity, prefix_slots, suffix_slots, implicit_slots, crafted_slots, veiled_slots, fractured_slots, synthesised_slots, enchant_slots, corrupted_slots, scourge_slots, eldritch_slots FROM rarity_slot_rules ORDER BY item_category, rarity');
report.influences = all('SELECT influence, COUNT(*) n FROM base_influences GROUP BY influence ORDER BY n DESC');
report.pools = {
  rows: one('SELECT COUNT(*) n FROM base_mod_pools').n,
  bases: one('SELECT COUNT(DISTINCT base_id) n FROM base_mod_pools').n,
  pools: all('SELECT pool, COUNT(*) n, SUM(mod_count) total FROM base_mod_pools GROUP BY pool ORDER BY pool')
};
report.variantCoverage = all('SELECT v.unique_id, COUNT(m.id) mods FROM unique_variants v LEFT JOIN unique_mods m ON m.variant_id=v.id GROUP BY v.id HAVING mods=0 LIMIT 20');

console.log(JSON.stringify(report, null, 2));
db.close();
