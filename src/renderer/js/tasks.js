'use strict';

/* Pinned mini task panel. Reads the same campaign state the Companion gets. */

const listEl = document.getElementById('tasks-list');

let state = null;

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[character];
  });
}

function fit() {
  requestAnimationFrame(() => {
    const shell = document.getElementById('tasks-shell');
    if (!shell) return;
    window.sarn.fitTasks(Math.ceil(shell.scrollHeight) + 2);
  });
}

function render() {
  if (!state || state.ok === false) {
    listEl.innerHTML = '<li class="tasks-empty">Campaign unavailable.</li>';
    fit();
    return;
  }

  const here = (state.here || []).filter((objective) => !objective.done);
  listEl.innerHTML = here.length
    ? here
        .map((objective) => {
          const bits = [objective.type];
          if (objective.lab) bits.push(`${objective.lab} lab`);
          if (objective.optional) bits.push('optional');
          return `<li class="tasks-item">
            <span class="bullet"></span>
            <span>${esc(objective.text)}<span class="tasks-meta">${esc(bits.join(' · '))}</span></span>
          </li>`;
        })
        .join('')
    : '<li class="tasks-empty">No tasks here.</li>';

  fit();
}

document.querySelectorAll('[data-action="refresh"]').forEach((button) => {
  button.addEventListener('click', async () => {
    state = (await window.sarn.tasksRefresh()) || state;
    render();
  });
});

document.querySelector('[data-action="expand"]').addEventListener('click', () => {
  window.sarn.tasksExpand();
});

document.querySelector('[data-action="unpin"]').addEventListener('click', () => {
  window.sarn.tasksUnpin();
});

document.getElementById('tasks-shell').addEventListener('dblclick', (event) => {
  if (event.target.closest('button')) return;
  window.sarn.tasksExpand();
});

window.sarn.onCampaign((next) => {
  state = next;
  render();
});

window.sarn
  .campaignState()
  .then((next) => {
    state = next;
    render();
  })
  .catch(() => render());
