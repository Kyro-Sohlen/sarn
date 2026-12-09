import { esc, toast, debounce } from './lib.js';
import * as feedView from './views/feed.js';
import * as settingsView from './views/settings.js';
import { regexView, notesView } from './views/library.js';

const VIEWS = { feed: feedView, regex: regexView, notes: notesView, settings: settingsView };
const TITLES = { feed: 'Companion', regex: 'Regex', notes: 'Notes', settings: 'Settings' };

const panels = {
  feed: document.getElementById('view-feed'),
  regex: document.getElementById('view-regex'),
  notes: document.getElementById('view-notes'),
  settings: document.getElementById('view-settings')
};

const ctx = {
  state: null,
  campaign: null,
  tracker: null,
  log: null,
  view: 'feed',
  campaignNew: false,
  campaignDraft: '',
  campaignDeleteArm: false,
  catchUpArm: false,
  render: renderActive,
  toast,
  save,
  refresh,
  pickLog,
  setGame,
  toggleQuest,
  setCampaignCharacter,
  createCampaignCharacter,
  deleteCampaignCharacter,
  completeEarlier,
  togglePinned,
  toggleObjective,
  refreshCampaign,
  openExternal,
  saveSession,
  clearSession,
  testSession,
  sessionTest: null,
  capturing: null,
  startCapture,
  onNotesChanged,
  debouncedSaveNotes
};

/* ---------- state plumbing ---------- */

function renderChrome() {
  if (!ctx.state) return;
  const settings = ctx.state.settings;

  document.getElementById('game-label').textContent =
    settings.gameProfile === 'poe1' ? 'Path of Exile 1' : 'Path of Exile 2';
  document.getElementById('view-title').textContent = TITLES[ctx.view] || 'Sarn';
  const pinned = Boolean(settings.companion && settings.companion.tasksPinned);
  const pinButton = document.getElementById('btn-pin');
  if (pinButton) {
    pinButton.classList.toggle('is-on', pinned);
    pinButton.setAttribute('aria-pressed', String(pinned));
    pinButton.title = pinned
      ? 'Unpin the mini task panel'
      : 'Pin the mini task panel — stays visible when the companion is closed';
  }
  document.getElementById('status-version').textContent = `v${ctx.state.version}`;

  const statusbar = document.getElementById('statusbar');
  statusbar.dataset.mode = ctx.state.clickThrough ? 'clickthrough' : 'interactive';
  document.getElementById('status-text').textContent = ctx.state.clickThrough
    ? 'Click-through on — clicks pass to the game'
    : 'Interactive — clicks land on the overlay';

  document.getElementById('btn-clickthrough').classList.toggle('is-on', Boolean(ctx.state.clickThrough));

  document.querySelectorAll('[data-view]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.view === ctx.view);
  });

  for (const [name, panel] of Object.entries(panels)) {
    panel.hidden = name !== ctx.view;
  }
}

function renderActive() {
  const panel = panels[ctx.view];
  if (!panel) return;

  const active = document.activeElement;
  const focusId = active && active.id && panel.contains(active) ? active.id : null;
  const selectionStart = focusId && typeof active.selectionStart === 'number' ? active.selectionStart : null;
  const selectionEnd = focusId && typeof active.selectionEnd === 'number' ? active.selectionEnd : null;
  const scrollTop = panel.scrollTop;

  panel.innerHTML = VIEWS[ctx.view].render(ctx);
  VIEWS[ctx.view].bind(panel, ctx);
  panel.scrollTop = scrollTop;

  if (focusId) {
    const restored = panel.querySelector(`#${CSS.escape(focusId)}`);
    if (restored) {
      restored.focus();
      if (selectionStart !== null && typeof restored.setSelectionRange === 'function') {
        restored.setSelectionRange(selectionStart, selectionEnd);
      }
    }
  }
}

