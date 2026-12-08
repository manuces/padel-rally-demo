// Rule and physics assertions. Runs in the browser (tests.html) or in Node:
//   node --experimental-default-type=module tests/tests.js
import { Referee } from '../js/rules.js';
import { Score } from '../js/scoring.js';
import { serviceBox, sideWallMat, backWallMat } from '../js/court.js';
import { makeBall, stepBall, simulate } from '../js/physics.js';
import { solveShot, grade } from '../js/shots.js';
import { Game, DT } from '../js/game.js';

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, err: e.message });
  }
}
function eq(a, b, msg = '') {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}
function ok(v, msg = 'assertion failed') {
  if (!v) throw new Error(msg);
}

// Serve from the near side (0), right-hand (deuce) side, already bounced and struck.
function served(fromRight = true) {
  const r = new Referee();
  r.newPoint(0, fromRight);
  r.floor(0, 6.6, 1.2); // the drop bounce
  eq(r.serveHit(0.6), null, 'legal serve');
  r.cross(1);
  return r;
}
// Rally ball hit by `side`, already over the net.
function rallyBall(side = 0) {
  const r = served();
  r.floor(1, 3, 14);    // serve lands in the box
  r.hit(1);             // receiver returns
  if (side === 0) {
    r.cross(0);
    r.floor(0, 5, 4);
    r.hit(0);
    r.cross(1);
  } else {
    r.cross(0);
  }
  return r;
}

// ---------- scoring ----------
test('Scoring goes 0-15-30-40', () => {
  const s = new Score('game');
  const seen = [s.label(0)];
  for (let i = 0; i < 3; i++) { s.point(0); seen.push(s.label(0)); }
  eq(seen, ['0', '15', '30', '40']);
});

test('Golden point: at 40-40 the next point wins the game', () => {
  const s = new Score('game');
  for (let i = 0; i < 3; i++) { s.point(0); s.point(1); }
  ok(s.isGoldenPoint(), 'should be golden point at 40-40');
  const r = s.point(1);
  eq(r, { over: true, winner: 1 });
  eq(s.label(1), 'GAME');
});

test('Game is not over at 40-30', () => {
  const s = new Score('game');
  for (let i = 0; i < 3; i++) s.point(0);
  for (let i = 0; i < 2; i++) s.point(1);
  eq(s.point(1).over, false);
});

test('Tie-break: first to 7, win by 2', () => {
  const s = new Score('tiebreak');
  for (let i = 0; i < 6; i++) { s.point(0); s.point(1); }
  eq(s.point(0).over, false, '7-6');
  eq(s.point(1).over, false, '7-7');
  s.point(1);
  eq(s.point(1), { over: true, winner: 1 }, '7-9');
});

test('Tie-break serve rotation: A, B, B, A, A', () => {
  const s = new Score('tiebreak', 0);
  const order = [];
  for (let i = 0; i < 5; i++) { order.push(s.server()); s.point(i % 2); }
  eq(order, [0, 1, 1, 0, 0]);
});

test('Serve side alternates: right on even points', () => {
  const s = new Score('game');
  eq(s.fromRight(), true);
  s.point(0);
  eq(s.fromRight(), false);
});

// ---------- serve ----------
test('Serve box is diagonal', () => {
  eq(serviceBox(0, true), { x0: 0, x1: 5, y0: 10, y1: 16.95 });
  eq(serviceBox(0, false), { x0: 5, x1: 10, y0: 10, y1: 16.95 });
  eq(serviceBox(1, true), { x0: 5, x1: 10, y0: 3.05, y1: 10 });
});

test('Serve without bouncing the ball first is a fault', () => {
  const r = new Referee();
  r.newPoint(0, true);
  eq(r.serveHit(0.6).type, 'fault');
  eq(r.serveNo, 2);
});

test('Serve struck above the waist is a fault', () => {
  const r = new Referee();
  r.newPoint(0, true);
  r.floor(0, 6.6, 1);
  const o = r.serveHit(1.3);
  eq(o.type, 'fault');
  ok(/waist/.test(o.reason), o.reason);
});

test('Serve landing in the diagonal box is good', () => {
  const r = served(true);
  eq(r.floor(1, 2.5, 15), null);
});

test('Serve landing in the wrong box is a fault', () => {
  const r = served(true);
  eq(r.floor(1, 7.5, 15).type, 'fault');
});

