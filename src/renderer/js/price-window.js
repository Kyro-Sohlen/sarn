import { render, bind } from './views/price.js';
import {
  manualHtml,
  bindManual,
  manualItemText,
  visibleVariants,
  rollText,
  manualResultsHtml,
  bindManualResults
} from './views/manual.js';
import { toast } from './lib.js';

const root = document.getElementById('price-root');
const leagueChip = document.getElementById('league-chip');
const manualButton = document.getElementById('btn-manual');

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  console.error('[price] unhandled', reason && reason.stack ? reason.stack : String(reason));
});

const ctx = {
  state: null,
  trade: null,
  tradeStatus: 'idle',
  tradeError: '',
  tradeStep: '',
  disabledFilters: [],
  enabledIds: [],
  socketEnabled: false,
  skillEnabled: false,
  nonCorruptedOnly: false,
  mins: {},
  openListings: new Set(),
  busy: null,
  maxs: {},
  widenLevel: 0,
  listingLimit: 20,
  dirty: false,
  mode: 'stats',
  savedStats: null,
  compact: true,
  lastItemText: '',
  manualOpen: false,
  manualFallback: false,
  manualReturn: false,
  manual: null,
  toast,
  openExternal: (url) => window.sarn.openExternal(url),
  priceCheck,
  searchNow,
  widen,
  loadMore,
  toggleFilter,
  toggleSocketFilter,
  toggleIlvlFilter,
  toggleLinksFilter,
  toggleSkillFilter,
  toggleListing,
  setMin,
  setMinLive,
  setMax,
  setMaxLive,
  switchToBase,
  switchToStats,
  toggleCorrupted,
  toggleNonCorrupted,
  openManual,
  editManual,
  closeManual,
  redrawManual,
  manualSearch,
  manualSetMode,
  manualPick,
  manualPickBase,
  manualPickGem,
  manualPickCurrency,
  manualSetVariant,
  manualCorruptionSearch,
  manualAddCorruption,
  manualModSearch,
  manualAddMod,
  manualBlankMod,
  manualOptionSelect,
  manualUse,
  manualPrice,
  returnToManual
};

function signalPriceReady() {
  // One rAF schedules the new DOM; the second waits for the compositor to commit
  // it. Showing in the first rAF can present the previous item's cached frame.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      try {
        window.sarn.priceReady();
      } catch {
        /* older preload */
      }
    });
  });
}

function newManual() {
  return {
    open: true,
    mode: 'unique',
    query: '',
    results: [],
    searching: false,
    searchSeq: 0,
    unique: null,
    item: null,
    variantId: null,
    ilvl: 85,
    quality: 0,
    gemLevel: 1,
    gemMaxLevel: 20,
    props: {
      armour: '',
      evasion: '',
      energyShield: '',
      ward: '',
      block: '',
      damageMin: '',
      damageMax: '',
      aps: '',
      crit: ''
    },
    mods: [],
    corruptions: [],
    addingCorruption: false,
    corruptionQuery: '',
    corruptionResults: [],
    corruptionSearchSeq: 0,
    addingMod: false,
    modQuery: '',
    modResults: [],
    modSearchSeq: 0,
    optionsIndex: null,
    error: ''
  };
}

