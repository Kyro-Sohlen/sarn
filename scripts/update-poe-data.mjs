import { execFileSync } from 'node:child_process';

const scripts = [
  'scripts/pull-poe-data.mjs',
  'scripts/build-poe-matrix.mjs',
  'scripts/build-matrix-db.mjs',
  'scripts/build-mod-aliases.mjs',
  'scripts/build-mod-categories.mjs',
  'scripts/poe-mod-taxonomy.mjs',
  'scripts/poe-data-audit.mjs',
  'scripts/poe-matrix-audit.mjs',
  'scripts/matrix-db-audit.mjs'
];

for (const script of scripts) {
  console.log(`\n=== ${script} ===`);
  execFileSync(process.execPath, [script], { stdio: 'inherit' });
}
console.log('\nPoE data update complete.');
