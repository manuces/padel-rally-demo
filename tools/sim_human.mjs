// Scripted "human" (presses at the cue with jitter) vs CPU: node tools/sim_human.mjs <diff> <jitter_s> [mode]
import { Game, DT } from '../js/game.js';
const [diff = 'normal', jit = '0.03', mode = 'game'] = process.argv.slice(2);
let won = [0, 0], reasons = {}, games = 0, grades = {};
for (let k = 0; k < 40; k++) {
  const g = new Game({ onMatchEnd: (w) => { won[w]++; } });
  const op = g.pointOver.bind(g);
  g.pointOver = (w, r) => { const key = (w === 0 ? 'you+ ' : 'cpu+ ') + r.replace(/\(.*\)/, '').trim(); reasons[key] = (reasons[key] || 0) + 1; return op(w, r); };
  g.start(mode, diff);
  let pressAt = null, lastShot = -1;
  for (let i = 0; i < 20 * 60 / DT && g.state !== 'over'; i++) {
    if (g.state === 'serve' && g.ref.server === 0) {
      if (g.serveStage === 'hold') g.press(0);
      else if (g.ref.dropBounced && g.t >= g.serveTc) g.press(0);
    }
    const cue = g.timingCue();
    if (cue != null && lastShot !== g.shotCount) { pressAt = g.t + cue + (Math.random() - 0.5) * 2 * Number(jit); lastShot = g.shotCount; }
    if (pressAt != null && g.t >= pressAt) { g.press(0, {}); pressAt = null; }
    g.step(DT);
    if (g.popups.length) for (const p of g.popups) if (!p.c) { p.c = 1; grades[p.text] = (grades[p.text] || 0) + 1; }
  }
  games++;
  if (mode === 'endless') break;
}
console.log({ diff, jit, won, reasons, grades });
