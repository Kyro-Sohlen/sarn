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
    list.innerHTML =
      '<div class="empty"><strong>No saved regex</strong>Add them in Companion → Regex.</div>';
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
  if (!id) return;
  button.disabled = true;
  const previous = button.textContent.trim();
  button.textContent = 'Pasting…';
  try {
    const result = await window.sarn.regexPaste(id);
    if (!result || !result.ok) {
      button.disabled = false;
      button.textContent = previous;
    }
  } catch {
    button.disabled = false;
    button.textContent = previous;
  }
}

close.addEventListener('click', () => window.sarn.regexHide());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    window.sarn.regexHide();
  }
});
window.sarn.onRegexRefresh(load);
load();
