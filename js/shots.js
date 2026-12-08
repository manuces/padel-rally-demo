// Shot planning: timing error -> quality, direction and a launch velocity that lands on target.
import { G, DRAG } from './physics.js';
import { BALL_R, NET_Y, netHeight } from './court.js';

const SIM_DT = 1 / 240;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Ballistic flight (no walls, no net) until the ball reaches the floor.
function fly(from, v, stopAtNet = false) {
  let { x, y, z } = from;
  let { vx, vy, vz } = v;
  const startSide = y < NET_Y;
  for (let t = 0; t < 6; t += SIM_DT) {
    const k = DRAG * Math.hypot(vx, vy, vz);
    vx -= k * vx * SIM_DT;
    vy -= k * vy * SIM_DT;
    vz -= (G + k * vz) * SIM_DT;
    x += vx * SIM_DT;
    y += vy * SIM_DT;
    z += vz * SIM_DT;
    if (stopAtNet && (y < NET_Y) !== startSide) return { x, y, z, crossed: true };
    if (z <= BALL_R) return { x, y, z, crossed: false };
  }
  return { x, y, z, crossed: false };
}

// Fixed horizontal speed; binary-search the vertical speed so the ball lands on target.
export function solveShot(from, target, vh) {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const range = Math.hypot(dx, dy) || 0.01;
  const ux = dx / range;
  const uy = dy / range;
  let lo = -14;
  let hi = 24;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    const p = fly(from, { vx: ux * vh, vy: uy * vh, vz: mid });
    if (Math.hypot(p.x - from.x, p.y - from.y) < range) lo = mid;
    else hi = mid;
  }
  return { vx: ux * vh, vy: uy * vh, vz: (lo + hi) / 2 };
}

// Height above the net tape when the ball crosses (negative = into the net).
export function netClearance(from, v) {
  const p = fly(from, v, true);
  return p.crossed ? p.z - netHeight(clamp(p.x, 0, 10)) : -1;
}

export function grade(e) {
  const a = Math.abs(e);
  if (a < 0.045) return 'PERFECT';
  if (a < 0.1) return 'GOOD';
  if (a < 0.18) return e < 0 ? 'EARLY' : 'LATE';
  return e < 0 ? 'TOO EARLY' : 'TOO LATE';
}

/*
  o = {
    side, from:{x,y,z}, e (timing error, s; negative = early), rng,
    lob, volley, isServe, box, oppX, aimX (AI override), forcedError, power (0..1 scale)
  }
  Early -> cross-court, late -> down the line, perfect -> away from the opponent.
*/
export function planShot(o) {
  const { side, from, e, rng } = o;
  const dir = side === 0 ? 1 : -1;
  const toY = (depth) => NET_Y + dir * depth; // depth beyond the net
  const a = Math.abs(e);
  const q = Math.max(0, 1 - a / 0.22);
  const noise = (s) => (rng() + rng() + rng() - 1.5) * s * 1.15;
  const power = o.power ?? 1;
  const mishit = !!o.forcedError || a > 0.2 || (q < 0.45 && rng() < 0.45 - q);

  let kind, depth, x, vh;
  if (o.isServe) {
    kind = 'serve';
    const b = o.box;
    const mid = (b.x0 + b.x1) / 2;
    depth = 4.7 + 1.4 * q + noise(1.3 * (1 - q));
    x = clamp(mid + clamp(-e / 0.15, -1, 1) * 1.5 + noise(1.2 * (1 - q)), b.x0 + 0.3, b.x1 - 0.3);
    vh = 9.5 + 2.5 * q;
  } else {
    if (from.z > 1.9 && !o.lob) {
      kind = 'smash';
      depth = 5 + 2 * q + noise(1.5 * (1 - q));
      vh = 18 + 6 * q;
    } else if (o.lob) {
      kind = 'lob';
      depth = 7.9 + 0.8 * q + noise(2.2 * (1 - q));
      vh = 7 + 1.5 * q;
    } else {
      kind = o.volley ? 'volley' : 'drive';
      depth = (o.volley ? 5.5 : 6.8) + 2.2 * q + noise(2.4 * (1 - q));
      vh = (12.5 + 6 * q) * (from.z < 0.45 ? 0.82 : 1);
    }
    vh *= power;
    const s = from.x >= 5 ? 1 : -1;
    if (o.aimX != null) x = o.aimX + noise(1.6 * (1 - q));
    else if (a < 0.045 && o.oppX != null) x = o.oppX < 5 ? 8.6 : 1.4;
    else x = 5 - s * clamp(-e / 0.13, -1, 1) * 3.6 + noise(1.8 * (1 - q));
  }

  const target = { x: clamp(x, 0.4, 9.6), y: toY(clamp(depth, 0.8, o.isServe ? 6.6 : 9.3)) };
  if (mishit) {
    const limit = o.isServe ? 6.95 : 10;
    if (rng() < 0.5) {
      kind = 'net';
      target.y = toY(2 + rng() * 2);
    } else {
      kind = 'long';
      target.y = toY(limit + 0.4 + rng() * 1.4);
    }
    target.x = clamp(target.x + noise(2), 0.4, 9.6);
  }

  let v = solveShot(from, target, vh);
  if (mishit && kind === 'net') {
    v.vz -= 1.5 + rng() * 1.5;
  } else if (!mishit) {
    for (let i = 0; i < 6 && netClearance(from, v) < 0.12; i++) {
      vh *= 0.86;
      v = solveShot(from, target, vh);
    }
  }
  return { v, kind, q, grade: grade(e), mishit, target };
}
