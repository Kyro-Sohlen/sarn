import { esc, kbdHtml } from '../lib.js';

function looksLikeItem(text) {
  return /^Item Class:/m.test(text) || /^Rarity:/m.test(text);
}

export function render(ctx) {
  const hotkey = ctx.state.settings.hotkeys.priceCheck;
  const clip = ctx.clipboard;
  const text = clip && clip.ok ? clip.text : '';
  const empty = !text.trim();

  const preview = empty
    ? `<pre class="clip is-empty">Nothing read yet. Copy an item in game, then press the hotkey or use the button above.</pre>`
    : `<pre class="clip">${esc(text.slice(0, 4000))}${text.length > 4000 ? '\n…' : ''}</pre>`;

  const clipChip = empty
    ? `<span class="chip">empty</span>`
    : looksLikeItem(text)
      ? `<span class="chip chip-good">looks like an item</span>`
      : `<span class="chip chip-warn">not an item</span>`;

  return `
    <div class="stack">
      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Price check</span>
          <span class="chip">M3</span>
        </div>
        <div class="hotkey-display">${kbdHtml(hotkey).replace(/<kbd>/g, '<kbd>')}</div>
        <p class="muted small" style="text-align:center">
          Hover an item in game and press the hotkey.<br />
          One clipboard read per press — nothing polls, nothing auto-copies.
        </p>
        <div class="hero-actions" style="justify-content:center">
          <button class="btn btn-primary" data-action="clipboard">Read clipboard now</button>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Clipboard</span>
          ${clipChip}
        </div>
        ${preview}
        ${!empty && looksLikeItem(text) ? `<p class="muted small" style="margin:8px 0 0">Parser lands in M1, trade search in M3. For now this proves the clipboard path works end to end.</p>` : ''}
      </section>
    </div>`;
}

export function bind(panel, ctx) {
  panel.querySelectorAll('[data-action="clipboard"]').forEach((button) => {
    button.addEventListener('click', () => ctx.readClipboard());
  });
}
