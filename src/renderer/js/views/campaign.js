import { esc } from '../lib.js';

const TYPE_LABEL = {
  skill: 'skill point',
  trial: 'trial',
  lab: 'lab',
  respec: 'respec',
  quest: 'quest'
};

function objectiveRow(objective, { showZone = false } = {}) {
  const done = Boolean(objective.done);
  const bits = [TYPE_LABEL[objective.type] || objective.type];
  if (objective.lab) bits.push(`${objective.lab} lab`);
  if (objective.optional) bits.push('optional');
  const meta = showZone
    ? `${esc(objective.actName || '')} · ${esc(objective.zone || '')} · ${esc(bits.join(' · '))}`
    : esc(bits.join(' · '));

  return `
    <li class="check-item ${done ? 'is-done' : ''}">
      <button class="check" data-objective="${esc(objective.id)}" data-done="${done ? 'false' : 'true'}"
        aria-pressed="${done}" aria-label="${done ? 'Mark not done' : 'Mark done'}: ${esc(objective.text)}">
        <svg class="icon"><use href="#i-check" /></svg>
      </button>
      <div class="check-body">
        <span class="check-name">${esc(objective.text)}</span>
        <span class="check-meta">${meta}</span>
      </div>
    </li>`;
}

function empty(text) {
  return `<div class="empty"><span class="small">${esc(text)}</span></div>`;
}

