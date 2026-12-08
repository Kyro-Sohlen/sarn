import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Regenerates data/poe1-wiki-rewards.json from the PoE Wiki's canonical reward
 * sections. The Cargo API is currently erroring, so this parses the rendered
 * wikitext tables via the normal MediaWiki API instead.
 *
 * https://www.poewiki.net/wiki/Passive_skill#Passive_skill_points_as_quest_rewards
 * https://www.poewiki.net/wiki/Passive_skill#Passive_skill_refund_points_as_quest_rewards
 */

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const url =
  'https://www.poewiki.net/api.php?action=parse&page=Passive_skill&prop=wikitext&format=json&formatversion=2';

const response = await fetch(url);
const json = await response.json();
if (!json.parse) throw new Error('wiki response missing parse');
const text = json.parse.wikitext;

const startSkill = text.indexOf('Passive skill points as quest rewards');
const startRefund = text.indexOf('Passive skill refund points as quest rewards');
const startVendors = text.indexOf('Passive skill respecialisation from vendors');
if (startSkill < 0 || startRefund < 0) throw new Error('reward sections not found');

const skillSection = text.slice(startSkill, startRefund);
const refundSection = text.slice(startRefund, startVendors);

const skillQuests = [];
const rowPattern = /\[\[Act (\d+)\]\]\s*\n\|\s*\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
let match;
while ((match = rowPattern.exec(skillSection)) !== null) {
  const quest = match[2].trim();
  if (skillQuests.some((entry) => entry.quest === quest)) continue;
  skillQuests.push({
    quest,
    act: Number(match[1]),
    // Everything in this table is +1 except the Act 10 finale, which is +2.
    points: /An End to Hunger/i.test(quest) ? 2 : 1
  });
}

const respecQuests = [];
const respecPattern = /^\*\s*Act (\d+):\s*\[\[([^\]|]+)(?:\|[^\]]+)?\]\]\s*\(\+(\d+)\)/gm;
while ((match = respecPattern.exec(refundSection)) !== null) {
  respecQuests.push({ quest: match[2].trim(), act: Number(match[1]), points: Number(match[3]) });
}

const totalSkill = skillQuests.reduce((sum, entry) => sum + entry.points, 0);
const totalRespec = respecQuests.reduce((sum, entry) => sum + entry.points, 0);

const data = {
  source: 'https://www.poewiki.net/wiki/Passive_skill',
  fetched: new Date().toISOString().slice(0, 10),
  skillQuests,
  respecQuests,
  totals: { skill: totalSkill, respec: totalRespec }
};

fs.writeFileSync(path.join(root, 'data', 'poe1-wiki-rewards.json'), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
console.log(`skill quests ${skillQuests.length} (+${totalSkill} points) | respec quests ${respecQuests.length} (+${totalRespec})`);
