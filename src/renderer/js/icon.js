const lens = document.getElementById('lens');

lens.addEventListener('click', () => {
  window.sarn.toggleCompanion();
});

// The lens shows whether the companion is open; main owns that truth.
window.sarn.onState((state) => {
  lens.classList.toggle('is-open', Boolean(state && state.companionOpen));
});

window.addEventListener('error', (event) => {
  window.sarn.reportError({ type: 'icon', message: event.message, stack: event.error && event.error.stack });
});
