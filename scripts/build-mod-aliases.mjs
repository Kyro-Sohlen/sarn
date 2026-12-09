import fs from 'node:fs';
import path from 'node:path';

const DATA = path.resolve('data/poe1/pob');
const TRADE = path.join(process.env.APPDATA || '', 'Sarn', 'Cache', 'trade-stats-poe1.json');
const MOD_FILES = fs.readdirSync(DATA).filter((name) => /^Mod.*\.json$/.test(name) && name !== 'ModCache.json');

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\d+(?:\.\d+)?/g, '#')
    .replace(/[-+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const trade = JSON.parse(fs.readFileSync(TRADE, 'utf8'));
const byHash = new Map();
const byText = new Map();
let tradeEntries = 0;
for (const group of trade.groups || []) {
  for (const entry of group.entries || []) {
    tradeEntries += 1;
    const hash = /stat_(\d+)$/.exec(entry.id);
    if (hash) {
      if (!byHash.has(hash[1])) byHash.set(hash[1], []);
      byHash.get(hash[1]).push(entry);
    }
    const key = normalize(entry.text);
    if (!byText.has(key)) byText.set(key, []);
    byText.get(key).push(entry);
  }
}

const TYPE_DOMAINS = {
  prefix: ['explicit'],
  suffix: ['explicit'],
  implicit: ['implicit', 'explicit'],
  corrupted: ['implicit', 'explicit'],
  enchant: ['enchant'],
  fractured: ['fractured', 'explicit'],
  crafted: ['crafted', 'explicit'],
  veiled: ['veiled', 'explicit'],
  scourge: ['scourge', 'explicit'],
  exarch: ['implicit', 'explicit'],
  eater: ['implicit', 'explicit']
};

function pickEntry(entries, modType) {
  if (!entries || !entries.length) return null;
  const domains = TYPE_DOMAINS[String(modType || '').toLowerCase()] || ['explicit'];
  for (const domain of domains) {
    const hit = entries.find((entry) => entry.type === domain);
    if (hit) return hit;
  }
  return entries[0];
}

const aliases = {};
const ambiguous = new Set();
const report = {
  generatedAt: new Date().toISOString(),
  tradeEntries,
  mods: 0,
  withTradeHash: 0,
  hashEntries: 0,
  hashMatched: 0,
  hashMissing: 0,
  textMatched: 0,
  missing: 0,
  aliases: 0,
  samplesMissing: [],
  samplesGeneric: []
};

for (const file of MOD_FILES) {
  const data = JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'));
  for (const [key, mod] of Object.entries(data)) {
    const texts = Object.entries(mod)
      .filter(([field]) => /^\d+$/.test(field))
      .map(([, value]) => String(value))
      .filter(Boolean);
    if (!texts.length) continue;
    report.mods += 1;    if (!texts.length) continue;

    let hit = null;
    let hashes = Object.keys(mod.tradeHashes || {});
    if (hashes.length) {
      report.withTradeHash += 1;
      for (const hash of hashes) {
        report.hashEntries += 1;
        const entries = byHash.get(hash);
        if (!entries) {
          report.hashMissing += 1;
          continue;
        }
        report.hashMatched += 1;
        hit = pickEntry(entries, mod.type);
        if (hit) break;
      }
    }

    if (!hit) {
      for (const text of texts) {
        const entries = byText.get(normalize(text));
        if (entries && entries.length) {
          report.textMatched += 1;
          hit = pickEntry(entries, mod.type);
          if (hit) break;
        }
      }
    }

    if (!hit) {
      report.missing += 1;
      if (report.samplesMissing.length < 25) {
        report.samplesMissing.push(`${file}:${key} [${mod.type}] ${texts[0]}`);
      }
      continue;
    }

    for (const text of texts) {
      const aliasKey = `${normalize(text)}|${hit.type}`;
      if (!aliases[aliasKey]) aliases[aliasKey] = { id: hit.id, text: hit.text, type: hit.type };
      else if (aliases[aliasKey].id !== hit.id) {
        aliases[aliasKey] = null;
        ambiguous.add(aliasKey);
        if (report.samplesGeneric.length < 10) {
          report.samplesGeneric.push(`${aliasKey}: ambiguous`);
        }
      }
    }
  }
}

report.aliases = Object.keys(aliases).filter((key) => aliases[key]).length;
report.ambiguous = ambiguous.size;
for (const key of ambiguous) delete aliases[key];
fs.writeFileSync(path.join(DATA, 'mod-aliases.json'), JSON.stringify(aliases) + '\n');
fs.writeFileSync(path.join(DATA, 'mod-audit.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
