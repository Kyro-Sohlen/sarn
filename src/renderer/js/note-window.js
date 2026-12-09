let note = { id: null, name: '', body: '' };
let dirty = false;

const title = document.getElementById('note-title');
const nameInput = document.getElementById('note-name');
const text = document.getElementById('note-text');
const status = document.getElementById('note-status');

function paint() {
  nameInput.value = note.name;
  text.value = note.body;
  title.textContent = note.name || 'Untitled';
  dirty = false;
  status.textContent = note.id ? 'saved' : 'new note';
}

function markDirty() {
  dirty = true;
  title.textContent = nameInput.value || 'Untitled';
  status.textContent = 'unsaved';
}

function setNote(next) {
  note = {
    id: next && typeof next.id === 'string' ? next.id : null,
    name: next && typeof next.name === 'string' ? next.name : '',
    body: next && typeof next.body === 'string' ? next.body : ''
  };
  paint();
}

async function save() {
  if (!dirty && note.id) {
    status.textContent = 'saved';
    return;
  }
  note.name = nameInput.value;
  note.body = text.value;
  try {
    const saved = await window.sarn.librarySave({
      kind: 'notes',
      id: note.id,
      name: note.name || 'Note',
      body: note.body
    });
    note.id = saved.id;
    note.name = saved.name;
    note.body = saved.body;
    dirty = false;
    title.textContent = note.name;
    status.textContent = 'saved';
  } catch (error) {
    status.textContent = `save failed: ${error.message}`;
  }
}

async function close() {
  window.sarn.closeSelf();
}

nameInput.addEventListener('input', markDirty);
text.addEventListener('input', markDirty);
document.getElementById('btn-save').addEventListener('click', () => void save());
document.getElementById('btn-close').addEventListener('click', () => void close());
document.getElementById('btn-max').addEventListener('click', () => void window.sarn.toggleMaximize());

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    void save();
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    void close();
  }
});

window.sarn.onNoteData((next) => setNote(next));
window.sarn.reportError && window.addEventListener('error', (event) => {
  window.sarn.reportError({ type: 'note-window', message: event.message, stack: event.error && event.error.stack });
});

setNote(null);
