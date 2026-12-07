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
  toggleRarity,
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

async function priceCheck(overrides = {}) {
  if (ctx.tradeStatus === 'loading' || ctx.busy) return;

  const opts = {
    enabledIds: ctx.enabledIds,
    widenLevel: 0,
    itemText: ctx.lastItemText,
    mins: ctx.mins,
    maxs: ctx.maxs,
    anyRarity: ctx.anyRarity,
    exactBase: ctx.exactBase,
    fracturedOnly: ctx.fracturedOnly,
    corruptedOnly: ctx.corruptedOnly,
    ...overrides
  };

  // undefined means "pick the valuable stats for me"; an array (even empty) is the
  // user's own choice.
  ctx.enabledIds = opts.enabledIds === undefined ? undefined : Array.isArray(opts.enabledIds) ? opts.enabledIds : [];
  ctx.mins = opts.mins && typeof opts.mins === 'object' ? opts.mins : {};
  ctx.maxs = opts.maxs && typeof opts.maxs === 'object' ? opts.maxs : {};
  ctx.anyRarity = Boolean(opts.anyRarity);
  // undefined means "let the main process decide" (magic items default to their
  // exact base); true/false means the user chose.
  ctx.exactBase = opts.exactBase === undefined || opts.exactBase === null ? undefined : Boolean(opts.exactBase);
  ctx.fracturedOnly = Boolean(opts.fracturedOnly);
  ctx.corruptedOnly = Boolean(opts.corruptedOnly);

  // A change to the filters refreshes behind the existing result: only a small
  // spinner appears, the item card and listings stay put. A new item still gets
  // the full loading state.
  const background = Boolean(opts.background) && ctx.trade && ctx.trade.ok;
  if (background) {
    ctx.busy = opts.busyId ? { id: opts.busyId } : { all: true };
    draw();
  } else {
    ctx.busy = null;
    ctx.tradeStatus = 'loading';
    ctx.tradeStep = 'reading clipboard';
    draw();
  }

  try {
    const result = await window.sarn.priceCheck({
      enabledIds: ctx.enabledIds,
      widenLevel: opts.widenLevel,
      itemText: opts.itemText || undefined,
      mins: ctx.mins,
      maxs: ctx.maxs,
      anyRarity: ctx.anyRarity,
      exactBase: ctx.exactBase,
      fracturedOnly: ctx.fracturedOnly,
      corruptedOnly: ctx.corruptedOnly
    });
    ctx.trade = result;
    ctx.tradeStatus = 'idle';
    ctx.openListings.clear();
    // Adopt whatever the check actually used (defaults on a fresh item), so the
    // next toggle starts from the visible state.
    if (result.ok && Array.isArray(result.filters)) {
      ctx.enabledIds = result.filters.filter((filter) => filter.enabled).map((filter) => filter.id);
    }

    if (result.ok) toast(`${result.total} buyable now`, 'good');
    else if (result.reason === 'not-an-item') toast('Clipboard is not an item.', 'error');
    else if (result.reason === 'rate-limited') toast('GGG rate limit — wait a moment.', 'error');
  } catch (error) {
    ctx.tradeStatus = 'error';
    ctx.tradeError = error.message;
  } finally {
    ctx.busy = null;
  }

  draw();
}

function widen() {
  const current = (ctx.trade && ctx.trade.widenLevel) || 0;
  priceCheck({ widenLevel: Math.min(4, current + 1), background: true });
}

function toggleFilter(id) {
  const enabled = new Set(ctx.enabledIds);
  if (enabled.has(id)) enabled.delete(id);
  else enabled.add(id);
  priceCheck({ enabledIds: [...enabled], widenLevel: 0, background: true, busyId: id });
}

function setMin(id, value) {
  if (!Number.isFinite(value)) return;
  const level = (ctx.trade && ctx.trade.widenLevel) || 0;
  priceCheck({ mins: { ...ctx.mins, [id]: Math.round(value) }, widenLevel: level, background: true, busyId: id });
}

function setMax(id, value) {
  const next = { ...ctx.maxs };
  if (Number.isFinite(value)) next[id] = Math.round(value);
  else delete next[id];
  const level = (ctx.trade && ctx.trade.widenLevel) || 0;
  priceCheck({ maxs: next, widenLevel: level, background: true, busyId: id });
}

function toggleRarity() {
  priceCheck({ anyRarity: !ctx.anyRarity, widenLevel: 0, background: true });
}

function toggleBase() {
  const current = ctx.exactBase === undefined || ctx.exactBase === null
    ? Boolean(ctx.trade && ctx.trade.exactBase)
    : Boolean(ctx.exactBase);
  priceCheck({ exactBase: !current, widenLevel: 0, background: true });
}

function toggleFractured() {
  priceCheck({ fracturedOnly: !ctx.fracturedOnly, widenLevel: 0, background: true });
}

function toggleCorrupted() {
  priceCheck({ corruptedOnly: !ctx.corruptedOnly, widenLevel: 0, background: true });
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
  // priceCheck() refuses to start while a check is running; the "copying" state
  // set exactly that, so clear it before handing over.
  priceCheck({ itemText: text, enabledIds: undefined, mins: {}, maxs: {}, widenLevel: 0 });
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