function characterCard(tracker, ctx) {
  const watching = tracker.watching
    ? '<span class="chip chip-good">watching Client.txt</span>'
    : `<span class="chip chip-warn">${esc(tracker.logError || (tracker.logPath ? 'not watching' : 'no log path'))}</span>`;
  const version = tracker.dataVersion ? `<span class="chip">${esc(tracker.dataVersion)}</span>` : '';

  const options = tracker.characters
    .map(
      (character) =>
        `<option value="${esc(character.id)}" ${character.id === tracker.activeId ? 'selected' : ''}>${esc(
          character.name
        )}${character.level ? ` · ${character.level}` : ''}</option>`
    )
    .join('');

  const picker = `<select class="input" id="campaign-character" aria-label="Active character" ${
    tracker.characters.length ? '' : 'disabled'
  }>${options || '<option>No character yet</option>'}</select>`;

  const newRow = ctx.campaignNew
    ? `<div class="campaign-row">
        <input class="input" id="campaign-new-name" placeholder="Character name" value="${esc(
          ctx.campaignDraft || ''
        )}" autocomplete="off" />
        <button class="btn" data-action="campaign-create">Add</button>
        <button class="btn btn-ghost" data-action="campaign-cancel">Cancel</button>
      </div>`
    : '';

  return `
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Character</span>
        <span class="chips">${version}${watching}</span>
      </div>
      <div class="campaign-row">
        ${picker}
        <button class="btn btn-ghost" data-action="campaign-new">New</button>
        ${
          tracker.character
            ? `<button class="btn btn-ghost ${
                ctx.campaignDeleteArm ? 'is-danger' : ''
              }" data-action="campaign-delete">${ctx.campaignDeleteArm ? 'Delete?' : 'Delete'}</button>`
            : ''
        }
      </div>
      ${newRow}
      <p class="muted small">
        ${
          tracker.character
            ? `${esc(tracker.character.name)} · level ${tracker.character.level || '?'} · ${tracker.character.done} objectives done`
            : 'Sarn learns the character name from the first level-up line in Client.txt.'
        }
      </p>
      <p class="muted small mono" title="${esc(tracker.logPath || '')}">
        ${tracker.logPath ? esc(tracker.logPath) : 'Set Client.txt in Settings'}
      </p>
    </section>`;
}

function hereCard(tracker) {
  let body;
  if (tracker.reason === 'no-character') {
    body = empty('Waiting for a character: log in and gain a level once, or add a name above.');
  } else if (tracker.reason === 'no-zone') {
    body = empty('Waiting for a zone line ("You have entered …") in Client.txt.');
  } else if (tracker.reason === 'unknown-zone') {
    body = empty(`No campaign checklist for ${tracker.zone ? tracker.zone.name : 'this area'}.`);
  } else if (!tracker.here || !tracker.here.length) {
    body = empty('Nothing on the checklist in this area — keep moving.');
  } else {
    body = `<ul class="checklist">${tracker.here.map((objective) => objectiveRow(objective)).join('')}</ul>`;
  }

  const zone = tracker.zone
    ? `<h2 class="campaign-zone">${esc(tracker.zone.name)}</h2>
       <p class="muted small">${esc(tracker.zone.actName || 'Unknown act')}${
         tracker.zone.known ? '' : ' · not in the campaign data'
       }</p>`
    : '';

  const pending = !tracker.character && tracker.pendingZone
    ? `<p class="muted small">Last entered: ${esc(tracker.pendingZone)}</p>`
    : '';

  return `
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Here now</span>
        ${tracker.here ? `<span class="chip">${tracker.here.filter((o) => o.done).length}/${tracker.here.length}</span>` : ''}
      </div>
      ${zone}
      ${pending}
      ${body}
    </section>`;
}

function forgottenCard(tracker) {
  const items = tracker.forgotten || [];
  return `
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Forgotten</span>
        <span class="chip ${items.length ? 'chip-warn' : 'chip-good'}">${items.length}</span>
      </div>
      ${
        items.length
          ? `<ul class="checklist">${items
              .map((objective) => objectiveRow(objective, { showZone: true }))
              .join('')}</ul>`
          : empty('Nothing forgotten in the areas you have visited.')
      }
    </section>`;
}

function actsCard(tracker) {
  return `
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Acts</span>
      </div>
      <div class="act-list">
        ${tracker.acts
          .map((act) => {
            const pct = act.total ? Math.round((act.done / act.total) * 100) : 0;
            return `<div class="act-row ${act.current ? 'is-current' : ''}">
              <span class="act-name">${esc(act.name)}</span>
              <span class="act-count">${act.done}/${act.total}</span>
              <span class="act-bar"><span style="width:${pct}%"></span></span>
            </div>`;
          })
          .join('')}
      </div>
    </section>`;
}

export function render(ctx) {
  const tracker = ctx.tracker;
  if (!tracker) {
    return `<section class="card">${empty('Campaign tracking is starting…')}</section>`;
  }
  if (tracker.ok === false) {
    return `<section class="card">
      <div class="card-head"><span class="eyebrow">Campaign</span><span class="chip chip-warn">unavailable</span></div>
      ${empty(
        tracker.dataError === 'missing'
          ? 'No campaign data for this game profile.'
          : tracker.reason === 'not-started'
            ? 'Campaign tracking is not running.'
            : 'Campaign tracking could not start.'
      )}
    </section>`;
  }
  return [characterCard(tracker, ctx), hereCard(tracker), forgottenCard(tracker), actsCard(tracker)].join('');
}

export function bind(panel, ctx) {
  panel.querySelector('#campaign-character')?.addEventListener('change', (event) => {
    ctx.setCampaignCharacter(event.target.value);
  });

  panel.querySelector('[data-action="campaign-new"]')?.addEventListener('click', () => {
    ctx.campaignNew = true;
    ctx.campaignDraft = '';
    ctx.render();
  });

  panel.querySelector('[data-action="campaign-cancel"]')?.addEventListener('click', () => {
    ctx.campaignNew = false;
    ctx.campaignDraft = '';
    ctx.render();
  });

  panel.querySelector('[data-action="campaign-create"]')?.addEventListener('click', () => {
    const input = panel.querySelector('#campaign-new-name');
    ctx.createCampaignCharacter(input ? input.value : '');
  });

  panel.querySelector('#campaign-new-name')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    ctx.createCampaignCharacter(event.target.value);
  });

  panel.querySelector('#campaign-new-name')?.addEventListener('input', (event) => {
    ctx.campaignDraft = event.target.value;
  });

  panel.querySelector('[data-action="campaign-delete"]')?.addEventListener('click', () => {
    ctx.deleteCampaignCharacter();
  });

  panel.querySelectorAll('[data-objective]').forEach((button) => {
    button.addEventListener('click', () => {
      ctx.toggleObjective(button.dataset.objective, button.dataset.done === 'true');
    });
  });
}
