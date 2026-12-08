import { readFileSync, writeFileSync, mkdtempSync, rmSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { CampaignTracker, parseLogLine } = require('../src/main/game/campaign-tracker');
const { ClientLogWatcher } = require('../src/main/game/log-watcher');

const problems = [];
const check = (label, condition, detail = '') => {
  if (!condition) problems.push(`${label}${detail ? ` (${detail})` : ''}`);
};

const data = JSON.parse(readFileSync(new URL('../data/poe1-campaign.json', import.meta.url), 'utf8'));
const wikiRewards = JSON.parse(readFileSync(new URL('../data/poe1-wiki-rewards.json', import.meta.url), 'utf8'));
const wikiQuests = JSON.parse(readFileSync(new URL('../data/poe1-quests.json', import.meta.url), 'utf8'));
const objectives = data.acts.flatMap((act) => act.zones.flatMap((zone) => zone.objectives));
const ids = objectives.map((objective) => objective.id);
const skill = objectives.filter((objective) => objective.type === 'skill');
const respecPoints = objectives.reduce((sum, objective) => {
  const match = /(\d+) respec points?/.exec(objective.text);
  return sum + (match ? Number(match[1]) : 0);
}, 0);
const skillPoints = skill.reduce((sum, objective) => {
  const match = /(\d+) skill points?/.exec(objective.text);
  return sum + (match ? Number(match[1]) : 1);
}, 0);
const trials = objectives.filter((objective) => objective.type === 'trial');
const labs = {
  normal: trials.filter((objective) => objective.lab === 'normal').length,
  cruel: trials.filter((objective) => objective.lab === 'cruel').length,
  merciless: trials.filter((objective) => objective.lab === 'merciless').length
};
const zoneCount = data.acts.reduce((sum, act) => sum + act.zones.length, 0);

/* ---------- data ---------- */
check('data: 10 acts', data.acts.length === 10, String(data.acts.length));
check('data: wiki quest database has 78 entries', wikiQuests.quests.length === 78, String(wikiQuests.quests.length));
check('rewards: wiki lists 23 skill quests', wikiRewards.skillQuests.length === 23);
check('rewards: wiki totals 24 skill points', wikiRewards.totals.skill === 24, String(wikiRewards.totals.skill));
check('rewards: wiki lists 10 respec quests', wikiRewards.respecQuests.length === 10);
check('rewards: wiki totals 20 respec points', wikiRewards.totals.respec === 20, String(wikiRewards.totals.respec));
check('rewards: tracker matches the wiki skill total', skillPoints === wikiRewards.totals.skill, String(skillPoints));
check('rewards: tracker matches the wiki respec total', respecPoints === wikiRewards.totals.respec, String(respecPoints));
check('data: campaigns have 150+ zones', zoneCount >= 150, String(zoneCount));
check('data: unique objective ids', new Set(ids).size === ids.length);
check('data: 24 skill points', skillPoints === 24, String(skillPoints));
check('data: 23 skill-point quests', skill.length === 23, String(skill.length));
check('data: 20 respec points', respecPoints === 20, String(respecPoints));
check(
  'data: bandit quest is one point',
  objectives.some((objective) => /bandit/i.test(objective.text) && /1 skill point/.test(objective.text))
);
check(
  'data: Through Sacred Ground grants a skill point',
  objectives.some((objective) => /Through Sacred Ground/.test(objective.text) && objective.type === "skill")
);
check(
  'data: Malachai grants no skill point',
  objectives.some((objective) => /Defeat Malachai/.test(objective.text)) &&
    !objectives.some((objective) => /Defeat Malachai/.test(objective.text) && /skill point/.test(objective.text))
);
check('data: normal trials = 6', labs.normal === 6, String(labs.normal));
check('data: cruel trials = 3', labs.cruel === 3, String(labs.cruel));
check('data: merciless trials = 3', labs.merciless === 3, String(labs.merciless));
check('data: three labs', objectives.filter((objective) => objective.type === 'lab').length === 3);
check(
  'data: every act has a main objective',
  data.acts.every((act) =>
    act.zones.some((zone) => zone.objectives.some((objective) => !objective.optional))
  )
);
check(
  'data: every objective belongs to a zone',
  data.acts.every((act) =>
    act.zones.every((zone) =>
      zone.objectives.every((objective) => !objective.zone || objective.zone === zone.name)
    )
  )
);
check(
  "data: Kaom's Stronghold lists Kaom",
  data.acts[3].zones.some(
    (zone) => /kaom/i.test(zone.name) && zone.objectives.some((objective) => /Kaom/i.test(objective.text))
  )
);

/* ---------- log parsing ---------- */
const zoneLine = '2026/12/08 20:00:00 1 cffb06be [INFO Client 1] : You have entered The Flooded Depths.';
const levelLine = '2026/12/08 20:00:05 2 cffb06be [INFO Client 1] : Hero is now level 12';
const classLine = '2026/12/08 20:00:05 2 cffb06be [INFO Client 1] : Kyhro (Warden) is now level 41';
const partyLine = '2026/12/08 20:00:06 3 cffb06be [INFO Client 1] : Friend has joined the area.';
const poe2Line = '2026/12/08 20:00:07 4 cffb06be [INFO Client 1] [SCENE] Set Source [The Coast]';

check('parse: zone', parseLogLine(zoneLine)?.zone === 'The Flooded Depths');
check('parse: level', parseLogLine(levelLine)?.name === 'Hero' && parseLogLine(levelLine)?.level === 12);
check(
  'parse: class on level line',
  parseLogLine(classLine)?.name === 'Kyhro' &&
    parseLogLine(classLine)?.className === 'Warden' &&
    parseLogLine(classLine)?.level === 41
);
check('parse: party join ignored', parseLogLine(partyLine) === null);
check('parse: poe2 scene', parseLogLine(poe2Line)?.zone === 'The Coast');
check(
  'parse: passive point line',
  parseLogLine('2026/12/08 21:30:33 1 a [INFO Client 1] : You have received a Passive Skill Point.')
    ?.type === 'points'
);
check(
  'parse: NPC dialogue',
  parseLogLine(
    "2026/12/08 22:28:35 1 a [INFO Client 1] Piety: You've just earned yourself some bigger prey, huntress."
  )?.speaker === 'Piety'
);

/* ---------- tracker: act 1 → act 2 ---------- */
const dir = mkdtempSync(join(tmpdir(), 'sarn-campaign-'));
const storePath = join(dir, 'progress.json');
const tracker = new CampaignTracker({ storePath, campaign: data });

tracker.prime([zoneLine]);
check('prime: pending zone', tracker.state().pendingZone === 'The Flooded Depths');
tracker.applyLine(levelLine);
let state = tracker.state();
check('character: named from level line', state.character?.name === 'Hero');
check('character: adopts pending zone', state.zone?.name === 'The Flooded Depths');
check('here: dweller objective', state.here?.some((objective) => /Dweller/.test(objective.text)));
check('here: nothing ticked', state.here?.every((objective) => !objective.done));

const dweller = state.here.find((objective) => /Dweller/.test(objective.text));
tracker.toggle(dweller.id, true);
state = tracker.state();
check('toggle: objective done', state.here?.find((objective) => objective.id === dweller.id)?.done === true);

tracker.applyLine('2026/12/08 20:01:00 5 cffb06be [INFO Client 1] : You have entered The Lower Prison.');
state = tracker.state();
check('zone: here swaps to trial', state.here?.some((objective) => objective.type === 'trial'));

tracker.applyLine('2026/12/08 20:02:00 6 cffb06be [INFO Client 1] : You have entered The Coast.');
state = tracker.state();
check('known zone without tasks: no here rows', state.reason === null && (state.here || []).length === 0);

tracker.applyLine('2026/12/08 20:02:05 6 cffb06be [INFO Client 1] : You have entered Somewhere Unlisted.');
state = tracker.state();
check('unknown zone: reason', state.reason === 'unknown-zone', state.reason);

tracker.applyLine(
  '2026/12/08 20:02:10 6 cffb06be [INFO Client 1] : You have entered The Ship Graveyard Cave.'
);
state = tracker.state();
check('here: Fairgraves quest', state.here?.some((objective) => /Fairgraves/.test(objective.text)));
check('missed: trial from a passed zone in this act', state.forgotten.some((objective) => objective.type === 'trial'));
check('next: Merveil after the cave', state.next && /Merveil/.test(state.next.text), state.next?.text);

tracker.applyLine('2026/12/08 20:02:30 8 cffb06be [INFO Client 1] : Hero is now level 25');
tracker.applyLine('2026/12/08 20:02:45 8 cffb06be [INFO Client 1] : You have entered The Western Forest.');
state = tracker.state();
check('act: zone resolves to Act 2', state.zone?.actName === 'Act 2', state.zone?.actName);
check('missed: earlier trial in this act', state.forgotten.some((objective) => objective.type === 'trial'));
check('missed: earlier acts are history, not a to-do', !state.forgotten.some((objective) => objective.actId === 'act1'));
check('next: Weaver after Western Forest', state.next && /Weaver/.test(state.next.text), state.next?.text);

/* ---------- tracker: Act 4, Kaom, catch-up ---------- */
const act4 = new CampaignTracker({ storePath: join(dir, 'progress-act4.json'), campaign: data });
act4.prime([
  '2026/12/08 20:20:00 30 cffb06be [INFO Client 30] : Kyhro is now level 40',
  '2026/12/08 20:21:00 31 cffb06be [INFO Client 30] : You have entered Highgate.'
]);
let act4State = act4.state();
check('act: level 40 Highgate is Act 4', act4State.zone?.actName === 'Act 4', act4State.zone?.actName);
check('missed: earlier acts assumed done at level 40', act4State.forgotten.length === 0, String(act4State.forgotten.length));
check('next: Voll after Highgate', act4State.next && /Voll/.test(act4State.next.text), act4State.next?.text);

act4.applyLine("2026/12/08 20:22:00 32 cffb06be [INFO Client 30] : You have entered Kaom's Stronghold.");
act4State = act4.state();
check('here: Kaom objective', act4State.here?.some((objective) => /Kaom/.test(objective.text)));
check('next: Daresso after Kaom', act4State.next && /Daresso/.test(act4State.next.text), act4State.next?.text);

check('catch-up: earlier objectives counted', act4State.earlierUndone > 0, String(act4State.earlierUndone));
const caughtUp = act4.completeBefore();
const afterCatchUp = act4.state();
check('catch-up: reported how many were added', caughtUp.ok && caughtUp.added > 0, JSON.stringify(caughtUp));
check('catch-up: nothing left before this area', afterCatchUp.earlierUndone === 0);
check('catch-up: current area not force-completed', afterCatchUp.here?.every((objective) => !objective.done) === true);

/* ---------- auto proofs ---------- */
const proof = new CampaignTracker({ storePath: join(dir, 'progress-proof.json'), campaign: data });
proof.prime([
  '2026/12/08 20:30:00 40 cffb06be [INFO Client 40] : Proofer is now level 40',
  '2026/12/08 20:31:00 41 cffb06be [INFO Client 40] : You have entered The Grand Arena.'
]);
proof.applyLine('2026/12/08 20:32:00 42 cffb06be [INFO Client 40] : You have entered The Belly of the Beast Level 1.');
let proofState = proof.state();
check('proof: Eyes quest steps auto-done', proofState.character?.auto >= 3, String(proofState.character?.auto));

const daressoId = objectives.find((objective) => /Kill Daresso/.test(objective.text)).id;
proof.toggle(daressoId, false);
check('proof: untick sticks', proof.state().character.done === proofState.character.done - 1);
proof.applyLine('2026/12/08 20:33:00 43 cffb06be [INFO Client 40] : You have entered The Belly of the Beast Level 1.');
check(
  'proof: re-entering the proof zone does not re-tick',
  proof.state().character.done === proofState.character.done - 1
);

const transition = new CampaignTracker({ storePath: join(dir, 'progress-transition.json'), campaign: data });
transition.prime([
  '2026/12/08 20:40:00 50 cffb06be [INFO Client 50] : Mover is now level 13',
  '2026/12/08 20:41:00 51 cffb06be [INFO Client 50] : You have entered The Southern Forest.'
]);
check('proof: act transition marks the act boss', transition.state().character?.auto >= 1);

/* ---------- tracker: second half repeated zone ---------- */
const late = new CampaignTracker({ storePath: join(dir, 'progress-late.json'), campaign: data });
late.prime([
  '2026/12/08 21:00:00 20 cffb06be [INFO Client 20] : Late is now level 60',
  '2026/12/08 21:01:00 21 cffb06be [INFO Client 20] : You have entered The Lower Prison.'
]);
const lateState = late.state();
check('act: second-half repeated zone', lateState.zone?.actName === 'Act 6', lateState.zone?.actName);
check(
  'act: cruel trial for the second half',
  lateState.here?.some((objective) => objective.type === 'trial' && objective.lab === 'cruel')
);

/* ---------- persistence, characters ---------- */
const altLine = '2026/12/08 21:02:00 22 cffb06be [INFO Client 1] : Alt is now level 3';
tracker.applyLine(altLine);
state = tracker.state();
check('character: new name switches', state.character?.name === 'Alt');
check('character: both stored', state.characters.length === 2, String(state.characters.length));
check('character: per-character progress isolated', !state.here?.some((objective) => objective.done));

tracker.setActive(state.characters.find((character) => character.name === 'Hero').id);
check('character: switch back', tracker.state().character?.name === 'Hero');

const reloaded = new CampaignTracker({ storePath, campaign: data });
check('persistence: active character', reloaded.state().character?.name === 'Hero');
check('persistence: ticked objective survives', reloaded.state().character?.done >= 1);

const altId = reloaded.state().characters.find((character) => character.name === 'Alt').id;
reloaded.deleteCharacter(altId);
check('delete: character removed', reloaded.state().characters.length === 1);

/* ---------- dialogue + points auto ---------- */
const harvest = new CampaignTracker({ storePath: join(dir, 'harvest.json'), campaign: data });
harvest.prime([
  '2026/12/08 22:20:00 60 cffb06be [INFO Client 60] : Hunter is now level 42',
  '2026/12/08 22:21:00 61 cffb06be [INFO Client 60] : You have entered The Harvest.'
]);
let harvestState = harvest.state();
check(
  'harvest: Piety and the three organ bosses are separate steps',
  harvestState.here?.some((objective) => /Defeat Piety/.test(objective.text)) &&
    harvestState.here?.some((objective) => /Doedre.*Lungs/.test(objective.text)) &&
    harvestState.here?.some((objective) => /Maligaro.*Heart/.test(objective.text)) &&
    harvestState.here?.some((objective) => /Shavronne.*Entrails/.test(objective.text)) &&
    harvestState.here?.some((objective) => /Deliver the organs/.test(objective.text)) &&
    !harvestState.here?.some((objective) => /Defeat Malachai/.test(objective.text))
);
check(
  'black core: Malachai is fought there',
  data.acts[3].zones.some(
    (zone) => zone.name === 'The Black Core' && zone.objectives.some((objective) => /Defeat Malachai/.test(objective.text))
  )
);
harvest.applyLine(
  "2026/12/08 22:22:00 62 cffb06be [INFO Client 60] Piety: You've just earned yourself some bigger prey, huntress."
);
harvestState = harvest.state();
check(
  'harvest: Piety auto-ticks from her line',
  harvestState.here?.find((objective) => /Defeat Piety/.test(objective.text))?.done === true
);
harvest.applyLine(
  '2026/12/08 22:23:00 63 cffb06be [INFO Client 60] Maligaro, the Inquisitor: You have murdered... an artist...'
);
harvestState = harvest.state();
check(
  'harvest: Maligaro death line ticks the Heart',
  harvestState.here?.find((objective) => /Maligaro.*Heart/.test(objective.text))?.done === true
);
check(
  'harvest: remaining organ steps still open',
  harvestState.here?.filter((objective) => /Doedre|Shavronne/.test(objective.text) && !objective.done).length === 2
);

harvest.applyLine(
  '2026/12/08 22:24:00 64 cffb06be [INFO Client 60] Mora of Umbra: So ends a traitor. When Umbra fell, where was she but obediently coiled at the foot of her liege?'
);
harvest.applyLine(
  '2026/12/08 22:25:00 65 cffb06be [INFO Client 60] Mora of Umbra: Doedre dies... but the noxious brood who took her name remains.'
);
harvestState = harvest.state();
check(
  'harvest: Mora lines tick Shavronne and Doedre',
  harvestState.here?.find((objective) => /Shavronne/.test(objective.text))?.done === true &&
    harvestState.here?.find((objective) => /Doedre/.test(objective.text))?.done === true
);
check(
  'harvest: only the organ hand-in remains',
  harvestState.here?.filter((objective) => !objective.done).length === 1 &&
    harvestState.here?.find((objective) => !objective.done)?.text.includes('Deliver the organs')
);

const pointTracker = new CampaignTracker({ storePath: join(dir, 'points.json'), campaign: data });
pointTracker.prime([
  '2026/12/08 22:30:00 70 cffb06be [INFO Client 70] : Pointed is now level 40',
  '2026/12/08 22:31:00 71 cffb06be [INFO Client 70] : You have entered Highgate.'
]);
pointTracker.applyLine(
  '2026/12/08 22:32:00 72 cffb06be [INFO Client 70] : You have received a Passive Skill Point.'
);
pointTracker.applyLine(
  '2026/12/08 22:33:00 73 cffb06be [INFO Client 70] : You have entered The Mines Level 2.'
);
const pointState = pointTracker.state();
const deshret = pointState.here?.find((objective) => /Deshret/.test(objective.text));
check('points: skill quest auto-ticks', deshret?.done === true);
check('points: marked auto', deshret?.auto === true);

/* ---------- /passives output ---------- */
const passives = new CampaignTracker({ storePath: join(dir, 'passives.json'), campaign: data });
passives.prime([
  '2026/12/08 22:50:00 80 cffb06be [INFO Client 80] : Passive is now level 10',
  '2026/12/08 22:51:00 81 cffb06be [INFO Client 80] : You have entered The Flooded Depths.'
]);
check(
  'parse: /passives quest line',
  parseLogLine(
    '2026/12/08 22:52:00 82 cffb06be [INFO Client 80] : (1 from The Dweller of the Deep)'
  )?.type === 'passive-quest'
);
passives.applyLine(
  '2026/12/08 22:52:00 82 cffb06be [INFO Client 80] : (1 from The Dweller of the Deep)'
);
const passivesState = passives.state();
check(
  'passives: Dweller auto-ticks',
  passivesState.here?.find((objective) => /Dweller/.test(objective.text))?.done === true &&
    passivesState.here?.find((objective) => /Dweller/.test(objective.text))?.auto === true
);

const finale = new CampaignTracker({ storePath: join(dir, 'finale.json'), campaign: data });
finale.prime([
  '2026/12/08 22:55:00 90 cffb06be [INFO Client 90] : Finale is now level 70',
  "2026/12/08 22:56:00 91 cffb06be [INFO Client 90] : You have entered Kitava's Arena."
]);
finale.applyLine(
  '2026/12/08 22:57:00 92 cffb06be [INFO Client 90] : (2 from An End to Hunger)'
);
check(
  'passives: An End to Hunger auto-ticks',
  finale.state().here?.find((objective) => /Kill Kitava/.test(objective.text))?.done === true
);

/* ---------- watcher ---------- */
const logPath = join(dir, 'Client.txt');
writeFileSync(logPath, `${levelLine}\n${zoneLine}\n`, 'utf8');

const seen = { prime: 0, lines: [], resets: 0, status: [] };
const watcher = new ClientLogWatcher({ pollMs: 40 });
watcher.on('prime', (lines) => {
  seen.prime += 1;
  seen.primeLines = lines;
});
watcher.on('line', (line) => seen.lines.push(line));
watcher.on('reset', () => {
  seen.resets += 1;
});
watcher.on('status', (status) => seen.status.push(status));

const waitFor = async (predicate, label, timeout = 3000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  problems.push(`watcher: timeout waiting for ${label}`);
  return false;
};

watcher.start(logPath);
await waitFor(() => seen.prime > 0, 'prime');
check('watcher: prime reads tail', (seen.primeLines || []).some((line) => line.includes('You have entered')));

appendFileSync(logPath, '2026/12/08 20:10:00 9 cffb06be [INFO Client 1] : You have entered The Coast.\n', 'utf8');
await waitFor(() => seen.lines.some((line) => line.includes('The Coast')), 'append');

appendFileSync(logPath, '2026/12/08 20:11:00 10 cffb06be [INFO Client 1] : You have entered The Clim', 'utf8');
await new Promise((resolve) => setTimeout(resolve, 200));
check('watcher: partial line not emitted', !seen.lines.some((line) => line.includes('The Clim')));
appendFileSync(logPath, 'b.\n', 'utf8');
await waitFor(() => seen.lines.some((line) => line.includes('The Climb')), 'partial completion');

writeFileSync(logPath, '2026/12/08 20:12:00 11 cffb06be [INFO Client 1] : You have entered The Coast.\n', 'utf8');
await waitFor(() => seen.resets > 0, 'truncation reset');
appendFileSync(logPath, '2026/12/08 20:13:00 12 cffb06be [INFO Client 1] : You have entered The Ledge.\n', 'utf8');
await waitFor(() => seen.lines.some((line) => line.includes('The Ledge')), 'line after truncation');

watcher.stop();
rmSync(dir, { recursive: true, force: true });

console.log(`campaign:   ${data.acts.length} acts · ${zoneCount} zones · ${objectives.length} objectives`);
console.log(`points:     ${skillPoints} skill points · trials ${labs.normal}/${labs.cruel}/${labs.merciless} · labs ${data.labs.length}`);
console.log(`watcher:    prime ${seen.prime} · lines ${seen.lines.length} · resets ${seen.resets}`);
console.log(`problems:   ${problems.length}`);
for (const problem of problems) console.log(`  ! ${problem}`);
process.exit(problems.length ? 1 : 0);
