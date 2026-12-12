'use strict';

const list = document.getElementById('regex-list');
const close = document.getElementById('regex-close');
let loading = false;

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[character];
  });
}

function render(items) {
  if (!items || !items.length) {
    list.innerHTML = '';
    return;
  }
  list.innerHTML = items
    .map(
      (item) => `<button class="regex" data-regex-id="${esc(item.id)}" title="${esc(item.name)}">
        ${esc(item.name)}
      </button>`
    )
    .join('');
  list.querySelectorAll('[data-regex-id]').forEach((button) => {
    button.addEventListener('click', () => paste(button));
  });
}

async function load() {
  if (loading) return;
  loading = true;
  try {
    render(await window.sarn.regexList());
  } catch {
    render([]);
  } finally {
    loading = false;
  }
}

async function paste(button) {
  const id = button.dataset.regexId;
  if (!id || button.disabled) return;
  const previous = button.textContent.trim();
  button.disabled = true;
  button.textContent = 'Pasting…';
  try {
    await window.sarn.regexPaste(id);
  } finally {
    // The palette stays open so the same regex (and the next one) can be used
    // again. Always restore the label and re-enable the card.
    button.disabled = false;
    button.textContent = previous;
  }
}

close.addEventListener('click', () => window.sarn.regexHide());
window.sarn.onRegexRefresh(load);
load();
