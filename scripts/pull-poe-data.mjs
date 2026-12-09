import fs from 'node:fs';
import path from 'node:path';

const REPO = 'repoe-fork/pob-data';
const ROOT = 'pob-data/poe1';
const OUT = path.resolve('data/poe1/pob');

const BASE_FILES = [
  'amulet', 'axe', 'belt', 'body', 'boots', 'bow', 'claw', 'dagger', 'fishing',
  'flask', 'gloves', 'graft', 'helmet', 'jewel', 'mace', 'quiver', 'ring',
  'shield', 'staff', 'sword', 'tincture', 'wand'
];

const UNIQUE_FILES = [
  'amulet', 'axe', 'belt', 'body', 'boots', 'bow', 'claw', 'dagger', 'flask',
  'gloves', 'helmet', 'jewel', 'mace', 'quiver', 'ring', 'shield', 'staff',
  'sword', 'tincture', 'wand'
];

const files = [
  ...BASE_FILES.map((name) => `${ROOT}/Bases/${name}.json`),
  ...UNIQUE_FILES.map((name) => `${ROOT}/Uniques/${name}.json`),
  `${ROOT}/Uniques/Special/WatchersEye.json`,
  `${ROOT}/Uniques/Special/BoundByDestiny.json`,
  `${ROOT}/Uniques/Special/race.json`,
  `${ROOT}/ClusterJewels.json`,
  `${ROOT}/ClusterJewelNotables.json`,
  `${ROOT}/ModItem.json`,
  `${ROOT}/ModItemExclusive.json`,
  `${ROOT}/ModExplicit.json`,
  `${ROOT}/ModImplicit.json`,
  `${ROOT}/ModJewel.json`,
  `${ROOT}/ModJewelAbyss.json`,
  `${ROOT}/ModJewelCharm.json`,
  `${ROOT}/ModJewelCluster.json`,
  `${ROOT}/ModFoulborn.json`,
  `${ROOT}/ModFoulbornMap.json`,
  `${ROOT}/ModCorrupted.json`,
  `${ROOT}/ModDelve.json`,
  `${ROOT}/ModEldritch.json`,
  `${ROOT}/ModFlask.json`,
  `${ROOT}/ModGraft.json`,
  `${ROOT}/ModMap.json`,
  `${ROOT}/ModMaster.json`,
  `${ROOT}/ModMercenary.json`,
  `${ROOT}/ModNecropolis.json`,
  `${ROOT}/ModScalability.json`,
  `${ROOT}/ModScourge.json`,
  `${ROOT}/ModSynthesis.json`,
  `${ROOT}/ModTincture.json`,
  `${ROOT}/ModVeiled.json`
];

fs.mkdirSync(OUT, { recursive: true });
const meta = { source: REPO, commit: null, downloaded: new Date().toISOString(), files: [] };

const commit = await fetch(`https://api.github.com/repos/${REPO}/commits?per_page=1`, {
  headers: { 'User-Agent': 'Sarn' }
}).then((response) => response.json());
meta.commit = commit?.[0]?.sha || null;
meta.commitDate = commit?.[0]?.commit?.committer?.date || null;

for (const file of files) {
  const local = path.join(OUT, file.slice(ROOT.length + 1));
  if (local.endsWith('ClusterJewelNotables.json')) {
    // Not in every PoB export; skip cleanly if absent.
  }
  fs.mkdirSync(path.dirname(local), { recursive: true });
  const url = `https://raw.githubusercontent.com/${REPO}/master/${file}`;
  const response = await fetch(url, { headers: { 'User-Agent': 'Sarn' } });
  if (!response.ok) {
    console.log('skip', file, response.status);
    continue;
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(local, buffer);
  meta.files.push({ file: path.relative(OUT, local), bytes: buffer.length });
  console.log('saved', path.relative(OUT, local), buffer.length);
}

fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log('meta', meta.commit, meta.commitDate, meta.files.length);