function applyState(next, { renderView = false } = {}) {
  const previousGame = ctx.state && ctx.state.settings.gameProfile;
  ctx.state = next;
  renderChrome();
  if (renderView || previousGame !== next.settings.gameProfile) renderActive();
}

function setView(name, { persist = true } = {}) {
  if (!panels[name]) name = 'feed';
  ctx.view = name;
  ctx.campaignDeleteArm = false;
  renderChrome();
  renderActive();

  if (persist && ctx.state && ctx.state.settings.ui.lastView !== name) {
    window.sarn.updateSettings({ ui: { lastView: name } }).catch(() => {});
  }

  // Re-read the folder when opening the tab, so edits made outside Sarn show up.
  VIEWS[name]?.refresh?.(ctx);
}

/* ---------- campaign tracking ---------- */

async function loadTracker() {
  try {
    ctx.tracker = await window.sarn.campaignState();
  } catch {
    ctx.tracker = { ok: false, reason: 'error' };
  }
}

async function setCampaignCharacter(id) {
  ctx.tracker = await window.sarn.campaignSetCharacter(id);
  ctx.campaignDeleteArm = false;
  ctx.catchUpArm = false;
  renderActive();
}

async function createCampaignCharacter(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    toast('Enter a character name.', 'error');
    return;
  }
  const next = await window.sarn.campaignCreateCharacter(trimmed);
  if (next.created === false) {
    toast(next.reason === 'too-long' ? 'That name is too long.' : 'Could not add that character.', 'error');
    return;
  }
  ctx.tracker = next;
  ctx.campaignNew = false;
  ctx.campaignDraft = '';
  renderActive();
}

async function togglePinned() {
  const pinned = Boolean(ctx.state.settings.companion && ctx.state.settings.companion.tasksPinned);
  ctx.state = await window.sarn.pinTasks(!pinned);
  renderChrome();
  renderActive();
}

async function completeEarlier() {
  if (!ctx.catchUpArm) {
    ctx.catchUpArm = true;
    renderActive();
    return;
  }
  ctx.catchUpArm = false;
  const before = ctx.tracker && ctx.tracker.earlierUndone ? ctx.tracker.earlierUndone : 0;
  ctx.tracker = await window.sarn.campaignCompleteBefore();
  renderActive();
  toast(before ? `Marked ${before} earlier objectives done` : 'Nothing to catch up');
}

async function deleteCampaignCharacter() {
  if (!ctx.campaignDeleteArm) {
    ctx.campaignDeleteArm = true;
    renderActive();
    return;
  }
  ctx.campaignDeleteArm = false;
  if (!ctx.tracker || !ctx.tracker.activeId) return;
  ctx.tracker = await window.sarn.campaignDeleteCharacter(ctx.tracker.activeId);
  renderActive();
  toast('Character removed');
}

async function toggleObjective(id, done) {
  if (!id) return;
  ctx.tracker = await window.sarn.campaignToggle({ objectiveId: id, done });
  renderActive();
}

async function refreshCampaign() {
  ctx.tracker = await window.sarn.campaignRefresh();
  renderActive();
  toast('Reconnected to Client.txt');
}

async function save(patch) {
  try {
    const next = await window.sarn.updateSettings(patch);
    ctx.state = next;
    renderChrome();
    return next;
  } catch (error) {
    toast('Could not save settings.', 'error');
    return ctx.state;
  }
}

/* ---------- actions ---------- */

async function refresh() {
  const button = document.getElementById('btn-refresh');
  if (button) button.disabled = true;
  try {
    const result = await window.sarn.inspectLog();
    ctx.log = result;

    if (result.ok) {
      if (result.lastZone) toast(`Zone: ${result.lastZone}`, 'good');
      else toast('Log read — no zone line in the tail.', 'info');
    } else {
      const reason = {
        'no-path': 'No Client.txt path set — open Settings.',
        missing: 'Client.txt not found at the configured path.',
        denied: 'Windows denied access to Client.txt.',
        'not-a-file': 'That path points at a folder.'
      }[result.reason] || 'Could not read Client.txt.';
      toast(reason, 'error');
    }
    renderActive();
  } finally {
    if (button) button.disabled = false;
  }
}

