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
  // No local task means the task is the onward step, not "nothing to do".
  const forward = !here.length ? state.next : null;
  const items = here.length ? here : forward ? [forward] : [];

  listEl.innerHTML = items.length
    ? items
        .map((objective) => {
          const bits = [];
          if (forward) bits.push('next');
          if (!forward && objective.lab) bits.push(`${objective.lab} lab`);
          if (!forward && objective.optional) bits.push('optional');
          if (!forward && objective.auto) bits.push('auto');
          return `<li class="tasks-item">
            <button class="tasks-check" data-task-id="${esc(objective.id)}" title="Mark done" aria-label="Mark done"></button>
            <span>${esc(objective.text)}${bits.length ? `<span class="tasks-meta">${esc(bits.join(' · '))}</span>` : ''}</span>
          </li>`;
        })
        .join('')
    : '<li class="tasks-empty">Campaign complete.</li>';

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

document.getElementById('tasks-list').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-task-id]');
  if (!button) return;
  event.stopPropagation();
  state = (await window.sarn.campaignToggle({ objectiveId: button.dataset.taskId, done: true })) || state;
  render();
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
