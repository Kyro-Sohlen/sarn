import { esc, kbdHtml, listedAgo } from '../lib.js';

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
  const label = currency(price.currency);
  const icon = price.icon
    ? `<img class="coin" src="${esc(price.icon)}" alt="" title="${esc(label)}" />`
    : '';
  const text = price.icon ? '' : `<em>${esc(label)}</em>`;
  return `<span class="price"><span class="price-amount">${esc(rounded)}</span>${icon}${text}</span>`;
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
  const age = listedAgo(listing.indexed);
  const meta = [`ilvl ${listing.ilvl ?? '?'}`, age, listing.corrupted ? 'corrupted' : '']
    .filter(Boolean)
    .join(' · ');

  return `
    <article class="listing ${isOpen ? 'is-open' : ''}" data-listing="${esc(listing.id)}">
      <button class="listing-head" data-listing-toggle="${esc(listing.id)}" aria-expanded="${isOpen}">
        ${priceHtml(listing.price)}
        <span class="listing-main">
          <span class="listing-name rarity-${esc(listing.rarity)}" title="${esc(listing.name || listing.typeLine)}">${esc(listing.name || listing.typeLine)}</span>
          <span class="listing-meta" ${listing.indexed ? `title="${esc(new Date(listing.indexed).toLocaleString())}"` : ''}>${esc(meta)}</span>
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

function filtersHtml(result, ctx = {}) {
  // Base-item mode: every enabled filter is a fractured one (or none at all), i.e. the
  // search is the base market, optionally narrowed by its unrerollable stats.
  const baseItemMode =
    Array.isArray(result.filters) &&
    result.filters.length > 0 &&
    result.filters.every((filter) => !filter.enabled || filter.fractured);
  const busy = ctx.tradeStatus === 'loading' || Boolean(ctx.busy);
  const hasItem = Boolean(ctx.lastItemText) || Boolean(result.item);
  const searchDisabled = busy || !hasItem;
  const searchButton = `
      <div class="stat-actions">
        <button class="btn btn-primary ${ctx.dirty ? 'is-dirty' : ''}" data-action="search" ${searchDisabled ? 'disabled' : ''}
          title="${ctx.dirty ? 'Filters changed — run the search' : 'Run a search with these filters'}">
          ${ctx.dirty ? 'Search •' : 'Search'}
        </button>
      </div>`;

  if (result.currency) {
    const c = result.currency;
    const round = (value) => (Number.isFinite(value) ? Math.round(value * 100) / 100 : null);
    const source =
      c.source === 'poe.ninja' ? 'poe.ninja' : c.source === 'live' ? 'live offers' : 'reference';
    const plural =
      {
        Oil: 'oils',
        DivinationCard: 'divination cards',
        Fragment: 'fragments',
        Fossil: 'fossils',
        Essence: 'essences',
        Resonator: 'resonators',
        Currency: 'currency'
      }[c.category] || 'prices';

    // Prices carry their unit: chaos coin under one divine, divine coin above it.
    const priceCell = (chaos, divine) => {
      const useDivine = Number.isFinite(divine) && divine >= 1;
      const value = useDivine
        ? divine.toFixed(2)
        : Number.isFinite(chaos)
          ? chaos < 1
            ? chaos.toFixed(2)
            : round(chaos)
          : '—';
      const icon = useDivine ? c.divineIcon : c.chaosIcon;
      return `${value}${
        icon
          ? `<img class="coin" src="${esc(icon)}" alt="" title="${useDivine ? 'Divine Orb' : 'Chaos Orb'}" />`
          : ''
      }`;
    };

    const siblings = (c.siblings || [])
      .map(
        (entry) => `<li class="sibling">
          ${
            entry.icon
              ? `<img class="sibling-icon" src="${esc(entry.icon)}" alt="" title="${esc(entry.name)}" />`
              : '<span class="sibling-icon"></span>'
          }
          <span class="sibling-name" title="${esc(entry.name)}">${esc(entry.name)}</span>
          <span class="sibling-price" title="${entry.chaos} chaos">${priceCell(entry.chaos, entry.divine)}</span>
        </li>`
      )
      .join('');

    const offers = (c.offers || [])
      .map((offer) => `<li>${offer.get} for ${offer.pay} ${offer.currency} · stock ${offer.stock}</li>`)
      .join('');

    return `<section class="card">
      <div class="card-head">
        <span class="eyebrow">Bulk exchange</span>
        <span class="chip">${source}</span>
      </div>
      ${siblings ? `<div class="sibling-head">Other ${plural}</div><ul class="sibling-list">${siblings}</ul>` : ''}
      ${offers ? `<div class="sibling-head">Live offers</div><ul class="currency-offers">${offers}</ul>` : ''}
    </section>`;
  }

  if (!result.filters.length) {
    const description = result.gem
      ? `Gem — ${[
          result.gem.level ? `level ${result.gem.level}${result.gem.maxLevel ? ' (max)' : ''}` : null,
          result.gem.quality ? `${result.gem.quality}% quality` : null,
          result.gem.corrupted ? 'corrupted' : null
        ]
          .filter(Boolean)
          .join(', ') || 'by name'}`
      : result.map
        ? `Map — ${[
            result.map.tier ? `tier ${result.map.tier}` : null,
            result.map.unique ? 'unique' : null,
            result.map.ravaged ? 'blight-ravaged' : result.map.blighted ? 'blighted' : null,
            result.item && result.item.corrupted ? 'corrupted' : null
          ]
            .filter(Boolean)
            .join(', ') || 'by category and tier'}`
        : result.item && result.item.rarity === 'unique'
          ? 'Unique — compared by name and base type.'
          : 'No stat filters for this item.';

    return `<section class="card">
      <div class="card-head"><span class="eyebrow">Filters</span></div>
      <p class="muted small" style="margin:0">${description}</p>
      ${searchButton}
    </section>`;
  }

  const rowHtml = (filter) => {
    // While the selection is dirty (changed but not searched), render from the
    // pending state so ticks and values are visible immediately.
    const enabled = Array.isArray(ctx.enabledIds)
      ? ctx.enabledIds.includes(filter.id)
      : Boolean(filter.enabled);
    const pendingMin = ctx.mins && Number.isFinite(ctx.mins[filter.id]) ? ctx.mins[filter.id] : null;
    const pendingMax = ctx.maxs && Number.isFinite(ctx.maxs[filter.id]) ? ctx.maxs[filter.id] : null;
    const minValue = pendingMin === null ? filter.min : pendingMin;
    const maxValue = pendingMax === null ? filter.max : pendingMax;

    // Presence filters (mercenary skills/supports, "Cannot be Frozen") have no
    // value to set — showing min/max boxes full of zeros is noise.
    const hasValue = Number.isFinite(minValue) || Boolean(filter.bounds);
    const value = Number.isFinite(minValue) ? minValue : 0;
    const dual = enabled && filter.doubleRange && filter.range;
    const dualMin = dual
      ? Math.max(filter.range.min, Math.min(filter.range.max, Number.isFinite(minValue) ? minValue : filter.range.min))
      : null;
    const dualMax = dual
      ? Math.max(dualMin, Math.min(filter.range.max, Number.isFinite(maxValue) ? maxValue : filter.range.max))
      : null;
    const dualSpan = dual ? Math.max(1, filter.range.max - filter.range.min) : 1;
    const pct = (value) => ((value - (dual ? filter.range.min : 0)) / dualSpan) * 100;
    const tierLo = dual ? Math.max(0, Math.min(100, pct(filter.range.tierMin))) : 0;
    const tierHi = dual ? Math.max(0, Math.min(100, pct(filter.range.tierMax))) : 100;

    // The fields accept any value; the slider only spans the affix band. Mark a
    // typed value that sits outside the band so "worse than my roll" is visible.
    const outsideBand =
      !dual &&
      Boolean(filter.bounds) &&
      Number.isFinite(minValue) &&
      (minValue < filter.bounds.min || minValue > filter.bounds.max);

    const slider = !dual && enabled && hasValue && Boolean(filter.bounds)
      ? `<input class="stat-range" type="range" min="${filter.bounds.min}" max="${filter.bounds.max}" step="1"
           value="${value}" data-range="${esc(filter.id)}" title="Minimum accepted value" />`
      : '';

    const numberInput = !dual && enabled && hasValue
      ? `<span class="stat-range-fields">
           <input class="stat-number ${outsideBand ? 'is-custom' : ''}" type="number" min="0" step="1" value="${value}"
             data-min="${esc(filter.id)}" placeholder="min"
             title="${outsideBand ? 'Outside this affix tier — the search still uses this value' : 'Minimum accepted value'}" />
           <input class="stat-number" type="number" min="0" step="1" value="${Number.isFinite(maxValue) ? maxValue : ''}"
             data-max="${esc(filter.id)}" placeholder="max" title="Maximum accepted value (leave empty for none)" />
         </span>`
      : '';

    const dualControl = dual
      ? `<div class="stat-dual-wrap">
           <div class="stat-dual" data-dual="${esc(filter.id)}"
             style="--lo:${pct(dualMin)}%;--hi:${pct(dualMax)}%;--tier-lo:${tierLo}%;--tier-hi:${tierHi}%">
             <div class="stat-dual-rail"><span class="stat-dual-tier"></span><span class="stat-dual-fill"></span></div>
             <input class="stat-dual-input stat-dual-min" type="range" min="${filter.range.min}" max="${filter.range.max}" step="1"
               value="${dualMin}" data-range-min="${esc(filter.id)}" aria-label="Minimum ${esc(filter.display)}" />
             <input class="stat-dual-input stat-dual-max" type="range" min="${filter.range.min}" max="${filter.range.max}" step="1"
               value="${dualMax}" data-range-max="${esc(filter.id)}" aria-label="Maximum ${esc(filter.display)}" />
           </div>
           <div class="stat-dual-values">
             <span data-dual-min="${esc(filter.id)}">${dualMin}</span><span class="stat-dual-sep">–</span><span data-dual-max="${esc(filter.id)}">${dualMax}</span>
             ${filter.range.exact ? '<span class="stat-tier">fixed</span>' : ''}
           </div>
         </div>`
      : '';

    const badges = [
      filter.implicit ? '<span class="stat-tier">implicit</span>' : '',
      filter.fractured ? '<span class="stat-tier stat-tier-warn">fractured</span>' : '',
      filter.mercenary === 'skill' ? '<span class="stat-tier">skill</span>' : '',
      filter.mercenary === 'support' ? '<span class="stat-tier">support</span>' : '',
      filter.pseudo ? '<span class="stat-tier">Σ</span>' : '',
      filter.tier ? `<span class="stat-tier">T${esc(filter.tier)}</span>` : ''
    ]
      .filter(Boolean)
      .join(' ');

    const isBusy = Boolean(busy && (busy.all || busy.id === filter.id));
    const spinner = isBusy ? '<span class="spinner stat-spinner" title="Updating…"></span>' : '';

    return `
      <div class="stat-row ${enabled ? '' : 'is-off'} ${filter.mercenary === 'support' ? 'stat-row-support' : ''}">
        <button class="check" data-filter="${esc(filter.id)}" aria-pressed="${enabled}" aria-label="Toggle ${esc(filter.display)}">
          <svg class="icon"><use href="#i-check" /></svg>
        </button>
        <div class="stat-body">
          <div class="stat-label">${esc(filter.display || filter.mod)} ${badges}</div>
          <div class="stat-controls">${dualControl}${slider}${numberInput}${spinner}</div>
        </div>
      </div>`;
  };

  // Supports are listed flat for now: the clipboard order does not reliably pair
  // them with their skill, and hiding them removed real information.
  const implicit = result.filters.filter((filter) => filter.implicit);
  const explicit = result.filters.filter((filter) => !filter.implicit);
  const divider = implicit.length && explicit.length ? '<div class="stat-divider"></div>' : '';
  const rows = implicit.map(rowHtml).join('') + divider + explicit.map(rowHtml).join('');

  const enabledCount = result.filters.filter((filter) => filter.enabled).length;

  return `
    <section class="card">
      <div class="card-head">
        <span class="eyebrow">Stat filters</span>
        ${result.item.rarity === 'unique' || result.isWarrant || !result.filters.length ? '' : `<div class="mode-switch" role="group" aria-label="Search mode">
          <span class="mode-thumb ${baseItemMode ? 'is-base' : ''}"></span>
          <button class="mode-option ${baseItemMode ? '' : 'is-active'}" data-action="mode-stats" title="Search the item's rolled stats">stats</button>
          <button class="mode-option ${baseItemMode ? 'is-active' : ''}" data-action="mode-base" title="Search the base type, keeping only fractured stats">base</button>
        </div>`}
        ${result.mapRollsRelaxed ? '<span class="chip chip-warn" title="No listing matched this exact roll combination; the search fell back to the tier market">rolls relaxed</span>' : result.mapRelaxed ? '<span class="chip chip-warn" title="No map matched this map\'s IIR/packsize/Atlas floors; the search kept the tier and the mod filters but dropped the bonus floors">bonuses relaxed</span>' : ''}
        ${result.item.corrupted ? `<button class="chip ${result.corruptedOnly ? 'chip-warn' : ''}" data-action="corrupted" title="Search only corrupted copies">${result.item.twiceCorrupted ? 'twice corrupted' : 'corrupted'}</button>` : ''}
        ${result.reducedFrom ? `<span class="chip chip-warn" title="GGG rejects queries with this many filters; the search kept the first ${result.filters.filter((filter) => filter.enabled).length} of ${result.reducedFrom}">reduced</span>` : ''}
        ${ctx.busy && ctx.busy.all ? '<span class="spinner stat-spinner" title="Updating…"></span>' : ''}
      </div>
      <div class="stat-list">${rows}</div>
      <p class="found-line">${Number.isFinite(result.total) ? (result.total >= 10000 ? '10,000+' : esc(result.total)) : '—'} buyable now${result.cached ? ' · cached' : ''}</p>
      ${searchButton}
    </section>`;
}

function summaryHtml(result, compact = false, ctx = {}) {
  const item = result.item;

  // Bulk items: the name is the item, and "buyable now" is meaningless — there is
  // no item search behind a currency check. The price lives with the name, not in
  // a separate card.
  if (result.currency) {
    const c = result.currency;
    const title = item.baseType || item.name || c.name;
    const useDivine = Number.isFinite(c.divine) && c.divine >= 1;
    const value = useDivine
      ? c.divine.toFixed(2)
      : Number.isFinite(c.lowest)
        ? c.lowest < 1
          ? c.lowest.toFixed(2)
          : Math.round(c.lowest * 100) / 100
        : '—';
    const unitIcon = useDivine ? c.divineIcon : c.chaosIcon;
    const unitName = useDivine ? 'Divine Orb' : 'Chaos Orb';
    const detail =
      c.source === 'poe.ninja'
        ? `${Number(c.volume || 0).toLocaleString('en-US')} chaos traded/hour${
            Number.isFinite(c.change)
              ? ` · <span class="trend ${c.change >= 0 ? 'up' : 'down'}">${
                  c.change > 0 ? '+' : ''
                }${c.change}% 7d</span>`
              : ''
          }`
        : c.source === 'live'
          ? `${c.offers.length} live offer${c.offers.length === 1 ? '' : 's'} · ${c.stock} in stock`
          : '';

    return `
    <section class="card">
      <div class="item-head">
        ${c.icon ? `<img class="item-icon" src="${esc(c.icon)}" alt="" title="${esc(title)}" />` : ''}
        <div class="item-meta">
          <div class="item-title rarity-${esc(item.rarity)}">${esc(title)}</div>
          ${
            c.source === 'base'
              ? '<div class="muted small">Reference currency — everything is quoted in it</div>'
              : `<div class="item-price"><span class="muted small">Buy ≈</span> <strong>${value}</strong>${
                  unitIcon
                    ? `<img class="coin" src="${esc(unitIcon)}" alt="" title="${unitName}" />`
                    : ''
                } <span class="muted small">each</span></div>`
          }
          ${detail ? `<div class="muted small">${detail}</div>` : ''}
        </div>
      </div>
    </section>`;
  }

  const flags = [
    item.itemLevel ? `ilvl ${item.itemLevel}` : '',
    item.quality ? `+${item.quality}% quality` : '',
    item.mercenaryLevel ? `Mercenary Lv ${item.mercenaryLevel}` : '',
    item.mercenaryBuild ? item.mercenaryBuild : '',
    item.visceraSlotLabel ? item.visceraSlotLabel : '',
    item.unidentified ? 'unidentified' : '',
    item.hiveblood ? `${item.hiveblood} Hiveblood` : '',
    item.growsInto ? `grows ${item.growsInto}` : '',
    item.mapArea ? `area ${item.mapArea}` : '',
    item.reward ? `reward ${item.reward}` : '',
    item.corrupted ? 'corrupted' : ''
  ].filter(Boolean);

  // A rare's or magic's name is randomly generated; the base type is the item.
  // Only uniques have a meaningful name.
  const named = item.rarity === 'unique';
  const title = named ? item.name || item.baseType : item.baseType;
  const kind = named ? item.baseType : item.itemClass;
  const subtitle = [kind, ...flags].filter(Boolean).join(' · ');
  const dust = result.dust;
  const dustLine = dust
    ? `<div class="dust-line" title="Kingsmarch disenchant value. Formula: 5 × floor(25 × per-item value × clamp(ilvl−64,1,20) × quality/influence factor).">Dust ≈ <strong>${Number(dust.value).toLocaleString('en-US')}</strong>${dust.assumedIlvl ? ' (ilvl 84 assumed)' : ` (ilvl ${dust.ilvl})`}${dust.quality ? ` · ${dust.quality}% quality` : ''}</div>`
    : '';

  return `
    <section class="card">
      <div class="item-title rarity-${esc(item.rarity)}">${esc(title)}</div>
      <div class="muted small">${esc(subtitle)}</div>
      ${dustLine}
      ${Number.isFinite(result.total) && !result.filters.length ? `<p class="found-line">${result.total >= 10000 ? '10,000+' : esc(result.total)} buyable now</p>` : ''}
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

  // Compact popup: the item card stays pinned, everything below scrolls. That keeps
  // the name, price and filters visible while a long listing list scrolls past.
  const layout = (fixed, content) =>
    ctx.compact
      ? `<div class="price-fixed">${fixed}</div><div class="price-scroll"><div class="stack">${content}</div></div>`
      : `<div class="stack">${fixed}${content}</div>`;

  if (status === 'loading') {
    return layout(``, `${head}
      <section class="card"><div class="loading-row"><span class="spinner"></span>
      <span class="muted small">${esc(ctx.tradeStep || 'reading clipboard')}…</span></div></section>`);
  }

  if (status === 'error') {
    return layout(``, `${head}
      <section class="card">
        <div class="card-head"><span class="eyebrow">Could not check</span><span class="chip chip-warn">error</span></div>
        <p class="muted small" style="margin:0">${esc(ctx.tradeError || 'Unknown error.')}</p>
      </section>`);
  }

  if (!result) {
    return layout(``, `${head}
      <section class="card">
        <div class="card-head"><span class="eyebrow">Clipboard</span><span class="chip">waiting</span></div>
        <pre class="clip is-empty">Nothing checked yet. Hover an item in game, press Ctrl+C, then the hotkey above.</pre>
      </section>`);
  }

  if (!result.ok) {
    const reasons = {
      'not-an-item': 'That clipboard text is not an item. Hover an item in game and press the hotkey again.',
      'no-mods': 'That item has no mods to compare — nothing to search for.',
      'unsupported-kind': 'Gems, currency and divination cards are not priced yet.',
      'unsupported-base': 'GGG has no trade category for this item type, so there is nothing to search.',
      'unknown-item': result.message || 'GGG does not know this item — it may be untradeable or renamed.',
      'rate-limited': result.message || 'GGG rate limit reached. Wait a bit and try again.',
      empty: 'The clipboard was empty. Click the game window, hover the item, and press the hotkey again.',
      network: result.message || 'Could not reach pathofexile.com.',
      'mock-missing': 'Smoke fixture missing.'
    };

    // A rate-limited check still parsed the item — pin it and its stats so filters can
    // be inspected (and adjusted) while the limit runs out.
    const fixed = result.item ? summaryHtml(result, Boolean(ctx.compact), ctx) : '';
    const preview = result.filters && result.filters.length ? filtersHtml(result, ctx) : '';

    return layout(
      fixed,
      `${head}${preview}
      <section class="card">
        <div class="card-head"><span class="eyebrow">Not priced</span><span class="chip chip-warn">${esc(result.reason || 'error')}</span></div>
        <p class="muted small" style="margin:0">${esc(reasons[result.reason] || result.message || 'Unknown reason.')}</p>
      </section>`
    );
  }

  const summary = summaryHtml(result, Boolean(ctx.compact), ctx);
  const filters = filtersHtml(result, ctx);

  // A currency check has no item listings: the merged bulk card carries everything.
  if (result.currency) {
    return layout(summary, filters);
  }

  const listings = result.listings
    .map((listing) => listingHtml(listing, ctx.openListings))
    .join('');

  // The item and its filters stay pinned (you may be adjusting them while browsing);
  // only the listings scroll.
  return layout(
    `${summary}${filters}`,
    `<section class="card">
      <div class="card-head">
        <span class="eyebrow">Listings</span>
        <span class="chip">${result.listings.length} shown</span>
      </div>
      <div class="listing-list">${listings || `<div class="empty"><span class="small">No priced listings came back.</span></div>`}</div>
    </section>`
  );
}