function draw() {
  const scroller = root.querySelector('.price-scroll');
  const scroll = scroller ? scroller.scrollTop : 0;
  leagueChip.textContent = currentLeague() || '—';
  if (manualButton) {
    manualButton.disabled = false;
    manualButton.title = 'Build an item manually';
  }
  manualButton.classList.toggle('is-active', ctx.manualOpen);
  // The top Manual switch is only useful when there is no item to price.
  manualButton.hidden = Boolean(
    ctx.manualOpen || ctx.tradeStatus === 'loading' || (ctx.trade && ctx.trade.item)
  );
  if (ctx.manualOpen) {
    root.innerHTML = manualHtml(ctx);
    bindManual(root, ctx);
  } else {
    root.innerHTML = render(ctx);
    bind(root, ctx);
  }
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
  if (!ctx.manualOpen && (ctx.tradeStatus === 'loading' || !ctx.trade)) return;
  if (fitTimer) clearTimeout(fitTimer);
  fitTimer = setTimeout(() => {
    fitTimer = null;
    try {
      const header = document.querySelector('.popup-head');

      // The manual fallback is a compact card that grows only when its own
      // content needs more room. Measuring .manual-scroll (not the flex-filled
      // .manual) keeps the window at content height up to the normal maximum.
      if (ctx.manualOpen) {
        const manual = root.querySelector('.manual');
        const manualHeader = manual ? manual.querySelector('.manual-header') : null;
        const manualScroll = manual ? manual.querySelector('.manual-scroll') : null;
        const scrollStyle = manualScroll ? getComputedStyle(manualScroll) : null;
        const scrollPadding = scrollStyle
          ? (parseFloat(scrollStyle.paddingTop) || 0) + (parseFloat(scrollStyle.paddingBottom) || 0)
          : 0;
        const children = manualScroll ? [...manualScroll.children] : [];
        const content =
          (manualHeader ? manualHeader.offsetHeight : 0) +
          scrollPadding +
          children.reduce((sum, child) => {
            if (child.hidden || child.offsetParent === null) return sum;
            const style = getComputedStyle(child);
            return (
              sum +
              child.offsetHeight +
              (parseFloat(style.marginTop) || 0) +
              (parseFloat(style.marginBottom) || 0)
            );
          }, 0);
        if (!content) return;
        const height = Math.ceil((header ? header.offsetHeight : 0) + content + 18);
        window.sarn.fitPrice(height, ctx.manualFallback === true);
        return;
      }

      const footer = document.querySelector('.popup-foot');
      const fixed = root.querySelector('.price-fixed');
      const scroller = root.querySelector('.price-scroll');
      const inner = scroller ? scroller.firstElementChild : null;
      let scrollHeight = inner ? inner.offsetHeight : scroller ? scroller.scrollHeight : root.scrollHeight;

      // The window should be tall enough for ten collapsed listings, not the whole
      // result set. The remaining rows stay inside the listing scroller.
      const list = scroller ? scroller.querySelector('.listing-list') : null;
      if (list && inner) {
        const rows = [...list.querySelectorAll('.listing')].slice(0, 10);
        if (rows.length === 10) {
          const card = list.closest('.card');
          const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
          const heads = rows
            .map((row) => row.querySelector('.listing-head') || row)
            .reduce((sum, head) => sum + head.getBoundingClientRect().height, 0);
          const visible = heads + gap * 9;
          const cardPadding = card ? parseFloat(getComputedStyle(card).paddingBottom) || 0 : 0;
          const desiredCard = list.getBoundingClientRect().top - (card ? card.getBoundingClientRect().top : 0) + visible + cardPadding + 2;
          scrollHeight = Math.min(scrollHeight, Math.ceil(desiredCard));
        }
      }

      const content = (fixed ? fixed.offsetHeight + 8 : 0) + scrollHeight;
      if (!content) return;
      // popup-body padding: 2px top + 12px bottom, plus 2px slack against rounding.
      const height = Math.ceil(
        (header ? header.offsetHeight : 0) + content + (footer ? footer.offsetHeight : 0) + 16
      );
      window.sarn.fitPrice(height, false);
    } catch {
      /* resizing is cosmetic */
    }
  }, 80);
}

function updateFooter() {
  const trade = ctx.trade;
  const openButton = document.getElementById('btn-open-trade');
  const widenButton = document.getElementById('btn-widen');
  const foot = document.querySelector('.popup-foot');
  if (foot) foot.hidden = ctx.manualOpen;
  if (ctx.manualOpen) {
    if (openButton) openButton.hidden = true;
    if (widenButton) widenButton.hidden = true;
    return;
  }
  if (openButton) openButton.hidden = false;
  if (openButton) openButton.disabled = !(trade && trade.ok && trade.url);
  if (widenButton) {
    widenButton.hidden = !(trade && trade.ok && trade.total === 0 && trade.canWiden);
  }
}

/* ---------------- manual builder ---------------- */

function openManual() {
  ctx.manual = newManual();
  ctx.manualOpen = true;
  ctx.manualFallback = false;
  ctx.manualReturn = false;
  draw();
}

