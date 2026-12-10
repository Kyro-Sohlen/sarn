import fs from 'node:fs';
import path from 'node:path';

const REPO = 'repoe-fork/poe2';
const OUT = path.resolve('data/poe2/game');
const FILES = ['base_items.json', 'item_classes.json', 'uniques.json', 'mods.json', 'stats.json'];

fs.mkdirSync(OUT, { recursive: true });
const meta = { source: REPO, downloaded: new Date().toISOString(), files: [] };
for (const file of FILES) {
  const url = `https://raw.githubusercontent.com/${REPO}/master/data/${file}`;
  const response = await fetch(url, { headers: { 'User-Agent': 'Sarn data build' } });
  if (!response.ok) {
    console.log('skip', file, response.status);
    continue;
  }
  const body = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(path.join(OUT, file), body);
  meta.files.push({ file, bytes: body.length });
  console.log('saved', file, body.length);
}
const version = await fetch(`https://raw.githubusercontent.com/${REPO}/master/exported-version.txt`, {
  headers: { 'User-Agent': 'Sarn data build' }
});
if (version.ok) meta.gameVersion = (await version.text()).trim();
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log('game version', meta.gameVersion || 'unknown');
