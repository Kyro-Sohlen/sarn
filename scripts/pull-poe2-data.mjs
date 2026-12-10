import fs from 'node:fs';
import path from 'node:path';

const REPO = 'repoe-fork/pob-data';
const ROOT = 'pob-data/poe2';
const OUT = path.resolve('data/poe2/pob');

const treeResponse = await fetch(`https://api.github.com/repos/${REPO}/git/trees/master?recursive=1`, {
  headers: { 'User-Agent': 'Sarn' }
});
const tree = await treeResponse.json();
const wanted = (tree.tree || []).filter((entry) => {
  if (entry.type !== 'blob' || !entry.path.startsWith(`${ROOT}/`)) return false;
  const relative = entry.path.slice(ROOT.length + 1);
  if (relative.startsWith('Bases/') || relative.startsWith('Uniques/')) return relative.endsWith('.json');
  if (relative === 'Gems.json' || relative === 'ClusterJewels.json' || relative === 'Rares.json') return true;
  return /^Mod.*\.json$/.test(relative) && relative !== 'ModCache.json';
});

fs.mkdirSync(OUT, { recursive: true });
const meta = { source: REPO, commit: null, downloaded: new Date().toISOString(), files: [] };
const commit = await fetch(`https://api.github.com/repos/${REPO}/commits?path=${ROOT}&per_page=1`, {
  headers: { 'User-Agent': 'Sarn' }
}).then((response) => response.json());
meta.commit = commit?.[0]?.sha || null;
meta.commitDate = commit?.[0]?.commit?.committer?.date || null;

for (const entry of wanted) {
  const relative = entry.path.slice(ROOT.length + 1);
  const local = path.join(OUT, relative);
  fs.mkdirSync(path.dirname(local), { recursive: true });
  const response = await fetch(`https://raw.githubusercontent.com/${REPO}/master/${entry.path}`, {
    headers: { 'User-Agent': 'Sarn' }
  });
  if (!response.ok) {
    console.log('skip', entry.path, response.status);
    continue;
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(local, buffer);
  meta.files.push({ file: relative, bytes: buffer.length });
  console.log('saved', relative, buffer.length);
}

fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log('meta', meta.commit, meta.commitDate, meta.files.length);