async function editManual() {
  const item = ctx.trade && ctx.trade.item;
  if (!item) {
    openManual();
    return;
  }
  const manual = newManual();
  manual.item = {
    name: item.name || '',
    base: item.baseType || item.tradeBase || '',
    class: item.itemClass || '',
    rarity: item.rarity || 'rare',
    corrupted: Boolean(item.corrupted),
    unidentified: Boolean(item.unidentified)
  };
  if (manual.item.base && (!manual.item.class || /^misc$/i.test(manual.item.class))) {
    try {
      const response = await window.sarn.manualBases({ query: manual.item.base });
      const match =
        response &&
        response.ok &&
        (response.items || []).find(
          (base) => String(base.name).toLowerCase() === String(manual.item.base).toLowerCase()
        );
      if (match && match.class) manual.item.class = match.class;
    } catch {
      /* keep the parsed class */
    }
  }
  manual.ilvl = Number.isFinite(item.itemLevel) ? item.itemLevel : 85;
  manual.quality = Number.isFinite(item.quality) ? item.quality : 0;
  const defences = item.defences || {};
  const weapon = item.weapon || {};
  const physical = Array.isArray(weapon.physical) ? weapon.physical[0] : null;
  manual.props = {
    armour: Number.isFinite(defences.armour) ? defences.armour : '',
    evasion: Number.isFinite(defences.evasion) ? defences.evasion : '',
    energyShield: Number.isFinite(defences.energyShield) ? defences.energyShield : '',
    ward: Number.isFinite(defences.ward) ? defences.ward : '',
    block: Number.isFinite(defences.block) ? defences.block : '',
    damageMin: Array.isArray(physical) ? physical[0] : '',
    damageMax: Array.isArray(physical) ? physical[1] : '',
    aps: Number.isFinite(weapon.aps) ? weapon.aps : '',
    crit: Number.isFinite(weapon.crit) ? weapon.crit : ''
  };
  manual.mods = (item.mods || [])
    .filter((mod) => mod && (mod.text || mod.display))
    .map((mod) => ({
      text: mod.text || mod.display,
      original: mod.text || mod.display,
      implicit: mod.type === 'implicit'
    }));
  ctx.manual = manual;
  ctx.manualOpen = true;
  draw();
}

function closeManual() {
  ctx.manualOpen = false;
  draw();
}

function redrawManual() {
  if (ctx.manualOpen) draw();
}

function applyVariant(variantId) {
  const variants = visibleVariants(ctx);
  const variant =
    variants.find((entry) => entry.id === variantId) ||
    variants.find((entry) => entry.current) ||
    variants[0];
  if (!variant) return;
  ctx.manual.variantId = variant.id;
  ctx.manual.mods = (variant.mods || []).map((mod, index) => ({
    key: `${variant.id}-${index}`,
    text: rollText(mod.text),
    original: mod.text,
    implicit: Boolean(mod.implicit),
    alternatives: mod.alternatives || []
  }));
}

function setManualSearchBusy(busy) {
  const card = root.querySelector('.manual-search-card');
  if (!card) return;
  card.classList.toggle('is-searching', busy);
  const button = card.querySelector('[data-manual-search]');
  if (button) button.disabled = busy;
  const message = card.querySelector('.manual-search-message');
  if (message) {
    if (busy) message.textContent = 'Searching…';
    message.hidden = !busy;
  }
}

function paintManualResults() {
  if (!ctx.manual) return;
  const card = root.querySelector('.manual-search-card');
  if (!card) return;
  const results = card.querySelector('.manual-results');
  const html = manualResultsHtml(ctx.manual);
  if (results) {
    results.innerHTML = html;
    results.hidden = !html.trim();
  }
  const error = card.querySelector('.manual-search-error');
  if (error) {
    error.textContent = ctx.manual.error || '';
    error.hidden = !ctx.manual.error;
  }
  const message = card.querySelector('.manual-search-message');
  if (message) {
    const query = String(ctx.manual.query || '').trim();
    if (ctx.manual.searching) {
      message.textContent = 'Searching…';
      message.hidden = false;
    } else {
      message.textContent = 'No matching items.';
      message.hidden = Boolean(html.trim()) || query.length < 2;
    }
  }
  bindManualResults(root, ctx);
  requestFit();
}

