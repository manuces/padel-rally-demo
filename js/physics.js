// Ball physics: gravity, air drag, floor, glass, wire mesh and net.
// stepBall emits events ('floor', 'wall', 'net', 'cross', 'out') that the referee consumes.
import { W, L, NET_Y, BALL_R, netHeight, backWallMat, sideWallMat, sideOf } from './court.js';

export const G = 9.81;
export const DRAG = 0.018;        // quadratic drag coefficient for a padel ball (1/m)
const FLOOR_E = 0.72;             // vertical restitution on artificial turf
const FLOOR_F = 0.86;             // horizontal speed kept after a floor bounce
const GLASS_E = 0.68;             // glass is lively
const GLASS_T = 0.9;
const MESH_E = 0.3;               // mesh deadens the ball...
const MESH_T = 0.55;
const MESH_JITTER = 1.0;          // ...and deflects it unpredictably

export function makeBall() {
  return { x: 5, y: 2, z: 1, vx: 0, vy: 0, vz: 0, active: false, rolling: false, visible: false };
}

export const cloneBall = (b) => ({ ...b });

function bounceWall(b, axis, mat, rng) {
  const n = axis === 'y' ? 'vy' : 'vx';
  const t = axis === 'y' ? 'vx' : 'vy';
  if (mat === 'glass') {
    b[n] = -b[n] * GLASS_E;
    b[t] *= GLASS_T;
    b.vz *= GLASS_T;
    return;
  }
  b[n] = -b[n] * MESH_E;
  b[t] *= MESH_T;
  b.vz *= MESH_T;
  if (rng) {
    const j = MESH_JITTER + Math.abs(b[n]);
    b[t] += (rng() - 0.5) * 2 * j;
    b.vz += (rng() - 0.5) * 1.6 * j;
    b[n] *= 0.6 + rng() * 0.8;
  }
}

// Advance the ball by dt. rng = null gives a deterministic step (used for prediction).
export function stepBall(b, dt, rng, emit) {
  if (!b.active) return;
  const k = DRAG * Math.hypot(b.vx, b.vy, b.vz);
  b.vx -= k * b.vx * dt;
  b.vy -= k * b.vy * dt;
  if (b.rolling) {
    const f = Math.max(0, 1 - 1.2 * dt);
    b.vx *= f;
    b.vy *= f;
    b.vz = 0;
  } else {
    b.vz -= (G + k * b.vz) * dt;
  }
  const px = b.x, py = b.y, pz = b.z;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;

  // Net plane
  if ((py - NET_Y) * (b.y - NET_Y) < 0) {
    const t = (NET_Y - py) / (b.y - py);
    const xc = px + (b.x - px) * t;
    const zc = pz + (b.z - pz) * t;
    if (xc >= 0 && xc <= W) {
      const h = netHeight(xc);
      if (zc < h - 0.035) {
        // Into the net: the ball drops back on the hitter's side.
        b.y = py;
        b.vy = -b.vy * 0.12;
        b.vx *= 0.4;
        b.vz *= 0.3;
        emit('net', { cord: false });
      } else {
        if (zc < h + BALL_R) {
          // Net cord: clips the tape and trickles over.
          b.vy *= 0.5;
          b.vz = Math.abs(b.vz) * 0.4 + 1.2;
          emit('net', { cord: true });
        }
        emit('cross', { to: sideOf(b.y) });
      }
    }
  }

  // Back walls
  if (b.y < BALL_R || b.y > L - BALL_R) {
    const far = b.y > NET_Y;
    const mat = backWallMat(b.z);
    if (!mat) {
      b.active = false;
      emit('out', { side: far ? 1 : 0 });
      return;
    }
    const wy = far ? L - BALL_R : BALL_R;
    b.y = 2 * wy - b.y;
    bounceWall(b, 'y', mat, rng);
    emit('wall', { side: far ? 1 : 0, mat, x: b.x, y: b.y, z: b.z });
  }

  // Side walls
  if (b.x < BALL_R || b.x > W - BALL_R) {
    const right = b.x > W / 2;
    const mat = sideWallMat(b.y, b.z);
    if (!mat) {
      b.active = false;
      emit('out', { side: sideOf(b.y) });
      return;
    }
    const wx = right ? W - BALL_R : BALL_R;
    b.x = 2 * wx - b.x;
    bounceWall(b, 'x', mat, rng);
    emit('wall', { side: sideOf(b.y), mat, x: b.x, y: b.y, z: b.z });
  }

  // Floor
  if (b.z < BALL_R) {
    b.z = BALL_R;
    if (!b.rolling) {
      const impact = -b.vz;
      if (impact > 0.7) {
        b.vz = impact * FLOOR_E;
        b.vx *= FLOOR_F;
        b.vy *= FLOOR_F;
      } else {
        b.vz = 0;
        b.rolling = true;
      }
      emit('floor', { side: sideOf(b.y), x: b.x, y: b.y, impact });
    }
  }
}

// Run a copy of the ball forward. onSample(ball, t) may return false to stop early.
export function simulate(ball, seconds, dt, onSample, onEvent) {
  const b = cloneBall(ball);
  const emit = onEvent ? (type, d) => onEvent(type, d, b) : () => {};
  for (let t = dt; t <= seconds && b.active; t += dt) {
    stepBall(b, dt, null, emit);
    if (onSample(b, t) === false) break;
  }
}
