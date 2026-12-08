'use strict';

/* Pinned mini task panel. Reads the same campaign state the Companion gets. */

const zoneEl = document.getElementById('tasks-zone');
const actEl = document.getElementById('tasks-act');
const charEl = document.getElementById('tasks-char');
const listEl = document.getElementById('tasks-list');
const nextEl = document.getElementById('tasks-next');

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
    zoneEl.textContent = 'Campaign unavailable';
    actEl.textContent = '';
    charEl.textContent = '';
    listEl.innerHTML = '<li class="tasks-empty">Check the Companion for details.</li>';
    nextEl.hidden = true;
    fit();
    return;
  }

  zoneEl.textContent = (state.zone && state.zone.name) || state.pendingZone || 'Waiting for area…';
  actEl.textContent = state.zone && state.zone.actName ? state.zone.actName : '';
  const character = state.character;
  charEl.textContent = character
    ? `${character.name}${character.level ? ` · ${character.level}` : ''}`
    : 'No character';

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

  if (state.next) {
    nextEl.hidden = false;
    nextEl.innerHTML = `<span>Next up${state.next.actName ? ` · ${esc(state.next.actName)}` : ''}</span>${esc(
      state.next.text
    )}`;
  } else {
    nextEl.hidden = true;
  }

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
