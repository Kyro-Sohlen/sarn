import { render, bind } from './views/price.js';
import { toast } from './lib.js';

const root = document.getElementById('price-root');
const leagueChip = document.getElementById('league-chip');

const ctx = {
  state: null,
  trade: null,
  tradeStatus: 'idle',
  tradeError: '',
  tradeStep: '',
  disabledFilters: [],
  enabledIds: [],
  mins: {},
  openListings: new Set(),
  busy: null,
  maxs: {},
  widenLevel: 0,
  compact: true,
  lastItemText: '',
  toast,
  openExternal: (url) => window.sarn.openExternal(url),
  priceCheck,
  widen,
  toggleFilter,
  toggleListing,
  setMin,
  setMax,
  toggleBase,
  toggleFractured,
  toggleCorrupted
};

function draw() {
  const scroll = root.scrollTop;
  if (ctx.state) {
    const league = (ctx.trade && ctx.trade.league) || (ctx.state.settings.trade && ctx.state.settings.trade.league) || '—';
    leagueChip.textContent = league;
  }
  root.innerHTML = render(ctx);
  bind(root, ctx);
  root.scrollTop = scroll;
  updateFooter();
}

function updateFooter() {
  const trade = ctx.trade;
  const openButton = document.getElementById('btn-open-trade');
  const widenButton = document.getElementById('btn-widen');

  if (openButton) openButton.disabled = !(trade && trade.ok && trade.url);
  if (widenButton) {
    widenButton.hidden = !(trade && trade.ok && trade.total === 0 && trade.canWiden);
  }
}

/* ---------------- scheduling ---------------- */

// Rapid clicking must not cost one request per click. Every input updates the
// state immediately; a short debounce collapses bursts into one search, and a
// check already in flight holds the next one until it returns. The remaining
// budget is read before sending, so the app waits instead of tripping a 429.
const DEBOUNCE_MS = 400;

let checkTimer = null;
let checkPending = false;
let checkInFlight = false;
let pendingBusyId = null;

function applyOptions(opts) {
  if ('enabledIds' in opts) {
    ctx.enabledIds =
      opts.enabledIds === undefined ? undefined : Array.isArray(opts.enabledIds) ? opts.enabledIds : [];
  }
  if (opts.mins && typeof opts.mins === 'object') ctx.mins = opts.mins;
  if (opts.maxs && typeof opts.maxs === 'object') ctx.maxs = opts.maxs;
  if ('exactBase' in opts) {
    ctx.exactBase =
      opts.exactBase === undefined || opts.exactBase === null ? undefined : Boolean(opts.exactBase);
  }
  if ('fracturedOnly' in opts) ctx.fracturedOnly = Boolean(opts.fracturedOnly);
  if ('corruptedOnly' in opts) ctx.corruptedOnly = Boolean(opts.corruptedOnly);
  if ('widenLevel' in opts) ctx.widenLevel = Number(opts.widenLevel) || 0;
  if (typeof opts.itemText === 'string') ctx.lastItemText = opts.itemText;
}

function scheduleCheck({ busyId = null, immediate = false } = {}) {
  checkPending = true;
  if (busyId) pendingBusyId = busyId;

  ctx.busy = pendingBusyId ? { id: pendingBusyId } : { all: true };
  if (!(ctx.trade && ctx.trade.ok)) {
    ctx.tradeStatus = 'loading';
    ctx.tradeStep = 'reading clipboard';
  }
  draw();

  if (checkTimer) clearTimeout(checkTimer);
  checkTimer = null;

  if (immediate) {
    void runCheck();
    return;
  }
  checkTimer = setTimeout(() => {
    checkTimer = null;
    void runCheck();
  }, DEBOUNCE_MS);
}

async function waitForBudget() {
  try {
    const cooldown = await window.sarn.tradeCooldown();
    const wait = Math.max(cooldown.search || 0, cooldown.fetch || 0);
    if (wait <= 250) return;

    ctx.busy = pendingBusyId ? { id: pendingBusyId } : { all: true };
    ctx.tradeStep = `waiting ${Math.ceil(wait / 1000)}s for the search budget`;
    if (!(ctx.trade && ctx.trade.ok)) ctx.tradeStatus = 'loading';
    draw();

    // Short waits are worth sitting through. A long block is not: the main process
    // answers with the rate-limited preview (item + filters) without a request.
    if (wait > 6000) return;
    await new Promise((resolve) => setTimeout(resolve, Math.min(wait + 120, 6000)));
  } catch {
    /* the budget is advisory only */
  }
}

