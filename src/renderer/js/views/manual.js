import { esc } from '../lib.js';

const CLASS_LABEL = {
  Amulet: 'Amulets',
  Belt: 'Belts',
  'Body Armour': 'Body Armours',
  Boots: 'Boots',
  Bow: 'Bows',
  Claw: 'Claws',
  Dagger: 'Daggers',
  Flask: 'Utility Flasks',
  Gloves: 'Gloves',
  Helmet: 'Helmets',
  Jewel: 'Jewels',
  'One Handed Axe': 'One Hand Axes',
  'One Handed Mace': 'One Hand Maces',
  'One Handed Sword': 'One Hand Swords',
  Quiver: 'Quivers',
  Ring: 'Rings',
  Sceptre: 'Sceptres',
  Shield: 'Shields',
  Staff: 'Staves',
  Tincture: 'Tinctures',
  'Two Handed Axe': 'Two Hand Axes',
  'Two Handed Mace': 'Two Hand Maces',
  'Two Handed Sword': 'Two Hand Swords',
  Wand: 'Wands'
};

function classLabel(value) {
  return CLASS_LABEL[value] || value || 'Misc';
}

function midpoint(value) {
  const number = Math.round(Number(value) * 10) / 10;
  return Number.isInteger(number) ? String(number) : number.toFixed(1);
}

export function rollText(text) {
  return String(text || '').replace(
    /\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)/g,
    (_, low, high) => {
      const lo = Number(low);
      const hi = Number(high);
      if (Number.isInteger(lo) && Number.isInteger(hi)) return String(Math.round((lo + hi) / 2));
      return midpoint((lo + hi) / 2);
    }
  );
}

function leagueName(ctx) {
  return (
    ctx.league ||
    (ctx.trade && ctx.trade.league) ||
    (ctx.state && ctx.state.settings && ctx.state.settings.trade && ctx.state.settings.trade.league) ||
    ''
  );
}

function permanentLeague(league) {
  return /^(Standard|Hardcore|Ruthless|Hardcore Ruthless)$/i.test(String(league || ''));
}

export function visibleVariants(ctx) {
  const unique = ctx.manual && ctx.manual.unique;
  if (!unique) return [];
  const variants = unique.variants || [];
  if (!permanentLeague(leagueName(ctx)) && variants.some((variant) => variant.current)) {
    return variants.filter((variant) => variant.current);
  }
  return variants;
}

export function selectedVariant(ctx) {
  const variants = visibleVariants(ctx);
  return variants.find((variant) => variant.id === ctx.manual.variantId) || variants[0] || null;
}

export function manualItemText(ctx) {
  const manual = ctx.manual;
  const unique = manual && manual.unique;
  const item = manual && manual.item;
  if (!manual || (!unique && !item)) return '';
  const variant = unique ? selectedVariant(ctx) : null;
  const meta = unique
    ? {
        class: classLabel(unique.class),
        name: unique.name,
        base: variant && variant.base,
        rarity: 'unique'
      }
    : {
        class: item.class,
        name: item.name,
        base: item.base,
        rarity: item.rarity || 'rare',
        corrupted: item.corrupted,
        unidentified: item.unidentified
      };
  if (!meta.base) return '';
  const implicit = manual.corruptions.length
    ? manual.corruptions
    : manual.mods.filter((mod) => mod.implicit);
  const explicit = manual.mods.filter((mod) => !mod.implicit);
  const rarity = String(meta.rarity || 'rare').toLowerCase();
  const lines = [
    'Item Class: ' + (meta.class || 'Misc'),
    'Rarity: ' + rarity.charAt(0).toUpperCase() + rarity.slice(1),
    ...(meta.name && !meta.unidentified ? [meta.name] : []),
    meta.base,
    '--------'
  ];
  lines.push(`Item Level: ${Math.max(1, Math.round(Number(manual.ilvl) || 85))}`);
  if (Number(manual.quality) > 0) lines.push(`Quality: +${Math.round(Number(manual.quality))}%`);
  if (meta.unidentified) lines.push('Unidentified');
  if (implicit.length) {
    lines.push('--------', '{ Implicit Modifier }');
    for (const mod of implicit) if (String(mod.text || '').trim()) lines.push(mod.text.trim());
  }
  if (explicit.length) {
    lines.push('--------', rarity === 'unique' ? '{ Unique Modifier }' : '{ Explicit Modifier }');
    for (const mod of explicit) if (String(mod.text || '').trim()) lines.push(mod.text.trim());
  }
  const corrupted = Boolean(meta.corrupted) || manual.corruptions.length > 0;
  if (corrupted) {
    lines.push('--------', manual.corruptions.length > 1 ? 'Twice Corrupted' : 'Corrupted');
  }
  return lines.join('\n');
}

