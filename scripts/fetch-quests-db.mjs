import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Builds data/poe1-quests.json — every quest page's act, required flag, boss,
 * key items and the area links used by its steps.
 */

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TITLES = [
  'Enemy at the Gate', 'Mercy Mission', 'A Dirty Job', 'Breaking Some Eggs',
  'The Dweller of the Deep', 'The Way Forward', 'The Caged Brute',
  'The Marooned Mariner', "The Siren's Cadence",
  'Deal with the Bandits', 'The Bandit Lord Alira', 'The Bandit Lord Oak',
  'The Bandit Lord Kraityn', 'The Great White Beast', 'Intruders in Black',
  'Sharp and Cruel', 'Through Sacred Ground', 'The Root of the Problem',
  'Shadow of the Vaal',
  'Lost in Love', 'Sever the Right Hand', 'The Gemling Queen',
  "Victario's Secrets", 'The Ribbon Spool', 'Fiery Dust', 'A Swig of Hope',
  "Piety's Pets", 'A Fixture of Fate', 'Sceptre of God',
  'Breaking the Seal', 'An Indomitable Spirit', 'The King of Fury',
  'The King of Desire', 'Corpus Malachus', 'The Eternal Nightmare',
  'Return to Oriath', 'The Key to Freedom', 'In Service to Science',
  'Death to Purity', "The King's Feast", "Kitava's Torments", 'The Ravenous God',
  'Fallen from Grace', "Bestel's Epic", 'The Father of War', 'Essence of Umbra',
  'The Cloven One', 'The Puppet Mistress', 'The Brine King',
  'The Silver Locket', 'Essence of the Artist', 'Web of Secrets',
  'The Master of a Million Faces', 'In Memory of Greust', 'Queen of Despair',
  "Kishara's Star", 'Lighting the Way', 'The Mother of Spiders',
  'Essence of the Hag', 'Love is Dead', 'The Gemling Legion',
  'Reflection of Terror', 'The Wings of Vastiri', 'Lunar Eclipse',
  'Solar Eclipse', 'The Storm Blade', 'Fastis Fortuna',
  'The Ruler of Highgate', 'Queen of the Sands', 'Recurring Nightmare',
  'Safe Passage', 'Map to Tsoatha', 'No Love for Old Ghosts',
  "Vilenta's Vengeance", 'Death and Rebirth', 'An End to Hunger',
  'Toward the Future', 'Aiding an Archivist'
];

const strip = (value) =>
  String(value || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const rawField = (text, name) => {
  const match = new RegExp(`\\|${name}=([\\s\\S]*?)(?=\\n\\||\\n\\}\\})`).exec(text);
  return match ? match[1].trim() : '';
};

const field = (text, name) => {
  const raw = rawField(text, name);
  return raw ? strip(raw) : '';
};

const links = (value) => [...String(value).matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)].map((m) => m[1]);

async function fetchBatch(titles) {
  const url =
    'https://www.poewiki.net/api.php?action=query&prop=revisions&rvprop=content&rvslots=main' +
    '&format=json&formatversion=2&redirects=1&titles=' +
    encodeURIComponent(titles.join('|'));
  const response = await fetch(url);
  const json = await response.json();
  return json.query?.pages || [];
}

const quests = [];
for (let index = 0; index < TITLES.length; index += 20) {
  const batch = TITLES.slice(index, index + 20);
  const pages = await fetchBatch(batch.map((title) => title.replace(/ /g, '_')));
  for (const page of pages) {
    const text = page.revisions?.[0]?.slots?.main?.content || '';
    const act = Number((/\|act=(\d+)/.exec(text) || [])[1]) || null;
    const required = ((/\|required=([A-Za-z]+)/.exec(text) || [])[1] || '').toLowerCase() === 'yes';
    const start = field(text, 'start');
    const objective = field(text, 'objective');
    const completion = field(text, 'completion');
    const startRaw = rawField(text, 'start');
    const objectiveRaw = rawField(text, 'objective');
    const completionRaw = rawField(text, 'completion');
    quests.push({
      quest: page.title,
      act,
      required,
      boss: field(text, 'boss'),
      keyItem: field(text, 'key_item'),
      start,
      objective,
      completion,
      zoneLinks: [...new Set([...links(startRaw), ...links(objectiveRaw), ...links(completionRaw)])]
    });
  }
}

fs.writeFileSync(
  path.join(root, 'data', 'poe1-quests.json'),
  `${JSON.stringify({ source: 'https://www.poewiki.net/wiki/Quest', quests }, null, 2)}\n`,
  'utf8'
);
console.log('quests fetched:', quests.length);
