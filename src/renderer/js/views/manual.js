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
  'Tower Shield': 'Tower Shields',
  'Crest Shield': 'Crest Shields',
  Targe: 'Targes',
  Staff: 'Staves',
  Tincture: 'Tinctures',
  'Two Handed Axe': 'Two Hand Axes',
  'Two Handed Mace': 'Two Hand Maces',
  'Two Handed Sword': 'Two Hand Swords',
  Wand: 'Wands',
  Crossbow: 'Crossbows',
  Flail: 'Flails',
  Focus: 'Foci',
  Quarterstaff: 'Quarterstaves',
  Spear: 'Spears',
  Charm: 'Charms',
  Idol: 'Idols',
  Rune: 'Runes',
  SoulCore: 'Soul Cores',
  TrapTool: 'Traps',
  'Transcendent Limb': 'Transcendent Limbs',
  'Fishing Rod': 'Fishing Rods',
  'Skill Gem': 'Skill Gems',
  'Support Gem': 'Support Gems',
  'Meta Gem': 'Meta Gems'
};

function classLabel(value) {
  return CLASS_LABEL[value] || value || 'Misc';
}

export { classLabel };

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
        class: classLabel(item.class),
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
  const isGem = /gem/i.test(meta.class || '');
  const isCurrency = /currency|divination|fragment|card|oil|essence|fossil|resonator|delirium|omen|rune|soulcore|idol|augment|artifact|incubator|heist/i.test(
    meta.class || ''
  );
  const nameLine =
    meta.name ||
    (rarity === 'rare' ? 'Sarn Rare' : rarity === 'magic' ? 'Sarn Magic' : '');
  const lines = [
    'Item Class: ' + (meta.class || 'Misc'),
    'Rarity: ' + rarity.charAt(0).toUpperCase() + rarity.slice(1),
    ...(nameLine && !meta.unidentified ? [nameLine] : []),
    meta.base,
    '--------'
  ];
  const props = manual.props || {};
  const propertyLines = [];
  if (isGem) {
    propertyLines.push(`Level: ${Math.max(1, Math.round(Number(manual.gemLevel) || 1))}`);
    propertyLines.push(`Gem Max Level: ${Math.max(1, Math.round(Number(manual.gemMaxLevel) || 20))}`);
    if (Number(manual.quality) > 0) {
      propertyLines.push(`Quality: +${Math.round(Number(manual.quality))}%`);
    }
  }
  if (Number.isFinite(Number(props.armour)) && Number(props.armour) > 0) {
    propertyLines.push(`Armour: ${Math.round(Number(props.armour))}`);
  }
  if (Number.isFinite(Number(props.evasion)) && Number(props.evasion) > 0) {
    propertyLines.push(`Evasion Rating: ${Math.round(Number(props.evasion))}`);
  }
  if (Number.isFinite(Number(props.energyShield)) && Number(props.energyShield) > 0) {
    propertyLines.push(`Energy Shield: ${Math.round(Number(props.energyShield))}`);
  }
  if (Number.isFinite(Number(props.ward)) && Number(props.ward) > 0) {
    propertyLines.push(`Ward: ${Math.round(Number(props.ward))}`);
  }
  if (Number.isFinite(Number(props.block)) && Number(props.block) > 0) {
    propertyLines.push(`Chance to Block: ${Number(props.block)}%`);
  }
  if (
    Number.isFinite(Number(props.damageMin)) &&
    Number.isFinite(Number(props.damageMax)) &&
    Number(props.damageMin) > 0 &&
    Number(props.damageMax) > 0
  ) {
    propertyLines.push(
      `Physical Damage: ${Math.round(Number(props.damageMin))}-${Math.round(Number(props.damageMax))}`
    );
  }
  if (Number.isFinite(Number(props.aps)) && Number(props.aps) > 0) {
    propertyLines.push(`Attacks per Second: ${Number(props.aps)}`);
  }
  if (Number.isFinite(Number(props.crit)) && Number(props.crit) > 0) {
    propertyLines.push(`Critical Strike Chance: ${Number(props.crit)}%`);
  }
  if (propertyLines.length) lines.push(...propertyLines, '--------');
  if (!isGem && !isCurrency) {
    lines.push(`Item Level: ${Math.max(1, Math.round(Number(manual.ilvl) || 85))}`);
    if (Number(manual.quality) > 0) lines.push(`Quality: +${Math.round(Number(manual.quality))}%`);
  }
  if (isGem && manual.gemTransfigured) lines.push('Transfigured');
  if (meta.unidentified) lines.push('Unidentified');
  if (!isGem && !isCurrency && implicit.length) {
    lines.push('--------', '{ Implicit Modifier }');
    for (const mod of implicit) if (String(mod.text || '').trim()) lines.push(mod.text.trim());
  }
  if (!isGem && !isCurrency && explicit.length) {
    lines.push('--------', rarity === 'unique' ? '{ Unique Modifier }' : '{ Explicit Modifier }');
    for (const mod of explicit) if (String(mod.text || '').trim()) lines.push(mod.text.trim());
  }
  const corrupted = Boolean(meta.corrupted) || manual.corruptions.length > 0;
  if (corrupted) {
    lines.push('--------', manual.corruptions.length > 1 ? 'Twice Corrupted' : 'Corrupted');
  }
  return lines.join('\n');
}

