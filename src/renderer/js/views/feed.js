import { esc } from '../lib.js';

const TYPE_LABEL = {
  skill: 'skill point',
  trial: 'trial',
  lab: 'lab',
  respec: 'respec',
  quest: 'quest',
  pantheon: 'pantheon'
};

function objectiveRow(objective, { showZone = false } = {}) {
  const done = Boolean(objective.done);
  const bits = [TYPE_LABEL[objective.type] || objective.type];
  if (objective.lab) bits.push(`${objective.lab} lab`);
  if (objective.optional) bits.push('optional');
  const baseMeta = showZone
    ? `${esc(objective.actName || '')} · ${esc(objective.zone || '')} · ${esc(bits.join(' · '))}`
    : esc(bits.join(' · '));
  const meta = `${baseMeta}${objective.auto ? ' · auto-detected' : ''}`;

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

function characterHero(tracker, ctx) {
  const characters = tracker.characters || [];
  const active = tracker.character;

  const picker =
    characters.length > 1
      ? `<select class="input hero-select" id="campaign-character" aria-label="Active character">${characters
          .map(
            (character) =>
              `<option value="${esc(character.id)}" ${
                character.id === tracker.activeId ? 'selected' : ''
              }>${esc(character.name)}</option>`
          )
          .join('')}</select>`
      : `<span class="hero-name">${active ? esc(active.name) : 'No character yet'}</span>`;

  const newRow = ctx.campaignNew
    ? `<div class="campaign-row hero-new">
        <input class="input" id="campaign-new-name" placeholder="Character name" value="${esc(
          ctx.campaignDraft || ''
        )}" autocomplete="off" />
        <button class="btn btn-primary" data-action="campaign-create">Add</button>
        <button class="btn btn-ghost" data-action="campaign-cancel">Cancel</button>
      </div>`
    : '';

  const zoneName = tracker.zone ? tracker.zone.name : tracker.pendingZone || 'Waiting for a zone…';
  const actName = tracker.zone ? tracker.zone.actName : null;
  const level = active && active.level ? `Level ${active.level}` : 'Level unknown';
  const klass = active && active.className ? ` · ${active.className}` : '';

  const chips = [
    tracker.watching
      ? '<span class="chip chip-good">watching Client.txt</span>'
      : `<span class="chip chip-warn">${esc(tracker.logError || (tracker.logPath ? 'not watching' : 'no log path'))}</span>`,
    `<button class="chip chip-btn ${
      ctx.state.settings.companion && ctx.state.settings.companion.tasksPinned ? 'chip-good' : ''
    }" data-action="pin-tasks" title="Keep a small always-on task panel on screen">${
      ctx.state.settings.companion && ctx.state.settings.companion.tasksPinned ? 'tasks pinned' : 'always on'
    }</button>`
  ].join('');

  return `
    <section class="card campaign-hero">
      <div class="hero-top">
        <div class="hero-ident">
          ${picker}
          <span class="hero-meta">${esc(level)}${klass}</span>
        </div>
        <div class="hero-actions">
          ${chips}
          <button class="btn btn-ghost btn-compact" data-action="campaign-new" title="Add a character">＋</button>
          ${
            active
              ? `<button class="btn btn-ghost btn-compact ${
                  ctx.campaignDeleteArm ? 'is-danger' : ''
                }" data-action="campaign-delete" title="Delete this character">${
                  ctx.campaignDeleteArm ? 'Sure?' : '✕'
                }</button>`
              : ''
          }
        </div>
      </div>
      ${newRow}
      <div class="hero-location">${esc(zoneName)}</div>
      <div class="hero-sub">${actName ? esc(actName) : 'Path of Exile 1 campaign'}</div>
      ${
        tracker.earlierUndone
          ? `<div class="hero-catchup">
              <button class="btn btn-ghost" data-action="catch-up">${
                ctx.catchUpArm
                  ? 'Sure? Mark everything before this area done'
                  : `Mark ${tracker.earlierUndone} earlier objectives done`
              }</button>
            </div>`
          : ''
      }
    </section>`;
}

function hereCard(tracker) {
  const pending = (tracker.here || []).filter((objective) => !objective.done);
  const forward = !pending.length ? tracker.next : null;

  let body;
  if (pending.length) {
    body = `<ul class="checklist">${pending.map((objective) => objectiveRow(objective)).join('')}</ul>`;
  } else if (forward) {
    // No local checklist does not mean "nothing to do": the task is to move on.
    body = `<p class="muted small" style="margin:0 0 8px">Nothing here — head on to the next step.</p>
      <ul class="checklist">${objectiveRow(forward, { showZone: true })}</ul>`;
  } else {
    body = empty('Campaign complete — nothing queued.');
  }

  return `
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Here now</span>
        ${pending.length ? `<span class="chip chip-brass">${pending.length}</span>` : forward ? '<span class="chip">next</span>' : ''}
      </div>
      ${body}
    </section>`;
}

function missedCard(tracker) {
  const missed = tracker.forgotten || [];
  if (!missed.length) return '';
  return `
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Missed</span>
        <span class="chip chip-warn">${missed.length}</span>
      </div>
      <ul class="checklist">${missed
        .map((objective) => objectiveRow(objective, { showZone: true }))
        .join('')}</ul>
    </section>`;
}

function notesCard(ctx) {
  return `
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Notes</span>
        <span class="muted small" id="notes-status">saved</span>
      </div>
      <textarea class="notes" id="notes" spellcheck="false" placeholder="Build notes, shopping list, what to do next…">${esc(
        ctx.state.settings.ui.notes || ''
      )}</textarea>
    </section>`;
}

function nextCard(tracker) {
  const next = tracker.next;
  const pending = (tracker.here || []).filter((objective) => !objective.done);
  // When the current area has nothing to tick, Here now already shows this as the
  // forward step; repeating it would be noise.
  if (next && !pending.length) return '';

  return `
    <section class="card campaign-next">
      <div class="card-head">
        <span class="eyebrow">Next up</span>
        ${next ? `<span class="chip">${esc(next.actName || '')}</span>` : ''}
      </div>
      ${
        next
          ? `<ul class="checklist">${objectiveRow(next, { showZone: true })}</ul>`
          : empty('Campaign complete — nothing queued.')
      }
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
          : 'Campaign tracking is not running.'
      )}
    </section>`;
  }
  return [
    characterHero(tracker, ctx),
    hereCard(tracker),
    missedCard(tracker),
    nextCard(tracker),
    notesCard(ctx)
  ].join('');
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

  panel.querySelector('[data-action="catch-up"]')?.addEventListener('click', () => {
    ctx.completeEarlier();
  });

  panel.querySelector('[data-action="pin-tasks"]')?.addEventListener('click', () => {
    ctx.togglePinned();
  });

  const notes = panel.querySelector('#notes');
  if (notes) {
    const save = ctx.debouncedSaveNotes();
    notes.addEventListener('input', () => {
      const status = panel.querySelector('#notes-status');
      if (status) status.textContent = 'saving…';
      save(notes.value);
    });
  }

  panel.querySelectorAll('[data-objective]').forEach((button) => {
    button.addEventListener('click', () => {
      ctx.toggleObjective(button.dataset.objective, button.dataset.done === 'true');
    });
  });
}
