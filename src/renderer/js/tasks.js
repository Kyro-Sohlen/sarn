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

  const zoneName = (state.zone && state.zone.name) || '';
  const zone = state.zone || {};
  const town = Boolean(zone.isTown || (zone.town && zone.name === zone.town));
  if (town) {
    listEl.innerHTML = '<li class="tasks-empty">In town — vendors, stash and waypoint.</li>';
    fit();
    return;
  }
  if (/Hideout$/i.test(zoneName)) {
    listEl.innerHTML = '<li class="tasks-empty">Home sweet home.</li>';
    fit();
    return;
  }
  if (/(?:^|\s)Map$/i.test(zoneName) || /Maven's Invitation/i.test(zoneName)) {
    listEl.innerHTML = '<li class="tasks-empty">You are mapping.</li>';
    fit();
    return;
  }

  const guide = Array.isArray(state.guide) ? state.guide : [];
  const here = Array.isArray(state.here) ? state.here.filter((objective) => !objective.done) : [];
  const steps = guide.length ? guide : here;

  listEl.innerHTML = steps.length
    ? steps
        .map((step) => {
          const meta = [step.direction, step.rewardText].filter(Boolean).join(' · ');
          return `<li class="tasks-item">
            <span class="tasks-dot" aria-hidden="true"></span>
            <span>${esc(step.title || step.text)}
              ${meta ? `<span class="tasks-meta">${esc(meta)}</span>` : ''}
            </span>
          </li>`;
        })
        .join('')
    : `<li class="tasks-empty">${esc(
        state.nextZone
          ? `No known side objective — next: ${state.nextZone.name}`
          : 'No known side objective — follow the exit.'
      )}</li>`;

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