function isWeaponClass(value) {
  return /dagger|sword|axe|mace|claw|bow|crossbow|staff|quarterstaff|wand|sceptre|spear|flail|talisman|fishing/i.test(
    String(value || '')
  );
}

function isArmourClass(value) {
  return /body armour|helmet|glove|boot|shield|buckler|targe|focus|armour/i.test(
    String(value || '')
  );
}

function propertyFieldsHtml(manual) {
  const props = manual.props || {};
  const cls = (manual.item && manual.item.class) || (manual.unique && manual.unique.class) || '';
  const weapon = isWeaponClass(cls);
  const armour = isArmourClass(cls);
  const shield = /shield|buckler|targe/i.test(cls);
  const field = (key, label, step = '1') => `<label class="manual-field manual-prop-field">${label}
      <input class="input manual-number" type="number" step="${step}" min="0" data-manual-prop="${key}" value="${esc(
        props[key] ?? ''
      )}" />
    </label>`;
  const fields = [];
  if (weapon) {
    fields.push(
      field('damageMin', 'Physical min'),
      field('damageMax', 'Physical max'),
      field('aps', 'Atk. speed', '0.01'),
      field('crit', 'Crit. chance %', '0.01')
    );
  }
  if (armour) {
    fields.push(
      field('armour', 'Armour'),
      field('evasion', 'Evasion'),
      field('energyShield', 'Energy Shield'),
      field('ward', 'Ward')
    );
    if (shield) fields.push(field('block', 'Block %', '0.1'));
  }
  if (!fields.length) return '';
  return `<p class="manual-section-title">Base stats</p>
    <div class="manual-props-grid">
      ${fields.join('')}
    </div>`;
}

function manualKind(item) {
  if (item.kind === 'unique') return 'unique';
  const cls = String(item.class || '');
  if (/gem/i.test(cls)) return 'gem';
  if (/currency|divination|fragment|card|oil|essence|fossil|resonator|delirium|omen|rune|soulcore|idol|augment|artifact|incubator|heist|map/i.test(cls)) {
    return /map/i.test(cls) ? 'map' : 'currency';
  }
  return 'base';
}

