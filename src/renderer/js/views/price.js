import { esc, kbdHtml } from '../lib.js';

const CURRENCY_LABEL = {
  chaos: 'chaos',
  divine: 'divine',
  exalted: 'exalted',
  mirror: 'mirror',
  alch: 'alchemy',
  vaal: 'vaal',
  regal: 'regal',
  alteration: 'alteration',
  fusing: 'fusing',
  aug: 'augment'
};

function currency(id) {
  return CURRENCY_LABEL[id] || id || '?';
}

function priceHtml(price) {
  const amount = typeof price.amount === 'number' ? price.amount : Number(price.amount);
  const rounded = Number.isInteger(amount) ? String(amount) : amount.toFixed(2).replace(/0$/, '');
  return `<span class="price"><strong>${esc(rounded)}</strong><em>${esc(currency(price.currency))}</em></span>`;
}

function deltaClass(delta) {
  if (delta === null || delta === 0) return 'flat';
  return delta > 0 ? 'up' : 'down';
}

function modRowsHtml(listing) {
  if (!listing.mods.length) return `<p class="muted small">No mod lines returned.</p>`;
  return `<div class="mod-list">${listing.mods
    .map((mod) => {
      const delta = mod.delta === null ? '' : `<span class="delta ${deltaClass(mod.delta)}">${mod.delta > 0 ? '+' : ''}${mod.delta}</span>`;
      return `<div class="mod-row mod-${esc(mod.type)}">
        <span class="mod-text">${esc(mod.text)}</span>
        ${delta}
      </div>`;
    })
    .join('')}</div>`;
}

function listingHtml(listing, openSet) {
  const isOpen = openSet.has(listing.id);
  const corruptedChip = listing.corrupted ? `<span class="chip chip-warn">corrupted</span>` : '';
  return `
    <article class="listing ${isOpen ? 'is-open' : ''}" data-listing="${esc(listing.id)}">
      <button class="listing-head" data-listing-toggle="${esc(listing.id)}" aria-expanded="${isOpen}">
        ${priceHtml(listing.price)}
        <span class="listing-main">
          <span class="listing-name rarity-${esc(listing.rarity)}">${esc(listing.name || listing.typeLine)}</span>
          <span class="listing-meta">ilvl ${esc(listing.ilvl ?? '?')}${listing.corrupted ? ' · corrupted' : ''}</span>
        </span>
        <svg class="icon chevron"><use href="#i-chevron" /></svg>
      </button>
      <div class="listing-detail" ${isOpen ? '' : 'hidden'}>
        <div class="listing-account">${esc(listing.account)} · ${esc(listing.typeLine)}</div>
        ${modRowsHtml(listing)}
        ${corruptedChip && !isOpen ? '' : ''}
      </div>
    </article>`;
}

function filtersHtml(result) {
  if (!result.filters.length) return '';

  const rows = result.filters
    .map((filter) => {
      const disabled = Boolean(filter.disabled);
      const hasSlider = filter.bounds && Number.isFinite(filter.min);
      const slider = hasSlider
        ? `<input class="stat-range" type="range" min="${filter.bounds.min}" max="${filter.bounds.max}" step="1"
             value="${filter.min}" data-min="${esc(filter.id)}" title="Minimum accepted value" />`
        : '';

      return `
        <div class="stat-row ${disabled ? 'is-off' : ''}">
          <button class="check" data-filter="${esc(filter.id)}" aria-pressed="${!disabled}" aria-label="Toggle ${esc(filter.mod)}">
            <svg class="icon"><use href="#i-check" /></svg>
          </button>
          <div class="stat-body">
            <div class="stat-label">${esc(filter.mod)}</div>
            <div class="stat-controls">
              ${slider}
              <span class="stat-value" id="min-${esc(filter.id)}">${hasSlider ? esc(filter.min) : '—'}</span>
            </div>
          </div>
        </div>`;
    })
    .join('');

  return `
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Stat filters</span>
        <span class="chip">${result.filters.filter((filter) => !filter.disabled).length}/${result.filters.length}</span>
      </div>
      <div class="stat-list">${rows}</div>
      ${result.unmatched.length
        ? `<p class="muted small" style="margin:8px 0 0">Unmatched mods (searched without): ${esc(result.unmatched.join(', '))}</p>`
        : ''}
    </section>`;
}

function summaryHtml(result, compact = false) {
  const item = result.item;
  const flags = [
    item.itemLevel ? `ilvl ${item.itemLevel}` : '',
    item.quality ? `+${item.quality}% quality` : '',
    item.corrupted ? 'corrupted' : ''
  ].filter(Boolean);

  const note = result.relaxed
    ? `Widened search: ${Math.round(result.margin * 100)}% margin${result.dropped.length ? ', without ' + result.dropped.length + ' mod' + (result.dropped.length > 1 ? 's' : '') : ''}.`
    : 'Listings match every stat filter at a 10% margin.';

  const widen = result.canWiden
    ? `<button class="btn" data-action="widen" title="One more search request">
         <svg class="icon"><use href="#i-spark" /></svg>
         Search wider
       </button>`
    : '';

  return `
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Your item</span>
        ${result.cached ? `<span class="chip" title="Served from memory — no request was made">cached</span>` : ''}
        ${compact ? '' : `<span class="chip chip-brass">${esc(result.league)}</span>`}
      </div>
      <div class="item-title rarity-${esc(item.rarity)}">${esc(item.name || item.baseType)}</div>
      <div class="muted small">${esc(item.baseType)}${flags.length ? ' · ' + esc(flags.join(' · ')) : ''}</div>
      <div class="hero-actions">
        <button class="btn btn-primary" data-action="open-trade">
          <svg class="icon"><use href="#i-external" /></svg>
          Open in browser
        </button>
        <button class="btn" data-action="price-again">Re-check</button>
        ${widen}
      </div>
      <p class="muted small" style="margin:10px 0 0">${esc(result.total)} online · ${esc(note)}</p>
      ${result.total === 0 && result.canWiden ? `<p class="muted small" style="margin:6px 0 0">No item matches all filters right now. “Search wider” makes one more request with a 70% margin — it is not automatic, so it does not burn your rate limit.</p>` : ''}
    </section>`;
}

