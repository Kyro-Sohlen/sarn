import { esc, kbdHtml, fmtBytes, timeAgo } from '../lib.js';

function trackerSummary(ctx) {
  const tracker = ctx.tracker;
  if (!tracker) return '<p class="muted small" style="margin:0">Campaign tracking is starting…</p>';
  if (tracker.ok === false) {
    return `<p class="muted small" style="margin:0">Campaign tracking is unavailable${
      tracker.dataError === 'missing' ? ' for this game profile' : ''
    }. The Campaign tab has the details.</p>`;
  }

  const character = tracker.character
    ? `${esc(tracker.character.name)} · level ${tracker.character.level || '?'}`
    : 'No character yet — Sarn learns the name from the first level-up line.';
  const zone = tracker.zone ? ` · ${esc(tracker.zone.name)}` : '';
  const done = (tracker.acts || []).reduce((sum, act) => sum + act.done, 0);
  const total = (tracker.acts || []).reduce((sum, act) => sum + act.total, 0);
  const forgotten = (tracker.forgotten || []).length;

  return `
    <p class="muted small" style="margin:0 0 4px">${character}${zone}</p>
    <p class="muted small" style="margin:0">
      <span class="chip ${forgotten ? 'chip-warn' : 'chip-good'}">${forgotten} forgotten</span>
      <span class="chip">${done}/${total} objectives</span>
      <span class="chip ${tracker.watching ? 'chip-good' : 'chip-warn'}">${
        tracker.watching ? 'watching Client.txt' : esc(tracker.logError || 'not watching')
      }</span>
    </p>`;
}

export function render(ctx) {
  const { state, log } = ctx;
  const zoneName = log && log.ok && log.lastZone ? log.lastZone : null;

  const locationChip = !log
    ? '<span class="chip">not read</span>'
    : log.ok
      ? `<span class="chip chip-good">read ${esc(timeAgo(log.mtime))}</span>`
      : `<span class="chip chip-warn">${esc(log.reason || 'unreadable')}</span>`;

  const logLine = !log
    ? `<p class="muted small">Campaign tracking reads Client.txt in the background. This button is a one-off health check of the file.</p>`
    : log.ok
      ? `<p class="muted small mono" title="${esc(log.path)}">${esc(fmtBytes(log.sizeBytes))} · ${esc(
          log.lineCount
        )} lines in tail${log.lastZone ? '' : ' · no zone line found'}</p>`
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
          ${ctx.tracker && ctx.tracker.zone ? `<span class="chip chip-brass">${esc(ctx.tracker.zone.name)}</span>` : ''}
        </div>
        ${logLine}
        <div class="hero-actions">
          <button class="btn btn-primary" data-action="refresh">
            <svg class="icon"><use href="#i-refresh" /></svg>
            Read log once
          </button>
          <span class="hint">${kbdHtml(state.settings.hotkeys.refresh)}</span>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Campaign</span>
          <span class="chip">live</span>
        </div>
        ${trackerSummary(ctx)}
        <div class="hero-actions">
          <button class="btn" data-action="open-campaign">Open campaign checklist</button>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Notes</span>
          <span class="muted small" id="notes-status">saved</span>
        </div>
        <textarea class="notes" id="notes" spellcheck="false" placeholder="Build notes, shopping list, what to do next…">${esc(
          state.settings.ui.notes || ''
        )}</textarea>
      </section>
    </div>`;
}

export function bind(panel, ctx) {
  panel.querySelectorAll('[data-action="refresh"]').forEach((button) => {
    button.addEventListener('click', () => ctx.refresh());
  });

  panel.querySelector('[data-action="open-campaign"]')?.addEventListener('click', () => {
    ctx.openCampaign();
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
}