export function manualResultsHtml(manual) {  const query = String(manual.query || '').trim();
  const results = (manual.results || [])
    .slice(0, 20)
    .map((item) => {
      const kind = manualKind(item);
      const button =
        kind === 'unique'
          ? `data-manual-pick="${item.id}"`
          : kind === 'gem'
            ? `data-manual-gem="${esc(item.name)}" data-manual-gem-class="${esc(item.class || 'Skill Gems')}" data-manual-gem-max="${esc(item.maxLevel || 20)}"`
            : kind === 'currency' || kind === 'map'
              ? `data-manual-currency="${esc(item.name)}" data-manual-currency-class="${esc(item.class || '')}"`
              : `data-manual-base="${item.id}"`;
      const cls =
        kind === 'unique'
          ? 'manual-result-unique'
          : kind === 'gem'
            ? 'manual-result-gem'
            : kind === 'currency'
              ? 'manual-result-currency'
              : '';
      return `<button class="manual-result ${cls}" ${button}>
        <strong>${esc(item.name)}</strong>
        <span>${
          kind === 'unique'
            ? `${esc(item.base || '')}${item.class ? ` · ${esc(item.class)}` : ''}`
            : `${esc(item.class || '')}${kind === 'gem' ? ' · gem' : ''}${kind === 'map' ? ' · map' : ''}`
        }</span>
      </button>`;
    })
    .join('');
  return results;
}

function searchHtml(manual) {
  const results = manualResultsHtml(manual);
  return `<div class="manual-search-card">
    <label class="manual-label" for="manual-query">Search any item</label>
    <div class="manual-search-line">
      <input class="input manual-input" id="manual-query" data-manual-query placeholder="Unique, base, gem, currency, transfigured…" value="${esc(manual.query || '')}" autocomplete="off" />
      <button class="btn" data-manual-search>Search</button>
      <span class="manual-spinner" aria-hidden="true"></span>
    </div>
    <p class="muted small manual-search-message" hidden>Searching…</p>
    ${manual.error ? `<p class="manual-error manual-search-error">${esc(manual.error)}</p>` : '<p class="manual-error manual-search-error" hidden></p>'}
    <div class="manual-results" ${results ? '' : 'hidden'}>${results}</div>
  </div>`;
}

function modsHtml(manual) {
  return manual.mods
    .filter((mod) => !(manual.corruptions.length && mod.implicit))
    .map((mod) => {
      const sourceIndex = manual.mods.indexOf(mod);
      const kind = mod.implicit ? 'implicit' : manual.unique ? 'unique' : 'mod';
      const alternatives = Array.isArray(mod.alternatives) ? mod.alternatives : [];
      const optionsButton =
        alternatives.length > 1
          ? `<button class="manual-options" data-manual-options="${sourceIndex}" title="Choose a modifier form">⋯</button>`
          : '<span></span>';
      const options =
        manual.optionsIndex === sourceIndex && alternatives.length > 1
          ? `<div class="manual-alternatives">${alternatives
              .map(
                (alternative, altIndex) =>
                  `<button class="manual-alternative ${alternative.text === mod.original ? 'is-current' : ''}" data-manual-alt="${sourceIndex}:${altIndex}">${esc(
                    alternative.text
                  )}${alternative.condition ? ` — ${esc(alternative.condition)}` : ''}</button>`
              )
              .join('')}</div>`
          : '';
      return `<div class="manual-mod-group">
        <div class="manual-mod">
          <span class="manual-mod-kind">${kind}</span>
          <input class="input manual-mod-input" data-manual-mod="${sourceIndex}" value="${esc(mod.text)}" title="${esc(
            mod.original || mod.text
          )}" spellcheck="false" />
          ${optionsButton}
          <button class="manual-remove" data-manual-mod-remove="${sourceIndex}" title="Remove">×</button>
        </div>
        ${options}
      </div>`;
    })
    .join('');
}