async function runCheck() {
  if (checkInFlight || !checkPending) return;
  checkPending = false;
  checkInFlight = true;

  try {
    await waitForBudget();
    const result = await window.sarn.priceCheck({
      enabledIds: ctx.enabledIds,
      widenLevel: ctx.widenLevel || 0,
      itemText: ctx.lastItemText || undefined,
      mins: ctx.mins,
      maxs: ctx.maxs,
      exactBase: ctx.exactBase,
      fracturedOnly: ctx.fracturedOnly,
      corruptedOnly: ctx.corruptedOnly
    });

    ctx.trade = result;
    ctx.tradeStatus = 'idle';
    ctx.openListings.clear();
    if (result.ok && Array.isArray(result.filters)) {
      ctx.enabledIds = result.filters.filter((filter) => filter.enabled).map((filter) => filter.id);
    }

    if (result.ok) toast(`${result.total} buyable now`, 'good');
    else if (result.reason === 'not-an-item') toast('Clipboard is not an item.', 'error');
    else if (result.reason === 'rate-limited') toast('GGG rate limit — waiting.', 'error');
  } catch (error) {
    ctx.tradeStatus = 'error';
    ctx.tradeError = error.message;
  } finally {
    checkInFlight = false;
    ctx.busy = null;
    pendingBusyId = null;
    if (checkPending) {
      checkTimer = setTimeout(() => {
        checkTimer = null;
        void runCheck();
      }, 150);
    }
    draw();
  }
}

function priceCheck(overrides = {}) {
  applyOptions(overrides);
  scheduleCheck({ immediate: overrides.immediate === true, busyId: overrides.busyId || null });
}

function widen() {
  const current = (ctx.trade && ctx.trade.widenLevel) || 0;
  ctx.widenLevel = Math.min(4, current + 1);
  scheduleCheck({});
}

function toggleFilter(id) {
  const enabled = new Set(ctx.enabledIds || []);
  if (enabled.has(id)) enabled.delete(id);
  else enabled.add(id);
  ctx.enabledIds = [...enabled];
  scheduleCheck({ busyId: id });
}

function setMin(id, value) {
  if (!Number.isFinite(value)) return;
  ctx.mins = { ...ctx.mins, [id]: Math.round(value) };
  scheduleCheck({ busyId: id });
}

function setMax(id, value) {
  const next = { ...ctx.maxs };
  if (Number.isFinite(value)) next[id] = Math.round(value);
  else delete next[id];
  ctx.maxs = next;
  scheduleCheck({ busyId: id });
}

function toggleBase() {
  const current =
    ctx.exactBase === undefined || ctx.exactBase === null
      ? Boolean(ctx.trade && ctx.trade.exactBase)
      : Boolean(ctx.exactBase);
  ctx.exactBase = !current;
  scheduleCheck({});
}

function toggleFractured() {
  ctx.fracturedOnly = !ctx.fracturedOnly;
  scheduleCheck({});
}

function toggleCorrupted() {
  ctx.corruptedOnly = !ctx.corruptedOnly;
  scheduleCheck({});
}

function toggleListing(id) {
  if (ctx.openListings.has(id)) ctx.openListings.delete(id);
  else ctx.openListings.add(id);
  draw();
}

function close() {
  window.sarn.closePrice();
}

document.getElementById('btn-close').addEventListener('click', close);

document.getElementById('btn-open-trade').addEventListener('click', () => {
  if (ctx.trade && ctx.trade.url) window.sarn.openExternal(ctx.trade.url);
});

document.getElementById('btn-widen').addEventListener('click', () => widen());

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') close();
});

window.addEventListener('error', (event) => {
  window.sarn.reportError({ type: 'price-window', message: event.message, stack: event.error && event.error.stack });
});

window.sarn.onPriceBegin((payload) => {
  if (payload && payload.pending) {
    ctx.trade = null;
    ctx.tradeStatus = 'loading';
    ctx.tradeStep = 'copying the hovered item';
    ctx.tradeError = '';
    root.scrollTop = 0;
    draw();
    return;
  }

  const text = payload && typeof payload.itemText === 'string' ? payload.itemText : '';

  if (payload && payload.copyFailed) {
    ctx.trade = null;
    ctx.tradeStatus = 'error';
    ctx.tradeError = 'Nothing was copied — hover an item in game and press the hotkey again.';
    ctx.lastItemText = '';
    draw();
    return;
  }

  // A failed auto-copy must not leave the previous item's text in place.
  ctx.lastItemText = text;
  ctx.mins = {};
  ctx.maxs = {};
  ctx.enabledIds = undefined;
  ctx.exactBase = undefined;
  ctx.tradeStatus = 'idle';
  ctx.tradeStep = '';
  // A new item is not a filter tweak: run immediately and show the full loading
  // state instead of the debounced background refresh.
  priceCheck({ itemText: text, enabledIds: undefined, mins: {}, maxs: {}, widenLevel: 0, immediate: true });
  // Tell the main process the first frame is painted so it can show the window
  // already filled — avoids the empty flash when it appears.
  requestAnimationFrame(() => {
    try {
      window.sarn.priceReady();
    } catch {
      /* older preload */
    }
  });
});window.sarn.onState((state) => {
  ctx.state = state;
  draw();
});

window.sarn
  .getState()
  .then((state) => {
    ctx.state = state;
    draw();
  })
  .catch((error) => {
    window.sarn.reportError({ type: 'price-window-boot', message: error.message });
  });