function searchHtml(manual) {
  const results = (manual.results || [])
    .map(
      (item) => `<button class="manual-result" data-manual-pick="${item.id}">
        <strong>${esc(item.name)}</strong>
        <span>${esc(item.base || '')}${item.class ? ` · ${esc(item.class)}` : ''}</span>
      </button>`
    )
    .join('');
  return `<div class="manual-search-card">
    <label class="manual-label" for="manual-query">Unique name or base</label>
    <div class="manual-search-line">
      <input class="input manual-input" id="manual-query" data-manual-query placeholder="Twyzel, Cloak of Flame, …" value="${esc(
        manual.query || ''
      )}" autocomplete="off" />
      <button class="btn" data-manual-search>Search</button>
    </div>
    ${manual.searching ? '<p class="muted small">Searching…</p>' : ''}
    ${
      !manual.searching &&
      String(manual.query || '').trim().length >= 2 &&
      !results
        ? '<p class="muted small">No matching uniques.</p>'
        : ''
    }
    ${manual.error ? `<p class="manual-error">${esc(manual.error)}</p>` : ''}
    ${results ? `<div class="manual-results">${results}</div>` : ''}
  </div>`;
}

function modsHtml(manual) {
  return manual.mods
    .filter((mod) => !(manual.corruptions.length && mod.implicit))
    .map((mod, index) => {
      const sourceIndex = manual.mods.indexOf(mod);
      const kind = mod.implicit ? 'implicit' : 'unique';
      return `<div class="manual-mod">
        <span class="manual-mod-kind">${kind}</span>
        <input class="input manual-mod-input" data-manual-mod="${sourceIndex}" value="${esc(mod.text)}" title="${esc(
          mod.original || mod.text
        )}" spellcheck="false" />
        <button class="manual-remove" data-manual-mod-remove="${sourceIndex}" title="Remove">×</button>
      </div>`;
    })
    .join('');
}

function corruptionHtml(manual) {
  const rows = manual.corruptions
    .map(
      (mod, index) => `<div class="manual-mod manual-corruption">
        <span class="manual-mod-kind corrupted">corrupt</span>
        <input class="input manual-mod-input" data-manual-corrupt-text="${index}" value="${esc(
          mod.text
        )}" title="${esc(mod.original || mod.text)}" spellcheck="false" />
        <button class="manual-remove" data-manual-corrupt-remove="${index}" title="Remove">×</button>
      </div>`
    )
    .join('');
  const results = manual.corruptionResults
    .map(
      (mod) => `<button class="manual-result manual-result-compact" data-manual-corrupt-pick="${mod.id}">${esc(
        mod.text
      )}</button>`
    )
    .join('');
  return `${rows}
    ${
      manual.corruptions.length < 2
        ? `<button class="btn btn-ghost manual-add-corrupt" data-manual-add-corrupt>${
            manual.addingCorruption ? 'Cancel corruption picker' : '+ Add corrupted implicit'
          }</button>`
        : ''
    }
    ${
      manual.addingCorruption
        ? `<div class="manual-corruption-picker">
            <div class="manual-search-line">
              <input class="input manual-input" data-manual-corrupt-query placeholder="Search corrupted implicit…" value="${esc(
                manual.corruptionQuery || ''
              )}" autocomplete="off" />
              <button class="btn" data-manual-corrupt-search>Find</button>
            </div>
            ${results ? `<div class="manual-results">${results}</div>` : '<p class="muted small">Type a stat from the item, then pick it.</p>'}
          </div>`
        : ''
    }`;
}

export function manualHtml(ctx) {
  const manual = ctx.manual;
  const unique = manual.unique;
  const item = manual.item;
  const variant = unique ? selectedVariant(ctx) : null;
  const variants = unique ? visibleVariants(ctx) : [];
  const header = `<div class="manual-header">
    <div>
      <p class="eyebrow">Manual item</p>
      <h2>${unique ? 'Item details' : item ? 'Edit item' : 'Build a unique'}</h2>
    </div>
    <button class="btn btn-ghost" data-manual-back>Back to price</button>
  </div>`;

  if (!unique && !item) {
    return `<div class="manual">${header}<div class="manual-scroll">${searchHtml(manual)}</div></div>`;
  }

  const variantHtml = unique
    ? variants
        .map(
          (entry) =>
            `<option value="${entry.id}" ${entry.id === variant.id ? 'selected' : ''}>${
              entry.current ? 'Current' : 'Legacy'
            } — ${esc(entry.base)}${entry.label && !/^current$/i.test(entry.label) ? ` (${esc(entry.label)})` : ''}</option>`
        )
        .join('')
    : '';
  const variantField = unique
    ? `<label class="manual-field">Variant
          <select class="input" data-manual-variant>${variantHtml}</select>
        </label>`
    : '';
  const title = unique ? unique.name : item.name || item.base;
  const subtitle = unique
    ? `${classLabel(unique.class)} · ${variant.base}`
    : `${item.class || 'Misc'} · ${item.base}${item.rarity ? ` · ${item.rarity}` : ''}`;

  return `<div class="manual">${header}
    <div class="manual-scroll">
      <div class="manual-item-head">
        <div class="manual-item-name">${esc(title)}</div>
        <div class="manual-item-sub">${esc(subtitle)}</div>
      </div>
      <div class="manual-fields">
        ${variantField}
        <label class="manual-field">Item level
          <input class="input manual-number" type="number" min="1" max="100" data-manual-ilvl value="${esc(
            manual.ilvl
          )}" />
        </label>
        <label class="manual-field">Quality
          <input class="input manual-number" type="number" min="0" max="100" data-manual-quality value="${esc(
            manual.quality
          )}" />
        </label>
      </div>
      <p class="manual-section-title">Modifiers</p>
      <div class="manual-mods">${modsHtml(manual)}</div>
      <button class="btn btn-ghost manual-add-mod" data-manual-add-mod>+ Add modifier</button>
      <p class="manual-section-title">Corruption</p>
      <div class="manual-mods">${corruptionHtml(manual)}</div>
      <p class="manual-hint">Values start at the middle of each roll range. Edit a line directly, or add the missing line from the item card.</p>
      ${manual.error ? `<p class="manual-error">${esc(manual.error)}</p>` : ''}
      <div class="manual-actions">
        <button class="btn" data-manual-use>Add item</button>
        <button class="btn btn-primary" data-manual-price>Price check</button>
      </div>
    </div>
  </div>`;
}

