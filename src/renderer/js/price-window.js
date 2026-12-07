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
  mins: {},
  autoRelax: true,
  openListings: new Set(),
  compact: true,
  lastItemText: '',
  toast,
  openExternal: (url) => window.sarn.openExternal(url),
  priceCheck,
  widen,
  toggleFilter,
  toggleListing,
  setMin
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
  disabledIds = ctx.disabledFilters,
  widenLevel = 0,
  itemText = ctx.lastItemText,
  mins = ctx.mins,
  autoRelax = ctx.autoRelax
) {
  if (ctx.tradeStatus === 'loading') return;

  ctx.disabledFilters = Array.isArray(disabledIds) ? disabledIds : [];
  ctx.mins = mins && typeof mins === 'object' ? mins : {};
  ctx.tradeStatus = 'loading';
  ctx.tradeStep = 'reading clipboard';
  draw();

  try {
    const result = await window.sarn.priceCheck({
      disabledIds: ctx.disabledFilters,
      widenLevel,
      itemText: itemText || undefined,
      mins: ctx.mins,
      autoRelax
    });
    ctx.trade = result;
    ctx.tradeStatus = 'idle';
    ctx.openListings.clear();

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
  ctx.autoRelax = false;
  priceCheck(ctx.disabledFilters, Math.min(4, current + 1), ctx.lastItemText, ctx.mins);
}

function toggleFilter(id) {
  const disabled = new Set(ctx.disabledFilters);
  if (disabled.has(id)) disabled.delete(id);
  else disabled.add(id);
  // An explicit choice of filters must not be silently widened again.
  ctx.autoRelax = false;
  priceCheck([...disabled], 0, ctx.lastItemText, ctx.mins);
}

function setMin(id, value) {
  if (!Number.isFinite(value)) return;
  const next = { ...ctx.mins, [id]: Math.round(value) };
  const level = (ctx.trade && ctx.trade.widenLevel) || 0;
  ctx.autoRelax = false;
  priceCheck(ctx.disabledFilters, level, ctx.lastItemText, next);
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
  ctx.disabledFilters = [];
  ctx.autoRelax = true;
  priceCheck(ctx.disabledFilters, 0, text, {}, true);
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
