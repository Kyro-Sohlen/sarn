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

/* ---------- data sanity ---------- */
const objectives = data.acts.flatMap((act) => act.zones.flatMap((zone) => zone.objectives));
const ids = objectives.map((objective) => objective.id);
const skill = objectives.filter((objective) => objective.type === 'skill');
const trials = objectives.filter((objective) => objective.type === 'trial');
const labs = { normal: 0, cruel: 0, merciless: 0 };
for (const trial of trials) labs[trial.lab] += 1;
const skillPoints = skill.reduce((sum, objective) => sum + (/2 skill points/i.test(objective.text) ? 2 : 1), 0);

check('data: 10 acts', data.acts.length === 10, String(data.acts.length));
check('data: unique objective ids', new Set(ids).size === ids.length);
check('data: 22 skill-point quests', skill.length === 22, String(skill.length));
check('data: 24 skill points', skillPoints === 24, String(skillPoints));
check('data: normal trials = 6', labs.normal === 6, String(labs.normal));
check('data: cruel trials = 3', labs.cruel === 3, String(labs.cruel));
check('data: merciless trials = 3', labs.merciless === 3, String(labs.merciless));

/* ---------- log parsing ---------- */
const zoneLine = '2026/12/08 20:00:00 1 cffb06be [INFO Client 1] : You have entered The Flooded Depths.';
const levelLine = '2026/12/08 20:00:05 2 cffb06be [INFO Client 1] : Hero is now level 12';
const partyLine = '2026/12/08 20:00:06 3 cffb06be [INFO Client 1] : Friend has joined the area.';
const poe2Line = '2026/12/08 20:00:07 4 cffb06be [INFO Client 1] [SCENE] Set Source [The Coast]';

check('parse: zone', parseLogLine(zoneLine)?.zone === 'The Flooded Depths');
check('parse: level', parseLogLine(levelLine)?.name === 'Hero' && parseLogLine(levelLine)?.level === 12);

const classLine = '2026/12/08 20:00:05 2 cffb06be [INFO Client 1] : Kyhro (Warden) is now level 41';
check(
  'parse: class on level line',
  parseLogLine(classLine)?.name === 'Kyhro' &&
    parseLogLine(classLine)?.className === 'Warden' &&
    parseLogLine(classLine)?.level === 41
);
check('parse: party join ignored', parseLogLine(partyLine) === null);
check('parse: poe2 scene', parseLogLine(poe2Line)?.zone === 'The Coast');

/* ---------- tracker ---------- */
const dir = mkdtempSync(join(tmpdir(), 'sarn-campaign-'));
const storePath = join(dir, 'progress.json');
let tracker = new CampaignTracker({ storePath, campaign: data });

tracker.prime([zoneLine]);
check('prime: pending zone', tracker.state().pendingZone === 'The Flooded Depths');
tracker.applyLine(levelLine);
let state = tracker.state();
check('character: named from level line', state.character?.name === 'Hero');
check('character: adopts pending zone', state.zone?.name === 'The Flooded Depths');
check('here: dweller objective', state.here?.some((objective) => objective.id === 'a1-dweller'));
check('here: nothing ticked', state.here?.every((objective) => !objective.done));

tracker.toggle('a1-dweller', true);
state = tracker.state();
check('toggle: objective done', state.here?.find((objective) => objective.id === 'a1-dweller')?.done === true);

tracker.applyLine('2026/12/08 20:01:00 5 cffb06be [INFO Client 1] : You have entered The Lower Prison.');
state = tracker.state();
check('zone: here swaps to trial', state.here?.some((objective) => objective.id === 'a1-trial'));
check('forgotten: previous zone not repeated when done', !state.forgotten.some((objective) => objective.id === 'a1-dweller'));

tracker.applyLine('2026/12/08 20:02:00 6 cffb06be [INFO Client 1] : You have entered The Coast.');
state = tracker.state();
check('unknown zone: reason', state.reason === 'unknown-zone', state.reason);

// Position known again, later in the same act: the trial from the passed zone is missed.
tracker.applyLine('2026/12/08 20:02:10 6 cffb06be [INFO Client 1] : You have entered The Ship Graveyard Cave.');
state = tracker.state();
check('missed: trial from a passed zone in this act', state.forgotten.some((objective) => objective.id === 'a1-trial'));
check('next: after the current zone', state.next?.id === 'a2-trial-crypt' || state.next?.actId !== 'act1', state.next?.id);

// Level 40 in Act 4 Highgate: the first half is assumed done, act resolves to Act 4,
// and the next thing is Deshret's skill point (not an Act 9 objective).
const act4 = new CampaignTracker({ storePath: join(dir, 'progress-act4.json'), campaign: data });
act4.prime([
  '2026/12/08 20:20:00 30 cffb06be [INFO Client 30] : Kyhro is now level 40',
  '2026/12/08 20:21:00 31 cffb06be [INFO Client 30] : You have entered Highgate.'
]);
const act4State = act4.state();
check('act: level 40 Highgate is Act 4', act4State.zone?.actName === 'Act 4', act4State.zone?.actName);
check('missed: earlier acts assumed done at level 40', act4State.forgotten.length === 0, String(act4State.forgotten.length));
check('next: Deshret after Highgate', act4State.next?.id === 'a4-deshret', act4State.next?.id);

