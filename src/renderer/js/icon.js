const lens = document.getElementById('lens');

// Lens clicks and dragging are owned by the main process via the global mouse
// hook. PoE's mouse capture means Chromium can see hover but not the click, so a
// renderer pointer handler here would either never fire or toggle twice.
window.sarn.onState((state) => {
  lens.classList.toggle('is-open', Boolean(state && state.companionOpen));
});

window.addEventListener('error', (event) => {
  window.sarn.reportError({ type: 'icon', message: event.message, stack: event.error && event.error.stack });
});
