// Game orchestration: serve flow, rally loop, player auto-movement, swings, hints and scoring.
// No DOM access here: the outside world is reached through `hooks`.
import { makeBall, stepBall, simulate, G } from './physics.js';
import { Referee } from './rules.js';
import { Score } from './scoring.js';
import { planShot } from './shots.js';
import { AIController, DIFFICULTY, findIntercept, bodyBounds, HAND_OFFSET } from './ai.js';
import { sideOf, serviceBox, serverHalfHigh } from './court.js';

export const DT = 1 / 240;
const ZONE = 0.95;          // racket reach (horizontal, m)
const SWING_WINDOW = 0.13;  // a swing meets the ball if it enters reach this soon after the press
const SWING_COOLDOWN = 0.3;
const LOB_HOLD = 0.25;      // hold the hit input this long, then release, to lob
const PLAYER_SPEED = 6.2;

function makePlayer(side) {
  const y = side ? 17.4 : 2.6;
  return { side, x: 5, y, tx: 5, ty: y, speed: PLAYER_SPEED, hand: side ? -1 : 1,
    swingT: 9, swingKind: 'drive', press: null, tc: null, plan: null, nextCalc: 0, run: 0, moving: false, charging: null };
}

export const racketPoint = (p) => ({ x: p.x + p.hand * HAND_OFFSET, y: p.y });

export class Game {
  constructor(hooks = {}) {
    this.hooks = hooks;
    this.rng = hooks.rng || Math.random;
    this.ball = makeBall();
    this.ref = new Referee();
    this.players = [makePlayer(0), makePlayer(1)];
    this.state = 'idle';
    this.t = 0;
    this.popups = [];
    this.caption = null;     // { tag, text, good } lower-third after a ruling
    this.message = '';
    this.landing = null;     // predicted bounce of the opponent's shot on your side
    this.hintKey = null;     // contextual tutorial hint to show next to the player
    this.seen = (hooks.loadHints && hooks.loadHints()) || {};
    this.hintShows = {};
    this.holding = false;
    this.lobCharge = false;
    this.best = hooks.loadBest ? hooks.loadBest() : 0;
  }

  // mode: 'game' | 'tiebreak' | 'endless' | 'attract' (CPU vs CPU)
  start(mode, difficulty = 'normal') {
    this.mode = mode;
    this.difficulty = difficulty;
    const cfg = DIFFICULTY[mode === 'endless' ? 'rally' : difficulty];
    this.ai = [
      mode === 'attract' ? new AIController(0, DIFFICULTY.hard, this.rng) : null,
      new AIController(1, cfg, this.rng),
    ];
    this.players[1].speed = cfg.speed;
    this.players[0].speed = mode === 'attract' ? DIFFICULTY.hard.speed : PLAYER_SPEED;
    this.score = new Score(mode === 'tiebreak' ? 'tiebreak' : 'game', 0);
    this.rally = 0;
    this.shots = 0;
    this.shotCount = 0;
    this.incoming = 0;
    this.lastGrade = '';
    this.caption = null;
    this.message = '';
    this.holding = false;
    this.lobCharge = false;
    this.setupPoint();
  }

  isAI(side) {
    return !!(this.ai && this.ai[side]);
  }

  get human() {
    return this.mode && this.mode !== 'attract';
  }

  // ---------- point / serve setup ----------
  setupPoint() {
    const server = this.mode === 'endless' ? 0 : this.score.server();
    this.ref.newPoint(server, this.mode === 'endless' ? this.rng() < 0.5 : this.score.fromRight());
    this.setupServe();
  }

  setupServe() {
    const { server, fromRight } = this.ref;
    const sp = this.players[server];
    const rp = this.players[1 - server];
    sp.x = serverHalfHigh(server, fromRight) ? 6.6 : 3.4;
    sp.y = server === 0 ? 0.9 : 19.1;
    const box = serviceBox(server, fromRight);
    rp.x = (box.x0 + box.x1) / 2;
    rp.y = server === 0 ? 18.4 : 1.6;
    for (const p of this.players) {
      p.tx = p.x; p.ty = p.y; p.press = null; p.tc = null; p.plan = null; p.swingT = 9; p.moving = false;
    }
    Object.assign(this.ball, { active: false, rolling: false, visible: true, vx: 0, vy: 0, vz: 0 });
    this.holdBall();
    this.state = 'serve';
    this.serveStage = 'hold';
    this.dropBounces = 0;
    this.serveTimer = 0.9;
    this.serveTc = 0;
    this.shots = 0;
    this.landing = null;
    this.lastHitT = this.t;
  }

  holdBall() {
    const sp = this.players[this.ref.server];
    const rp = racketPoint(sp);
    Object.assign(this.ball, { x: rp.x, y: rp.y + (sp.side ? -0.3 : 0.3), z: 1.0 });
  }

