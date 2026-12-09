import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('data/poe1/pob');
const meta = JSON.parse(fs.readFileSync(path.join(root, 'meta.json'), 'utf8'));
const baseFiles = fs.readdirSync(path.join(root, 'Bases')).filter((name) => name.endsWith('.json'));
const uniqueFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.json')) uniqueFiles.push(full);
  }
}
walk(path.join(root, 'Uniques'));

let bases = 0;
for (const file of baseFiles) {
  bases += Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'Bases', file), 'utf8'))).length;
}
let uniques = 0;
for (const file of uniqueFiles) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (Array.isArray(data)) uniques += data.length;
}

const clusters = JSON.parse(fs.readFileSync(path.join(root, 'ClusterJewels.json'), 'utf8')).jewels;
const modFiles = fs.readdirSync(root).filter((name) => /^Mod.*\.json$/.test(name));
let mods = 0;
for (const file of modFiles) mods += Object.keys(JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))).length;

console.log(`source ${meta.source} @ ${meta.commit}`);
console.log(`bases ${bases} in ${baseFiles.length} files`);
console.log(`uniques ${uniques} in ${uniqueFiles.length} files`);
console.log(`cluster sizes ${Object.keys(clusters).join(', ')}`);
console.log(`mods ${mods} in ${modFiles.length} files`);
console.log(`downloaded ${meta.downloaded}`);
