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
  openListings: new Set(),
  compact: true,
  toast,
  openExternal: (url) => window.sarn.openExternal(url),
  priceCheck,
  widen,
  toggleFilter,
  toggleListing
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
}

async function priceCheck(disabledIds = ctx.disabledFilters, widenLevel = 0) {
  if (ctx.tradeStatus === 'loading') return;

  ctx.disabledFilters = Array.isArray(disabledIds) ? disabledIds : [];
  ctx.tradeStatus = 'loading';
  ctx.tradeStep = 'reading clipboard';
  draw();

  try {
    const result = await window.sarn.priceCheck({ disabledIds: ctx.disabledFilters, widenLevel });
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
  priceCheck(ctx.disabledFilters, Math.min(2, current + 1));
}

function toggleFilter(id) {
  const disabled = new Set(ctx.disabledFilters);
  if (disabled.has(id)) disabled.delete(id);
  else disabled.add(id);
  priceCheck([...disabled], 0);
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

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') close();
});

window.addEventListener('error', (event) => {
  window.sarn.reportError({ type: 'price-window', message: event.message, stack: event.error && event.error.stack });
});

window.sarn.onPriceBegin(() => priceCheck());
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