  dropBall() {
    this.serveStage = 'dropped';
    this.dropBounces = 0;
    Object.assign(this.ball, { active: true, rolling: false, vx: 0, vy: 0, vz: 0 });
    const ai = this.ai && this.ai[this.ref.server];
    this.aiServeE = ai ? (this.rng() - 0.5) * 2 * ai.cfg.timing : 0;
    if (!ai) this.markSeen('bounce');
  }

  // ---------- input ----------
  // Human hit input: tap = drive (timed at the press, no added latency).
  // Keep holding past the swing window and release after LOB_HOLD = lob (timed at the release).
  hitDown() {
    if (!this.human) return;
    this.holding = true;
    this.holdStart = this.t;
    this.lobCharge = false;
    this.press(0, { lob: false });
  }

  hitUp() {
    if (!this.holding) return;
    this.holding = false;
    if (!this.lobCharge) return;
    this.lobCharge = false;
    const p = this.players[0];
    if (this.t - this.holdStart >= LOB_HOLD) this.press(0, { lob: true, force: true });
    else this.whiff(p, this.holdStart);
  }

  // Direct lob (LOB button, Shift, right-click): timed at the press.
  lob() {
    if (!this.human) return;
    this.press(0, { lob: true });
  }

  press(side, opts = {}) {
    const p = this.players[side];
    if (this.state === 'serve') {
      if (this.ref.server !== side) return;
      if (this.serveStage === 'hold') return this.dropBall();
      if (!this.ref.dropBounced) return;
      p.press = { t: this.t, ...opts, lob: false };
      return this.serveContact(p);
    }
    if (this.state !== 'rally' || (p.swingT < SWING_COOLDOWN && !opts.force)) return;
    p.swingT = 0;
    p.swingKind = this.ball.z > 1.9 && !opts.lob ? 'smash' : opts.lob ? 'lob' : 'drive';
    p.press = { t: this.t, ...opts };
    if (this.canHit(p)) this.contact(p);
  }

  // ---------- simulation ----------
  step(dt = DT) {
    if (this.state === 'idle' || this.state === 'over') return;
    this.t += dt;
    const now = this.t;
    stepBall(this.ball, dt, this.rng, this.onEvent);

    if (this.state === 'serve') this.updateServe(dt);
    else if (this.state === 'rally') {
      for (const p of this.players) {
        if (this.isAI(p.side)) this.ai[p.side].update(this, p, now);
        else this.autoMove(p, now);
        this.move(p, dt);
        if (p.press) {
          if (now - p.press.t > SWING_WINDOW) this.pressExpired(p);
          else if (this.canHit(p)) this.contact(p);
        }
      }
      if (this.state === 'rally' && now - this.lastHitT > 12) this.pointOver(1 - this.ref.lastHitter, 'Dead ball');
    } else if (this.state === 'between') {
      for (const p of this.players) this.move(p, dt);
      this.timer -= dt;
      if (this.timer <= 0) {
        const next = this.after;
        this.after = null;
        next();
      }
    }
    for (const p of this.players) p.swingT += dt;
    const me = this.players[0];
    me.charging = this.lobCharge ? (now - this.holdStart >= LOB_HOLD ? 'ready' : 'charging') : null;
    this.popups = this.popups.filter((q) => now - q.t0 < 1.0);
    this.updateHints();
  }

  pressExpired(p) {
    const press = p.press;
    p.press = null;
    if (this.isAI(p.side)) return;
    // Still holding after a drive swing found nothing: this becomes a lob wind-up.
    if (this.holding && !press.lob && !press.force) {
      this.lobCharge = true;
      return;
    }
    this.whiff(p, press.t);
  }

  whiff(p, pressT) {
    if (p.tc == null || this.state !== 'rally') return;
    this.popup(p, pressT < p.tc ? 'TOO EARLY' : 'TOO LATE', false);
  }

  popup(p, text, good) {
    this.popups.push({ text, x: p.x, y: p.y, side: p.side, t0: this.t, good });
  }

  updateServe(dt) {
    const server = this.ref.server;
    if (this.serveStage === 'hold') {
      this.holdBall();
      if (this.isAI(server)) {
        this.serveTimer -= dt;
        if (this.serveTimer <= 0) this.dropBall();
      }
      return;
    }
    if (this.ball.rolling || this.dropBounces >= 2) {
      this.serveStage = 'hold';
      this.serveTimer = 0.6;
      this.ref.dropBounced = false;
      Object.assign(this.ball, { active: false, rolling: false });
      return;
    }
    if (this.isAI(server) && this.ref.dropBounced && this.t >= this.serveTc + this.aiServeE) {
      const cfg = this.ai[server].cfg;
      this.press(server, { forced: this.rng() < cfg.serveFault });
    }
  }