test('Second fault is a double fault: point to the receiver', () => {
  const r = served(true);
  r.floor(1, 2.5, 18.5);             // long: fault
  r.floor(0, 6.6, 1);
  r.serveHit(0.6);
  r.cross(1);
  const o = r.floor(1, 8, 12);       // wrong box again
  eq(o.type, 'point');
  eq(o.winner, 1);
  ok(/Double fault/.test(o.reason));
});

test('Net cord serve landing in the box is a let', () => {
  const r = served(true);
  r.net();
  eq(r.floor(1, 2.5, 14).type, 'let');
  eq(r.serveNo, 1, 'a let does not burn the first serve');
});

test('Serve that bounces and then hits the mesh is a fault', () => {
  const r = served(true);
  r.floor(1, 0.5, 15);
  eq(r.wall(1, 'mesh').type, 'fault');
});

test('Serve that bounces and then hits the glass stays in play', () => {
  const r = served(true);
  r.floor(1, 2, 16.5);
  eq(r.wall(1, 'glass'), null);
});

test('Receiver may not volley the serve', () => {
  const r = served(true);
  eq(r.hit(1), { type: 'point', winner: 0, reason: 'Volleyed the serve' });
});

// ---------- rally ----------
test('Glass before the bounce: hitter loses the point', () => {
  const r = rallyBall(0);
  const o = r.wall(1, 'glass');
  eq(o.type, 'point');
  eq(o.winner, 1);
});

test('Mesh before the bounce: hitter loses the point', () => {
  const r = rallyBall(0);
  eq(r.wall(1, 'mesh').winner, 1);
});

test('Glass after the bounce keeps the ball in play and can be returned', () => {
  const r = rallyBall(0);
  eq(r.floor(1, 5, 18), null);
  eq(r.wall(1, 'glass'), null);
  eq(r.hit(1), null);
  eq(r.lastHitter, 1);
});

test('Playing the ball off your own glass is legal', () => {
  const r = rallyBall(1);       // ball coming to side 0
  r.floor(0, 5, 2);
  r.hit(0);                    // hits it backwards into its own glass
  eq(r.wall(0, 'glass'), null);
  r.cross(1);
  eq(r.floor(1, 5, 15), null);
});

test('Double bounce: hitter wins', () => {
  const r = rallyBall(0);
  r.floor(1, 5, 15);
  eq(r.floor(1, 5, 17).winner, 0);
});

test('Ball into the net (bounces on own side): hitter loses', () => {
  const r = rallyBall(1);
  r.floor(0, 4, 4);
  r.hit(0);
  const o = r.floor(0, 4, 9);
  eq(o.winner, 1);
});

test('Out after a legal bounce: hitter wins; out before: hitter loses', () => {
  const a = rallyBall(0);
  a.floor(1, 5, 19);
  eq(a.out(1).winner, 0);
  const b = rallyBall(0);
  eq(b.out(1).winner, 1);
});

test('Ball bouncing back over the net after the bounce: hitter wins', () => {
  const r = rallyBall(0);
  r.floor(1, 5, 11);
  eq(r.cross(0).winner, 0);
});

// ---------- physics ----------
test('Wall materials: glass low, mesh above, out over the top', () => {
  eq(backWallMat(1), 'glass');
  eq(backWallMat(3.5), 'mesh');
  eq(backWallMat(4.2), null);
  eq(sideWallMat(10, 1), 'mesh');
  eq(sideWallMat(1, 2.5), 'glass');
  eq(sideWallMat(3, 2.5), 'mesh');
});

test('Dropped serve ball bounces below the waist', () => {
  const b = Object.assign(makeBall(), { z: 1.0, active: true });
  let peak = 0, bounced = false;
  for (let i = 0; i < 240; i++) {
    stepBall(b, 1 / 240, null, (t) => { if (t === 'floor') bounced = true; });
    if (bounced) peak = Math.max(peak, b.z);
  }
  ok(bounced && peak > 0.3 && peak < 1.0, `peak ${peak.toFixed(2)}`);
});

test('Glass rebounds lively, mesh deadens the ball', () => {
  const speedAfter = (z) => {
    const b = Object.assign(makeBall(), { x: 5, y: 19, z, vy: 10, vz: 0, active: true });
    let out = null;
    for (let i = 0; i < 60 && out == null; i++) stepBall(b, 1 / 240, () => 0.5, (t) => { if (t === 'wall') out = -b.vy; });
    return out;
  };
  const glass = speedAfter(1.5);
  const mesh = speedAfter(3.5);
  ok(glass > 5 && mesh < glass * 0.6, `glass ${glass?.toFixed(2)} mesh ${mesh?.toFixed(2)}`);
});

