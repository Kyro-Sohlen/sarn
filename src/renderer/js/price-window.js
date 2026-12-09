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
  dirty: false,
  mode: 'stats',
  savedStats: null,
  compact: true,
  lastItemText: '',
  toast,
  openExternal: (url) => window.sarn.openExternal(url),
  priceCheck,
  searchNow,
  widen,
  toggleFilter,
  toggleListing,
  setMin,
  setMax,
  switchToBase,
  switchToStats,
  toggleCorrupted
};

function draw() {
  const scroller = root.querySelector('.price-scroll');
  const scroll = scroller ? scroller.scrollTop : 0;
  leagueChip.textContent = currentLeague() || '—';
  root.innerHTML = render(ctx);
  bind(root, ctx);
  const nextScroller = root.querySelector('.price-scroll');
  if (nextScroller) nextScroller.scrollTop = scroll;
  updateFooter();
  requestFit();
}

/* ---------------- auto height ---------------- */

let fitTimer = null;

// Grow/shrink the window to the rendered content. Skipped while loading (the
// loading card is not the final size) and debounced so a burst of renders only
// asks the main process once.
function requestFit() {
  if (ctx.tradeStatus === 'loading' || !ctx.trade) return;
  if (fitTimer) clearTimeout(fitTimer);
  fitTimer = setTimeout(() => {
    fitTimer = null;
    try {
      const header = document.querySelector('.popup-head');
      const footer = document.querySelector('.popup-foot');
      const fixed = root.querySelector('.price-fixed');
      const scroller = root.querySelector('.price-scroll');
      const inner = scroller ? scroller.firstElementChild : null;
      const content = scroller
        ? (fixed ? fixed.offsetHeight + 8 : 0) + (inner ? inner.offsetHeight : scroller.scrollHeight)
        : root.scrollHeight;
      if (!content) return;
      // popup-body padding: 2px top + 12px bottom, plus 2px slack against rounding.
      const height = Math.ceil(
        (header ? header.offsetHeight : 0) + content + (footer ? footer.offsetHeight : 0) + 16
      );
      window.sarn.fitPrice(height);
    } catch {
      /* resizing is cosmetic */
    }
  }, 80);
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

/* ---------------- league switcher ---------------- */

const leagueMenu = document.getElementById('league-menu');
let leagueListPromise = null;

function currentLeague() {
  return (
    ctx.league ||
    (ctx.trade && ctx.trade.league) ||
    (ctx.state && ctx.state.settings.trade && ctx.state.settings.trade.league) ||
    ''
  );
}

async function openLeagueMenu() {
  if (!leagueListPromise) {
    leagueListPromise = window.sarn.getLeagues().catch(() => []);
  }
  const response = await leagueListPromise;
  const leagues = Array.isArray(response)
    ? response
    : response && Array.isArray(response.leagues)
      ? response.leagues
      : [];
  const active = currentLeague();

  leagueMenu.replaceChildren(
    ...(leagues.length
      ? leagues.map((league) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = `league-item${league.id === active ? ' is-current' : ''}`;
          button.dataset.league = league.id;
          button.textContent = league.id;
          return button;
        })
      : [Object.assign(document.createElement('div'), { className: 'league-empty', textContent: 'No leagues' })])
  );

  leagueMenu.hidden = false;
  requestAnimationFrame(() => leagueMenu.classList.add('is-open'));
  leagueChip.setAttribute('aria-expanded', 'true');
}

function closeLeagueMenu() {
  leagueMenu.classList.remove('is-open');
  leagueChip.setAttribute('aria-expanded', 'false');
  setTimeout(() => {
    if (!leagueMenu.classList.contains('is-open')) leagueMenu.hidden = true;
  }, 150);
}

leagueChip.addEventListener('click', (event) => {
  event.stopPropagation();
  if (leagueMenu.hidden) openLeagueMenu();
  else closeLeagueMenu();
});

leagueMenu.addEventListener('click', (event) => {
  const item = event.target.closest('[data-league]');
  if (!item) return;
  ctx.league = item.dataset.league;
  closeLeagueMenu();
  draw();
  void runCheck();
});

document.addEventListener('click', (event) => {
  if (leagueMenu.hidden) return;
  if (!event.target || !event.target.closest) return;
  if (event.target.closest('.popup-header')) return;
  if (leagueMenu.contains(event.target) || leagueChip.contains(event.target)) return;
  closeLeagueMenu();
});

/* ---------------- explicit search ---------------- */

// Filter changes do not spend a request. The popup opens with a general search
// (default stats), the user fine-tunes freely, and one press of Search sends the
// final selection. That is the difference between one request and a dozen.

let checkInFlight = false;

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

function markDirty() {
  ctx.dirty = true;
  ctx.busy = null;
  draw();
}