async function manualSearch() {
  if (!ctx.manual) return;
  const input = root.querySelector('[data-manual-query]');
  if (input) ctx.manual.query = input.value;
  const query = String(ctx.manual.query || '').trim();
  const seq = ++ctx.manual.searchSeq;
  ctx.manual.searching = true;
  ctx.manual.error = '';
  setManualSearchBusy(true);
  try {
    const [uniqueResponse, baseResponse, gemResponse] = await Promise.all([
      window.sarn.manualSearch({ query }).catch((error) => ({ ok: false, message: error.message })),
      window.sarn.manualBases({ query }).catch((error) => ({ ok: false, message: error.message })),
      window.sarn.manualGems({ query }).catch((error) => ({ ok: false, message: error.message }))
    ]);
    if (seq !== ctx.manual.searchSeq) return;
    const uniques = uniqueResponse && uniqueResponse.ok
      ? (uniqueResponse.items || []).map((item) => ({ ...item, kind: 'unique' }))
      : [];
    const gems = gemResponse && gemResponse.ok ? gemResponse.items || [] : [];
    const gemNames = new Set(gems.map((item) => String(item.name).toLowerCase()));
    const bases = baseResponse && baseResponse.ok
      ? (baseResponse.items || [])
          .filter((item) => !(/gem/i.test(item.class || '') && gemNames.has(String(item.name).toLowerCase())))
          .map((item) => ({ ...item, kind: 'base' }))
      : [];
    ctx.manual.results = [...uniques, ...gems, ...bases];
    if (!uniques.length && !gems.length && !bases.length) {
      ctx.manual.error =
        (uniqueResponse && uniqueResponse.message) ||
        (baseResponse && baseResponse.message) ||
        (gemResponse && gemResponse.message) ||
        '';
    }
  } catch (error) {
    if (seq !== ctx.manual.searchSeq) return;
    ctx.manual.error = error.message;
  } finally {
    if (seq !== ctx.manual.searchSeq) return;
    ctx.manual.searching = false;
    setManualSearchBusy(false);
    paintManualResults();
  }
}

async function manualPick(id) {
  if (!ctx.manual) return;
  if (ctx.manual.searchTimer) {
    clearTimeout(ctx.manual.searchTimer);
    ctx.manual.searchTimer = null;
  }
  ctx.manual.error = '';
  try {
    const response = await window.sarn.manualUnique({ id });
    if (!response || !response.ok) {
      ctx.manual.error = (response && response.message) || 'Could not load that unique.';
      draw();
      return;
    }
    ctx.manual.unique = response.unique;
    ctx.manual.item = null;
    ctx.manual.variantId = null;
    ctx.manual.corruptions = [];
    ctx.manual.addingCorruption = false;
    ctx.manual.corruptionResults = [];
    const variants = visibleVariants(ctx);
    applyVariant((variants.find((entry) => entry.current) || variants[0] || {}).id);
    draw();
  } catch (error) {
    ctx.manual.error = error.message;
    draw();
  }
}

function manualSetMode(mode) {
  if (!ctx.manual) return;
  ctx.manual.mode = mode === 'rare' ? 'rare' : 'unique';
  ctx.manual.query = '';
  ctx.manual.results = [];
  ctx.manual.searchSeq += 1;
  ctx.manual.searching = false;
  draw();
}

function manualPickBase(id) {
  if (!ctx.manual) return;
  const base = (ctx.manual.results || []).find((entry) => entry.id === id);
  if (!base) return;
  ctx.manual.unique = null;
  ctx.manual.item = {
    name: '',
    base: base.name,
    class: base.class || '',
    rarity: 'rare',
    corrupted: false,
    unidentified: false
  };
  ctx.manual.variantId = null;
  ctx.manual.props = {
    armour: '',
    evasion: '',
    energyShield: '',
    ward: '',
    block: '',
    damageMin: '',
    damageMax: '',
    aps: '',
    crit: ''
  };
  ctx.manual.mods = [];
  ctx.manual.corruptions = [];
  ctx.manual.addingCorruption = false;
  ctx.manual.addingMod = false;
  ctx.manual.modResults = [];
  ctx.manual.optionsIndex = null;
  ctx.manual.error = '';
  draw();
}