async function pickLog() {
  const result = await window.sarn.pickLog();
  if (!result.ok) return;
  ctx.state = await window.sarn.getState();
  renderChrome();
  renderActive();
  await refresh();
}

async function setGame(game) {
  if (game !== 'poe1' && game !== 'poe2') return;
  if (game === ctx.state.settings.gameProfile) return;
  await save({ gameProfile: game });
  ctx.campaign = await window.sarn.getCampaign(game);
  await loadTracker();
  // The previous game's log read must not be shown as if it were this game's.
  ctx.log = null;
  renderActive();
  toast(game === 'poe1' ? 'PoE 1 profile' : 'PoE 2 profile');
}

function toggleQuest(questId) {
  const game = ctx.state.settings.gameProfile;
  const progress = ctx.state.settings.progress || { poe1: {}, poe2: {} };
  const current = progress[game] || {};
  const next = { ...current, [questId]: !current[questId] };

  // Optimistic: repaint immediately, persist behind it.
  ctx.state.settings.progress = { ...progress, [game]: next };
  renderActive();
  save({ progress: { [game]: next } });
}

function openExternal(url) {
  if (!url) return;
  window.sarn.openExternal(url);
}

async function saveSession(value) {
  const result = await window.sarn.sessionSet(value);
  if (!result.ok) {
    const reasons = {
      format: 'That does not look like a POESESSID (16+ letters and digits).',
      'no-encryption': 'Windows encryption is unavailable, so the session was not stored.',
      empty: 'Paste the value first.'
    };
    toast(reasons[result.reason] || 'Could not save the session.', 'error');
    return;
  }
  ctx.state = await window.sarn.getState();
  renderActive();
  toast('Trade session saved', 'good');
}

async function clearSession() {
  await window.sarn.sessionClear();
  ctx.sessionTest = null;
  ctx.state = await window.sarn.getState();
  renderActive();
  toast('Session removed');
}

async function testSession() {
  ctx.sessionTest = { ok: false, message: 'Testing…' };
  renderActive();

  const result = await window.sarn.sessionTest();
  ctx.sessionTest = result;
  renderActive();

  if (!result.ok) toast('Could not reach the trade API.', 'error');
  else if ((result.scopes || []).includes('Account')) toast('Account limits active', 'good');
  // No toast for the ordinary "IP limits" case — the line in the card already says it.
}

const notesSaver = debounce(async (value) => {
  await save({ ui: { notes: value } });
  const status = document.getElementById('notes-status');
  if (status) status.textContent = 'saved';
}, 500);

function debouncedSaveNotes() {
  return notesSaver;
}

function onNotesChanged() {
  const status = document.getElementById('notes-status');
  if (status) status.textContent = 'saving…';
}

/* ---------- hotkey rebinding ---------- */

