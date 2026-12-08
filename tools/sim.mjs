// Headless CPU-vs-CPU soak test: node tools/sim.mjs [minutes]
import { Game, DT } from '../js/game.js';
const mins = Number(process.argv[2] || 10);
const reasons = {}; let points = 0, shots = 0, maxRally = 0, faults = 0;
const g = new Game({ sound: (t) => {} });
const orig = g.pointOver.bind(g);
g.pointOver = (w, r) => { points++; const k = r.replace(/\(.*\)/, '').trim(); reasons[k] = (reasons[k] || 0) + 1; maxRally = Math.max(maxRally, g.shots); shots += g.shots; return orig(w, r); };
const oo = g.outcome.bind(g); g.outcome = (o) => { if (o.type !== 'point') faults++; return oo(o); };
g.start('attract');
const steps = mins * 60 / DT;
for (let i = 0; i < steps; i++) g.step(DT);
console.log({ points, avgShots: (shots / points).toFixed(2), maxRally, faults, reasons });