function modPickerHtml(manual) {
  if (!manual.addingMod) return '';
  const results = (manual.modResults || [])
    .map(
      (mod, index) =>
        `<button class="manual-result manual-result-compact" data-manual-mod-pick="${index}">${esc(
          mod.text
        )}</button>`
    )
    .join('');
  return `<div class="manual-corruption-picker">
    <div class="manual-search-line">
      <input class="input manual-input" data-manual-mod-query placeholder="Search a modifier, e.g. increased Life…" value="${esc(
        manual.modQuery || ''
      )}" autocomplete="off" />
      <button class="btn" data-manual-mod-search>Find</button>
    </div>
    ${results ? `<div class="manual-results">${results}</div>` : String(manual.modQuery || '').trim().length >= 2 ? '<p class="muted small">No modifier matches.</p>' : '<p class="muted small">Type a stat, then pick the matching line.</p>'}
    <button class="btn btn-ghost manual-blank-mod" data-manual-blank-mod>+ Blank line instead</button>
  </div>`;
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
  const dataNotice = '';
  const header = ctx.manualFallback
    ? dataNotice
    : `<div class="manual-header">
    <div>
      <p class="eyebrow">Manual item</p>
      <h2>${unique ? 'Item details' : item ? 'Edit item' : 'Build a unique'}</h2>
    </div>
    <button class="btn btn-ghost" data-manual-back>Back to price</button>
  </div>${dataNotice}`;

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
    : `${classLabel(item.class)} · ${item.base}${item.rarity ? ` · ${item.rarity}` : ''}`;
  const itemClass = (unique && unique.class) || (item && item.class) || '';
  const isGem = /gem/i.test(itemClass);
  const isCurrency = /currency|divination|fragment|card|oil|essence|fossil|resonator|delirium|omen|rune|soulcore|idol|augment|artifact|incubator|heist/i.test(
    itemClass
  );

  return `<div class="manual">${header}
    <div class="manual-scroll">
      <div class="manual-item-head">
        <div class="manual-item-name">${esc(title)}</div>
        <div class="manual-item-sub">${esc(subtitle)}</div>
      </div>
      <div class="manual-fields ${unique ? '' : 'is-generic'}">
        ${variantField}
        ${
          isGem
            ? `<label class="manual-field">Gem level (max ${esc(manual.gemMaxLevel || 20)})
                 <input class="input manual-number" type="number" min="1" max="40" data-manual-gem-level value="${esc(manual.gemLevel || 1)}" />
               </label>`
            : `<label class="manual-field">Item level
                 <input class="input manual-number" type="number" min="1" max="100" data-manual-ilvl value="${esc(manual.ilvl)}" />
               </label>`
        }
        <label class="manual-field">Quality
          <input class="input manual-number" type="number" min="0" max="100" data-manual-quality value="${esc(
            manual.quality
          )}" />
        </label>
        ${
          isGem
            ? `<label class="manual-check"><input type="checkbox" data-manual-corrupted ${item.corrupted ? 'checked' : ''} /> Corrupted (level/quality only)</label>`
            : ''
        }
      </div>
      ${isGem || isCurrency ? '' : propertyFieldsHtml(manual)}
      ${
        isGem || isCurrency
          ? ''
          : `<p class="manual-section-title">Modifiers</p>
             <div class="manual-mods">${modsHtml(manual)}</div>
             <button class="btn btn-ghost manual-add-mod" data-manual-add-mod>${
               manual.addingMod ? 'Cancel modifier picker' : '+ Add modifier'
             }</button>
             ${modPickerHtml(manual)}`
      }
      ${
        isGem || isCurrency
          ? ''
          : `<p class="manual-section-title">Corruption</p>
             <div class="manual-mods">${corruptionHtml(manual)}</div>`
      }
      ${
        isGem || isCurrency
          ? ''
          : '<p class="manual-hint">Values start at the middle of each roll range. Edit a line directly, or add the missing line from the item card.</p>'
      }
      ${manual.error ? `<p class="manual-error">${esc(manual.error)}</p>` : ''}
      <div class="manual-actions">
        <button class="btn" data-manual-use>Add item</button>
        <button class="btn btn-primary" data-manual-price>Price check</button>
      </div>
    </div>
  </div>`;
}

