import fs from 'node:fs';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Usage: node scripts/check-release-notes.mjs <notes.md> [...]');
  process.exit(2);
}
const forbidden = [
  'pob',
  'path of building',
  'game data',
  'game-data',
  'export',
  'matrix',
  'database',
  'sqlite',
  'schema',
  'cache',
  'pipeline',
  'tooling',
  'atomic',
  'hash',
  'manifest',
  'integrity',
  'coverage gate',
  'build gate',
  'source commit',
  'tests',
  'test count'
];
let failed = false;
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  const lower = text.toLowerCase();
  const hits = forbidden.filter((term) => lower.includes(term));
  if (hits.length) {
    failed = true;
    console.error(`${file}: remove internal terms: ${hits.join(', ')}`);
  } else {
    console.log(`${file}: ok`);
  }
}
if (failed) process.exit(1);
