import { esc, toast } from '../lib.js';

function createLibraryView({ kind, title, singular, placeholder, folderLabel, externalEditor = false }) {
  const state = {
    items: null,
    busy: false,
    modalOpen: false,
    editingId: null,
    name: '',
    body: '',
    armDelete: null
  };

  async function reload() {
    state.items = await window.sarn.libraryList(kind);
    if (state.armDelete && !state.items.some((entry) => entry.id === state.armDelete)) {
      state.armDelete = null;
    }
  }

  async function load(ctx) {
    if (state.items !== null || state.busy) return;
    state.busy = true;
    try {
      await reload();
    } catch {
      toast(`Could not read the ${title} folder.`, 'error');
    } finally {
      state.busy = false;
      ctx.render();
    }
  }

  async function refresh(ctx) {
    if (state.items === null || state.busy) return;
    try {
      await reload();
      if (ctx.view === kind) ctx.render();
    } catch {
      /* keep the last good list */
    }
  }

  function markStale() {
    state.items = null;
  }

  function openModal(item = null) {
    if (externalEditor) {
      window.sarn.openNote({
        id: item ? item.id : null,
        name: item ? item.name : '',
        body: item ? item.body : ''
      });
      return;
    }
    state.modalOpen = true;
    state.editingId = item ? item.id : null;
    state.name = item ? item.name : '';
    state.body = item ? item.body : '';
    state.armDelete = null;
  }

  function closeModal() {
    state.modalOpen = false;
    state.editingId = null;
    state.name = '';
    state.body = '';
  }

  async function save(ctx) {
    state.busy = true;
    try {
      await window.sarn.librarySave({
        kind,
        id: state.editingId,
        name: state.name || singular,
        body: state.body
      });
      await reload();
      closeModal();
      toast(`${singular} saved.`, 'good');
    } catch (error) {
      toast(`Could not save: ${error.message}`, 'error');
    } finally {
      state.busy = false;
      ctx.render();
    }
  }

  async function remove(ctx, id) {
    if (state.armDelete !== id) {
      state.armDelete = id;
      ctx.render();
      return;
    }
    state.busy = true;
    try {
      await window.sarn.libraryDelete({ kind, id });
      state.armDelete = null;
      await reload();
      toast(`${singular} deleted.`, 'good');
    } catch (error) {
      toast(`Could not delete: ${error.message}`, 'error');
    } finally {
      state.busy = false;
      ctx.render();
    }
  }

  async function copy(text) {
    await window.sarn.libraryCopy(text);
    toast('Copied to clipboard.', 'good');
  }

  function rowsHtml() {
    if (state.items === null) {
      return '<div class="empty"><span class="small">Loading…</span></div>';
    }
    if (!state.items.length) {
      return `<div class="empty"><span class="small">No ${title.toLowerCase()} yet. Click + to add one.</span></div>`;
    }
    return state.items
      .map(
        (item) => `
        <div class="library-row">
          <button class="library-row-name" data-edit="${esc(item.id)}" title="${esc(item.name)}">${esc(item.name)}</button>
          <div class="library-row-actions">
            <button class="library-action" data-copy="${esc(item.id)}" title="Copy ${kind === 'regex' ? 'regex' : 'note'}" aria-label="Copy">
              <svg class="icon"><use href="#i-copy" /></svg>
            </button>
            <button class="library-action" data-edit="${esc(item.id)}" title="Edit" aria-label="Edit">
              <svg class="icon"><use href="#i-pencil" /></svg>
            </button>
            <button class="library-action ${state.armDelete === item.id ? 'is-danger' : ''}" data-delete="${esc(item.id)}"
              title="${state.armDelete === item.id ? 'Click again to delete' : 'Delete'}" aria-label="Delete">
              <svg class="icon"><use href="#i-trash" /></svg>
            </button>
          </div>
        </div>`
      )
      .join('');
  }

  function modalHtml() {
    if (!state.modalOpen) return '';
    return `
    <div class="library-modal-backdrop" data-modal-close>
      <div class="library-modal" role="dialog" aria-modal="true" aria-label="${state.editingId ? 'Edit' : 'New'} ${esc(singular)}">
        <div class="card-head">
          <span class="eyebrow">${state.editingId ? 'Edit' : 'New'} ${esc(singular)}</span>
          <button class="library-modal-x" data-modal-close title="Close" aria-label="Close">✕</button>
        </div>
        <label class="library-label">
          <span>Name</span>
          <input class="library-name-input" id="library-modal-name" type="text" maxlength="80" value="${esc(state.name)}"
            placeholder="${esc(singular)} name" spellcheck="false" autofocus />
        </label>
        <label class="library-label">
          <span>${kind === 'regex' ? 'Regex' : 'Note'}</span>
          <textarea class="library-body" id="library-modal-body" spellcheck="false" placeholder="${esc(placeholder)}">${esc(state.body)}</textarea>
        </label>
        <div class="library-actions">
          <button class="btn btn-small" data-action="library-save" ${state.busy ? 'disabled' : ''}>Save</button>
          <button class="btn btn-ghost btn-small" data-modal-close>Cancel</button>
        </div>
      </div>
    </div>`;
  }

  function render() {
    if (state.items === null) {
      return `<section class="card"><div class="loading-row"><span class="spinner"></span><span class="muted small">Reading ${title.toLowerCase()}…</span></div></section>`;
    }
    return `
    <section class="card library-card">
      <div class="card-head">
        <span class="eyebrow">${esc(title)}</span>
        <span class="chip">${state.items.length} saved</span>
        <div class="library-head-actions">
          <button class="library-add" data-action="library-new" title="Add ${esc(singular)}" aria-label="Add ${esc(singular)}">+</button>
          <button class="btn btn-ghost btn-small" data-action="library-folder" title="Open ${esc(folderLabel)}">Folder</button>
        </div>
      </div>
      <div class="library-list">${rowsHtml()}</div>
    </section>
    ${modalHtml()}`;
  }

  function bind(panel, ctx) {
    if (state.items === null) {
      void load(ctx);
      return;
    }

    panel.querySelector('[data-action="library-new"]')?.addEventListener('click', () => {
      openModal();
      if (externalEditor) return;
      ctx.render();
      panel.querySelector('#library-modal-name')?.focus();
    });
    panel.querySelector('[data-action="library-folder"]')?.addEventListener('click', async () => {
      const result = await window.sarn.libraryFolder(kind);
      toast(result.ok ? `Opened ${folderLabel}` : result.error || 'Could not open folder.', result.ok ? 'info' : 'error');
    });

    panel.querySelectorAll('[data-edit]').forEach((button) => {
      button.addEventListener('click', () => {
        const item = state.items.find((entry) => entry.id === button.dataset.edit);
        if (!item) return;
        openModal(item);
        if (externalEditor) return;
        ctx.render();
        panel.querySelector('#library-modal-name')?.focus();
      });
    });
    panel.querySelectorAll('[data-copy]').forEach((button) => {
      button.addEventListener('click', () => {
        const item = state.items.find((entry) => entry.id === button.dataset.copy);
        if (item) void copy(item.body);
      });
    });
    panel.querySelectorAll('[data-delete]').forEach((button) => {
      button.addEventListener('click', () => void remove(ctx, button.dataset.delete));
    });

    if (!state.modalOpen) return;

    panel.querySelector('[data-action="library-save"]')?.addEventListener('click', () => void save(ctx));
    panel.querySelectorAll('[data-modal-close]').forEach((element) => {
      element.addEventListener('click', (event) => {
        if (event.target.closest('.library-modal') && !event.target.closest('[data-modal-close]:not(.library-modal-backdrop)')) {
          return;
        }
        closeModal();
        ctx.render();
      });
    });
    panel.querySelector('#library-modal-name')?.addEventListener('input', (event) => {
      state.name = event.target.value;
    });
    panel.querySelector('#library-modal-body')?.addEventListener('input', (event) => {
      state.body = event.target.value;
    });
    panel.querySelector('#library-modal-body')?.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save(ctx);
      }
    });
    panel.querySelector('.library-modal-backdrop')?.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeModal();
        ctx.render();
      }
    });
  }

  return { render, bind, refresh, markStale };
}

export const regexView = createLibraryView({
  kind: 'regex',
  title: 'Regex',
  singular: 'Regex',
  placeholder: 'Type an in-game search regex…',
  folderLabel: 'the Regex folder'
});

export const notesView = createLibraryView({
  kind: 'notes',
  title: 'Notes',
  singular: 'Note',
  placeholder: 'Write anything — builds, shopping lists, reminders…',
  folderLabel: 'the Notes folder',
  externalEditor: true
});
