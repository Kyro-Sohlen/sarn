import fs from 'node:fs';
import path from 'node:path';

const DATA = path.resolve('data/poe1/pob');
const FILES = fs.readdirSync(DATA).filter((name) => /^Mod.*\.json$/.test(name) && name !== 'ModCache.json');

const CATEGORY = {
  ModFoulborn: 'foulborn',
  ModFoulbornMap: 'foulborn',
  ModEldritch: 'eldritch',
  ModScourge: 'scourge',
  ModSynthesis: 'synthesis',
  ModDelve: 'delve',
  ModVeiled: 'veiled',
  ModMaster: 'crafted',
  ModCorrupted: 'corrupted',
  ModImplicit: 'implicit',
  ModJewelCluster: 'cluster',
  ModJewelAbyss: 'abyss',
  ModJewelCharm: 'charm',
  ModFlask: 'flask',
  ModMap: 'map',
  ModGraft: 'graft',
  ModMercenary: 'mercenary',
  ModNecropolis: 'necropolis',
  ModTincture: 'tincture',
  ModScalability: 'scalable',
  ModItem: 'explicit',
  ModItemExclusive: 'explicit',
  ModExplicit: 'explicit',
  ModJewel: 'jewel'
};

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\d+(?:\.\d+)?/g, '#')
    .replace(/[-+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const index = {};
let texts = 0;
let collisions = 0;
for (const file of FILES) {
  const category = CATEGORY[file.replace(/\.json$/, '')] || 'explicit';
  const data = JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'));
  for (const mod of Object.values(data)) {
    for (const [field, text] of Object.entries(mod)) {
      if (!/^\d+$/.test(field) || !text) continue;
      const key = normalize(text);
      if (!key) continue;
      texts += 1;
      if (!index[key]) {
        index[key] = [category];
      } else if (!index[key].includes(category)) {
        index[key].push(category);
        collisions += 1;
        index[key].sort();
      }
    }
  }
}

fs.writeFileSync(path.join(DATA, 'mod-categories.json'), JSON.stringify(index) + '\n');
const summary = {
  generatedAt: new Date().toISOString(),
  files: FILES.length,
  texts,
  uniqueTexts: Object.keys(index).length,
  crossDomainTexts: collisions,
  categories: {}
};
for (const categories of Object.values(index)) {
  for (const category of categories) summary.categories[category] = (summary.categories[category] || 0) + 1;
}
fs.writeFileSync(path.join(DATA, 'mod-categories-audit.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