function startSimpleManualItem(item, extra = {}) {
  ctx.manual.unique = null;
  ctx.manual.item = {
    name: '',
    base: item.name,
    class: item.class || '',
    rarity: extra.rarity || 'rare',
    corrupted: false,
    unidentified: false
  };
  ctx.manual.variantId = null;
  ctx.manual.ilvl = 85;
  ctx.manual.quality = 0;
  ctx.manual.gemLevel = extra.gemLevel || 1;
  ctx.manual.gemMaxLevel = extra.gemMaxLevel || 20;
  ctx.manual.gemTransfigured = Boolean(extra.gemTransfigured);
  ctx.manual.props = {};
  ctx.manual.mods = [];
  ctx.manual.corruptions = [];
  ctx.manual.addingCorruption = false;
  ctx.manual.addingMod = false;
  ctx.manual.modResults = [];
  ctx.manual.optionsIndex = null;
  ctx.manual.error = '';
  draw();
}

function manualPickGem(name, className = 'Skill Gems', maxLevel = 20) {
  if (!ctx.manual || !name) return;
  startSimpleManualItem(
    { name, class: className },
    { rarity: 'gem', gemLevel: 1, gemMaxLevel: maxLevel, gemTransfigured: /\bof\b/i.test(name) }
  );
}

function manualPickCurrency(name, className = 'Stackable Currency') {
  if (!ctx.manual || !name) return;
  startSimpleManualItem({ name, class: className }, { rarity: 'currency' });
}

async function manualModSearch() {
  if (!ctx.manual || !ctx.manual.addingMod) return;
  const input = root.querySelector('[data-manual-mod-query]');
  if (input) ctx.manual.modQuery = input.value;
  const seq = ++ctx.manual.modSearchSeq;
  try {
    const response = await window.sarn.manualMods({ query: ctx.manual.modQuery || '' });
    if (seq !== ctx.manual.modSearchSeq) return;
    ctx.manual.modResults = response && response.ok ? response.items || [] : [];
    if (response && !response.ok) ctx.manual.error = response.message || 'Could not load modifiers.';
  } catch (error) {
    if (seq !== ctx.manual.modSearchSeq) return;
    ctx.manual.error = error.message;
  }
  draw();
  const next = root.querySelector('[data-manual-mod-query]');
  if (next) {
    next.focus();
    next.setSelectionRange(next.value.length, next.value.length);
  }
}

function manualAddMod(payload) {
  if (!ctx.manual) return;
  ctx.manual.mods.push({
    text: payload && payload.text ? rollText(payload.text) : '',
    original: payload && payload.text ? payload.text : '',
    implicit: Boolean(payload && payload.implicit),
    alternatives: payload && payload.alternatives ? payload.alternatives : []
  });
  ctx.manual.addingMod = false;
  ctx.manual.modQuery = '';
  ctx.manual.modResults = [];
  ctx.manual.modSearchSeq += 1;
  draw();
}

function manualBlankMod() {
  manualAddMod({ text: '', implicit: false });
}

function manualOptionSelect(index, altIndex) {
  if (!ctx.manual) return;
  const mod = ctx.manual.mods[index];
  const alternative = mod && mod.alternatives && mod.alternatives[altIndex];
  if (!alternative) return;
  mod.text = rollText(alternative.text);
  mod.original = alternative.text;
  ctx.manual.optionsIndex = null;
  draw();
}

function manualSetVariant(id) {
  if (!ctx.manual || !ctx.manual.unique) return;
  applyVariant(id);
  draw();
}

async function manualCorruptionSearch() {
  if (!ctx.manual || !ctx.manual.addingCorruption) return;
  const input = root.querySelector('[data-manual-corrupt-query]');
  if (input) ctx.manual.corruptionQuery = input.value;
  const seq = ++ctx.manual.corruptionSearchSeq;
  try {
    const response = await window.sarn.manualCorruptions({ query: ctx.manual.corruptionQuery || '' });
    if (seq !== ctx.manual.corruptionSearchSeq) return;
    ctx.manual.corruptionResults = response && response.ok ? response.items || [] : [];
    if (response && !response.ok) ctx.manual.error = response.message || 'Could not load corrupted implicits.';
  } catch (error) {
    if (seq !== ctx.manual.corruptionSearchSeq) return;
    ctx.manual.error = error.message;
  }
  draw();
  const next = root.querySelector('[data-manual-corrupt-query]');
  if (next) {
    next.focus();
    next.setSelectionRange(next.value.length, next.value.length);
  }
}

