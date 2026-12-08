// Input. Hit: tap = drive, hold and release = lob. Lob also has its own button / key / right-click.
// Keyboard: Space (or Enter, J) = hit, Shift (or K, L) = lob, P/Esc = pause, M = mute.
export function bindInput({ canvas, hitBtn, lobBtn, onHitDown, onHitUp, onLob, onPause, onMute, onGesture }) {
  const gesture = () => onGesture && onGesture();
  const HIT_KEYS = ['Space', 'Enter', 'KeyJ'];
  const LOB_KEYS = ['ShiftLeft', 'ShiftRight', 'KeyK', 'KeyL'];
  let hitPointer = null;

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.target && e.target.tagName === 'BUTTON') e.target.blur();
    gesture();
    if (HIT_KEYS.includes(e.code)) { e.preventDefault(); onHitDown(); }
    else if (LOB_KEYS.includes(e.code)) { e.preventDefault(); onLob(); }
    else if (e.code === 'KeyP' || e.code === 'Escape') onPause();
    else if (e.code === 'KeyM') onMute();
  });
  window.addEventListener('keyup', (e) => {
    if (HIT_KEYS.includes(e.code)) { e.preventDefault(); onHitUp(); }
  });

  const down = (e, lob) => {
    e.preventDefault();
    e.stopPropagation();
    gesture();
    if (lob) return onLob();
    hitPointer = e.pointerId;
    return onHitDown();
  };
  const up = (e) => {
    if (e.pointerId !== hitPointer) return;
    hitPointer = null;
    onHitUp();
  };

  canvas.addEventListener('pointerdown', (e) => down(e, e.button === 2));
  hitBtn.addEventListener('pointerdown', (e) => down(e, false));
  lobBtn.addEventListener('pointerdown', (e) => down(e, true));
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  for (const el of [canvas, hitBtn, lobBtn]) el.addEventListener('contextmenu', (e) => e.preventDefault());
}
