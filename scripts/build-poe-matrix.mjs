import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('data/poe1/pob');
const OUT = path.join(ROOT, 'db');
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'meta.json'), 'utf8'));

const DOMAINS = {
  ModItem: 'item',
  ModItemExclusive: 'item-exclusive',
  ModExplicit: 'explicit',
  ModImplicit: 'implicit',
  ModEldritch: 'eldritch',
  ModScourge: 'scourge',
  ModSynthesis: 'synthesis',
  ModDelve: 'delve',
  ModVeiled: 'veiled',
  ModMaster: 'master',
  ModCorrupted: 'corrupted',
  ModFlask: 'flask',
  ModMap: 'map',
  ModFoulbornMap: 'foulborn-map',
  ModFoulborn: 'foulborn',
  ModGraft: 'graft',
  ModMercenary: 'mercenary',
  ModNecropolis: 'necropolis',
  ModTincture: 'tincture',
  ModJewel: 'jewel',
  ModJewelAbyss: 'abyss-jewel',
  ModJewelCharm: 'charm-jewel',
  ModJewelCluster: 'cluster-jewel',
  ModScalability: 'scalability'
};

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const items = [];
for (const file of fs.readdirSync(path.join(ROOT, 'Bases')).filter((name) => name.endsWith('.json'))) {
  const data = readJson(path.join(ROOT, 'Bases', file));
  for (const [name, info] of Object.entries(data)) {
    items.push({
      name,
      class: info.type || null,
      subType: info.subType || null,
      tags: info.tags || {},
      requirements: info.req || [],
      implicitModTypes: info.implicitModTypes || []
    });
  }
}
items.sort((a, b) => a.name.localeCompare(b.name));

const uniques = [];
function walkUnique(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkUnique(file);
      continue;
    }
    if (!entry.name.endsWith('.json')) continue;
    const data = readJson(file);
    if (!Array.isArray(data)) continue;
    for (const definition of data) {
      if (typeof definition !== 'string') continue;
      const lines = definition.split(/\r?\n/);
      uniques.push({
        name: String(lines[0] || '').trim(),
        base: String(lines[1] || '').trim(),
        file: path.relative(path.join(ROOT, 'Uniques'), file),
        variants: lines.filter((line) => /^Variant:/i.test(line)).map((line) => line.replace(/^Variant:\s*/i, '')),
        definition
      });
    }
  }
}
walkUnique(path.join(ROOT, 'Uniques'));
uniques.sort((a, b) => a.name.localeCompare(b.name) || a.base.localeCompare(b.base));

const mods = [];
for (const file of fs.readdirSync(ROOT).filter((name) => /^Mod.*\.json$/.test(name) && name !== 'ModCache.json')) {
  const base = file.replace(/\.json$/, '');
  const domain = DOMAINS[base] || 'unknown';
  const data = readJson(path.join(ROOT, file));
  for (const [key, mod] of Object.entries(data)) {
    if (!mod || typeof mod !== 'object') continue;
    const texts = Object.entries(mod)
      .filter(([field]) => /^\d+$/.test(field))
      .map(([, text]) => String(text));
    if (!texts.length) continue;
    mods.push({
      key,
      domain,
      type: mod.type || null,
      affix: mod.affix || null,
      level: Number.isFinite(mod.level) ? mod.level : null,
      group: mod.group || null,
      tags: mod.modTags || [],
      weightKey: mod.weightKey || [],
      weightVal: mod.weightVal || [],
      tradeHashes: mod.tradeHashes || {},
      texts,
      statOrder: mod.statOrder || []
    });
  }
}

const clusters = readJson(path.join(ROOT, 'ClusterJewels.json'));
const categoryAudit = readJson(path.join(ROOT, 'mod-categories-audit.json'));

const schema = {
  schemaVersion: 1,
  game: 'poe1',
  builtAt: new Date().toISOString(),
  source: {
    repository: META.source,
    commit: META.commit,
    commitDate: META.commitDate,
    dataVersion: 'current'
  },
  counts: {
    items: items.length,
    uniques: uniques.length,
    mods: mods.length,
    domains: new Set(mods.map((mod) => mod.domain)).size
  },
  tables: {
    items: 'items.json',
    uniques: 'uniques.json',
    mods: 'mods.json',
    clusters: 'clusters.json'
  },
  modDomains: Object.values(DOMAINS)
};

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'schema.json'), JSON.stringify(schema, null, 2) + '\n');
fs.writeFileSync(path.join(OUT, 'items.json'), JSON.stringify(items) + '\n');
fs.writeFileSync(path.join(OUT, 'uniques.json'), JSON.stringify(uniques) + '\n');
fs.writeFileSync(path.join(OUT, 'mods.json'), JSON.stringify(mods) + '\n');
fs.writeFileSync(path.join(OUT, 'clusters.json'), JSON.stringify(clusters) + '\n');

console.log(JSON.stringify(schema.counts, null, 2));
console.log('domains', schema.modDomains.join(', '));
console.log('categories', categoryAudit.uniqueTexts);