function manualAddCorruption(id) {
  if (!ctx.manual || ctx.manual.corruptions.length >= 2) return;
  const picked = (ctx.manual.corruptionResults || []).find((entry) => entry.id === id);
  if (!picked) return;
  ctx.manual.corruptions.push({
    text: rollText(picked.text),
    original: picked.text
  });
  ctx.manual.addingCorruption = false;
  ctx.manual.corruptionQuery = '';
  ctx.manual.corruptionResults = [];
  ctx.manual.corruptionSearchSeq += 1;
  draw();
}

function manualPrice() {
  if (!ctx.manual) return;
  const text = manualItemText(ctx);
  if (!text) {
    ctx.manual.error = 'Pick a unique and edit at least one line.';
    draw();
    return;
  }
  ctx.manualOpen = false;
  ctx.manualReturn = true;
  ctx.manual.error = '';
  ctx.mode = 'stats';
  ctx.savedStats = null;
  ctx.enabledIds = undefined;
  ctx.socketEnabled = false;
  ctx.skillEnabled = false;
  ctx.nonCorruptedOnly = false;
  ctx.mins = {};
  ctx.maxs = {};
  ctx.parts = {};
  ctx.exactBase = undefined;
  ctx.fracturedOnly = false;
  ctx.fromOcr = false;
  ctx.lastItemText = text;
  ctx.trade = null;
  ctx.tradeStatus = 'loading';
  ctx.openListings.clear();
  draw();
  void runCheck();
}

function returnToManual() {
  if (!ctx.manual) return;
  ctx.manualOpen = true;
  ctx.manualFallback = true;
  ctx.manualReturn = false;
  draw();
}

async function manualUse() {
  if (!ctx.manual) return;
  const text = manualItemText(ctx);
  if (!text) {
    ctx.manual.error = 'Pick a unique and edit at least one line.';
    draw();
    return;
  }
  try {
    const result = await window.sarn.priceCheck({
      requestId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      previewOnly: true,
      itemText: text,
      league: ctx.league || undefined,
      mins: {},
      maxs: {},
      listingLimit: ctx.listingLimit || 20
    });
    if (!result || !result.ok) {
      ctx.manual.error = (result && result.message) || 'Could not build the item preview.';
      draw();
      return;
    }
    ctx.manualOpen = false;
    ctx.manualReturn = true;
    ctx.manual.error = '';
    ctx.mode = 'stats';
    ctx.savedStats = null;
    ctx.enabledIds = result.filters.filter((filter) => filter.enabled).map((filter) => filter.id);
    ctx.mins = {};
    ctx.maxs = {};
    ctx.parts = {};
    ctx.exactBase = undefined;
    ctx.fracturedOnly = false;
    ctx.fromOcr = false;
    ctx.lastItemText = text;
    ctx.trade = result;
    ctx.tradeStatus = 'idle';
    ctx.openListings.clear();
    draw();
  } catch (error) {
    ctx.manual.error = error.message;
    draw();
  }
}