export function bindManualResults(root, ctx) {
  root.querySelectorAll('[data-manual-pick]').forEach((button) => {
    button.addEventListener('click', () => ctx.manualPick(Number(button.dataset.manualPick)));
  });
  root.querySelectorAll('[data-manual-base]').forEach((button) => {
    button.addEventListener('click', () => ctx.manualPickBase(Number(button.dataset.manualBase)));
  });
  root.querySelectorAll('[data-manual-gem]').forEach((button) => {
    button.addEventListener('click', () =>
      ctx.manualPickGem(
        button.dataset.manualGem,
        button.dataset.manualGemClass,
        Number(button.dataset.manualGemMax) || 20
      )
    );
  });
  root.querySelectorAll('[data-manual-currency]').forEach((button) => {
    button.addEventListener('click', () =>
      ctx.manualPickCurrency(button.dataset.manualCurrency, button.dataset.manualCurrencyClass)
    );
  });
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
    manual.searchSeq += 1;
    manual.searching = false;
    if (manual.searchTimer) clearTimeout(manual.searchTimer);
    const card = root.querySelector('.manual-search-card');
    if (card) {
      const busy = manual.query.trim().length >= 2;
      card.classList.toggle('is-searching', busy);
      const message = card.querySelector('.manual-search-message');
      if (message) message.hidden = !busy;
      const button = card.querySelector('[data-manual-search]');
      if (button) button.disabled = busy;
    }
    if (manual.query.trim().length < 2) {
      manual.results = [];
      const resultsNode = root.querySelector('.manual-results');
      if (resultsNode) {
        resultsNode.innerHTML = '';
        resultsNode.hidden = true;
      }
      return;
    }
    manual.searchTimer = setTimeout(() => {
      manual.searchTimer = null;
      ctx.manualSearch();
    }, 240);
  });
  on('[data-manual-query]', 'keydown', (event) => {
    if (event.key === 'Enter') {
      if (manual.searchTimer) clearTimeout(manual.searchTimer);
      ctx.manualSearch();
    }
  });
  root.querySelectorAll('[data-manual-mode]').forEach((button) => {
    button.addEventListener('click', () => ctx.manualSetMode(button.dataset.manualMode));
  });

  // Results are repainted asynchronously. Delegate their clicks from the panel
  // so a fresh result never needs a second binding pass.
  root.addEventListener('click', (event) => {
    const button = event.target.closest && event.target.closest('[data-manual-pick],[data-manual-base],[data-manual-gem],[data-manual-currency]');
    if (!button) return;
    event.preventDefault();
    if (button.dataset.manualPick) {
      ctx.manualPick(Number(button.dataset.manualPick));
    } else if (button.dataset.manualBase) {
      ctx.manualPickBase(Number(button.dataset.manualBase));
    } else if (button.dataset.manualGem) {
      ctx.manualPickGem(
        button.dataset.manualGem,
        button.dataset.manualGemClass,
        Number(button.dataset.manualGemMax) || 20
      );
    } else if (button.dataset.manualCurrency) {
      ctx.manualPickCurrency(button.dataset.manualCurrency, button.dataset.manualCurrencyClass);
    }
  });
  on('[data-manual-add-mod]', 'click', () => {
    manual.addingMod = !manual.addingMod;
    manual.modQuery = '';
    manual.modResults = [];
    ctx.redrawManual();
    if (manual.addingMod) {
      setTimeout(() => {
        const input = root.querySelector('[data-manual-mod-query]');
        if (input) input.focus();
      }, 0);
    }
  });
  on('[data-manual-mod-search]', 'click', () => {
    if (manual.modTimer) clearTimeout(manual.modTimer);
    manual.modTimer = null;
    ctx.manualModSearch();
  });
  on('[data-manual-mod-query]', 'input', (event) => {
    manual.modQuery = event.target.value;
    if (manual.modTimer) clearTimeout(manual.modTimer);
    if (manual.modQuery.trim().length < 2) {
      manual.modResults = [];
      return;
    }
    manual.modTimer = setTimeout(() => {
      manual.modTimer = null;
      ctx.manualModSearch();
    }, 180);
  });
  on('[data-manual-mod-query]', 'keydown', (event) => {
    if (event.key === 'Enter') {
      if (manual.modTimer) clearTimeout(manual.modTimer);
      ctx.manualModSearch();
    }
  });
  on('[data-manual-blank-mod]', 'click', () => ctx.manualBlankMod());
  root.querySelectorAll('[data-manual-mod-pick]').forEach((button) => {
    button.addEventListener('click', () => {
      const mod = (manual.modResults || [])[Number(button.dataset.manualModPick)];
      if (mod) ctx.manualAddMod(mod);
    });
  });
  root.querySelectorAll('[data-manual-options]').forEach((button) => {
    button.addEventListener('click', () => {
      const index = Number(button.dataset.manualOptions);
      manual.optionsIndex = manual.optionsIndex === index ? null : index;
      ctx.redrawManual();
    });
  });
  root.querySelectorAll('[data-manual-alt]').forEach((button) => {
    button.addEventListener('click', () => {
      const [index, altIndex] = String(button.dataset.manualAlt).split(':').map(Number);
      ctx.manualOptionSelect(index, altIndex);
    });
  });
  on('[data-manual-variant]', 'change', (event) => ctx.manualSetVariant(Number(event.target.value)));
  on('[data-manual-ilvl]', 'input', (event) => {
    manual.ilvl = event.target.value;
  });
  on('[data-manual-gem-level]', 'input', (event) => {
    manual.gemLevel = event.target.value;
    const max = Number(manual.gemMaxLevel) || 20;
    if (Number(manual.gemLevel) > max && manual.item) {
      manual.item.corrupted = true;
      const box = root.querySelector('[data-manual-corrupted]');
      if (box) box.checked = true;
    }
  });
  on('[data-manual-quality]', 'input', (event) => {
    manual.quality = event.target.value;
    if (Number(manual.quality) > 20 && manual.item && /gem/i.test(manual.item.class || '')) {
      manual.item.corrupted = true;
      const box = root.querySelector('[data-manual-corrupted]');
      if (box) box.checked = true;
    }
  });
  on('[data-manual-corrupted]', 'change', (event) => {
    if (manual.item) manual.item.corrupted = Boolean(event.target.checked);
  });
  root.querySelectorAll('[data-manual-prop]').forEach((input) => {
    input.addEventListener('input', () => {
      if (!manual.props) manual.props = {};
      manual.props[input.dataset.manualProp] = input.value;
    });
  });
  on('[data-manual-price]', 'click', () => ctx.manualPrice());
  on('[data-manual-use]', 'click', () => ctx.manualUse());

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
  on('[data-manual-corrupt-search]', 'click', () => {
    if (manual.corruptionTimer) clearTimeout(manual.corruptionTimer);
    manual.corruptionTimer = null;
    ctx.manualCorruptionSearch();
  });
  on('[data-manual-corrupt-query]', 'input', (event) => {
    manual.corruptionQuery = event.target.value;
    if (manual.corruptionTimer) clearTimeout(manual.corruptionTimer);
    if (manual.corruptionQuery.trim().length < 2) {
      manual.corruptionResults = [];
      return;
    }
    manual.corruptionTimer = setTimeout(() => {
      manual.corruptionTimer = null;
      ctx.manualCorruptionSearch();
    }, 180);
  });
  on('[data-manual-corrupt-query]', 'keydown', (event) => {
    if (event.key === 'Enter') {
      if (manual.corruptionTimer) clearTimeout(manual.corruptionTimer);
      ctx.manualCorruptionSearch();
    }
  });
  root.querySelectorAll('[data-manual-corrupt-pick]').forEach((button) => {
    button.addEventListener('click', () => ctx.manualAddCorruption(Number(button.dataset.manualCorruptPick)));
  });
}
