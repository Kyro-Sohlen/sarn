import fs from 'node:fs';
import path from 'node:path';

const gameDir = path.resolve(process.argv[2] || '.tools/poe2-data-current');
const outFile = path.resolve('data/poe2/db/header-types.json');
const mods = JSON.parse(fs.readFileSync(path.join(gameDir, 'mods.min.json'), 'utf8'));
const bases = JSON.parse(fs.readFileSync(path.join(gameDir, 'base_items.min.json'), 'utf8'));

const itemDomains = new Set([
  'item',
  'flask',
  'crafted',
  'desecrated',
  'veiled',
  'sanctum_relic',
  'heist_trinket',
  'tablet',
  'map_device',
  'expedition_relic',
  'delve_area'
]);
const generation = new Set();
const domains = new Set();
const itemMods = [];
for (const mod of Object.values(mods)) {
  generation.add(mod.generation_type);
  domains.add(mod.domain);
  if (itemDomains.has(mod.domain)) itemMods.push(mod);
}

const headerLabels = [
  ['implicit', 'Implicit Modifier', 'base item implicit'],
  ['prefix', 'Prefix Modifier', 'generation:prefix'],
  ['suffix', 'Suffix Modifier', 'generation:suffix'],
  ['unique', 'Unique Modifier', 'generation:unique'],
  ['corrupted', 'Corruption Enhancement', 'generation:corrupted'],
  ['crafted', 'Crafted Modifier', 'domain:crafted'],
  ['fractured', 'Fractured Modifier', 'fractured item mod'],
  ['enchant', 'Enchant Modifier', 'enchantment'],
  ['rune', 'Rune Modifier', 'rune/soul core'],
  ['desecrated', 'Desecrated Modifier', 'domain:desecrated'],
  ['sanctified', 'Sanctified Modifier', 'sanctified item mod'],
  ['scourge', 'Scourge Modifier', 'scourge item mod'],
  ['veiled', 'Veiled Modifier', 'domain:veiled'],
  ['delve', 'Delve Modifier', 'delve craft'],
  ['essence', 'Essence Modifier', 'generation:essence'],
  ['delve_area', 'Delve Modifier', 'generation:delve_area'],
  ['instilled', 'Instilled Modifier', 'generation:instilled'],
  ['unknown', 'Unknown modifier', 'safety fallback — never filtered']
];

const report = {
  game: 'poe2',
  source: path.basename(gameDir),
  counts: { itemMods: itemMods.length },
  generationTypes: [...generation].filter(Boolean).sort(),
  itemDomains: [...domains].filter((domain) => itemDomains.has(domain)).sort(),
  allDomains: [...domains].filter(Boolean).sort(),
  headerTypes: headerLabels.map(([type, label, source]) => ({ type, label, source })),
  safety: 'Unknown advanced headers are read-only and never become trade filters.'
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
