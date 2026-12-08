const lens = document.getElementById('lens');

// Press-and-drag moves the lens anywhere; a press without movement opens the
// companion. That makes the whole circle a drag handle, not just the rim.
let drag = null;

lens.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  drag = {
    pointerId: event.pointerId,
    startX: event.screenX,
    startY: event.screenY,
    winX: window.screenX,
    winY: window.screenY,
    moved: false
  };
  try {
    lens.setPointerCapture(event.pointerId);
  } catch {
    /* capture is a nicety */
  }
});

lens.addEventListener('pointermove', (event) => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const dx = event.screenX - drag.startX;
  const dy = event.screenY - drag.startY;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true;
  window.sarn.moveIcon({ x: Math.round(drag.winX + dx), y: Math.round(drag.winY + dy) });
});

lens.addEventListener('pointerup', (event) => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const moved = drag.moved;
  drag = null;
  try {
    lens.releasePointerCapture(event.pointerId);
  } catch {
    /* already released */
  }
  if (!moved) window.sarn.toggleCompanion();
});

lens.addEventListener('pointercancel', () => {
  drag = null;
});

// The lens shows whether the companion is open; main owns that truth.
window.sarn.onState((state) => {
  lens.classList.toggle('is-open', Boolean(state && state.companionOpen));
});

window.addEventListener('error', (event) => {
  window.sarn.reportError({ type: 'icon', message: event.message, stack: event.error && event.error.stack });
});