test('Physics + referee: a drive into the far glass without bouncing loses the point', () => {
  const r = rallyBall(1);
  r.floor(0, 5, 4);
  r.hit(0);
  const b = Object.assign(makeBall(), { x: 5, y: 4, z: 1, vy: 26, vz: 2.5, active: true });
  let ruling = null;
  simulate(b, 3, 1 / 240, () => ruling == null, (type, d) => {
    if (ruling) return;
    if (type === 'cross') ruling = r.cross(d.to);
    else if (type === 'wall') ruling = r.wall(d.side, d.mat);
    else if (type === 'floor') ruling = r.floor(d.side, d.x, d.y);
  });
  ok(ruling && ruling.winner === 1 && /before bouncing/.test(ruling.reason), JSON.stringify(ruling));
});

test('Shot solver lands within 15 cm of the target', () => {
  const from = { x: 6, y: 2, z: 1 };
  const target = { x: 2, y: 17 };
  const v = solveShot(from, target, 15);
  const b = Object.assign(makeBall(), from, v, { active: true });
  let land = null;
  simulate(b, 4, 1 / 240, () => land == null, (t, d) => { if (t === 'floor' && !land) land = d; });
  ok(land && Math.hypot(land.x - target.x, land.y - target.y) < 0.15, JSON.stringify(land));
});

// ---------- input scheme and feedback ----------
function rallyGame() {
  const g = new Game({ rng: () => 0.5 });
  g.start('game');
  g.state = 'rally'; // no ball coming: isolates the input state machine
  g.ref.phase = 'rally';
  g.ref.lastHitter = 0;
  return g;
}
const run = (g, sec) => { for (let i = 0; i < Math.round(sec / DT); i++) g.step(DT); };

test('Tap = drive swing, timed at the press', () => {
  const g = rallyGame();
  g.hitDown();
  const p = g.players[0];
  eq(p.swingKind, 'drive');
  ok(Math.abs(p.press.t - g.t) < 1e-9, 'press time recorded immediately');
  run(g, 0.05);
  g.hitUp();
  run(g, 0.3);
  eq(g.lobCharge, false);
  eq(p.swingKind, 'drive');
});

test('Hold past 250 ms and release = lob', () => {
  const g = rallyGame();
  g.hitDown();
  run(g, 0.32);
  eq(g.players[0].charging, 'ready');
  g.hitUp();
  eq(g.players[0].swingKind, 'lob');
  eq(g.lobCharge, false);
});

test('Releasing a short hold does not lob', () => {
  const g = rallyGame();
  g.hitDown();
  run(g, 0.18);
  g.hitUp();
  ok(g.players[0].swingKind !== 'lob', 'should not lob');
});

test('Swing feedback is PERFECT, EARLY or LATE', () => {
  eq([grade(0.01), grade(-0.08), grade(0.08), grade(-0.3)], ['PERFECT', 'EARLY', 'LATE', 'EARLY']);
});

test('Contextual hints show once, then never again', () => {
  let saved = {};
  const g = new Game({ saveHints: (s) => { saved = { ...s }; } });
  g.start('game');
  g.step(DT);
  eq(g.hintKey, 'bounce');
  g.hitDown();
  g.hitUp();
  g.step(DT);
  ok(g.hintKey !== 'bounce', 'bounce hint retired after bouncing');
  ok(saved.bounce === 1, 'persisted');
  const g2 = new Game({ loadHints: () => saved });
  g2.start('game');
  g2.step(DT);
  eq(g2.hintKey, null);
});

// ---------- report ----------
const passed = results.filter((r) => r.ok).length;
const summary = `${passed}/${results.length} passed`;
if (typeof document !== 'undefined') {
  document.getElementById('summary').textContent = summary;
  document.getElementById('out').innerHTML = results
    .map((r) => `<li class="${r.ok ? 'pass' : 'fail'}">${r.name}${r.ok ? '' : ` - ${r.err}`}</li>`).join('');
  document.title = `${passed === results.length ? 'PASS' : 'FAIL'} ${summary}`;
} else {
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : ` - ${r.err}`}`);
  console.log(summary);
  if (passed !== results.length) process.exitCode = 1;
}