function acceleratorFromEvent(event) {
  if (!event.key || ['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return null;
  if (event.key === 'Escape') return null;

  const parts = [];
  if (event.ctrlKey) parts.push('Control');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  if (event.metaKey) parts.push('Super');

  const key = event.key;
  if (key === ' ') parts.push('Space');
  else if (key.length === 1) parts.push(key.toUpperCase());
  else if (/^(Arrow|F\d)/.test(key)) parts.push(key);
  else parts.push(key.charAt(0).toUpperCase() + key.slice(1));

  return parts.join('+');
}

function startCapture(action) {
  ctx.capturing = action;
  renderActive();
  toast('Press the new key combination');
}

document.addEventListener('keydown', async (event) => {
  if (!ctx.capturing) return;

  if (event.key === 'Escape') {
    event.preventDefault();
    ctx.capturing = null;
    renderActive();
    return;
  }

  const accelerator = acceleratorFromEvent(event);
  if (!accelerator) return;

  event.preventDefault();
  event.stopPropagation();

  const action = ctx.capturing;
  ctx.capturing = null;
  await save({ hotkeys: { [action]: accelerator } });

  const failure = (ctx.state.hotkeyFailures || []).find((item) => item.action === action);
  toast(
    failure ? `${accelerator} is already in use` : `${accelerator} saved`,
    failure ? 'error' : 'good'
  );
  renderActive();
});

/* ---------- boot ---------- */

function bindChrome() {
  document.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => setView(button.dataset.view));
  });

  document.getElementById('btn-clickthrough').addEventListener('click', async () => {
    const next = await window.sarn.setClickThrough(!ctx.state.clickThrough);
    applyState({ ...ctx.state, clickThrough: next });
  });

  document.getElementById('btn-hide').addEventListener('click', () => window.sarn.hideWindow());
  document.getElementById('btn-refresh').addEventListener('click', () => refresh());

  const pinButton = document.getElementById('btn-pin');
  pinButton?.addEventListener('click', async () => {
    await togglePinned();
    const pinned = Boolean(ctx.state.settings.companion && ctx.state.settings.companion.tasksPinned);
    pinButton.classList.toggle('is-on', pinned);
    pinButton.setAttribute('aria-pressed', String(pinned));
    pinButton.title = pinned
      ? 'Unpin the mini task panel'
      : 'Pin the mini task panel — stays visible when the companion is closed';
  });

  // Escape is the panic hatch: whatever state you are in, hand the mouse back.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.activeElement === document.body) {
      // Esc closes the panel like any other window. Turning click-through on here
      // left a visible but unclickable panel and a hidden lens — it looked like the
      // app had vanished.
      window.sarn.hideWindow();
    }
  });
}

async function boot() {
  ctx.state = await window.sarn.getState();
  ctx.campaign = await window.sarn.getCampaign(ctx.state.settings.gameProfile);
  await loadTracker();

  bindChrome();
  setView('feed', { persist: false });
  renderChrome();

  if (ctx.state.hotkeyFailures && ctx.state.hotkeyFailures.length) {
    toast(`Hotkey conflict: ${ctx.state.hotkeyFailures[0].accelerator}`, 'error');
  }
}

window.addEventListener('error', (event) => {
  window.sarn.reportError({
    type: 'window',
    message: event.message,
    source: event.filename,
    line: event.lineno,
    stack: event.error && event.error.stack
  });
});

window.addEventListener('unhandledrejection', (event) => {
  window.sarn.reportError({
    type: 'promise',
    message: String((event.reason && event.reason.message) || event.reason)
  });
});

window.sarn.onState((next) => {
  const gameChanged = !ctx.state || ctx.state.settings.gameProfile !== next.settings.gameProfile;
  applyState(next, { renderView: gameChanged });
  if (gameChanged) {
    loadTracker().then(() => {
      renderActive();
    });
  }
});

window.sarn.onRefresh(() => refresh());

window.sarn.onLibraryChanged(({ kind } = {}) => {
  const view = VIEWS[kind];
  if (!view) return;
  if (ctx.view === kind) view.refresh?.(ctx);
  else view.markStale?.();
});

// Opening the lens always lands on the Companion, even if another tab was left open.
window.sarn.onHome(() => {
  if (ctx.view !== 'feed') setView('feed');
});

window.sarn.onCampaign((next) => {
  ctx.tracker = next;
  // Do not rebuild the view under the user's fingers while they are naming a character.
  const focused = document.activeElement;
  if (ctx.campaignNew && focused && focused.id === 'campaign-new-name') return;
  if (ctx.view === 'feed' || ctx.view === 'campaign') renderActive();
});

boot().catch((error) => {
  document.body.innerHTML = `<div style="padding:24px;color:#d97070;font:13px system-ui">Sarn failed to start: ${esc(error.message)}</div>`;
  window.sarn.reportError({ type: 'boot', message: error.message, stack: error.stack });
});