manualButton.addEventListener('click', () => {
  if (ctx.manualOpen) closeManual();
  else openManual();
});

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
  if ('socketEnabled' in opts) ctx.socketEnabled = Boolean(opts.socketEnabled);
  if ('skillEnabled' in opts) ctx.skillEnabled = Boolean(opts.skillEnabled);
  if ('widenLevel' in opts) ctx.widenLevel = Number(opts.widenLevel) || 0;
  if ('listingLimit' in opts) ctx.listingLimit = Number(opts.listingLimit) || 20;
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
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    ctx.requestId = requestId;
    const result = await window.sarn.priceCheck({
      requestId,
      enabledIds: ctx.enabledIds,
      widenLevel: ctx.widenLevel || 0,
      itemText: ctx.lastItemText || undefined,
      league: ctx.league || undefined,
      fromOcr: ctx.fromOcr === true,
      mins: ctx.mins,
      maxs: ctx.maxs,
      listingLimit: ctx.listingLimit || 20,
      exactBase: ctx.exactBase,
      fracturedOnly: ctx.fracturedOnly,
      corruptedOnly: ctx.corruptedOnly,
      nonCorruptedOnly: ctx.nonCorruptedOnly === true,
      socketEnabled: ctx.socketEnabled,
      skillEnabled: ctx.skillEnabled
    });

    ctx.trade = result;
    ctx.tradeStatus = 'idle';
    ctx.openListings.clear();
    ctx.dirty = false;
    if (result.ok) ctx.listingLimit = result.listingLimit || ctx.listingLimit || 20;
    if (result.ok && Array.isArray(result.filters)) {
      ctx.enabledIds = result.filters.filter((filter) => filter.enabled).map((filter) => filter.id);
      if (ctx.mode === 'base') {
        const fractured = result.filters
          .filter((filter) => filter.fractured || /fractured/i.test(`${filter.label || ''} ${filter.display || ''}`))
          .map((filter) => filter.id);
        ctx.enabledIds = [...new Set([...ctx.enabledIds, ...fractured])];
      }
      if (result.item && result.item.rarity === 'unique') {
        // Carry the band floors into the next explicit search, so the visible
        // sliders and the query agree.
        const nextMins = { ...ctx.mins };
        const nextParts = { ...ctx.parts };
        for (const filter of result.filters) {
          if (filter.parts && filter.parts.length > 1) {
            const values = filter.parts.map((part) =>
              Number.isFinite(part.value) ? part.value : part.min
            );
            nextParts[filter.id] = values;
            nextMins[filter.id] = Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) / 100;
            continue;
          }
          if (filter.bounds && Number.isFinite(filter.min) && !Number.isFinite(ctx.mins[filter.id])) {
            nextMins[filter.id] = filter.min;
          }
        }
        ctx.mins = nextMins;
        ctx.parts = nextParts;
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

function loadMore() {
  if (!ctx.trade || !ctx.trade.canLoadMore) return;
  ctx.listingLimit = Math.min(30, (ctx.trade.listingLimit || ctx.listingLimit || 20) + 10);
  void runCheck();
}

function toggleFilter(id) {
  const enabled = new Set(ctx.enabledIds || []);
  if (enabled.has(id)) enabled.delete(id);
  else enabled.add(id);
  ctx.enabledIds = [...enabled];
  markDirty();
}

function toggleSocketFilter() {
  ctx.socketEnabled = !ctx.socketEnabled;
  markDirty();
  void runCheck();
}

function enabledFilterIds() {
  if (Array.isArray(ctx.enabledIds)) return new Set(ctx.enabledIds);
  return new Set(
    (ctx.trade?.filters || []).filter((filter) => filter.enabled).map((filter) => filter.id)
  );
}

function toggleIlvlFilter() {
  const mins = { ...ctx.mins };
  if (Number.isFinite(mins['misc.ilvl'])) delete mins['misc.ilvl'];
  else mins['misc.ilvl'] = Number.isFinite(ctx.trade?.item?.itemLevel) ? ctx.trade.item.itemLevel : 85;
  ctx.mins = mins;
  markDirty();
  void runCheck();
}

function toggleLinksFilter() {
  const ids = enabledFilterIds();
  if (ids.has('socket.links')) {
    ids.delete('socket.links');
  } else {
    ids.add('socket.links');
    if (!Number.isFinite(ctx.mins['socket.links']) && Number.isFinite(ctx.trade?.item?.links)) {
      ctx.mins = { ...ctx.mins, 'socket.links': ctx.trade.item.links };
    }
  }
  ctx.enabledIds = [...ids];
  markDirty();
  void runCheck();
}

function toggleSkillFilter() {
  ctx.skillEnabled = !ctx.skillEnabled;
  markDirty();
  void runCheck();
}

function setMin(id, value) {
  if (!Number.isFinite(value)) return;
  ctx.mins = { ...ctx.mins, [id]: Math.round(value * 100) / 100 };
  markDirty();
}

function setMinLive(id, value) {
  if (!Number.isFinite(value)) return;
  ctx.mins = { ...ctx.mins, [id]: Math.round(value * 100) / 100 };
  ctx.dirty = true;
}

function setMax(id, value) {
  const next = { ...ctx.maxs };
  if (Number.isFinite(value)) next[id] = Math.round(value * 100) / 100;
  else delete next[id];
  ctx.maxs = next;
  markDirty();
}

function setMaxLive(id, value) {
  const next = { ...ctx.maxs };
  if (Number.isFinite(value)) next[id] = Math.round(value * 100) / 100;
  else delete next[id];
  ctx.maxs = next;
  ctx.dirty = true;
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
  const isFractured = (filter) =>
    filter.fractured === true || /fractured/i.test(`${filter.label || ''} ${filter.display || ''}`);
  ctx.enabledIds = filters.filter(isFractured).map((filter) => filter.id);
  const existingIlvl = ctx.mins && ctx.mins['misc.ilvl'];
  const itemLevel = ctx.trade && ctx.trade.item && ctx.trade.item.itemLevel;
  const ilvl = Number.isFinite(existingIlvl)
    ? existingIlvl
    : Number.isFinite(itemLevel)
      ? itemLevel
      : null;
  ctx.mins = Number.isFinite(ilvl) ? { 'misc.ilvl': ilvl } : {};
  ctx.maxs = {};
  ctx.parts = {};
  ctx.exactBase = true;
  void runCheck();
}

function switchToStats() {
  ctx.mode = 'stats';
  ctx.enabledIds = Array.isArray(ctx.savedStats) ? ctx.savedStats : undefined;
  ctx.exactBase = undefined;
  ctx.mins = {};
  ctx.maxs = {};
  ctx.parts = {};
  void runCheck();
}

function toggleCorrupted() {
  ctx.corruptedOnly = !ctx.corruptedOnly;
  ctx.nonCorruptedOnly = false;
  markDirty();
  void runCheck();
}

function toggleNonCorrupted() {
  ctx.nonCorruptedOnly = !ctx.nonCorruptedOnly;
  if (ctx.nonCorruptedOnly) ctx.corruptedOnly = false;
  markDirty();
  void runCheck();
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

window.sarn.onPriceParsed((preview) => {
  if (!preview || !preview.ok || preview.requestId !== ctx.requestId) return;
  ctx.trade = preview;
  ctx.tradeStatus = 'idle';
  ctx.tradeError = null;
  draw();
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
    // Nothing usable was copied: open the Manual builder instead of a dead error
    // card. This is the one path that starts compact and grows to content.
    ctx.trade = null;
    ctx.tradeStatus = 'idle';
    ctx.tradeError = '';
    ctx.lastItemText = '';
    ctx.manual = newManual();
    ctx.manualOpen = true;
    ctx.manualFallback = true;
    draw();
    signalPriceReady();
    return;
  }

  // A failed auto-copy must not leave the previous item's text in place.
  ctx.manualFallback = false;
  ctx.manualReturn = false;
  ctx.lastItemText = text;
  ctx.mins = {};
  ctx.maxs = {};
  ctx.enabledIds = undefined;
  ctx.socketEnabled = false;
  ctx.skillEnabled = false;
  ctx.nonCorruptedOnly = false;
  ctx.exactBase = undefined;
  ctx.mode = 'stats';
  ctx.savedStats = undefined;
  ctx.parts = {};
  ctx.manualOpen = false;
  ctx.manual = null;
  ctx.manualReturn = false;
  // New item: never treat this as a background refresh. Without clearing the old
  // trade the popup keeps the previous item's cards visible while the new search
  // runs, which reads as opening the wrong item.
  ctx.trade = null;
  ctx.openListings.clear();
  ctx.tradeStatus = 'loading';
  ctx.tradeStep = 'reading the new item';
  ctx.tradeError = '';
  draw();
  // A new item is not a filter tweak: run immediately and show the full loading
  // state instead of the debounced background refresh.
  priceCheck({ itemText: text, enabledIds: undefined, mins: {}, maxs: {}, widenLevel: 0, listingLimit: 20, immediate: true });
  // Tell the main process the first frame is painted so it can show the window
  // already filled — avoids the empty flash when it appears.
  signalPriceReady();
});window.sarn.onState((state) => {
  const previousGame = ctx.state && ctx.state.settings && ctx.state.settings.gameProfile;
  const nextGame = state && state.settings && state.settings.gameProfile;
  if (previousGame && nextGame && previousGame !== nextGame) {
    leagueListPromise = null;
    ctx.league = '';
    ctx.manualOpen = false;
    ctx.manualFallback = false;
    ctx.manual = null;
    ctx.trade = null;
    ctx.tradeStatus = 'idle';
    ctx.lastItemText = '';
  }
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
