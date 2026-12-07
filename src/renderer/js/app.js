import { esc, toast, debounce } from './lib.js';
import * as feedView from './views/feed.js';
import * as priceView from './views/price.js';
import * as settingsView from './views/settings.js';

const VIEWS = { feed: feedView, price: priceView, settings: settingsView };
const TITLES = { feed: 'Companion', price: 'Price check', settings: 'Settings' };

const panels = {
  feed: document.getElementById('view-feed'),
  price: document.getElementById('view-price'),
  settings: document.getElementById('view-settings')
};

const ctx = {
  state: null,
  campaign: null,
  log: null,
  clipboard: null,
  view: 'feed',
  trade: null,
  tradeStatus: 'idle',
  tradeError: '',
  tradeStep: '',
  disabledFilters: [],
  openListings: new Set(),
  toast,
  save,
  refresh,
  readClipboard,
  priceCheck,
  toggleFilter,
  toggleListing,
  pickLog,
  setGame,
  toggleQuest,
  openExternal,
  debouncedSaveNotes
};

/* ---------- state plumbing ---------- */

function renderChrome() {
  if (!ctx.state) return;
  const settings = ctx.state.settings;

  document.getElementById('game-label').textContent =
    settings.gameProfile === 'poe1' ? 'Path of Exile 1' : 'Path of Exile 2';
  document.getElementById('view-title').textContent = TITLES[ctx.view] || 'Sarn';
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
  renderChrome();
  renderActive();

  if (persist && ctx.state.settings.ui.lastView !== name) {
    window.sarn.updateSettings({ ui: { lastView: name } }).catch(() => {});
  }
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
      if (ctx.view !== 'price') renderActive();
    } else {
      const reason = {
        'no-path': 'No Client.txt path set — open Settings.',
        missing: 'Client.txt not found at the configured path.',
        denied: 'Windows denied access to Client.txt.',
        'not-a-file': 'That path points at a folder.'
      }[result.reason] || 'Could not read Client.txt.';
      toast(reason, 'error');
      if (ctx.view !== 'price') renderActive();
    }
  } finally {
    if (button) button.disabled = false;
  }
}

async function readClipboard() {
  const result = await window.sarn.readClipboard();
  ctx.clipboard = result;
  if (ctx.view !== 'price') setView('price');
  else renderActive();

  if (!result.text.trim()) toast('Clipboard is empty — copy an item in game first.', 'error');
  else if (/^Item Class:/m.test(result.text)) toast('Item text captured.', 'good');
  return result;
}

async function priceCheck(disabledIds = ctx.disabledFilters) {
  if (ctx.tradeStatus === 'loading') return;

  ctx.disabledFilters = Array.isArray(disabledIds) ? disabledIds : [];
  ctx.tradeStatus = 'loading';
  ctx.tradeStep = 'reading clipboard';
  if (ctx.view !== 'price') setView('price');
  else renderActive();

  try {
    const result = await window.sarn.priceCheck({ disabledIds: ctx.disabledFilters });
    ctx.trade = result;
    ctx.tradeStatus = 'idle';
    ctx.openListings.clear();

    if (result.ok) toast(`${result.total} online · ${result.league}`, 'good');
    else if (result.reason === 'not-an-item') toast('Clipboard is not an item.', 'error');
    else if (result.reason === 'rate-limited') toast('GGG rate limit — wait before retrying.', 'error');
    else if (result.reason === 'unsupported-kind') toast('Gems and currency are not priced yet.');
  } catch (error) {
    ctx.tradeStatus = 'error';
    ctx.tradeError = error.message;
  }

  renderActive();
}

function toggleFilter(id) {
  const disabled = new Set(ctx.disabledFilters);
  if (disabled.has(id)) disabled.delete(id);
  else disabled.add(id);
  priceCheck([...disabled]);
}

function toggleListing(id) {
  if (ctx.openListings.has(id)) ctx.openListings.delete(id);
  else ctx.openListings.add(id);
  renderActive();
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

const notesSaver = debounce(async (value) => {
  await save({ ui: { notes: value } });
  const status = document.getElementById('notes-status');
  if (status) status.textContent = 'saved';
}, 500);

function debouncedSaveNotes() {
  return notesSaver;
}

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

  // Escape is the panic hatch: whatever state you are in, hand the mouse back.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.activeElement === document.body) {
      window.sarn.setClickThrough(true).then((next) => {
        applyState({ ...ctx.state, clickThrough: next });
        toast('Click-through on');
      });
    }
  });
}

async function boot() {
  ctx.state = await window.sarn.getState();
  ctx.campaign = await window.sarn.getCampaign(ctx.state.settings.gameProfile);

  bindChrome();
  setView(ctx.state.settings.ui.lastView || 'feed', { persist: false });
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
});

window.sarn.onRefresh(() => refresh());
window.sarn.onPriceCheck(() => priceCheck());

boot().catch((error) => {
  document.body.innerHTML = `<div style="padding:24px;color:#d97070;font:13px system-ui">Sarn failed to start: ${esc(error.message)}</div>`;
  window.sarn.reportError({ type: 'boot', message: error.message, stack: error.stack });
});