export function bind(panel, ctx) {
  panel.querySelectorAll('[data-action="price-check"]').forEach((button) => {
    button.addEventListener('click', () => ctx.priceCheck());
  });

  panel.querySelectorAll('[data-filter]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleFilter(button.dataset.filter));
  });

  panel.querySelectorAll('[data-action="search"]').forEach((button) => {
    button.addEventListener('click', () => ctx.searchNow && ctx.searchNow());
  });

  panel.querySelectorAll('[data-action="mode-stats"]').forEach((button) => {
    button.addEventListener('click', () => ctx.switchToStats && ctx.switchToStats());
  });

  panel.querySelectorAll('[data-action="mode-base"]').forEach((button) => {
    button.addEventListener('click', () => ctx.switchToBase && ctx.switchToBase());
  });

  panel.querySelectorAll('[data-action="corrupted"]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleCorrupted && ctx.toggleCorrupted());
  });

  panel.querySelectorAll('[data-dual]').forEach((container) => {
    const id = container.dataset.dual;
    const minInput = container.querySelector('[data-range-min]');
    const maxInput = container.querySelector('[data-range-max]');
    const minLabel = panel.querySelector(`[data-dual-min="${CSS.escape(id)}"]`);
    const maxLabel = panel.querySelector(`[data-dual-max="${CSS.escape(id)}"]`);
    if (!minInput || !maxInput) return;
    const sync = () => {
      let lo = Number(minInput.value);
      let hi = Number(maxInput.value);
      if (lo > hi) lo = hi;
      if (hi < lo) hi = lo;
      const span = Math.max(1, Number(minInput.max) - Number(minInput.min));
      const pct = (value) => ((value - Number(minInput.min)) / span) * 100;
      container.style.setProperty('--lo', `${pct(lo)}%`);
      container.style.setProperty('--hi', `${pct(hi)}%`);
      if (minLabel) minLabel.textContent = String(lo);
      if (maxLabel) maxLabel.textContent = String(hi);
    };
    minInput.addEventListener('input', () => {
      if (Number(minInput.value) > Number(maxInput.value)) minInput.value = maxInput.value;
      sync();
    });
    minInput.addEventListener('change', () => {
      if (ctx.setMin) ctx.setMin(id, Number(minInput.value));
    });
    maxInput.addEventListener('input', () => {
      if (Number(maxInput.value) < Number(minInput.value)) maxInput.value = minInput.value;
      sync();
    });
    maxInput.addEventListener('change', () => {
      if (ctx.setMax) ctx.setMax(id, Number(maxInput.value));
    });
    sync();
  });

  panel.querySelectorAll('[data-range]').forEach((input) => {
    const number = panel.querySelector(`[data-min="${CSS.escape(input.dataset.range)}"]`);
    input.addEventListener('input', () => {
      if (number) number.value = input.value;
    });
    input.addEventListener('change', () => {
      if (ctx.setMin) ctx.setMin(input.dataset.range, Number(input.value));
    });
  });

  panel.querySelectorAll('[data-max]').forEach((input) => {
    input.addEventListener('change', () => {
      const raw = input.value.trim();
      if (!ctx.setMax) return;
      ctx.setMax(input.dataset.max, raw === '' ? NaN : Number(raw));
    });
  });

  panel.querySelectorAll('[data-min]').forEach((input) => {
    input.addEventListener('change', () => {
      const value = Number(input.value);
      if (Number.isFinite(value) && ctx.setMin) ctx.setMin(input.dataset.min, value);
    });
  });

  panel.querySelectorAll('[data-listing-toggle]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleListing(button.dataset.listingToggle));
  });
}