  onEvent = (type, d) => {
    this.hooks.sound?.(type, d);
    if (type === 'floor') this.landing = null;
    if (this.state === 'serve') {
      if (type === 'floor') {
        this.dropBounces++;
        if (this.dropBounces === 1) {
          this.ref.floor(d.side, d.x, d.y);
          this.serveTc = this.t + this.ball.vz / G + 0.1; // just after the peak of the bounce
        }
      }
      return;
    }
    if (this.state !== 'rally') {
      if (type === 'out') this.ball.visible = false;
      return;
    }
    const ref = this.ref;
    let out = null;
    if (type === 'floor') {
      out = ref.floor(d.side, d.x, d.y);
      if (!out && this.mode === 'endless' && ref.lastHitter === 0 && d.side === 1 && ref.bounces === 1) {
        this.rally++;
        if (this.rally > this.best) {
          this.best = this.rally;
          this.hooks.saveBest?.(this.best);
        }
      }
    } else if (type === 'wall') out = ref.wall(d.side, d.mat);
    else if (type === 'net') ref.net();
    else if (type === 'cross') out = ref.cross(d.to);
    else if (type === 'out') {
      this.ball.visible = false;
      out = ref.out(d.side);
    }
    if (out) this.outcome(out);
  };

  // ---------- movement ----------
  toBase(p) {
    p.tx = 5 + (this.ball.x - 5) * 0.3;
    p.ty = p.side ? 17.4 : 2.6;
  }

  autoMove(p, now) {
    const ref = this.ref;
    const incoming = !ref.done && ref.phase === 'rally' && ref.lastHitter === 1 - p.side;
    if (!incoming) {
      p.tc = null;
      p.plan = null;
      this.toBase(p);
      return;
    }
    const locked = p.tc != null && p.tc - now < 0.15 && p.tc - now > -0.2;
    if (locked || now < p.nextCalc) return;
    p.nextCalc = now + 0.08;
    const c = findIntercept(this.ball, ref, p.side, p, p.speed, p.hand);
    if (c) {
      p.tx = c.x;
      p.ty = c.y;
      p.tc = now + c.t;
      p.plan = c;
    }
  }

  move(p, dt) {
    const b = bodyBounds(p.side);
    p.tx = Math.min(b.x1, Math.max(b.x0, p.tx));
    p.ty = Math.min(b.y1, Math.max(b.y0, p.ty));
    const dx = p.tx - p.x;
    const dy = p.ty - p.y;
    const d = Math.hypot(dx, dy);
    const s = Math.min(d, p.speed * dt);
    p.moving = d > 0.05;
    if (d > 1e-6) {
      p.x += (dx / d) * s;
      p.y += (dy / d) * s;
      p.run += s;
    }
  }

  // ---------- hitting ----------
  canHit(p) {
    const { ref, ball: b } = this;
    if (!b.active || ref.done || ref.phase !== 'rally') return false;
    if (ref.lastHitter === p.side || !ref.crossed || sideOf(b.y) !== p.side) return false;
    if (ref.bounces > 1 || (ref.bounces === 0 && ref.isServe)) return false;
    if (b.z < 0.1 || b.z > 3.0) return false;
    const rp = racketPoint(p);
    return Math.hypot(b.x - rp.x, b.y - rp.y) <= ZONE;
  }

  contact(p) {
    const { ref, ball: b } = this;
    const volley = ref.bounces === 0;
    const out = ref.hit(p.side);
    if (out) return this.outcome(out);
    const e = p.press.t - (p.tc ?? this.t);
    const opp = this.players[1 - p.side];
    const shot = planShot({
      side: p.side, from: { x: b.x, y: b.y, z: b.z }, e, rng: this.rng, volley,
      lob: !!p.press.lob, oppX: opp.x, aimX: p.press.aimX, forcedError: p.press.forced, power: p.press.power,
    });
    if (p.side === 0 && this.human) {
      this.lobCharge = false;
      this.markSeen(shot.kind === 'lob' ? 'lob' : shot.kind === 'smash' ? 'smash' : 'hit');
    }
    this.launch(p, shot);
  }

  serveContact(p) {
    const b = this.ball;
    const out = this.ref.serveHit(b.z);
    if (out) return this.outcome(out);
    const { server, fromRight } = this.ref;
    const shot = planShot({
      side: p.side, from: { x: b.x, y: b.y, z: b.z }, e: p.press.t - this.serveTc, rng: this.rng,
      isServe: true, box: serviceBox(server, fromRight), forcedError: p.press.forced,
    });
    p.swingT = 0;
    p.swingKind = 'serve';
    this.state = 'rally';
    if (!this.isAI(p.side)) this.markSeen('serve');
    this.launch(p, shot);
  }

