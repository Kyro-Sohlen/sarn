import { esc } from '../lib.js';

const TYPE_LABEL = {
  skill: 'skill point',
  trial: 'trial',
  lab: 'lab',
  respec: 'respec',
  quest: 'quest',
  pantheon: 'pantheon'
};

function empty(text) {
  return `<div class="empty"><span class="small">${esc(text)}</span></div>`;
}

function objectiveMeta(objective, showZone = false) {
  const bits = [];
  if (objective.type && objective.type !== 'quest') bits.push(TYPE_LABEL[objective.type] || objective.type);
  if (objective.lab) bits.push(`${objective.lab} lab`);
  if (objective.optional) bits.push('optional');
  if (showZone) {
    bits.unshift([objective.actName, objective.zone].filter(Boolean).join(' · '));
  }
  return bits.filter(Boolean).join(' · ');
}

function objectiveLine(objective, { showZone = false } = {}) {
  const meta = objectiveMeta(objective, showZone);
  return `
    <li class="guide-objective">
      <span class="guide-dot" aria-hidden="true"></span>
      <div class="guide-objective-body">
        <span class="guide-objective-text">${esc(objective.text)}</span>
        ${meta ? `<span class="guide-objective-meta">${esc(meta)}</span>` : ''}
      </div>
    </li>`;
}

function areaCard(tracker) {
  const active = tracker.character;
  const zone = tracker.zone;
  const areaName = (zone && zone.name) || tracker.pendingZone || 'Waiting for an area…';
  const unknown = Boolean(zone && zone.known === false);
  const hideout = /Hideout$/i.test(areaName);
  const map = /(?:^|\s)Map$/i.test(areaName) || /Maven's Invitation/i.test(areaName);
  const actName = hideout
    ? 'Hideout'
    : map
      ? 'Atlas'
      : (zone && zone.actName) || (unknown ? 'Area' : 'Campaign');
  const here = Array.isArray(tracker.here) ? tracker.here : [];
  const next = tracker.next;
  const charLine = active
    ? [active.name, active.level ? `Level ${active.level}` : null, active.className].filter(Boolean).join(' · ')
    : 'Waiting for your character…';

  let body;
  if (here.length) {
    body = `
      <div class="guide-section-label">Here</div>
      <ul class="guide-list">${here.map((objective) => objectiveLine(objective)).join('')}</ul>`;
  } else if (next) {
    body = `<p class="guide-hint">No tracked objective in this area. Continue toward the next one.</p>`;
  } else {
    body = `<p class="guide-hint">No campaign objective is tracked here. Continue to the next area.</p>`;
  }

  return `
    <section class="card guide-area-card">
      <div class="guide-top">
        <div class="guide-identity">
          <span class="eyebrow">${esc(actName)}</span>
          <h2 class="guide-area">${esc(areaName)}</h2>
          <span class="guide-character">${esc(charLine)}</span>
        </div>
        ${unknown ? `<span class="chip">${hideout ? 'hideout' : map ? 'atlas' : 'area'}</span>` : ''}
      </div>
      ${body}
      ${
        next
          ? `<div class="guide-next">
               <span class="guide-next-label">Next</span>
               ${objectiveLine(next, { showZone: true })}
             </div>`
          : ''
      }
    </section>`;
}

function campaignChecklist(tracker, gameProfile) {
  // The area is a map: this is the point where "what should I have finished?" is
  // useful. It is a reminder, not a claim that Sarn knows what the character is
  // missing.
  if (tracker.zone && tracker.zone.known !== false) return '';
  if (!tracker.character || Number(tracker.character.level || 0) < 60) return '';
  const name = (tracker.zone && tracker.zone.name) || '';
  if (!(/(?:^|\s)Map$/i.test(name) || /Maven's Invitation/i.test(name))) return '';

  const game = gameProfile || 'poe1';
  const items =
    game === 'poe2'
      ? [
          'All campaign skill points collected',
          'Ascendancy points from the trials',
          'Spirit from campaign bosses',
          'Weapon-set points / respecs checked'
        ]
      : [
          'All campaign skill-point quests completed',
          'Ascendancy points from the labs you need',
          'Pantheon upgrades picked up',
          'Respec points checked',
          'Bandit quest reward chosen (or respec points taken)'
        ];

  return `
    <section class="card guide-checklist-card">
      <div class="card-head">
        <span class="eyebrow">After the campaign</span>
        <span class="chip">checklist</span>
      </div>
      <p class="guide-hint">You are outside the campaign areas. Sarn cannot verify these from zone data — use this as a reminder before mapping.</p>
      <ul class="guide-list">
        ${items
          .map(
            (text) => `<li class="guide-objective">
              <span class="guide-dot" aria-hidden="true"></span>
              <div class="guide-objective-body"><span class="guide-objective-text">${esc(text)}</span></div>
            </li>`
          )
          .join('')}
      </ul>
      <p class="guide-footnote">Check your character sheet / quest log for the real status.</p>
    </section>`;
}

export function render(ctx) {
  const tracker = ctx.tracker;
  if (!tracker) {
    return `<section class="card">${empty('Area guide is starting…')}</section>`;
  }
  if (tracker.ok === false) {
    return `<section class="card">
      <div class="card-head"><span class="eyebrow">Area guide</span><span class="chip chip-warn">unavailable</span></div>
      ${empty(
        tracker.dataError === 'missing'
          ? 'No campaign data for this game profile.'
          : 'Campaign tracking is not running.'
      )}
    </section>`;
  }

  return [areaCard(tracker), campaignChecklist(tracker, ctx.state && ctx.state.settings.gameProfile)]
    .filter(Boolean)
    .join('');
}

export function bind() {
  // Read-only guidance; no progress buttons.
}