// Starting Sarn mid-campaign: one button marks everything before this area done.
check('catch-up: earlier objectives counted', act4State.earlierUndone > 0, String(act4State.earlierUndone));
const caughtUp = act4.completeBefore();
const afterCatchUp = act4.state();
check('catch-up: reported how many were added', caughtUp.ok && caughtUp.added > 0, JSON.stringify(caughtUp));
check('catch-up: nothing left before this area', afterCatchUp.earlierUndone === 0);
check('catch-up: next objective unchanged', afterCatchUp.next?.id === 'a4-deshret', afterCatchUp.next?.id);
check('catch-up: current area not force-completed', afterCatchUp.here?.every((objective) => !objective.done) === true);

// Act progression: once Act 2 is reached, unfinished Act 1 objectives are "forgotten",
// including quests in zones the player never entered.
tracker.applyLine('2026/12/08 20:02:30 8 cffb06be [INFO Client 1] : Hero is now level 25');
tracker.applyLine('2026/12/08 20:02:45 8 cffb06be [INFO Client 1] : You have entered The Western Forest.');
state = tracker.state();
check('act: zone resolves to Act 2', state.zone?.actName === 'Act 2', state.zone?.actName);
check('missed: earlier trial in this act', state.forgotten.some((objective) => objective.id === 'a2-trial-crypt'));
check('missed: earlier acts are history, not a to-do', !state.forgotten.some((objective) => objective.actId === 'act1'));
check('next: Wetlands bandits after Western Forest', state.next?.id === 'a2-bandits', state.next?.id);

// Repeated zone names: level 60 means the Act 6 Lower Prison, not Act 1.
const lateStore = join(dir, 'progress-late.json');
const late = new CampaignTracker({ storePath: lateStore, campaign: data });
late.prime([
  '2026/12/08 21:00:00 20 cffb06be [INFO Client 20] : Late is now level 60',
  '2026/12/08 21:01:00 21 cffb06be [INFO Client 20] : You have entered The Lower Prison.'
]);
const lateState = late.state();
check('act: second-half repeated zone', lateState.zone?.actName === 'Act 6', lateState.zone?.actName);
check(
  'act: cruel trial for the second half',
  lateState.here?.some((objective) => objective.id === 'a6-trial-cruel')
);

const altLine = '2026/12/08 20:03:00 7 cffb06be [INFO Client 1] : Alt is now level 3';
tracker.applyLine(altLine);
state = tracker.state();
check('character: new name switches', state.character?.name === 'Alt');
check('character: both stored', state.characters.length === 2, String(state.characters.length));
check('character: per-character progress isolated', !state.here?.some((objective) => objective.done));

tracker.setActive(state.characters.find((character) => character.name === 'Hero').id);
check('character: switch back', tracker.state().character?.name === 'Hero');

// Persistence: a second instance sees the same store.
const reloaded = new CampaignTracker({ storePath, campaign: data });
check('persistence: active character', reloaded.state().character?.name === 'Hero');
check('persistence: done objective', reloaded.state().character?.done === 1);

tracker = reloaded;
const altId = tracker.state().characters.find((character) => character.name === 'Alt').id;
tracker.deleteCharacter(altId);
check('delete: character removed', tracker.state().characters.length === 1);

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

// Partial line: hold the newline back, then complete it.
appendFileSync(logPath, '2026/12/08 20:11:00 10 cffb06be [INFO Client 1] : You have entered The Clim', 'utf8');
await new Promise((resolve) => setTimeout(resolve, 200));
check('watcher: partial line not emitted', !seen.lines.some((line) => line.includes('The Clim')));
appendFileSync(logPath, 'b.\n', 'utf8');
await waitFor(() => seen.lines.some((line) => line.includes('The Climb')), 'partial completion');

// Truncation: the player cleared the log.
writeFileSync(logPath, '2026/12/08 20:12:00 11 cffb06be [INFO Client 1] : You have entered The Coast.\n', 'utf8');
await waitFor(() => seen.resets > 0, 'truncation reset');
appendFileSync(logPath, '2026/12/08 20:13:00 12 cffb06be [INFO Client 1] : You have entered The Ledge.\n', 'utf8');
await waitFor(() => seen.lines.some((line) => line.includes('The Ledge')), 'line after truncation');

watcher.stop();
rmSync(dir, { recursive: true, force: true });

console.log(`campaign:   10 acts · ${objectives.length} objectives · ${skillPoints} skill points`);
console.log(`trials:     ${labs.normal}/${labs.cruel}/${labs.merciless} · labs: ${data.labs.length}`);
console.log(`watcher:    prime ${seen.prime} · lines ${seen.lines.length} · resets ${seen.resets}`);
console.log(`problems:   ${problems.length}`);
for (const problem of problems) console.log(`  ! ${problem}`);
process.exit(problems.length ? 1 : 0);
