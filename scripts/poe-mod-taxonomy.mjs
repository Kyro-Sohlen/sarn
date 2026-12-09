import fs from 'node:fs';
import path from 'node:path';

const DATA = path.resolve('data/poe1/pob');
const INFLUENCES = [
  'shaper', 'elder', 'crusader', 'hunter', 'redeemer', 'warlord',
  'searing_exarch', 'eater_of_worlds', 'eldritch', 'fractured', 'synthesised',
  'synthesis', 'scourge', 'veiled', 'delve', 'foulborn', 'vestigial'
];

const files = fs.readdirSync(DATA).filter((name) => /^Mod.*\.json$/.test(name) && name !== 'ModCache.json');
const report = {
  generatedAt: new Date().toISOString(),
  files: {},
  types: {},
  tags: {},
  influenceTags: {},
  total: 0
};
for (const file of files) {
  const data = JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'));
  report.files[file] = Object.keys(data).length;
  for (const mod of Object.values(data)) {
    if (!mod || typeof mod !== 'object') continue;
    if (!Object.keys(mod).some((field) => /^\d+$/.test(field))) continue;
    report.total += 1;
    const type = String(mod.type || 'Unknown');
    report.types[type] = (report.types[type] || 0) + 1;
    const influence = /(Elder|Shaper|Hunter|Redeemer|Crusader|Warlord|Exarch|Eater)/i.exec(type);
    report.influenceTags[influence ? influence[1].toLowerCase() : 'none'] =
      (report.influenceTags[influence ? influence[1].toLowerCase() : 'none'] || 0) + 1;
    for (const tag of mod.modTags || []) {
      report.tags[tag] = (report.tags[tag] || 0) + 1;
    }
    for (const key of mod.weightKey || []) {
      if (INFLUENCES.includes(key)) {
        report.influenceTags[key] = (report.influenceTags[key] || 0) + 1;
      }
    }
  }
}

fs.writeFileSync(path.join(DATA, 'mod-taxonomy.json'), JSON.stringify(report, null, 2) + '\n');
console.log('files', files.length, 'mods', report.total);
console.log('types', report.types);
console.log('influence tags', report.influenceTags);
