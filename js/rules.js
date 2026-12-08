// Referee: a pure state machine that turns physics events into rulings.
// Returns null (play on) or { type: 'point' | 'fault' | 'let', winner?, reason }.
import { WAIST, serviceBox, inBox } from './court.js';

export class Referee {
  constructor() {
    this.newPoint(0, true);
  }

  newPoint(server, fromRight) {
    this.server = server;
    this.fromRight = fromRight;
    this.serveNo = 1;
    this.resetServe();
  }

  resetServe() {
    this.phase = 'preServe';   // 'preServe' -> 'rally'
    this.dropBounced = false;  // server must bounce the ball before serving
    this.lastHitter = -1;
    this.isServe = false;      // current shot in flight is the serve
    this.crossed = false;      // current shot has crossed the net
    this.bounces = 0;          // bounces on the receiving side for the current shot
    this.netTouch = false;
    this.done = false;
  }

  get receiver() {
    return 1 - this.server;
  }

  serveHit(z, waist = WAIST) {
    if (this.done || this.phase !== 'preServe') return null;
    if (!this.dropBounced) return this.serveFault('Serve without bouncing the ball');
    if (z > waist) return this.serveFault('Serve above the waist');
    this.phase = 'rally';
    this.lastHitter = this.server;
    this.isServe = true;
    this.crossed = false;
    this.bounces = 0;
    this.netTouch = false;
    return null;
  }

  hit(side) {
    if (this.done || this.phase !== 'rally') return null;
    if (side === this.lastHitter) return this.point(1 - side, 'Double hit');
    if (this.isServe && this.bounces === 0) return this.point(this.server, 'Volleyed the serve');
    this.lastHitter = side;
    this.isServe = false;
    this.crossed = false;
    this.bounces = 0;
    this.netTouch = false;
    return null;
  }

  floor(side, x, y) {
    if (this.done) return null;
    if (this.phase === 'preServe') {
      if (side === this.server) this.dropBounced = true;
      return null;
    }
    const h = this.lastHitter;
    const r = 1 - h;
    if (!this.crossed) {
      return this.isServe ? this.serveFault('Serve into the net') : this.point(r, 'Into the net');
    }
    if (side === r) {
      this.bounces++;
      if (this.isServe && this.bounces === 1) {
        if (!inBox(serviceBox(this.server, this.fromRight), x, y)) return this.serveFault('Serve out of the box');
        if (this.netTouch) return this.let();
      }
      if (this.bounces >= 2) return this.point(h, 'Double bounce');
    }
    return null;
  }

  wall(side, mat) {
    if (this.done || this.phase !== 'rally') return null;
    const h = this.lastHitter;
    const r = 1 - h;
    // Playing the ball off your own walls is legal in a rally (not on the serve).
    if (!this.crossed) return this.isServe ? this.serveFault(`Serve hit the ${mat}`) : null;
    if (this.bounces === 0) {
      return this.isServe
        ? this.serveFault(`Serve hit the ${mat} before bouncing`)
        : this.point(r, `Hit the ${mat} before bouncing`);
    }
    if (this.isServe && mat === 'mesh') return this.serveFault('Serve bounced into the mesh');
    return null; // after a bounce, glass (and mesh) keep the ball in play
  }

  net() {
    if (!this.done && this.phase === 'rally') this.netTouch = true;
  }

  cross(to) {
    if (this.done || this.phase !== 'rally') return null;
    if (to !== this.lastHitter) {
      this.crossed = true;
      return null;
    }
    // Bounced on the other side and came back over without being returned.
    if (this.crossed) return this.point(this.lastHitter, 'Ball came back over the net');
    return null;
  }

  out() {
    if (this.done || this.phase !== 'rally') return null;
    const h = this.lastHitter;
    if (!this.crossed || this.bounces === 0) {
      return this.isServe ? this.serveFault('Serve out') : this.point(1 - h, 'Out');
    }
    return this.point(h, this.isServe ? 'Ace' : 'Out of the court after the bounce');
  }

  point(winner, reason) {
    this.done = true;
    return { type: 'point', winner, reason };
  }

  serveFault(reason) {
    if (this.serveNo === 1) {
      this.serveNo = 2;
      this.resetServe();
      return { type: 'fault', reason };
    }
    this.done = true;
    return { type: 'point', winner: 1 - this.server, reason: `Double fault (${reason.toLowerCase()})` };
  }

  let() {
    this.resetServe();
    return { type: 'let', reason: 'Let: net cord, replay the serve' };
  }
}