async function waitForBudget() {
  try {
    const cooldown = await window.sarn.tradeCooldown();
    const wait = Math.max(cooldown.search || 0, cooldown.fetch || 0);
    if (wait <= 250) return;

    ctx.busy = { all: true };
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
  if (checkInFlight) return;
  checkInFlight = true;

  const background = Boolean(ctx.trade && ctx.trade.ok);
  ctx.busy = { all: true };
  if (!background) {
    ctx.tradeStatus = 'loading';
    ctx.tradeStep = 'reading clipboard';
  }
  draw();

  try {
    await waitForBudget();
    const result = await window.sarn.priceCheck({
      enabledIds: ctx.enabledIds,
      widenLevel: ctx.widenLevel || 0,
      itemText: ctx.lastItemText || undefined,
      league: ctx.league || undefined,
      fromOcr: ctx.fromOcr === true,
      mins: ctx.mins,
      maxs: ctx.maxs,
      exactBase: ctx.exactBase,
      fracturedOnly: ctx.fracturedOnly,
      corruptedOnly: ctx.corruptedOnly
    });

    ctx.trade = result;
    ctx.tradeStatus = 'idle';
    ctx.openListings.clear();
    ctx.dirty = false;
    if (result.ok && Array.isArray(result.filters)) {
      ctx.enabledIds = result.filters.filter((filter) => filter.enabled).map((filter) => filter.id);
      // Keep the two-handled ranges as explicit values for the next search. This
      // is what makes the unique ranges recovered from listings active after the
      // first check (the backend cannot know them before the fetch).
      ctx.mins = { ...ctx.mins };
      ctx.maxs = { ...ctx.maxs };
      for (const filter of result.filters) {
        if (!filter.doubleRange) continue;
        if (!Number.isFinite(ctx.mins[filter.id]) && Number.isFinite(filter.min)) {
          ctx.mins[filter.id] = filter.min;
        }
        if (!Number.isFinite(ctx.maxs[filter.id]) && Number.isFinite(filter.max)) {
          ctx.maxs[filter.id] = filter.max;
        }
      }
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
    draw();
  }
}

function priceCheck(overrides = {}) {
  applyOptions(overrides);
  if (overrides.immediate) {
    void runCheck();
    return;
  }
  markDirty();
}

function searchNow() {
  void runCheck();
}

function widen() {
  const current = (ctx.trade && ctx.trade.widenLevel) || 0;
  ctx.widenLevel = Math.min(4, current + 1);
  void runCheck();
}

function toggleFilter(id) {
  const enabled = new Set(ctx.enabledIds || []);
  if (enabled.has(id)) enabled.delete(id);
  else enabled.add(id);
  ctx.enabledIds = [...enabled];
  markDirty();
}

function setMin(id, value) {
  if (!Number.isFinite(value)) return;
  ctx.mins = { ...ctx.mins, [id]: Math.round(value) };
  markDirty();
}

function setMax(id, value) {
  const next = { ...ctx.maxs };
  if (Number.isFinite(value)) next[id] = Math.round(value);
  else delete next[id];
  ctx.maxs = next;
  markDirty();
}

/**
 * Search the base type with no rolled stats (Simplex Amulet and friends). Fractured
 * stats are part of the base's identity — they cannot be rerolled — so they are kept
 * unless the user turns that off.
 */
/**
 * Switch between "stats" (the item's rolled affixes) and "base" (the base type itself).
 * Base mode keeps only fractured stats: they cannot be rerolled, so they are part of
 * what the base is.
 */
function switchToBase() {
  const filters = ctx.trade && Array.isArray(ctx.trade.filters) ? ctx.trade.filters : [];
  if (ctx.mode !== 'base') ctx.savedStats = Array.isArray(ctx.enabledIds) ? [...ctx.enabledIds] : null;
  ctx.mode = 'base';
  ctx.enabledIds = filters.filter((filter) => filter.fractured).map((filter) => filter.id);
  ctx.mins = {};
  ctx.maxs = {};
  ctx.exactBase = true;
  void runCheck();
}

function switchToStats() {
  ctx.mode = 'stats';
  ctx.enabledIds = Array.isArray(ctx.savedStats) ? ctx.savedStats : undefined;
  ctx.exactBase = undefined;
  ctx.mins = {};
  ctx.maxs = {};
  void runCheck();
}

function toggleCorrupted() {
  ctx.corruptedOnly = !ctx.corruptedOnly;
  markDirty();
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
  if (event.key === 'Enter' && !event.repeat) {
    event.preventDefault();
    searchNow();
  }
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
  ctx.fromOcr = Boolean(payload && payload.fromScreen);

  if (payload && payload.copyFailed) {
    ctx.trade = null;
    ctx.tradeStatus = 'error';
    ctx.tradeError =
      (payload && payload.errorText) ||
      'Nothing was copied — hover an item in game and press the hotkey again.';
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
