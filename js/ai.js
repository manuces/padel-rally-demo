// Interception prediction (shared by the auto-moving player and the AI) and the AI opponent.
import { simulate } from './physics.js';
import { sideOf } from './court.js';

const PRED_DT = 1 / 120;

export const DIFFICULTY = {
  easy:   { react: 0.32, speed: 4.6, timing: 0.085, err: 0.12,  posErr: 0.35, aggr: 0.35, lob: 0.45, serveFault: 0.15 },
  normal: { react: 0.2,  speed: 5.4, timing: 0.055, err: 0.06,  posErr: 0.2,  aggr: 0.6,  lob: 0.55, serveFault: 0.08 },
  hard:   { react: 0.12, speed: 6.2, timing: 0.032, err: 0.025, posErr: 0.1,  aggr: 0.8,  lob: 0.65, serveFault: 0.04 },
  // Endless mode: a cooperative partner that feeds the ball back.
  rally:  { react: 0.14, speed: 6.4, timing: 0.03,  err: 0.012, posErr: 0.06, aggr: 0,    lob: 0,    serveFault: 0.02, partner: true },
};

export const HAND_OFFSET = 0.55;
export const bodyBounds = (side) => ({ x0: 0.25, x1: 9.75, y0: side ? 10.6 : 0.35, y1: side ? 19.65 : 9.4 });

/*
  Predict where `side` can legally meet the ball. Tracks the rally state along the predicted path
  (crossing, bounces, walls) so it never plans to hit a dead ball. Prefers a comfortable contact:
  after one bounce between 0.45 and 1.6 m, or a smash (high ball, not from the back of the court).
  Returns { t, x, y, z, smash } in body coordinates, or null.
*/
export function findIntercept(ball, ref, side, pos, speed, hand) {
  if (!ball.active || ref.done || ref.phase !== 'rally' || ref.lastHitter !== 1 - side) return null;
  const st = { crossed: ref.crossed, bounces: ref.bounces, isServe: ref.isServe, dead: false };
  const last = ref.lastHitter;
  const bb = bodyBounds(side);
  let best = null;
  let fallback = null;

  const onEvent = (type, d) => {
    if (type === 'cross') {
      if (d.to !== last) st.crossed = true;
      else if (st.crossed) st.dead = true;
    } else if (type === 'floor') {
      if (!st.crossed || d.side === last) st.dead = true;
      else if (++st.bounces >= 2) st.dead = true;
    } else if (type === 'wall') {
      if (st.crossed && (st.bounces === 0 || (st.isServe && d.mat === 'mesh'))) st.dead = true;
    } else if (type === 'out') {
      st.dead = true;
    }
  };

  simulate(ball, 3, PRED_DT, (b, t) => {
    if (st.dead) return false;
    if (!st.crossed || sideOf(b.y) !== side || b.z < 0.25 || b.z > 2.8) return undefined;
    const volley = st.bounces === 0;
    if (volley && (st.isServe || b.z < 1.0)) return undefined;
    const x = Math.min(bb.x1, Math.max(bb.x0, b.x - hand * HAND_OFFSET));
    const y = Math.min(bb.y1, Math.max(bb.y0, b.y));
    const need = Math.max(0, Math.hypot(x - pos.x, y - pos.y) - 0.3) / speed;
    if (need > t + 0.02) return undefined;
    const deep = side === 0 ? b.y < 3.5 : b.y > 16.5;
    const smash = volley && b.z > 2.1 && b.vz < -4 && !deep;
    const cand = { t, x, y, z: b.z, smash };
    if ((!volley && b.z > 0.45 && b.z < 1.6) || smash) {
      best = cand;
      return false;
    }
    if (!fallback) fallback = cand;
    return undefined;
  }, onEvent);
  return best || fallback;
}

const gauss = (rng) => (rng() + rng() + rng() + rng() - 2) * 1.73;

export class AIController {
  constructor(side, cfg, rng) {
    this.side = side;
    this.cfg = cfg;
    this.rng = rng;
    this.shotId = -1;
  }

  // Runs every physics step during a rally. Moves the body (p.tx/p.ty) and decides when to swing.
  update(game, p, now) {
    const { ref, ball } = game;
    const incoming = ref.phase === 'rally' && !ref.done && ref.lastHitter === 1 - p.side;
    if (!incoming) {
      this.shotId = -1;
      p.tc = null;
      game.toBase(p);
      return;
    }
    const cfg = this.cfg;
    const rng = this.rng;
    if (this.shotId !== game.shotCount) {
      this.shotId = game.shotCount;
      this.reactAt = now + cfg.react * (0.75 + 0.5 * rng());
      this.e = gauss(rng) * cfg.timing;
      this.off = { x: gauss(rng) * cfg.posErr, y: gauss(rng) * cfg.posErr * 0.6 };
      this.pressed = false;
      this.nextCalc = 0;
      p.tc = null;
    }
    if (now < this.reactAt) return; // still reading the shot
    const locked = p.tc != null && p.tc - now < 0.15;
    if (!locked && now >= this.nextCalc) {
      this.nextCalc = now + 0.1;
      const c = findIntercept(ball, ref, p.side, p, p.speed, p.hand);
      if (c) {
        p.tx = c.x + this.off.x;
        p.ty = c.y + this.off.y;
        p.tc = now + c.t;
        this.plan = c;
      }
    }
    if (!this.pressed && p.tc != null && now >= p.tc + this.e) {
      this.pressed = true;
      game.press(p.side, this.chooseShot(game, p));
    }
  }

  chooseShot(game, p) {
    const { cfg, rng } = this;
    const opp = game.players[1 - p.side];
    const ball = game.ball;
    const oppAtNet = p.side === 1 ? opp.y > 6.5 : opp.y < 13.5;
    const deepDefence = p.side === 1 ? p.y > 18.6 : p.y < 1.4;
    const lob = !cfg.partner && ((oppAtNet && rng() < cfg.lob) || (deepDefence && rng() < 0.15));
    const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
    let errP = cfg.err;
    if (speed > 16) errP += 0.05;
    if (this.plan && this.plan.z < 0.45) errP += 0.05;
    if (game.lastGrade === 'PERFECT' && game.ref.lastHitter !== p.side) errP += 0.06;
    let aimX;
    if (cfg.partner) aimX = opp.x + gauss(rng) * 1.0;
    else if (rng() < cfg.aggr) aimX = opp.x < 5 ? 7.6 + rng() * 1.6 : 0.8 + rng() * 1.6;
    else aimX = 2 + rng() * 6;
    return { lob, aimX, forced: rng() < errP, power: cfg.partner ? 0.92 : 1 };
  }
}