  launch(p, shot) {
    const b = this.ball;
    b.vx = shot.v.vx;
    b.vy = shot.v.vy;
    b.vz = shot.v.vz;
    b.rolling = false;
    b.active = true;
    p.press = null;
    p.tc = null;
    p.plan = null;
    this.shotCount++;
    this.shots++;
    this.lastHitT = this.t;
    this.lastGrade = shot.grade;
    this.hooks.sound?.('hit', { kind: shot.kind, speed: Math.hypot(shot.v.vx, shot.v.vy, shot.v.vz) });
    this.landing = null;
    if (this.human && p.side === 1) {
      this.incoming++;
      this.landing = this.predictLanding(0);
    }
    if (this.human && p.side === 0) {
      const tag = shot.kind === 'smash' || shot.kind === 'lob' ? ` ${shot.kind.toUpperCase()}` : '';
      this.popup(p, `${shot.grade}${tag}`, shot.grade === 'PERFECT');
    }
  }

  // Where the ball will first touch the floor, if that is on `side`.
  predictLanding(side) {
    let hit = null;
    simulate(this.ball, 4, 1 / 120, () => hit == null, (type, d) => {
      if (type === 'floor' && !hit) hit = d;
      if ((type === 'wall' || type === 'out') && !hit) hit = { side: -1 };
    });
    return hit && hit.side === side ? { x: hit.x, y: hit.y, t0: this.t } : null;
  }

  // ---------- contextual hints (shown once per action, ever) ----------
  updateHints() {
    let key = null;
    if (this.human) {
      if (this.state === 'serve' && this.ref.server === 0) {
        key = this.serveStage === 'hold' ? 'bounce' : this.ref.dropBounced ? 'serve' : null;
      } else if (this.state === 'rally' && !this.lobCharge) {
        const cue = this.timingCue();
        const p = this.players[0];
        if (cue != null && cue < 0.9 && cue > -0.1) {
          if (p.plan && p.plan.smash && !this.seen.smash) key = 'smash';
          else if (!this.seen.hit) key = 'hit';
          else if (this.incoming >= 3) key = 'lob';
        }
      }
    }
    if (key && this.seen[key]) key = null;
    if (key && (key === 'lob' || key === 'smash')) {
      // a hint that is never acted on retires after a few showings
      const id = `${key}:${this.shotCount}`;
      if (this.lastHintId !== id) {
        this.lastHintId = id;
        this.hintShows[key] = (this.hintShows[key] || 0) + 1;
        if (this.hintShows[key] > 3) this.markSeen(key);
      }
    }
    this.hintKey = key && !this.seen[key] ? key : null;
  }

  markSeen(k) {
    if (this.seen[k]) return;
    this.seen[k] = 1;
    this.hooks.saveHints?.(this.seen);
  }

  // ---------- rulings ----------
  setCaption(tag, text, good) {
    this.caption = { tag, text, good };
    this.message = `${tag}: ${text}`;
  }

  outcome(o) {
    if (o.type === 'point') return this.pointOver(o.winner, o.reason);
    if (o.type === 'fault') this.setCaption('FAULT', `${o.reason}. Second serve`, false);
    else this.setCaption('LET', 'Net cord. Replay the serve', true);
    this.hooks.sound?.('fault', {});
    this.state = 'between';
    this.landing = null;
    this.timer = 1.4;
    this.after = () => {
      this.caption = null;
      this.message = '';
      this.setupServe();
    };
  }

  pointOver(winner, reason) {
    this.ref.done = true;
    this.state = 'between';
    this.timer = 2.0;
    this.landing = null;
    this.lobCharge = false;
    for (const p of this.players) { p.tx = p.x; p.ty = p.y; p.press = null; }
    this.hooks.sound?.('point', { win: winner === 0 });
    if (this.mode === 'endless') {
      const best = this.rally >= this.best && this.rally > 0 ? ' . New best' : '';
      this.setCaption(`RALLY ${this.rally}`, `${reason}${best}`, false);
      this.rally = 0;
      this.after = () => { this.caption = null; this.message = ''; this.setupPoint(); };
      return;
    }
    const r = this.score.point(winner);
    const tag = this.mode === 'attract' ? 'POINT' : winner === 0 ? 'YOUR POINT' : 'CPU POINT';
    this.setCaption(tag, reason, winner === 0);
    this.after = () => {
      this.caption = null;
      this.message = '';
      if (!r.over) return this.setupPoint();
      if (this.mode === 'attract') {
        this.score = new Score('game', this.rng() < 0.5 ? 0 : 1);
        return this.setupPoint();
      }
      this.state = 'over';
      this.hooks.onMatchEnd?.(r.winner, this.score);
    };
  }

  // Seconds until the human's ideal contact (null if no ball is coming).
  timingCue() {
    const p = this.players[0];
    if (this.state !== 'rally' || !this.human || p.tc == null) return null;
    return p.tc - this.t;
  }
}
