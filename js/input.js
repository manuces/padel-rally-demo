// Input: one action to swing, an optional second one to lob. Keyboard, mouse and touch.
export function bindInput({ canvas, swingBtn, lobBtn, onSwing, onLob, onPause, onMute, onGesture }) {
  const gesture = () => onGesture && onGesture();

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.target && e.target.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return;
    gesture();
    switch (e.code) {
      case 'Space': case 'Enter': case 'KeyJ':
        e.preventDefault(); onSwing(); break;
      case 'ShiftLeft': case 'ShiftRight': case 'KeyK': case 'KeyL':
        e.preventDefault(); onLob(); break;
      case 'KeyP': case 'Escape':
        onPause(); break;
      case 'KeyM':
        onMute(); break;
      default:
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    gesture();
    if (e.button === 2) onLob(); else onSwing();
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  for (const [btn, fn] of [[swingBtn, onSwing], [lobBtn, onLob]]) {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      gesture();
      fn();
    });
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
