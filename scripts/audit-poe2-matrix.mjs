import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(path.resolve('data/poe2/db/sarn-poe2.sqlite'), { readOnly: true });
const one = (sql) => db.prepare(sql).get();
const all = (sql) => db.prepare(sql).all();
const meta = Object.fromEntries(all('SELECT key, value FROM dataset_meta').map((row) => [row.key, row.value]));

const report = {
  game: meta.game,
  source: `${meta.source_repository}@${meta.source_commit?.slice(0, 8)}`,
  sourceDate: meta.source_commit_date,
  items: one('SELECT COUNT(*) AS n FROM item_bases').n,
  classes: all('SELECT c.name, COUNT(b.id) AS bases FROM item_classes c LEFT JOIN item_bases b ON b.class_id = c.id GROUP BY c.id ORDER BY bases DESC, c.name'),
  gems: one('SELECT COUNT(*) AS n FROM poe2_gems').n,
  uniqueItems: one('SELECT COUNT(*) AS n FROM unique_items').n,
  uniqueVariants: one('SELECT COUNT(*) AS n FROM unique_variants').n,
  uniqueMods: one('SELECT COUNT(*) AS n FROM unique_mods').n,
  modifiers: one('SELECT COUNT(*) AS n FROM modifiers').n,
  modifierTexts: one('SELECT COUNT(*) AS n FROM modifier_texts').n,
  domains: all('SELECT d.code, COUNT(m.id) AS mods FROM modifier_domains d LEFT JOIN modifiers m ON m.domain_id = d.id GROUP BY d.id ORDER BY mods DESC'),
  tradeMappings: one('SELECT COUNT(*) AS n FROM modifier_trade_stats').n,
  unmappedMods: one('SELECT COUNT(*) AS n FROM modifiers m WHERE NOT EXISTS (SELECT 1 FROM modifier_trade_stats t WHERE t.modifier_id = m.id)').n,
  runeBases: one("SELECT COUNT(*) AS n FROM item_bases b JOIN item_classes c ON c.id = b.class_id WHERE c.name = 'Rune'").n
};
console.log(JSON.stringify(report, null, 2));
db.close();
