import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = 'https://poedb.tw/us/Kingsmarch';
const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 Sarn data import' } });
const html = await response.text();

const decode = (value) =>
  value
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();

const values = {};
const pattern =
  /<tr><td><a[^>]*class="UniqueItems[^"]*"[^>]*>([^<]+)<\/a><\/td><td>([\d.]+)<\/td><td>(\d+)<\/td><td>(\d+)<\/td><\/tr>/g;
let match;
while ((match = pattern.exec(html)) !== null) {
  const name = decode(match[1]);
  const value = Number(match[2]);
  if (!name || !Number.isFinite(value)) continue;
  values[name] = value;
}

if (Object.keys(values).length < 1000) {
  throw new Error(`only ${Object.keys(values).length} disenchant rows parsed`);
}

const data = {
  source: url,
  formula:
    '5 * floor(25 * disenchant_value * clamp(ilvl - 64, 1, 20) * (1 + 0.5*(influences_count + corrupted_implicits_count) + 2*quality/100) + 0.01)',
  fetched: new Date().toISOString().slice(0, 10),
  values
};

fs.writeFileSync(
  path.join(root, 'data', 'poe1-dust.json'),
  `${JSON.stringify(data, null, 2)}\n`,
  'utf8'
);
console.log(`dust values: ${Object.keys(values).length} | Original Sin ${values['Original Sin']}`);
