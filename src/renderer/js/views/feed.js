import { esc, kbdHtml, fmtBytes, timeAgo } from '../lib.js';

const REWARD_LABEL = {
  passive: (reward) => `+${reward.amount || 1} passive point${(reward.amount || 1) === 1 ? '' : 's'}`,
  gem: () => 'skill gem',
  respec: (reward) => `${reward.amount || 2} respec points`,
  item: () => 'item reward',
  none: () => 'no reward'
};

function rewardLabel(reward) {
  if (!reward || !reward.type) return 'reward unknown';
  const label = REWARD_LABEL[reward.type];
  return label ? label(reward) : reward.label || reward.type;
}

function normalize(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function findZone(campaign, zoneName) {
  if (!campaign || !campaign.ok || !zoneName) return null;
  const target = normalize(zoneName);
  for (const act of campaign.data.acts) {
    for (const zone of act.zones || []) {
      if (normalize(zone.name) === target) return { act, zone };
    }
  }
  return null;
}

function questRows(ctx, act, done) {
  if (!act || !act.quests || !act.quests.length) {
    return `<div class="empty"><span class="small">No quests in this act's data yet.</span></div>`;
  }

  return act.quests
    .map((quest) => {
      const isDone = Boolean(done[quest.id]);
      return `
        <li class="check-item ${isDone ? 'is-done' : ''}">
          <button class="check" data-quest="${esc(quest.id)}" aria-pressed="${isDone}" aria-label="Mark ${esc(quest.name)}">
            <svg class="icon"><use href="#i-check" /></svg>
          </button>
          <div class="check-body">
            <span class="check-name">${esc(quest.name)}</span>
            <span class="check-meta">${esc(quest.zone || 'unknown zone')} · ${esc(rewardLabel(quest.reward))}</span>
          </div>
        </li>`;
    })
    .join('');
}

export function render(ctx) {
  const { state, campaign, log } = ctx;
  const game = state.settings.gameProfile;
  const done = (state.settings.progress && state.settings.progress[game]) || {};
  const match = log && log.ok ? findZone(campaign, log.lastZone) : null;
  const act = match ? match.act : campaign && campaign.ok ? campaign.data.acts[0] : null;
  const zoneName = log && log.ok && log.lastZone ? log.lastZone : null;

  const campaignChip = !campaign || !campaign.ok
    ? `<span class="chip chip-warn">no campaign data</span>`
    : campaign.data.verified === false
      ? `<span class="chip">sample data</span>`
      : `<span class="chip chip-good">${esc(campaign.data.dataVersion || 'loaded')}</span>`;

  const noActs = Boolean(campaign && campaign.ok && campaign.data.acts.length === 0);

  const locationChip = !log
    ? `<span class="chip">not read</span>`
    : log.ok
      ? `<span class="chip chip-good">read ${esc(timeAgo(log.mtime))}</span>`
      : `<span class="chip chip-warn">${esc(log.reason || 'unreadable')}</span>`;

  const logLine = !log
    ? `<p class="muted small">Press Refresh once. Sarn never watches the file in the background — the read happens only when you ask for it.</p>`
    : log.ok
      ? `<p class="muted small mono" title="${esc(log.path)}">${esc(fmtBytes(log.sizeBytes))} · ${esc(log.lineCount)} lines in tail${log.lastZone ? '' : ' · no zone line found'}</p>`
      : `<p class="muted small">Could not read the log (${esc(log.reason || 'unknown')}). Set the path in Settings.</p>`;

  return `
    <div class="stack">
      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Location</span>
          ${locationChip}
        </div>
        <div class="hero-zone ${zoneName ? '' : 'is-unknown'}">${zoneName ? esc(zoneName) : 'Not read yet'}</div>
        <div class="hero-sub">
          ${act ? `<span class="chip chip-brass">${esc(act.name)}</span>` : ''}
          ${zoneName && !match ? `<span class="chip chip-warn">zone not in campaign data</span>` : ''}
          ${campaignChip}
        </div>
        ${logLine}
        <div class="hero-actions">
          <button class="btn btn-primary" data-action="refresh">
            <svg class="icon"><use href="#i-refresh" /></svg>
            Refresh log
          </button>
          <span class="hint">${kbdHtml(state.settings.hotkeys.refresh)}</span>
        </div>
      </section>

      ${noActs
        ? `<section class="card">
             <div class="card-head"><span class="eyebrow">Campaign data</span><span class="chip chip-warn">empty</span></div>
             <p class="muted small" style="margin:0">
               This game's campaign file is still a documented skeleton. Zone detection already works for it —
               press Refresh to see where you are — but act checklists arrive with the data.
             </p>
           </section>`
        : `<section class="card">
             <div class="card-head">
               <span class="eyebrow">${act ? esc(act.name) + ' — checklist' : 'Checklist'}</span>
               <span class="chip">local</span>
             </div>
             <ul class="checklist">${questRows(ctx, act, done)}</ul>
             ${campaign && campaign.ok && campaign.data.verified === false
               ? `<p class="muted small" style="margin:8px 0 0">Placeholder campaign data — real act/quest/trial data lands in M2.</p>`
               : ''}
           </section>`}

      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Notes</span>
          <span class="muted small" id="notes-status">saved</span>
        </div>
        <textarea class="notes" id="notes" spellcheck="false" placeholder="Build notes, shopping list, what to do next…">${esc(state.settings.ui.notes || '')}</textarea>
      </section>
    </div>`;
}

export function bind(panel, ctx) {
  panel.querySelectorAll('[data-action="refresh"]').forEach((button) => {
    button.addEventListener('click', () => ctx.refresh());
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

  panel.querySelectorAll('[data-quest]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleQuest(button.dataset.quest));
  });
}
