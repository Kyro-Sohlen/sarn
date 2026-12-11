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

function commerceHtml(result, ctx = {}) {
  const found = Number.isFinite(result.total)
    ? `${result.total >= 10000 ? '10,000+' : esc(result.total)} buyable now${result.cached ? ' · cached' : ''}`
    : '';
  const nonCorruptedToggle =
    Number.isFinite(result.total) && ctx
      ? `<label class="non-corrupted-toggle" title="Only show listings that are not corrupted">
           <input type="checkbox" data-action="non-corrupted" ${ctx.nonCorruptedOnly ? 'checked' : ''} />
           <span>non-corrupted</span>
         </label>`
      : '';
  const dust = result.dust
    ? `<span class="dust-line" title="Kingsmarch disenchant value. Formula: 5 × floor(25 × per-item value × clamp(ilvl−64,1,20) × quality/influence factor).">Dust ≈ <strong>${Number(result.dust.value).toLocaleString('en-US')}</strong></span>`
    : result.dustUnknown
      ? `<span class="dust-line" title="Dust depends on item level, and OCR did not read the Item Level line.">Dust — item level missing</span>`
      : '';
  if (!found && !dust) return '';
  return `<div class="commerce-row">${
    found ? `<p class="found-line">${found}${nonCorruptedToggle}</p>` : '<span></span>'
  }${dust}</div>`;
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

function priceSummaryHtml(result) {
  const summary = result.priceSummary;
  if (!summary) return '';
  const amount = Number.isInteger(summary.amount)
    ? String(summary.amount)
    : Number(summary.amount).toFixed(2).replace(/0$/, '');
  const icon = (result.listings || []).find(
    (listing) => listing.price?.currency === summary.currency && listing.price?.icon
  )?.price.icon;
  const unit = icon
    ? `<img class="coin" src="${esc(icon)}" alt="" title="${esc(summary.currency)}" />`
    : `<em>${esc(summary.currency)}</em>`;
  return `<span class="item-median" title="Lowest of ${summary.count} listings from ${summary.sellers} seller${
    summary.sellers === 1 ? '' : 's'
  } in ${esc(summary.currency)} · range ${summary.low}–${summary.high} · median ${summary.median}${
    summary.ignored
      ? ` · ${summary.ignored} duplicate/low listing${summary.ignored === 1 ? '' : 's'} ignored`
      : ''
  }"><span class="from">from</span> <strong class="item-median-amount">${esc(amount)}</strong>${unit}</span>`;
}

function deltaClass(delta) {
  if (delta === null || delta === 0) return 'flat';
  return delta > 0 ? 'up' : 'down';
}

const MOD_COLORS = {
  explicit: '#8888ff',
  implicit: '#8888ff',
  unique: '#8888ff',
  rune: '#b0d8e8',
  corrupted: '#b0d8e8',
  crafted: '#b4b4ff',
  enchant: '#b4b4ff',
  fractured: '#a29162',
  desecrated: '#c58be0',
  sanctified: '#e5c07b',
  searing: '#e06a3a',
  eater: '#5fd3c4',
  shaper: '#7aa7ff',
  elder: '#b18cff',
  crusader: '#e0c26a',
  redeemer: '#7fd9e8',
  hunter: '#8fbf6a',
  warlord: '#e05a5a',
  synthesised: '#8ab4ff',
  foulborn: '#c81080',
  soulcore: '#b0d8e8',
  augment: '#b0d8e8',
  perfect: '#e5c07b'
};

function modRowsHtml(listing) {
  if (!listing.mods.length) return `<p class="muted small">No mod lines returned.</p>`;
  return `<div class="mod-list">${listing.mods
    .map((mod) => {
      const delta = mod.delta === null ? '' : `<span class="delta ${deltaClass(mod.delta)}">${mod.delta > 0 ? '+' : ''}${mod.delta}</span>`;
      const tag =
        mod.label && mod.label !== 'explicit'
          ? `<span class="mod-tag mod-tag-${esc(mod.label)}">${esc(mod.label)}</span>`
          : '';
      const rawLabel = String(mod.label || mod.type || '').toLowerCase();
      const colorLabel = /^corrupted/.test(rawLabel)
        ? 'corrupted'
        : rawLabel === 'prefix' || rawLabel === 'suffix' || rawLabel === 'explicit' || rawLabel === 'implicit'
          ? 'explicit'
          : rawLabel || (mod.type === 'explicit' || mod.type === 'implicit' ? 'explicit' : '');
      const color = MOD_COLORS[colorLabel] || 'var(--text)';
      return `<div class="mod-row mod-${esc(mod.type)}">
        <span class="mod-text mod-color-${esc(colorLabel)}" style="color:${color}">${esc(mod.text)}${tag}</span>
        ${delta}
      </div>`;
    })
    .join('')}</div>`;
}

function listingHtml(listing, openSet, game = 'poe1') {
  const isOpen = openSet.has(listing.id);
  const corruptedChip = listing.corrupted ? `<span class="chip chip-warn">corrupted</span>` : '';
  const age = listedAgo(listing.indexed);
  const gemLabel = listing.gem
    ? [
        listing.gemLevel ? `Level ${listing.gemLevel}${listing.gemLevelMax ? ' (max)' : ''}` : 'Gem',
        Number.isFinite(listing.quality) ? `${listing.quality}% quality` : ''
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const qualityLabel =
    listing.gem && Number.isFinite(listing.quality) ? `${listing.quality}% quality` : '';
  const cardLabel = listing.card
    ? `Stock ${Number.isFinite(listing.stackSize) ? `×${listing.stackSize}` : '—'}`
    : '';
  const ilvlLabel =
    !listing.gem && Number.isFinite(listing.ilvl) ? `ilvl ${listing.ilvl}` : '';
  const socketLabel =
    game !== 'poe1' && Number.isFinite(listing.sockets)
      ? `${listing.sockets} socket${listing.sockets === 1 ? '' : 's'}`
      : '';
  const ageLabel = age;
  const showState = !listing.card && !/^(currency|divination card)$/i.test(String(listing.rarity || ''));
  const stateLabel = showState && listing.corrupted ? 'Corrupted' : '';
  const middleBits = [
    qualityLabel ? `<span class="listing-quality">${esc(qualityLabel)}</span>` : '',
    cardLabel ? `<span class="listing-quality">${esc(cardLabel)}</span>` : '',
    stateLabel ? `<span class="listing-state is-corrupted">${esc(stateLabel)}</span>` : ''
  ].filter(Boolean);

  return `
    <article class="listing ${isOpen ? 'is-open' : ''}" data-listing="${esc(listing.id)}">
      <button class="listing-head" data-listing-toggle="${esc(listing.id)}" aria-expanded="${isOpen}">
        ${priceHtml(listing.price)}
        <span class="listing-middle">${middleBits.join('')}</span>
        <span class="listing-tail">
          <span class="listing-ilvl">${esc(ilvlLabel)}</span>
          <span class="listing-age" ${listing.indexed ? `title="${esc(new Date(listing.indexed).toLocaleString())}"` : ''}>${esc(ageLabel)}</span>
        </span>
        <svg class="icon chevron"><use href="#i-chevron" /></svg>
      </button>
      <div class="listing-detail" ${isOpen ? '' : 'hidden'}>
        <div class="listing-detail-head">
          <div class="listing-account">${esc(listing.account)} · ${esc(listing.typeLine)}</div>
          <button class="btn listing-trade" data-listing-trade="${esc(listing.id)}" title="Open this listing's base and exact rolls on the trade site">
            <svg class="icon"><use href="#i-external" /></svg>
            <span>Open in trade</span>
          </button>
        </div>
        ${
          listing.affixes && (listing.affixes.emptyPrefixes || listing.affixes.emptySuffixes)
            ? `<div class="listing-affixes">
                 ${listing.affixes.emptyPrefixes ? `<span class="chip">open prefix ${listing.affixes.emptyPrefixes}</span>` : ''}
                 ${listing.affixes.emptySuffixes ? `<span class="chip">open suffix ${listing.affixes.emptySuffixes}</span>` : ''}
               </div>`
            : ''
        }
        ${modRowsHtml(listing)}
        ${listing.corrupted ? '<div class="listing-corrupted">Corrupted</div>' : ''}
      </div>
    </article>`;
}

function filtersHtml(result, ctx = {}, headerHtml = '') {
  // Base mode is driven by the actual switch, not inferred from whichever rows
  // happen to be enabled: base searches show properties + fractured affixes only.
  const baseItemMode = ctx.mode === 'base';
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
          result.gem.transfigured ? 'transfigured' : null,
          result.gem.imbued ? 'imbued' : null,
          result.gem.supports?.length
            ? `supported by ${result.gem.supports.map((s) => `level ${s.level} ${s.name}`).join(', ')}`
            : null,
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
        : result.item && result.item.fixedMods
          ? 'Fixed unique — base modifiers are identical on every copy. Corruption can still add an implicit.'
          : result.item && result.item.rarity === 'unique'
            ? 'Unique — compared by name and base type.'
            : 'No stat filters for this item.';

    return `<section class="card">
      ${headerHtml ? `${headerHtml}<div class="stat-divider"></div>` : ''}
      <div class="card-head"><span class="eyebrow">Filters</span></div>
      <p class="muted small" style="margin:0">${description}</p>
      ${
        Array.isArray(result.unmatched) && result.unmatched.length
          ? `<div class="unmatched-block">
               <div class="stat-section-label">Read but not filterable</div>
               <ul class="unmatched-list">${result.unmatched.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>
             </div>`
          : ''
      }
      ${commerceHtml(result, ctx)}
      ${result.previewOnly ? '<p class="preview-hint">Preview only — adjust the checked filters and values, then press Search.</p>' : ''}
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
    const hasValue =
      !filter.presence &&
      (Number.isFinite(minValue) || Number.isFinite(maxValue) || Boolean(filter.bounds));
    const value = Number.isFinite(minValue) ? minValue : '';

    // Typed values may sit outside the affix band; highlight rather than block.
    const outsideBand =
      Boolean(filter.bounds) &&
      Number.isFinite(minValue) &&
      (minValue < filter.bounds.min || minValue > filter.bounds.max);

    // Uniques have one fixed roll band; a range slider is the natural control and
    // lets the minimum be lowered all the way to the band floor.
    const uniqueSlider = false;
    const sliderStep =
      Number.isInteger(filter.bounds?.min) && Number.isInteger(filter.bounds?.max) ? 1 : 0.1;
    const sliderValue = uniqueSlider
      ? Math.min(filter.bounds.max, Math.max(filter.bounds.min, Number(value) || filter.bounds.min))
      : value;
    const sliderFill = uniqueSlider
      ? Math.max(0, Math.min(100, ((sliderValue - filter.bounds.min) / (filter.bounds.max - filter.bounds.min)) * 100))
      : 0;
    const sliderDecimals = sliderStep < 1 ? 1 : 0;
    const parts = Array.isArray(filter.parts) ? filter.parts : [];
    const partValues =
      ctx.parts && Array.isArray(ctx.parts[filter.id])
        ? ctx.parts[filter.id]
        : parts.map((part) => (Number.isFinite(part.value) ? part.value : part.min));
    const uniqueParts =
      parts.length > 1
        ? [parts[0], parts[parts.length - 1]]
        : [
            { min: filter.bounds?.min ?? 0, max: filter.bounds?.max ?? 0 },
            { min: filter.bounds?.min ?? 0, max: filter.bounds?.max ?? 0 }
          ];
    const uniqueValues =
      parts.length > 1
        ? [partValues[0], partValues[partValues.length - 1]]
        : [
            Number.isFinite(minValue) ? minValue : uniqueParts[0].min,
            Number.isFinite(maxValue) ? maxValue : uniqueParts[1].max
          ];
    const overallMin = uniqueParts[0].min;
    const overallMax = uniqueParts[1].max;
    const handlePct = (value) =>
      overallMax > overallMin
        ? Math.max(0, Math.min(100, ((value - overallMin) / (overallMax - overallMin)) * 100))
        : 0;
    const dualHandleInput = uniqueSlider
      ? `<span class="roll-dual-wrap" data-roll-dual-single="${parts.length <= 1 ? '1' : '0'}">
           <span class="roll-dual-rail" data-roll-rail="${esc(filter.id)}">
             <span class="roll-dual-fill" style="left:${handlePct(uniqueValues[0])}%;right:${100 - handlePct(uniqueValues[1])}%"></span>
             ${Number.isFinite(filter.bounds.roll) ? `<span class="roll-dual-tick" style="left:${handlePct(filter.bounds.roll)}%" title="Item roll: ${filter.bounds.roll}"></span>` : ''}
             <button class="roll-dual-handle" data-roll-handle="${esc(filter.id)}" data-roll-handle-index="0"
               style="left:${handlePct(uniqueValues[0])}%" aria-label="Low roll"></button>
             <button class="roll-dual-handle" data-roll-handle="${esc(filter.id)}" data-roll-handle-index="1"
               style="left:${handlePct(uniqueValues[1])}%" aria-label="High roll"></button>
           </span>
           <span class="roll-readout">
             <input class="stat-number roll-number" type="number" step="${sliderStep}"
               min="${uniqueParts[0].min}" max="${uniqueParts[0].max}"
               value="${Number(uniqueValues[0]).toFixed(sliderDecimals)}"
               data-roll-dual-value="${esc(filter.id)}" data-roll-dual-index="0" title="Low roll (${uniqueParts[0].min}–${uniqueParts[0].max})" />
             <span class="roll-sep">–</span>
             <input class="stat-number roll-number" type="number" step="${sliderStep}"
               min="${uniqueParts[1].min}" max="${uniqueParts[1].max}"
               value="${Number(uniqueValues[1]).toFixed(sliderDecimals)}"
               data-roll-dual-value="${esc(filter.id)}" data-roll-dual-index="1" title="High roll (${uniqueParts[1].min}–${uniqueParts[1].max})" />
             <span class="roll-range">${parts.length > 1 ? `low ${uniqueParts[0].min}–${uniqueParts[0].max} · high ${uniqueParts[1].min}–${uniqueParts[1].max}` : `range ${uniqueParts[0].min}–${uniqueParts[1].max}`}</span>
           </span>
         </span>`
      : '';


    const numberInput = hasValue
      ? uniqueSlider
        ? enabled
          ? dualHandleInput
          : ''
        : `<span class="stat-range-fields ${filter.minOnly ? 'is-single' : ''}">
             <input class="stat-number ${outsideBand ? 'is-custom' : ''}" type="number" step="${filter.step || 1}" value="${value}"
               data-min="${esc(filter.id)}" placeholder="min" ${enabled ? '' : 'disabled'}
               title="${outsideBand ? 'Outside this affix tier — the search still uses this value' : 'Minimum accepted value'}" />
             ${
               filter.minOnly
                 ? ''
                 : `<input class="stat-number" type="number" step="${filter.step || 1}" value="${Number.isFinite(maxValue) ? maxValue : ''}"
               data-max="${esc(filter.id)}" placeholder="MAX" ${enabled ? '' : 'disabled'} title="Maximum accepted value (leave empty for unlimited)" />`
             }
           </span>`
      : '';

    const label = String(filter.label || '');
    const labelClass = /^corrupted/i.test(label) ? 'corrupted' : label;
    const labelNames = {
      prefix: ['P', 'Prefix'],
      suffix: ['S', 'Suffix'],
      corrupted: ['C', 'Corruption'],
      fractured: ['F', 'Fractured'],
      crafted: ['C', 'Crafted'],
      implicit: ['I', 'Implicit'],
      enchant: ['E', 'Enchant'],
      rune: ['R', 'Rune'],
      desecrated: ['D', 'Desecrated'],
      sanctified: ['S', 'Sanctified'],
      essence: ['E', 'Essence'],
      unique: ['U', 'Unique'],
      scourge: ['S', 'Scourge'],
      enhance: ['E', 'Enhance'],
      synthesised: ['SY', 'Synthesised'],
      foulborn: ['FB', 'Foulborn'],
      cluster: ['CL', 'Cluster Jewel'],
      soulcore: ['SC', 'Soul Core'],
      augment: ['A', 'Augment'],
      perfect: ['P', 'Perfect'],
      searing: ['X', 'Searing Exarch'],
      eater: ['W', 'Eater of Worlds'],
      shaper: ['SH', 'Shaper'],
      elder: ['EL', 'Elder'],
      crusader: ['CR', 'Crusader'],
      redeemer: ['RD', 'Redeemer'],
      hunter: ['H', 'Hunter'],
      warlord: ['WL', 'Warlord'],
      veiled: ['V', 'Veiled'],
      delve: ['D', 'Delve']
    };
    const labelInfo = labelNames[labelClass] || null;
    const badgeBits = [];
    if (labelInfo) badgeBits.push(labelInfo[0]);
    else if (filter.fractured) badgeBits.push('F');
    else if (filter.implicit) badgeBits.push('I');
    if (filter.tier) badgeBits.push(`T${filter.tier}`);
    const badgeTitle = [
      labelInfo ? labelInfo[1] : filter.fractured ? 'Fractured' : filter.implicit ? 'Implicit' : null,
      filter.tier ? `Tier ${filter.tier}` : null
    ]
      .filter(Boolean)
      .join(', ');
    const corruptedLabel = /^corrupted/i.test(label);
    const hoverMeta = corruptedLabel
      ? `<span class="stat-corrupt-tag" title="${esc(badgeTitle || 'Corruption')}">CORRUPTED</span>`
      : badgeBits.length
        ? `<span class="stat-hover-meta stat-tier-${esc(labelClass || (filter.fractured ? 'fractured' : 'implicit'))}" title="${esc(badgeTitle)}">(${badgeBits.join('·')})</span>`
        : '';
    const badges = [
      filter.mercenary === 'skill' ? '<span class="stat-tier" title="Skill">skill</span>' : '',
      filter.mercenary === 'support' ? '<span class="stat-tier" title="Support">support</span>' : '',
      filter.fuzzy
        ? '<span class="stat-tier stat-tier-warn" title="OCR text was fuzzy-matched to this stat. Check the roll.">fuzzy OCR</span>'
        : '',
      filter.pseudo
        ? `<span class="stat-tier stat-tier-pseudo" title="Pseudo total — ${filter.pseudoCount > 1 ? `sum of ${filter.pseudoCount} modifiers` : 'not a single affix roll'}. The individual rolls are hidden.">pseudo${filter.pseudoCount > 1 ? ` ×${filter.pseudoCount}` : ''}</span>`
        : ''
    ]
      .filter(Boolean)
      .join(' ');

    const isBusy = Boolean(busy && (busy.all || busy.id === filter.id));
    const spinner = isBusy ? '<span class="spinner stat-spinner" title="Updating…"></span>' : '';
    const labelText =
      filter.property && filter.text
        ? filter.text
        : filter.display || filter.mod;

    const gameClass = result.item.game === 'poe2' ? 'game-poe2' : 'game-poe1';
    const b = filter.bounds;
    const uniqueRoll = result.item.rarity === 'unique';
    const perfectRoll =
      !/\bstun\b/i.test(labelText) &&
      (Number(filter.tier) === 1 || uniqueRoll) &&
      b &&
      Number.isFinite(b.roll) &&
      Number.isFinite(b.min) &&
      Number.isFinite(b.max) &&
      b.max > b.min &&
      b.roll >= b.max - Math.max(0.5, Math.abs(b.max) * 0.1);
    const rowLabel = /^corrupted/i.test(label)
      ? 'corrupted'
      : label ||
        (filter.fractured
          ? 'fractured'
          : filter.implicit
            ? 'implicit'
            : !filter.property && !filter.pseudo
              ? 'explicit'
              : '');
    const perfectMark = perfectRoll
      ? `<span class="stat-perfect" style="color:${MOD_COLORS[rowLabel] || MOD_COLORS.explicit}" title="High roll — within 10% of the maximum">!</span>`
      : '';
    return `
      <div class="stat-row ${enabled ? '' : 'is-off'} ${filter.mercenary === 'support' ? 'stat-row-support' : ''} ${gameClass} ${rowLabel ? `stat-row-${esc(rowLabel)}` : ''}">
        <button class="check ${perfectRoll ? 'is-perfect' : ''}" data-filter="${esc(filter.id)}" aria-pressed="${enabled}" aria-label="Toggle ${esc(labelText)}"${perfectRoll ? ' title="Perfect roll — within 10% of the maximum"' : ''}>
          <svg class="icon"><use href="#i-check" /></svg>
        </button>
        <div class="stat-body ${uniqueSlider ? 'is-multipart' : ''}">
          <div class="stat-label"><span class="stat-name"><span class="stat-text" data-full-text="${esc(labelText)}">${esc(labelText)}</span><span class="stat-overlay">${hoverMeta}${badges}</span></span></div>
          <div class="stat-controls">${perfectMark}${numberInput}${spinner}</div>
        </div>
      </div>`;
  };

  // Base properties (defences/DPS) are not affixes; keep them visually separate.
  const shownFilters = baseItemMode
    ? result.filters.filter(
        (filter) =>
          filter.baseIdentity || (filter.property && !filter.footer) || filter.fractured
      )
    : result.filters;
  const propertyFilters = shownFilters.filter(
    (filter) =>
      filter.property &&
      !filter.footer &&
      !(result.item?.game === 'poe1' && filter.id === 'socket.links')
  );
  const footerFilters = baseItemMode ? [] : shownFilters.filter((filter) => filter.footer);
  const corruptedFilters = shownFilters.filter(
    (filter) => !filter.property && /^corrupted/i.test(String(filter.label || ''))
  );
  const normalFilters = shownFilters.filter(
    (filter) => !filter.property && !/^corrupted/i.test(String(filter.label || ''))
  );
  const mainFilters = normalFilters;
  const propertyRows = propertyFilters.length
    ? `<div class="property-grid">${propertyFilters.map(rowHtml).join('')}</div>`
    : '';
  const modifierRows = mainFilters.map(rowHtml).join('');
  const corruptedRows = corruptedFilters.length
    ? `<div class="stat-list corrupted-mod-list">${corruptedFilters.map(rowHtml).join('')}</div>`
    : '';
  const footerRows = footerFilters.length
    ? `<div class="stat-divider"></div><div class="affix-footer">${footerFilters.map(rowHtml).join('')}</div>`
    : '';
  const divider =
    propertyFilters.length && (corruptedFilters.length || mainFilters.length)
      ? '<div class="stat-divider"></div>'
      : '';
  const corruptedDivider =
    corruptedFilters.length && mainFilters.length
      ? '<div class="stat-divider"></div>'
      : '';
  const rows = `${propertyRows}${divider}${corruptedRows}${corruptedDivider}${modifierRows}${footerRows}`;

  const modeSwitch = result.item.rarity === 'unique' || result.isWarrant || !result.filters.length
    ? ''
    : `<div class="mode-switch" role="group" aria-label="Search mode">
        <span class="mode-thumb ${baseItemMode ? 'is-base' : ''}"></span>
        <button class="mode-option ${baseItemMode ? '' : 'is-active'}" data-action="mode-stats" title="Search the item's rolled stats">stats</button>
        <button class="mode-option ${baseItemMode ? 'is-active' : ''}" data-action="mode-base" title="Search the base type, keeping only fractured stats">base</button>
      </div>`;
  const topChips = [
    result.mapRollsRelaxed
      ? '<span class="chip chip-warn" title="No listing matched this exact roll combination; the search fell back to the tier market">rolls relaxed</span>'
      : result.mapRelaxed
        ? '<span class="chip chip-warn" title="No map matched this map\'s IIR/packsize/Atlas floors; the search kept the tier and the mod filters but dropped the bonus floors">bonuses relaxed</span>'
        : '',
    result.reducedFrom
      ? `<span class="chip chip-warn" title="GGG rejects queries with this many filters; the search kept the first ${result.filters.filter((filter) => filter.enabled).length} of ${result.reducedFrom}">reduced</span>`
      : ''
  ]
    .filter(Boolean)
    .join('');

  return `
    <section class="card">
      <div class="filter-topline">
        <div class="filter-top-left">${headerHtml}</div>
        <div class="filter-top-right">
          <div class="filter-top-controls">
            <span class="header-progress" aria-live="polite">${ctx.busy && ctx.busy.all ? '<span class="spinner stat-spinner" title="Updating…"></span>' : ''}</span>
            ${modeSwitch}
          </div>
          <div class="filter-top-price">${priceSummaryHtml(result)}</div>
          ${topChips ? `<div class="filter-top-chips">${topChips}</div>` : ''}
        </div>
      </div>
      <div class="stat-divider"></div>
      <div class="stat-list">${rows}</div>
      ${
        Array.isArray(result.unmatched) && result.unmatched.length
          ? `<div class="unmatched-block">
               <div class="stat-section-label">Read but not filterable</div>
               <ul class="unmatched-list">
                 ${result.unmatched.map((text) => `<li>${esc(text)}</li>`).join('')}
               </ul>
             </div>`
          : ''
      }
      ${commerceHtml(result, ctx)}
      ${result.previewOnly ? '<p class="preview-hint">Preview only — adjust the checked filters and values, then press Search.</p>' : ''}
      ${searchButton}
    </section>`;
}
function summaryHtml(result, compact = false, ctx = {}, embedded = false) {
  const item = result.item;

  // Bulk items: the name is the item, and "buyable now" is meaningless — there is
  // no item search behind a currency check. The price lives with the name, not in
  // a separate card.
  if (result.currency) {
    const c = result.currency;
    const title = item.baseType || item.name || c.name;
    const useDivine = c.base === 'divine' || (Number.isFinite(c.divine) && c.divine >= 1);
    const shownValue = c.base === 'divine' ? c.lowest : useDivine ? c.divine : c.lowest;
    const value = useDivine
      ? Number.isFinite(shownValue)
        ? Number(shownValue).toFixed(2)
        : '—'
      : Number.isFinite(c.lowest)
        ? c.lowest < 1
          ? c.lowest.toFixed(2)
          : Math.round(c.lowest * 100) / 100
        : '—';
    const unitIcon = useDivine ? c.divineIcon : c.chaosIcon;
    const unitName = useDivine ? 'Divine Orb' : 'Chaos Orb';
    const unitLabel = useDivine ? 'divine' : c.base || 'chaos';
    const stackSize = Number(result.stack?.size || item.stackSize);
    const stackTotal =
      Number.isFinite(stackSize) && stackSize > 0 && Number.isFinite(Number(value))
        ? Math.round(Number(value) * stackSize * 100) / 100
        : null;
    const stackLine =
      stackTotal !== null
        ? `<div class="muted small stack-worth">You have ×${stackSize} · ≈ <strong>${stackTotal}</strong> ${esc(unitLabel)}</div>`
        : '';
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
          ? `${(c.offers || []).length || (result.listings || []).length} live offer${
              ((c.offers || []).length || (result.listings || []).length) === 1 ? '' : 's'
            }${c.stock ? ` · ${c.stock} in stock` : ''}`
          : '';

    return `
    <section class="card">
      <div class="item-head currency-head">
        ${c.icon ? `<img class="item-icon" src="${esc(c.icon)}" alt="" title="${esc(title)}" />` : ''}
        <div class="currency-name rarity-${esc(item.rarity)}">${esc(title)}</div>
        <div class="currency-side">
          ${
            c.source === 'base'
              ? '<div class="muted small">Reference currency</div>'
              : `<div class="item-price"><span class="muted small">Buy ≈</span> <strong>${value}</strong>${
                  unitIcon
                    ? `<img class="coin" src="${esc(unitIcon)}" alt="" title="${unitName}" />`
                    : ''
                } <span class="muted small">each</span></div>`
          }
          ${stackLine}
          ${detail ? `<div class="muted small">${detail}</div>` : ''}
        </div>
      </div>
      ${
        result.priceWarning
          ? `<div class="price-alert">
               Price sources disagree: poe.ninja ${esc(result.priceWarning.ninja)} chaos each ·
               live best ${esc(result.priceWarning.best)} chaos ·
               live median ${esc(result.priceWarning.trade)} chaos (${esc(result.priceWarning.count)} offers)
             </div>`
          : ''
      }
    </section>`;
  }

  const flags = [
    item.variant ? item.variant : '',
    ...(Array.isArray(item.influences) ? item.influences.map((name) => String(name).replace(/_/g, ' ')) : []),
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
  const ilvlValue = Number.isFinite(ctx.mins?.['misc.ilvl']) ? ctx.mins['misc.ilvl'] : item.itemLevel;
  const ilvlOn = Number.isFinite(ctx.mins?.['misc.ilvl']);
  const ilvlEditor = Number.isFinite(ilvlValue)
    ? `<span class="inline-ilvl ${ilvlOn ? 'is-on' : ''}">
         <button class="socket-check" data-action="ilvl-filter" aria-pressed="${ilvlOn}" title="${ilvlOn ? 'Disable the item-level filter' : 'Enable the item-level filter'}">
           <svg class="icon"><use href="#i-check" /></svg>
         </button>
         <span>ilvl</span>
         <input class="inline-ilvl-input" type="number" min="1" max="100" step="1" value="${esc(ilvlValue)}" data-min="misc.ilvl" aria-label="Item Level" ${ilvlOn ? '' : 'disabled'} />
       </span>`
    : '';
  const socketValue = Number.isFinite(ctx.mins?.['socket.count'])
    ? ctx.mins['socket.count']
    : item.sockets?.length;
  const socketOn = Boolean(ctx.socketEnabled);
  const socketEditor = item.game === 'poe2' && Number.isFinite(socketValue)
    ? `<span class="inline-socket ${socketOn ? 'is-on' : ''}">
         <button class="socket-check" data-action="socket-filter" aria-pressed="${socketOn}" title="${socketOn ? 'Disable socket filter' : 'Enable socket filter'}">
           <svg class="icon"><use href="#i-check" /></svg>
         </button>
         <span title="Minimum sockets — higher socket counts are allowed">sockets</span>
         <input class="inline-ilvl-input" type="number" min="0" max="10" step="1" value="${esc(socketValue)}" data-min="socket.count" aria-label="Minimum Socket Count" ${socketOn ? '' : 'disabled'} />
       </span>`
    : '';
  const linksValue = Number.isFinite(ctx.mins?.['socket.links']) ? ctx.mins['socket.links'] : item.links;
  const linksOn = Array.isArray(ctx.enabledIds)
    ? ctx.enabledIds.includes('socket.links')
    : item.links >= 5;
  const linksEditor =
    item.game === 'poe1' && item.links >= 5
      ? `<span class="inline-links ${linksOn ? 'is-on' : ''}">
           <button class="socket-check" data-action="links-filter" aria-pressed="${linksOn}" title="${linksOn ? 'Disable the links filter' : 'Enable the links filter'}">
             <svg class="icon"><use href="#i-check" /></svg>
           </button>
           <span>Links:</span>
           <input class="inline-ilvl-input" type="number" min="1" max="6" step="1" value="${esc(linksValue)}" data-min="socket.links" aria-label="Minimum Links" ${linksOn ? '' : 'disabled'} />
         </span>`
      : '';
  const subtitle = [esc(kind), ilvlEditor, socketEditor, linksEditor, ...flags.map(esc)].filter(Boolean).join(' · ');
  const grantedSkills = Array.isArray(item.grantedSkills) ? item.grantedSkills : [];
  const grantedLabel = grantedSkills
    .map((skill) => `${skill.level ? `Level ${skill.level} ` : ''}${skill.name}`)
    .join(', ');
  const skillOn = Boolean(ctx.skillEnabled);
  const grantedSkillHtml = grantedSkills.length
    ? `<div class="granted-skill ${skillOn ? 'is-on' : ''}">
         <button class="socket-check granted-check" data-action="skill-filter" aria-pressed="${skillOn}" title="${skillOn ? 'Search only this granted skill' : 'Enable exact granted-skill search'}">
           <svg class="icon"><use href="#i-check" /></svg>
         </button>
         <span class="granted-skill-label">Granted skill</span>
         <strong>${esc(grantedLabel)}</strong>
         <span class="granted-skill-note">${skillOn ? 'searching exact base' : 'stats only'}</span>
       </div>`
    : '';
  const icon = result.icon
    ? `<img class="item-thumb" src="${esc(result.icon)}" alt="" title="${esc(title)}" />`
    : '';
  const summary = result.priceSummary;
  const median = embedded ? '' : priceSummaryHtml(result);
  const stackSize = Number(result.stack?.size || item.stackSize);
  const stackTotal =
    summary && Number.isFinite(stackSize) && stackSize > 0 && Number.isFinite(Number(summary.amount))
      ? Math.round(Number(summary.amount) * stackSize * 100) / 100
      : null;
  const stackLine =
    stackTotal !== null
      ? `<div class="muted small stack-worth">You have ×${stackSize} · ≈ <strong>${stackTotal}</strong> ${esc(summary.currency || '')}</div>`
      : '';

  const header = `
      <div class="item-title-row">
        ${icon}
        <div class="item-title-copy">
          <div class="item-title-line">
            <div class="item-title rarity-${esc(item.rarity)}" title="Base type: ${esc(item.baseType || title)}">${esc(title)}</div>
            ${median}
          </div>
          <div class="muted small item-subtitle">${subtitle}</div>
        </div>
      </div>
      ${ctx.manualReturn ? '<button class="btn btn-ghost manual-return" data-action="manual-return">Back to builder</button>' : ''}
      ${grantedSkillHtml}
      ${stackLine}
      ${
        item.baseImplicit
          ? `<div class="base-implicit"><span class="base-implicit-label">Base implicit</span><span class="base-implicit-text">${esc(item.baseImplicit)}</span></div>`
          : ''
      }`;

  if (embedded) return `<div class="item-header-block">${header}</div>`;

  return `
    <section class="card">
      ${header}
      ${Number.isFinite(result.total) && !result.filters.length ? commerceHtml(result) : ''}
    </section>`;
}

export function render(ctx) {
  const hotkey = ctx.state ? ctx.state.settings.hotkeys.priceCheck : 'Alt+Q';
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
      'unsupported-kind': 'That item kind has no trade market Sarn can read.',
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

  const summary = summaryHtml(result, Boolean(ctx.compact), ctx, Boolean(result.item) && !result.currency);
  const filters = filtersHtml(result, ctx, Boolean(result.item) && !result.currency ? summary : '');

  // A currency check has no item stat filters; the bulk card carries the summary.
  if (result.currency) {
    const currencyListings = (result.listings || [])
      .map((listing) => listingHtml(listing, ctx.openListings, result.item?.game || 'poe1'))
      .join('');
    const listingCard = currencyListings
      ? `<section class="card">
          <div class="card-head">
            <span class="eyebrow">Exchange listings</span>
            <span class="chip">${result.listings.length} shown</span>
          </div>
          <div class="listing-list">${currencyListings}</div>
        </section>`
      : '';
    return layout(summary, `${listingCard}${filters}`);
  }

  const listings = result.listings
    .map((listing) => listingHtml(listing, ctx.openListings, result.item?.game || 'poe1'))
    .join('');

  // The item and its filters stay pinned (you may be adjusting them while browsing);
  // only the listings scroll.
  return layout(
    Boolean(result.item) && !result.currency ? filters : `${summary}${filters}`,
    `<section class="card">
      <div class="card-head">
        <span class="eyebrow">Listings</span>
        <span class="chip">${result.previewOnly ? 'not searched' : `${result.listings.length} shown`}</span>
      </div>
      ${
        result.previewOnly
          ? '<div class="empty"><span class="small">Press Search to fetch listings for this built item.</span></div>'
          : `<div class="listing-list">${listings || `<div class="empty"><span class="small">No priced listings came back.</span></div>`}</div>`
      }
      ${
        result.canLoadMore
          ? `<div class="listing-more-row"><button class="btn listing-more" data-action="load-more">Load ${result.nextListingCount || 10} more</button></div>`
          : ''
      }
    </section>`
  );
}

function fitStatLabel(row) {
  const name = row.querySelector('.stat-name');
  const text = name && name.querySelector('.stat-text');
  const overlay = name && name.querySelector('.stat-overlay');
  if (!name || !text || !overlay) return;
  const full = text.dataset.fullText || text.textContent || '';
  const labels = overlay.textContent.replace(/\s+/g, ' ').trim();
  if (!labels) return;
  text.textContent = full;
  overlay.style.display = 'none';
  const baseHeight = name.getBoundingClientRect().height;
  overlay.style.display = 'inline';
  if (!baseHeight) return;
  let low = 0;
  let high = full.length;
  let best = '';
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const cut = middle < full.length ? `${full.slice(0, middle).trimEnd()}…` : full;
    text.textContent = cut;
    if (name.getBoundingClientRect().height <= baseHeight + 0.5) {
      best = cut;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  text.textContent = best || '…';
}

function restoreStatLabel(row) {
  const name = row.querySelector('.stat-name');
  const text = name && name.querySelector('.stat-text');
  const overlay = name && name.querySelector('.stat-overlay');
  if (!text) return;
  text.textContent = text.dataset.fullText || text.textContent;
  if (overlay) overlay.style.display = '';
}

export function bind(panel, ctx) {
  if (!panel.dataset.statHoverBound) {
    panel.dataset.statHoverBound = '1';
    panel.addEventListener('pointerover', (event) => {
      const row = event.target.closest && event.target.closest('.stat-row');
      if (!row || row.contains(event.relatedTarget)) return;
      fitStatLabel(row);
    });
    panel.addEventListener('pointerout', (event) => {
      const row = event.target.closest && event.target.closest('.stat-row');
      if (!row || row.contains(event.relatedTarget)) return;
      restoreStatLabel(row);
    });
  }

  panel.querySelectorAll('[data-action="price-check"]').forEach((button) => {
    button.addEventListener('click', () => ctx.priceCheck());
  });

  panel.querySelectorAll('[data-filter]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleFilter(button.dataset.filter));
  });

  panel.querySelectorAll('[data-action="search"]').forEach((button) => {
    button.addEventListener('click', () => ctx.searchNow && ctx.searchNow());
  });

  panel.querySelectorAll('[data-action="load-more"]').forEach((button) => {
    button.addEventListener('click', () => ctx.loadMore && ctx.loadMore());
  });

  panel.querySelectorAll('[data-action="mode-stats"]').forEach((button) => {
    button.addEventListener('click', () => ctx.switchToStats && ctx.switchToStats());
  });

  panel.querySelectorAll('[data-action="edit-item"]').forEach((button) => {
    button.addEventListener('click', () => ctx.editManual && ctx.editManual());
  });

  panel.querySelectorAll('[data-action="skill-filter"]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleSkillFilter && ctx.toggleSkillFilter());
  });

  panel.querySelectorAll('[data-action="manual-return"]').forEach((button) => {
    button.addEventListener('click', () => ctx.returnToManual && ctx.returnToManual());
  });

  panel.querySelectorAll('[data-action="socket-filter"]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleSocketFilter && ctx.toggleSocketFilter());
  });

  panel.querySelectorAll('[data-action="ilvl-filter"]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleIlvlFilter && ctx.toggleIlvlFilter());
  });

  panel.querySelectorAll('[data-action="links-filter"]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleLinksFilter && ctx.toggleLinksFilter());
  });

  panel.querySelectorAll('[data-action="non-corrupted"]').forEach((input) => {
    input.addEventListener('change', () => ctx.toggleNonCorrupted && ctx.toggleNonCorrupted());
  });

  panel.querySelectorAll('[data-action="mode-base"]').forEach((button) => {
    button.addEventListener('click', () => ctx.switchToBase && ctx.switchToBase());
  });

  panel.querySelectorAll('[data-action="corrupted"]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleCorrupted && ctx.toggleCorrupted());
  });

  panel.querySelectorAll('[data-roll-part]').forEach((input) => {
    const id = input.dataset.rollPart;
    const index = Number(input.dataset.rollPartIndex);
    const all = [...panel.querySelectorAll(`[data-roll-part="${id}"]`)];
    const number = panel.querySelector(`[data-roll-part-number="${id}"][data-roll-part-index="${index}"]`);
    const values = all.map((slider) => Number(slider.value));
    const apply = () => {
      const sum = values.reduce((total, value) => total + value, 0);
      const average = Math.round((sum / values.length) * 100) / 100;
      if (!ctx.parts) ctx.parts = {};
      ctx.parts[id] = [...values];
      if (ctx.setMinLive) ctx.setMinLive(id, average);
      return average;
    };
    input.addEventListener('input', () => {
      values[index] = Number(input.value);
      if (number) number.value = input.value;
      apply();
    });
    input.addEventListener('change', () => {
      const average = apply();
      if (ctx.setMin) ctx.setMin(id, average);
    });
    number?.addEventListener('change', () => {
      values[index] = Number(number.value);
      input.value = number.value;
      const average = apply();
      if (ctx.setMin) ctx.setMin(id, average);
    });
  });

  panel.querySelectorAll('[data-roll-handle]').forEach((handle) => {
    const id = handle.dataset.rollHandle;
    const index = Number(handle.dataset.rollHandleIndex);
    const wrap = handle.closest('.roll-dual-wrap');
    const rail = wrap?.querySelector('.roll-dual-rail');
    const fill = wrap?.querySelector('.roll-dual-fill');
    const inputs = [...(wrap?.querySelectorAll('[data-roll-dual-value]') || [])];
    const lowInput = inputs[0];
    const highInput = inputs[1];
    if (!rail || !lowInput || !highInput) return;
    const lowMin = Number(lowInput.min);
    const lowMax = Number(lowInput.max);
    const highMin = Number(highInput.min);
    const highMax = Number(highInput.max);
    const overallMin = Math.min(lowMin, highMin);
    const overallMax = Math.max(lowMax, highMax);
    const single = wrap.dataset.rollDualSingle === '1';
    let dragging = false;

    const paint = (low, high) => {
      const left = ((low - overallMin) / (overallMax - overallMin)) * 100;
      const right = ((high - overallMin) / (overallMax - overallMin)) * 100;
      wrap.querySelectorAll('[data-roll-handle-index]').forEach((button) => {
        button.style.left = `${button.dataset.rollHandleIndex === '0' ? left : right}%`;
      });
      if (fill) {
        fill.style.left = `${left}%`;
        fill.style.right = `${100 - right}%`;
      }
      lowInput.value = String(low);
      highInput.value = String(high);
    };

    const apply = (commit = false) => {
      const low = Math.max(lowMin, Math.min(lowMax, Number(lowInput.value)));
      const high = Math.max(highMin, Math.min(highMax, Number(highInput.value)));
      const safeLow = Math.min(low, high);
      const safeHigh = Math.max(low, high);
      paint(safeLow, safeHigh);
      if (single) {
        if (ctx.setMinLive) ctx.setMinLive(id, safeLow);
        if (ctx.setMaxLive) ctx.setMaxLive(id, safeHigh);
        if (commit && ctx.setMin && ctx.setMax) {
          ctx.setMin(id, safeLow);
          ctx.setMax(id, safeHigh);
        }
      } else {
        const adjacent = [safeLow, safeHigh];
        const average = Math.round((adjacent[0] + adjacent[1]) / 2 * 100) / 100;
        ctx.parts = ctx.parts || {};
        ctx.parts[id] = adjacent;
        if (ctx.setMinLive) ctx.setMinLive(id, average);
        if (commit && ctx.setMin) ctx.setMin(id, average);
      }
    };

    const onPointerMove = (event) => {
      if (!dragging) return;
      const rect = rail.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      const value = overallMin + ratio * (overallMax - overallMin);
      if (index === 0) {
        lowInput.value = String(Math.max(lowMin, Math.min(lowMax, value)));
        if (Number(lowInput.value) > Number(highInput.value)) highInput.value = lowInput.value;
      } else {
        highInput.value = String(Math.max(highMin, Math.min(highMax, value)));
        if (Number(highInput.value) < Number(lowInput.value)) lowInput.value = highInput.value;
      }
      apply(false);
    };

    const stop = () => {
      if (!dragging) return;
      dragging = false;
      try {
        handle.releasePointerCapture(handle.__pointerId);
      } catch {
        /* released */
      }
      apply(true);
    };

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      dragging = true;
      handle.__pointerId = event.pointerId;
      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        /* pointer capture is a nicety */
      }
    });
    handle.addEventListener('pointermove', onPointerMove);
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);

    inputs.forEach((input, inputIndex) => {
      input.addEventListener('change', () => {
        if (inputIndex === 0) lowInput.value = input.value;
        else highInput.value = input.value;
        apply(true);
      });
    });
  });

  panel.querySelectorAll('.stat-dual-wrap').forEach((wrap) => {
    const minSlider = wrap.querySelector('[data-dual-min]');
    const maxSlider = wrap.querySelector('[data-dual-max]');
    if (!minSlider || !maxSlider) return;
    const id = minSlider.dataset.dualMin;
    const minNumber = panel.querySelector(`[data-dual-number-min="${id}"]`);
    const maxNumber = panel.querySelector(`[data-dual-number-max="${id}"]`);
    const decimals = Number(minSlider.step) < 1 ? 1 : 0;
    const min = Number(minSlider.min);
    const max = Number(minSlider.max);

    const paint = () => {
      const lo = Math.max(min, Math.min(max, Number(minSlider.value)));
      const hi = Math.max(lo, Math.min(max, Number(maxSlider.value)));
      wrap.style.setProperty('--lo', `${((lo - min) / (max - min)) * 100}%`);
      wrap.style.setProperty('--hi', `${((hi - min) / (max - min)) * 100}%`);
      if (minNumber) minNumber.value = lo.toFixed(decimals);
      if (maxNumber) maxNumber.value = hi.toFixed(decimals);
      return { lo, hi };
    };

    const commit = () => {
      const { lo, hi } = paint();
      if (ctx.setMin) ctx.setMin(id, lo);
      if (ctx.setMax) ctx.setMax(id, hi);
    };

    minSlider.addEventListener('input', () => {
      if (Number(minSlider.value) > Number(maxSlider.value)) maxSlider.value = minSlider.value;
      const { lo, hi } = paint();
      if (ctx.setMinLive) ctx.setMinLive(id, lo);
      if (ctx.setMaxLive) ctx.setMaxLive(id, hi);
    });
    maxSlider.addEventListener('input', () => {
      if (Number(maxSlider.value) < Number(minSlider.value)) minSlider.value = maxSlider.value;
      const { lo, hi } = paint();
      if (ctx.setMinLive) ctx.setMinLive(id, lo);
      if (ctx.setMaxLive) ctx.setMaxLive(id, hi);
    });
    minSlider.addEventListener('change', commit);
    maxSlider.addEventListener('change', commit);
    minNumber?.addEventListener('change', () => {
      minSlider.value = minNumber.value;
      if (Number(minSlider.value) > Number(maxSlider.value)) maxSlider.value = minSlider.value;
      commit();
    });
    maxNumber?.addEventListener('change', () => {
      maxSlider.value = maxNumber.value;
      if (Number(maxSlider.value) < Number(minSlider.value)) minSlider.value = maxSlider.value;
      commit();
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

  panel.querySelectorAll('[data-listing-trade]').forEach((button) => {
    button.addEventListener('click', async (event) => {
      event.stopPropagation();
      const listing = (ctx.trade?.listings || []).find((entry) => entry.id === button.dataset.listingTrade);
      if (!listing || button.disabled) return;
      const label = button.querySelector('span');
      const previous = label ? label.textContent : '';
      button.disabled = true;
      if (label) label.textContent = 'Opening…';
      try {
        const result = await window.sarn.listingUrl({
          listing: {
            baseType: listing.baseType,
            typeLine: listing.typeLine,
            name: listing.name,
            itemClass: listing.itemClass,
            rarity: listing.rarity,
            mods: listing.mods
          },
          league: ctx.league || ctx.trade?.league || ctx.state?.settings?.trade?.league || undefined
        });
        if (result?.ok && result.url) {
          await window.sarn.openExternal(result.url);
        } else if (label) {
          label.textContent = result?.message || 'No trade result';
        }
      } catch {
        if (label) label.textContent = 'Could not open';
      } finally {
        setTimeout(() => {
          button.disabled = false;
          if (label) label.textContent = previous;
        }, 1800);
      }
    });
  });

  panel.querySelectorAll('[data-listing-toggle]').forEach((button) => {
    button.addEventListener('click', () => ctx.toggleListing(button.dataset.listingToggle));
  });
}
