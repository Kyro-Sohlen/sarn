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

function guideStep(step) {
  const meta = [step.direction, step.rewardText].filter(Boolean).join(' · ');
  return `
    <li class="guide-objective">
      <span class="guide-dot" aria-hidden="true"></span>
      <div class="guide-objective-body">
        <span class="guide-objective-text">${esc(step.title || 'Continue through the area')}</span>
        ${meta ? `<span class="guide-objective-meta">${esc(meta)}</span>` : ''}
        ${step.bossTip ? `<span class="guide-objective-meta">${esc(step.bossTip)}</span>` : ''}
      </div>
    </li>`;
}

function nextAreaBlock(nextZone) {
  if (!nextZone) return '';
  const first = Array.isArray(nextZone.guide) ? nextZone.guide[0] : null;
  const label = nextZone.actName ? `${nextZone.actName} · ${nextZone.name}` : nextZone.name;
  return `
    <div class="guide-next">
      <span class="guide-next-label">Next area</span>
      <div class="guide-next-area">${esc(label)}</div>
      ${first ? `<p class="guide-hint">${esc(first.title || '')}${first.direction ? ` — ${esc(first.direction)}` : ''}</p>` : ''}
    </div>`;
}

function areaCard(tracker) {
  const active = tracker.character;
  const zone = tracker.zone;
  const areaName = (zone && zone.name) || tracker.pendingZone || 'Waiting for an area…';
  const unknown = Boolean(zone && zone.known === false);
  const hideout = /Hideout$/i.test(areaName);
  const town = Boolean(zone && (zone.isTown || (zone.town && zone.name === zone.town)));
  const map = /(?:^|\s)Map$/i.test(areaName) || /Maven's Invitation/i.test(areaName);
  const inCampaign = !hideout && !town && !map && !unknown;
  const actName = hideout
    ? 'Hideout'
    : town
      ? zone.actName || 'Town'
      : map
        ? 'Atlas'
        : (zone && zone.actName) || (unknown ? 'Area' : 'Campaign');
  const here = Array.isArray(tracker.here) ? tracker.here : [];
  const guide = inCampaign && Array.isArray(tracker.guide) ? tracker.guide : [];
  const nextZone = inCampaign ? tracker.nextZone : null;

  let body;
  if (town) {
    body = `<p class="guide-hint">A safe town. Vendors, your stash and the waypoint are here — buy, sell or drop off loot, then head back out when you're ready.</p>`;
  } else if (guide.length) {
    body = `
      <div class="guide-section-label">In this area</div>
      <ul class="guide-list">${guide.map(guideStep).join('')}</ul>`;
  } else if (here.length) {
    body = `
      <div class="guide-section-label">In this area</div>
      <ul class="guide-list">${here.map((objective) => objectiveLine(objective)).join('')}</ul>`;
  } else if (hideout) {
    body = `<p class="guide-hint">Home sweet home. Stash, vendors and portals are all here.</p>`;
  } else if (map) {
    body = `<p class="guide-hint">You are mapping. Campaign guidance is hidden here.</p>`;
  } else {
    body = `<p class="guide-hint">Follow the exits and pick up the waypoint. No detailed guide is stored for this area yet.</p>`;
  }

  return `
    <section class="card guide-area-card">
      <div class="guide-top">
        <div class="guide-identity">
          <div class="guide-heading">
            <span class="eyebrow">${esc(actName)}</span>
            <h2 class="guide-area">${esc(areaName)}</h2>
          </div>
        </div>
        ${unknown ? `<span class="chip">${hideout ? 'hideout' : map ? 'atlas' : 'area'}</span>` : ''}
      </div>
      ${body}
      ${nextAreaBlock(nextZone)}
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
