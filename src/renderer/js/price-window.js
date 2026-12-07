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
  compact: true,
  lastItemText: '',
  toast,
  openExternal: (url) => window.sarn.openExternal(url),
  priceCheck,
  widen,
  toggleFilter,
  toggleListing,
  setMin,
  toggleRarity,
  toggleStatus,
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

async function priceCheck(
  enabledIds = ctx.enabledIds,
  widenLevel = 0,
  itemText = ctx.lastItemText,
  mins = ctx.mins,
  anyRarity = ctx.anyRarity,
  statusOption = ctx.statusOption,
  exactBase = ctx.exactBase,
  fracturedOnly = ctx.fracturedOnly,
  corruptedOnly = ctx.corruptedOnly
) {
  if (ctx.tradeStatus === 'loading') return;

  ctx.enabledIds = Array.isArray(enabledIds) ? enabledIds : [];
  ctx.mins = mins && typeof mins === 'object' ? mins : {};
  ctx.anyRarity = Boolean(anyRarity);
  ctx.statusOption = typeof statusOption === 'string' ? statusOption : undefined;
  // undefined means "let the main process decide" (magic items default to their
  // exact base); true/false means the user chose.
  ctx.exactBase = exactBase === undefined || exactBase === null ? undefined : Boolean(exactBase);
  ctx.fracturedOnly = Boolean(fracturedOnly);
  ctx.corruptedOnly = Boolean(corruptedOnly);
  ctx.tradeStatus = 'loading';
  ctx.tradeStep = 'reading clipboard';
  draw();

  try {
    const result = await window.sarn.priceCheck({
      enabledIds: ctx.enabledIds,
      widenLevel,
      itemText: itemText || undefined,
      mins: ctx.mins,
      anyRarity: ctx.anyRarity,
      statusOption: ctx.statusOption,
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

    if (result.ok) toast(`${result.total} online`, 'good');
    else if (result.reason === 'not-an-item') toast('Clipboard is not an item.', 'error');
    else if (result.reason === 'rate-limited') toast('GGG rate limit — wait a moment.', 'error');
  } catch (error) {
    ctx.tradeStatus = 'error';
    ctx.tradeError = error.message;
  }

  draw();
}

function widen() {
  const current = (ctx.trade && ctx.trade.widenLevel) || 0;
  priceCheck(ctx.enabledIds, Math.min(4, current + 1), ctx.lastItemText, ctx.mins);
}

function toggleFilter(id) {
  const enabled = new Set(ctx.enabledIds);
  if (enabled.has(id)) enabled.delete(id);
  else enabled.add(id);
  priceCheck([...enabled], 0, ctx.lastItemText, ctx.mins);
}

function setMin(id, value) {
  if (!Number.isFinite(value)) return;
  const next = { ...ctx.mins, [id]: Math.round(value) };
  const level = (ctx.trade && ctx.trade.widenLevel) || 0;
  priceCheck(ctx.enabledIds, level, ctx.lastItemText, next);
}

function toggleRarity() {
  priceCheck(ctx.enabledIds, 0, ctx.lastItemText, ctx.mins, !ctx.anyRarity, ctx.statusOption);
}

function toggleStatus() {
  // The trade site's own order: instant + in person, in person, any.
  const cycle = ['available', 'online', 'any'];
  const current = (ctx.trade && ctx.trade.statusOption) || ctx.statusOption || 'available';
  const next = cycle[(cycle.indexOf(current) + 1) % cycle.length];
  priceCheck(ctx.enabledIds, 0, ctx.lastItemText, ctx.mins, ctx.anyRarity, next);
}

function toggleBase() {
  const current = ctx.exactBase === undefined || ctx.exactBase === null
    ? Boolean(ctx.trade && ctx.trade.exactBase)
    : Boolean(ctx.exactBase);
  priceCheck(ctx.enabledIds, 0, ctx.lastItemText, ctx.mins, ctx.anyRarity, ctx.statusOption, !current);
}

function toggleFractured() {
  priceCheck(ctx.enabledIds, 0, ctx.lastItemText, ctx.mins, ctx.anyRarity, ctx.statusOption, ctx.exactBase, !ctx.fracturedOnly, ctx.corruptedOnly);
}

function toggleCorrupted() {
  priceCheck(ctx.enabledIds, 0, ctx.lastItemText, ctx.mins, ctx.anyRarity, ctx.statusOption, ctx.exactBase, ctx.fracturedOnly, !ctx.corruptedOnly);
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
  ctx.enabledIds = undefined;
  ctx.tradeStatus = 'idle';
  ctx.tradeStep = '';
  // priceCheck() refuses to start while a check is running; the "copying" state
  // set exactly that, so clear it before handing over.
  priceCheck(undefined, 0, text, {});
});
window.sarn.onState((state) => {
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