export function bindManual(root, ctx) {
  const manual = ctx.manual;
  const on = (selector, event, handler) => {
    const node = root.querySelector(selector);
    if (node) node.addEventListener(event, handler);
  };

  on('[data-manual-back]', 'click', () => ctx.closeManual());
  on('[data-manual-search]', 'click', () => {
    if (manual.searchTimer) clearTimeout(manual.searchTimer);
    manual.searchTimer = null;
    ctx.manualSearch();
  });
  on('[data-manual-query]', 'input', (event) => {
    manual.query = event.target.value;
    if (manual.searchTimer) clearTimeout(manual.searchTimer);
    if (manual.query.trim().length < 2) {
      manual.results = [];
      manual.searching = false;
      const resultsNode = root.querySelector('.manual-results');
      if (resultsNode) resultsNode.innerHTML = '';
      return;
    }
    manual.searchTimer = setTimeout(() => {
      manual.searchTimer = null;
      ctx.manualSearch();
    }, 180);
  });
  on('[data-manual-query]', 'keydown', (event) => {
    if (event.key === 'Enter') {
      if (manual.searchTimer) clearTimeout(manual.searchTimer);
      ctx.manualSearch();
    }
  });
  on('[data-manual-add-mod]', 'click', () => {
    manual.mods.push({ text: '', original: '', implicit: false });
    ctx.redrawManual();
  });
  on('[data-manual-variant]', 'change', (event) => ctx.manualSetVariant(Number(event.target.value)));
  on('[data-manual-ilvl]', 'input', (event) => {
    manual.ilvl = event.target.value;
  });
  on('[data-manual-quality]', 'input', (event) => {
    manual.quality = event.target.value;
  });
  on('[data-manual-price]', 'click', () => ctx.manualPrice());
  on('[data-manual-use]', 'click', () => ctx.manualUse());

  root.querySelectorAll('[data-manual-pick]').forEach((button) => {
    button.addEventListener('click', () => ctx.manualPick(Number(button.dataset.manualPick)));
  });
  root.querySelectorAll('[data-manual-mod]').forEach((input) => {
    input.addEventListener('input', () => {
      const index = Number(input.dataset.manualMod);
      if (manual.mods[index]) manual.mods[index].text = input.value;
    });
  });
  root.querySelectorAll('[data-manual-mod-remove]').forEach((button) => {
    button.addEventListener('click', () => {
      manual.mods.splice(Number(button.dataset.manualModRemove), 1);
      ctx.redrawManual();
    });
  });
  root.querySelectorAll('[data-manual-corrupt-text]').forEach((input) => {
    input.addEventListener('input', () => {
      const index = Number(input.dataset.manualCorruptText);
      if (manual.corruptions[index]) manual.corruptions[index].text = input.value;
    });
  });
  root.querySelectorAll('[data-manual-corrupt-remove]').forEach((button) => {
    button.addEventListener('click', () => {
      manual.corruptions.splice(Number(button.dataset.manualCorruptRemove), 1);
      ctx.redrawManual();
    });
  });
  on('[data-manual-add-corrupt]', 'click', () => {
    manual.addingCorruption = !manual.addingCorruption;
    if (manual.addingCorruption) ctx.manualCorruptionSearch();
    else ctx.redrawManual();
  });
  on('[data-manual-corrupt-search]', 'click', () => ctx.manualCorruptionSearch());
  on('[data-manual-corrupt-query]', 'keydown', (event) => {
    if (event.key === 'Enter') ctx.manualCorruptionSearch();
  });
  root.querySelectorAll('[data-manual-corrupt-pick]').forEach((button) => {
    button.addEventListener('click', () => ctx.manualAddCorruption(Number(button.dataset.manualCorruptPick)));
  });
}