export function render(ctx) {
  const hotkey = ctx.state ? ctx.state.settings.hotkeys.priceCheck : 'Alt+D';
  const status = ctx.tradeStatus || 'idle';
  const result = ctx.trade;

  // The popup does not need the hotkey explainer card; the companion does.
  const head = ctx.compact
    ? ''
    : `
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Price check</span>
        <span class="chip">PoE 1</span>
      </div>
      <div class="hotkey-display">${kbdHtml(hotkey)}</div>
      <p class="muted small" style="text-align:center;margin:0">
        Copy an item in game, then press the hotkey.<br />
        One clipboard read per press — nothing polls.
      </p>
      <div class="hero-actions" style="justify-content:center">
        <button class="btn btn-primary" data-action="price-check" ${status === 'loading' ? 'disabled' : ''}>
          ${status === 'loading' ? 'Checking…' : 'Price check clipboard'}
        </button>
      </div>
    </section>`;

  if (status === 'loading') {
    return `<div class="stack">${head}
      <section class="card"><div class="loading-row"><span class="spinner"></span>
      <span class="muted small">${esc(ctx.tradeStep || 'reading clipboard')}…</span></div></section>
    </div>`;
  }

  if (status === 'error') {
    return `<div class="stack">${head}
      <section class="card">
        <div class="card-head"><span class="eyebrow">Could not check</span><span class="chip chip-warn">error</span></div>
        <p class="muted small" style="margin:0">${esc(ctx.tradeError || 'Unknown error.')}</p>
      </section>
    </div>`;
  }

  if (!result) {
    return `<div class="stack">${head}
      <section class="card">
        <div class="card-head"><span class="eyebrow">Clipboard</span><span class="chip">waiting</span></div>
        <pre class="clip is-empty">Nothing checked yet. Hover an item in game, press Ctrl+C, then the hotkey above.</pre>
      </section>
    </div>`;
  }

  if (!result.ok) {
    const reasons = {
      'not-an-item': 'That clipboard text is not an item. Copy one in game with Ctrl+C.',
      'no-mods': 'That item has no mods to compare — nothing to search for.',
      'unsupported-kind': 'Gems, currency and divination cards are not priced yet.',
      'rate-limited': result.message || 'GGG rate limit reached. Wait a bit and try again.',
      'network': result.message || 'Could not reach pathofexile.com.',
      'mock-missing': 'Smoke fixture missing.'
    };
    return `<div class="stack">${head}
      <section class="card">
        <div class="card-head"><span class="eyebrow">Not priced</span><span class="chip chip-warn">${esc(result.reason || 'error')}</span></div>
        <p class="muted small" style="margin:0">${esc(reasons[result.reason] || result.message || 'Unknown reason.')}</p>
      </section>
    </div>`;
  }

  const listings = result.listings
    .map((listing) => listingHtml(listing, ctx.openListings))
    .join('');

  return `<div class="stack">
    ${summaryHtml(result, Boolean(ctx.compact))}
    ${filtersHtml(result)}
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Listings</span>
        <span class="chip">${result.listings.length} shown</span>
      </div>
      <div class="listing-list">${listings || `<div class="empty"><span class="small">No priced listings came back.</span></div>`}</div>
      <p class="muted small" style="margin:10px 0 0">Press ${kbdHtml(ctx.state.settings.hotkeys.priceCheck)} while hovering the next item.</p>
    </section>
  </div>`;
}

export function bind(panel, ctx) {
  panel.querySelectorAll('[data-action="price-check"]').forEach((button) => {
    button.addEventListener('click', () => ctx.priceCheck());
  });

  panel.querySelectorAll('[data-action="price-again"]').forEach((button) => {
    button.addEventListener('click', () => ctx.priceCheck());
  });

  panel.querySelectorAll('[data-action="widen"]').forEach((button) => {
    button.addEventListener('click', () => ctx.widen && ctx.widen());
  });

  panel.querySelectorAll('[data-action="open-trade"]').forEach((button) => {
    button.addEventListener('click', () => {
      if (ctx.trade && ctx.trade.url) ctx.openExternal(ctx.trade.url);
    });
  });

  panel.querySelectorAll('[data-filter]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleFilter(button.dataset.filter));
  });

  panel.querySelectorAll('[data-min]').forEach((input) => {
    // Live label while dragging, one search on release.
    input.addEventListener('input', () => {
      const label = panel.querySelector(`#min-${CSS.escape(input.dataset.min)}`);
      if (label) label.textContent = input.value;
    });
    input.addEventListener('change', () => {
      if (ctx.setMin) ctx.setMin(input.dataset.min, Number(input.value));
    });
  });

  panel.querySelectorAll('[data-listing-toggle]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleListing(button.dataset.listingToggle));
  });
}
