import { writeFileSync } from 'node:fs';

/**
 * Fetch completion dialogue for every quest from the PoE Wiki API.
 * Output: data/poe1-quest-dialogue.json
 *
 * The wiki's Walkthrough sections quote the NPC lines that play on completion
 * (usually the final NPC quote before "Quest rewards"). Client.txt logs the same
 * lines as `Speaker: text`, which makes them usable as progress triggers.
 */

const QUESTS = [
  ['Enemy at the Gate', 1], ['Mercy Mission', 1], ['A Dirty Job', 1], ['Breaking Some Eggs', 1],
  ['The Dweller of the Deep', 1], ['The Way Forward', 1], ['The Caged Brute', 1],
  ['The Marooned Mariner', 1], ["The Siren's Cadence", 1],
  ['Deal with the Bandits', 2], ['The Bandit Lord Alira', 2], ['The Bandit Lord Oak', 2],
  ['The Bandit Lord Kraityn', 2], ['The Great White Beast', 2], ['Intruders in Black', 2],
  ['Sharp and Cruel', 2], ['Through Sacred Ground', 2], ['The Root of the Problem', 2],
  ['Shadow of the Vaal', 2],
  ['Lost in Love', 3], ['Sever the Right Hand', 3], ['The Gemling Queen', 3],
  ["Victario's Secrets", 3], ['The Ribbon Spool', 3], ['Fiery Dust', 3], ['A Swig of Hope', 3],
  ["Piety's Pets", 3], ['A Fixture of Fate', 3], ['Sceptre of God', 3],
  ['Breaking the Seal', 4], ['An Indomitable Spirit', 4], ['The King of Fury', 4],
  ['The King of Desire', 4], ['Corpus Malachus', 4], ['The Eternal Nightmare', 4],
  ['Return to Oriath', 5], ['The Key to Freedom', 5], ['In Service to Science', 5],
  ['Death to Purity', 5], ["The King's Feast", 5], ["Kitava's Torments", 5], ['The Ravenous God', 5],
  ['Fallen from Grace', 6], ["Bestel's Epic", 6], ['The Father of War', 6], ['Essence of Umbra', 6],
  ['The Cloven One', 6], ['The Puppet Mistress', 6], ['The Brine King', 6],
  ['The Silver Locket', 7], ['Essence of the Artist', 7], ['Web of Secrets', 7],
  ['The Master of a Million Faces', 7], ['In Memory of Greust', 7], ['Queen of Despair', 7],
  ["Kishara's Star", 7], ['Lighting the Way', 7], ['The Mother of Spiders', 7],
  ['Essence of the Hag', 8], ['Love is Dead', 8], ['The Gemling Legion', 8],
  ['Reflection of Terror', 8], ['The Wings of Vastiri', 8], ['Lunar Eclipse', 8],
  ['Solar Eclipse', 8], ['The Storm Blade', 9], ['Fastis Fortuna', 9],
  ['The Ruler of Highgate', 9], ['Queen of the Sands', 9], ['Recurring Nightmare', 9],
  ['Safe Passage', 10], ['Map to Tsoatha', 10], ['No Love for Old Ghosts', 10],
  ["Vilenta's Vengeance", 10], ['Death and Rebirth', 10], ['An End to Hunger', 10],
  ['Toward the Future', 10], ['Aiding an Archivist', 10]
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
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

const field = (wikitext, name) => {
  const match = new RegExp(`\\|${name}=([\\s\\S]*?)(?=\\n\\||\\n\\}\\})`).exec(wikitext);
  return match ? strip(match[1]) : '';
};

async function fetchBatch(titles) {
  const url =
    'https://www.poewiki.net/api.php?action=query&prop=revisions&rvprop=content&rvslots=main' +
    '&format=json&formatversion=2&redirects=1&titles=' +
    encodeURIComponent(titles.join('|'));
  const response = await fetch(url);
  const json = await response.json();
  return json.query?.pages || [];
}

const results = [];

for (let index = 0; index < QUESTS.length; index += 20) {
  const batch = QUESTS.slice(index, index + 20);
  const pages = await fetchBatch(batch.map(([title]) => title.replace(/ /g, '_')));
  for (const page of pages) {
    const wikitext = page.revisions?.[0]?.slots?.main?.content || '';
    const act = Number((/\|act=(\d+)/.exec(wikitext) || [])[1]) || null;
    const boss = field(wikitext, 'boss');
    const objective = field(wikitext, 'objective');
    const completion = field(wikitext, 'completion');

    // Stop at the next level-2 heading only; step headings use === and must stay inside.
    const walkthrough = (/==\s*Walkthrough\s*==([\s\S]*?)(?=\n==[^=]|$)/.exec(wikitext) || [])[1] || '';
    const quotes = [];
    const quoteRe = /'''\s*\[\[([^\]|]+)(?:\|[^\]]+)?\]\]\s*:?\s*'''\s*(?:''|“)?([\s\S]*?)(?:''|”)?(?=\n\n|\n'''|\n==|$)/g;
    let match;
    while ((match = quoteRe.exec(walkthrough)) !== null) {
      const speaker = strip(match[1]).split('#')[0].trim();
      const text = strip(match[2]).replace(/^''+|''+$/g, '').trim();
      if (!speaker || text.length < 12) continue;
      quotes.push({ speaker, text });
    }

    if (!quotes.length) continue;
    const bossFirst = boss.split(',')[0].trim();
    const npcQuotes = quotes.filter(
      (quote) => quote.speaker !== bossFirst && !/^(Exile|Player|You)$/i.test(quote.speaker)
    );
    if (!npcQuotes.length) continue;

    // Prefer the quote from the NPC named in the completion step ("Talk to X").
    const completionNpc = (/\[\[([^\]|]+)/.exec(completion || '') || [])[1] || null;
    let completionQuote = null;
    if (completionNpc) {
      const anchor = walkthrough.lastIndexOf(completionNpc);
      if (anchor >= 0) {
        completionQuote =
          quotes.find(
            (quote) =>
              quote.speaker.toLowerCase() === completionNpc.toLowerCase() &&
              walkthrough.indexOf(quote.text, anchor) >= 0
          ) || null;
      }
    }
    completionQuote = completionQuote || npcQuotes[npcQuotes.length - 1];

    results.push({
      quest: page.title,
      act,
      boss,
      objective,
      completion,
      speaker: completionQuote.speaker,
      quote: completionQuote.text
    });
  }
}

writeFileSync(
  new URL('../data/poe1-quest-dialogue.json', import.meta.url),
  `${JSON.stringify(results, null, 2)}\n`,
  'utf8'
);

console.log('quests with completion dialogue:', results.length, '/', QUESTS.length);
for (const entry of results.slice(0, 12)) {
  console.log(`A${entry.act} ${entry.quest} | ${entry.speaker}: ${entry.quote.slice(0, 90)}`);
}
