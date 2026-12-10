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
  const variant = unique && selectedVariant(ctx);
  if (!unique || !variant) return '';
  const implicit = manual.corruptions.length
    ? manual.corruptions
    : manual.mods.filter((mod) => mod.implicit);
  const explicit = manual.mods.filter((mod) => !mod.implicit);
  const lines = ['Item Class: ' + classLabel(unique.class), 'Rarity: Unique', unique.name, variant.base, '--------'];
  lines.push(`Item Level: ${Math.max(1, Math.round(Number(manual.ilvl) || 85))}`);
  if (Number(manual.quality) > 0) lines.push(`Quality: +${Math.round(Number(manual.quality))}%`);
  if (implicit.length) {
    lines.push('--------', '{ Implicit Modifier }');
    for (const mod of implicit) if (String(mod.text || '').trim()) lines.push(mod.text.trim());
  }
  if (explicit.length) {
    lines.push('--------', '{ Unique Modifier }');
    for (const mod of explicit) if (String(mod.text || '').trim()) lines.push(mod.text.trim());
  }
  if (manual.corruptions.length) {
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
  const variant = selectedVariant(ctx);
  const variants = visibleVariants(ctx);
  const header = `<div class="manual-header">
    <div>
      <p class="eyebrow">Manual item</p>
      <h2>${unique ? 'Item details' : 'Build a unique'}</h2>
    </div>
    <button class="btn btn-ghost" data-manual-back>Back to price</button>
  </div>`;

  if (!unique) {
    return `<div class="manual">${header}<div class="manual-scroll">${searchHtml(manual)}</div></div>`;
  }

  const variantHtml = variants
    .map(
      (entry) =>
        `<option value="${entry.id}" ${entry.id === variant.id ? 'selected' : ''}>${
          entry.current ? 'Current' : 'Legacy'
        } — ${esc(entry.base)}${entry.label && !/^current$/i.test(entry.label) ? ` (${esc(entry.label)})` : ''}</option>`
    )
    .join('');

  return `<div class="manual">${header}
    <div class="manual-scroll">
      <div class="manual-item-head">
        <div class="manual-item-name">${esc(unique.name)}</div>
        <div class="manual-item-sub">${esc(classLabel(unique.class))} · ${esc(variant.base)}</div>
      </div>
      <div class="manual-fields">
        <label class="manual-field">Variant
          <select class="input" data-manual-variant>${variantHtml}</select>
        </label>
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
      <p class="manual-section-title">Corruption</p>
      <div class="manual-mods">${corruptionHtml(manual)}</div>
      <p class="manual-hint">Values start at the middle of each roll range. Edit the line directly; the price check reads it like a copied item.</p>
      ${manual.error ? `<p class="manual-error">${esc(manual.error)}</p>` : ''}
      <div class="manual-actions">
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
  on('[data-manual-search]', 'click', () => ctx.manualSearch());
  on('[data-manual-query]', 'keydown', (event) => {
    if (event.key === 'Enter') ctx.manualSearch();
  });
  on('[data-manual-variant]', 'change', (event) => ctx.manualSetVariant(Number(event.target.value)));
  on('[data-manual-ilvl]', 'input', (event) => {
    manual.ilvl = event.target.value;
  });
  on('[data-manual-quality]', 'input', (event) => {
    manual.quality = event.target.value;
  });
  on('[data-manual-price]', 'click', () => ctx.manualPrice());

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
