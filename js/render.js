// Canvas renderer: pinhole camera behind the near back wall, clean vector shapes only.
import { W, L, NET_Y, SERVICE_LINE, SIDE_SEGMENTS, netHeight } from './court.js';

// Flat broadcast palette: court blue, white lines, navy ink, one yellow accent.
const COL = {
  bg: '#0e1a2b', surround: '#14263d', court: '#2b6cb0', line: '#ffffff', ink: '#0d1b2a', accent: '#ffd400',
  post: '#0d1b2a', glass: 'rgba(200,225,255,0.10)', glassEdge: 'rgba(255,255,255,0.6)',
  mesh: 'rgba(13,27,42,0.35)', meshLine: 'rgba(255,255,255,0.22)', net: 'rgba(13,27,42,0.6)',
  ball: '#e8f53a', ballEdge: '#0d1b2a', p0: '#e63946', p1: '#f4f4f4', skin: '#f0c7a0', shorts: '#0d1b2a',
};
const FONT = (px) => `italic 800 ${px}px "Arial Narrow", "Roboto Condensed", "Helvetica Neue", Arial, sans-serif`;
const HINTS = {
  bounce: (k) => `${k.tap} TO BOUNCE THE BALL`,
  serve: (k) => `${k.tap} NOW TO SERVE`,
  hit: (k) => `${k.tap} WHEN THE BAR HITS THE MARK`,
  lob: (k) => `${k.hold}, RELEASE TO LOB`,
  smash: (k) => `HIGH BALL: ${k.tap} TO SMASH`,
};

export class Renderer {
  constructor(canvas) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.trail = [];
    this.bottomPad = 16;
    this.keys = { tap: 'TAP', hold: 'HOLD HIT' };
  }

  resize(w, h, bottomPad = 16) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.c.width = Math.round(w * dpr);
    this.c.height = Math.round(h * dpr);
    this.c.style.width = `${w}px`;
    this.c.style.height = `${h}px`;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
    this.bottomPad = bottomPad;
    this.fit();
  }

  // Camera adapts to aspect: more top-down in portrait so the far half stays readable.
  fit() {
    const portrait = this.w / this.h < 1;
    this.D = portrait ? 9 : 14;
    this.H = portrait ? 22 : 14.5;
    this.F = 1; this.ox = 0; this.oy = 0;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [-0.2, W + 0.2]) for (const y of [0, L]) for (const z of [0, 4]) {
      const [sx, sy] = this.P(x, y, z);
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    const top = 58;
    const availH = this.h - top - this.bottomPad;
    this.F = Math.min((this.w * 0.96) / (x1 - x0), availH / (y1 - y0));
    this.ox = this.w / 2 - this.F * (x0 + x1) / 2;
    this.oy = top + (availH - this.F * (y1 - y0)) / 2 - this.F * y0;
  }

  P(x, y, z) {
    const s = this.F / (y + this.D);
    return [this.ox + (x - W / 2) * s, this.oy + (this.H - z) * s, s];
  }

  path(pts) {
    const g = this.g;
    g.beginPath();
    pts.forEach(([x, y, z], i) => {
      const [sx, sy] = this.P(x, y, z);
      if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy);
    });
    g.closePath();
  }

  line(a, b, color, width) {
    const g = this.g;
    const [ax, ay] = this.P(...a);
    const [bx, by] = this.P(...b);
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.stroke();
  }

  // Vertical panel between (x0,y0) and (x1,y1), from z0 to z1.
  panel(x0, y0, x1, y1, z0, z1, mat) {
    if (z1 <= z0) return;
    const g = this.g;
    const quad = [[x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]];
    this.path(quad);
    if (mat === 'glass') {
      g.fillStyle = COL.glass;
      g.fill();
      this.line([x0, y0, z1], [x1, y1, z1], COL.glassEdge, 1.5);
      // a soft diagonal reflection
      const len = Math.hypot(x1 - x0, y1 - y0);
      const u = (f) => [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
      const a = u(0.15), b = u(Math.min(1, 0.15 + 1.2 / len));
      this.line([a[0], a[1], z0 + (z1 - z0) * 0.2], [b[0], b[1], z0 + (z1 - z0) * 0.8], 'rgba(255,255,255,0.10)', 3);
      return;
    }
    g.fillStyle = mat === 'net' ? COL.net : COL.mesh;
    g.fill();
    g.save();
    this.path(quad);
    g.clip();
    const len = Math.hypot(x1 - x0, y1 - y0);
    const h = z1 - z0;
    const step = mat === 'net' ? 0.12 : 0.28;
    g.strokeStyle = COL.meshLine;
    g.lineWidth = 1;
    g.beginPath();
    for (let u = -h; u < len + h; u += step) {
      for (const dir of [1, -1]) {
        const ua = u, ub = u + dir * h;
        const pa = this.P(x0 + (x1 - x0) * ua / len, y0 + (y1 - y0) * ua / len, z0);
        const pb = this.P(x0 + (x1 - x0) * ub / len, y0 + (y1 - y0) * ub / len, z1);
        g.moveTo(pa[0], pa[1]);
        g.lineTo(pb[0], pb[1]);
      }
    }
    g.stroke();
    g.restore();
    this.line([x0, y0, z1], [x1, y1, z1], mat === 'net' ? '#f4f6f8' : COL.post, mat === 'net' ? 2 : 2);
  }

  post(x, y, z1) {
    const [, , s] = this.P(x, y, 0);
    this.line([x, y, 0], [x, y, z1], COL.post, Math.max(2, 0.09 * s));
  }

  backWall(y) {
    this.panel(0, y, W, y, 0, 3, 'glass');
    this.panel(0, y, W, y, 3, 4, 'mesh');
    for (let x = 0; x <= W; x += 2.5) this.post(x, y, 4);
  }

  // Near back wall: frame only, so it never hides the player.
  nearWall() {
    const g = this.g;
    this.path([[0, 0, 0], [W, 0, 0], [W, 0, 3], [0, 0, 3]]);
    g.fillStyle = 'rgba(170,215,255,0.05)';
    g.fill();
    this.line([0, 0, 3], [W, 0, 3], 'rgba(225,242,255,0.35)', 1.5);
    this.line([0, 0, 4], [W, 0, 4], 'rgba(15,23,34,0.6)', 2);
    g.globalAlpha = 0.5;
    for (let x = 0; x <= W; x += 2.5) this.post(x, 0, 4);
    g.globalAlpha = 1;
  }

  sideWalls(farFirst) {
    const segs = [...SIDE_SEGMENTS].sort((a, b) => (farFirst ? b.y0 - a.y0 : a.y0 - b.y0));
    for (const s of segs) for (const x of [0, W]) {
      this.panel(x, s.y0, x, s.y1, 0, s.glass, 'glass');
      this.panel(x, s.y0, x, s.y1, s.glass, s.top, 'mesh');
      this.post(x, s.y1, s.top);
    }
  }

  floor() {
    const g = this.g;
    this.path([[-30, -2, 0], [W + 30, -2, 0], [W + 30, L + 6, 0], [-30, L + 6, 0]]);
    g.fillStyle = COL.surround;
    g.fill();
    this.path([[0, 0, 0], [W, 0, 0], [W, L, 0], [0, L, 0]]);
    g.fillStyle = COL.court;
    g.fill();
    const [, , s] = this.P(5, 10, 0);
    const lw = Math.max(1.2, 0.05 * s);
    for (const y of [NET_Y - SERVICE_LINE, NET_Y + SERVICE_LINE]) this.line([0, y, 0], [W, y, 0], COL.line, lw);
    this.line([W / 2, NET_Y - SERVICE_LINE, 0], [W / 2, NET_Y + SERVICE_LINE, 0], COL.line, lw);
  }

  net() {
    const g = this.g;
    const n = 10;
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push([i, NET_Y, netHeight(i)]);
    // body
    g.save();
    g.beginPath();
    let [sx, sy] = this.P(0, NET_Y, 0);
    g.moveTo(sx, sy);
    [sx, sy] = this.P(W, NET_Y, 0);
    g.lineTo(sx, sy);
    for (let i = n; i >= 0; i--) {
      [sx, sy] = this.P(...pts[i]);
      g.lineTo(sx, sy);
    }
    g.closePath();
    g.fillStyle = COL.net;
    g.fill();
    g.clip();
    g.strokeStyle = 'rgba(220,230,240,0.22)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x <= W; x += 0.15) {
      const a = this.P(x, NET_Y, 0), b = this.P(x, NET_Y, 1);
      g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]);
    }
    for (let z = 0; z <= 1; z += 0.12) {
      const a = this.P(0, NET_Y, z), b = this.P(W, NET_Y, z);
      g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]);
    }
    g.stroke();
    g.restore();
    g.strokeStyle = '#f4f6f8';
    g.lineWidth = 2.5;
    g.beginPath();
    pts.forEach((p, i) => { const [x, y] = this.P(...p); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.stroke();
    this.post(0, NET_Y, 0.95);
    this.post(W, NET_Y, 0.95);
  }

  shadow(x, y, rx, alpha) {
    const g = this.g;
    const [sx, sy, s] = this.P(x, y, 0);
    g.fillStyle = `rgba(0,0,0,${alpha})`;
    g.beginPath();
    g.ellipse(sx, sy, rx * s, rx * s * 0.35, 0, 0, Math.PI * 2);
    g.fill();
  }

  // Simple billboard figure. Arm angle a: 0 = down, PI/2 = out to the racket side, PI = up.
  player(p, color) {
    const g = this.g;
    const [fx, fy, s] = this.P(p.x, p.y, 0);
    const at = (dx, z) => [fx + dx * s, fy - z * s];
    const lw = Math.max(1.5, 0.05 * s);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // legs
    const ph = p.moving ? Math.sin(p.run * 4.5) : 0;
    g.strokeStyle = COL.skin;
    g.lineWidth = Math.max(2, 0.1 * s);
    for (const k of [-1, 1]) {
      const [hx, hy] = at(k * 0.1, 0.9);
      const [kx, ky] = at(k * 0.13 + ph * k * 0.08, 0.48);
      const [ax, ay] = at(k * 0.15 + ph * k * 0.14, 0.04);
      g.beginPath(); g.moveTo(hx, hy); g.lineTo(kx, ky); g.lineTo(ax, ay); g.stroke();
    }
    // shorts + torso
    g.fillStyle = COL.shorts;
    let [x0, y0] = at(-0.22, 1.0);
    g.beginPath(); g.roundRect(x0, y0, 0.44 * s, 0.22 * s, 0.05 * s); g.fill();
    g.fillStyle = color;
    [x0, y0] = at(-0.23, 1.5);
    g.beginPath(); g.roundRect(x0, y0, 0.46 * s, 0.55 * s, 0.1 * s); g.fill();
    g.strokeStyle = COL.ink; g.lineWidth = lw * 0.6; g.stroke();
    // head
    const [hx, hy] = at(0, 1.68);
    g.fillStyle = COL.skin;
    g.beginPath(); g.arc(hx, hy, 0.13 * s, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2b1d16';
    g.beginPath();
    if (p.side === 0) g.arc(hx, hy, 0.135 * s, Math.PI * 0.9, Math.PI * 2.1); // back of the head
    else g.arc(hx, hy - 0.03 * s, 0.135 * s, Math.PI, Math.PI * 2);
    g.fill();
    // arm + racket
    const a = this.armAngle(p);
    const h = p.hand;
    const [shx, shy] = at(h * 0.2, 1.42);
    const dx = h * Math.sin(a), dz = -Math.cos(a);
    const [hdx, hdy] = at(h * 0.2 + dx * 0.55, 1.42 + dz * 0.55);
    g.strokeStyle = COL.skin;
    g.lineWidth = Math.max(2, 0.08 * s);
    g.beginPath(); g.moveTo(shx, shy); g.lineTo(hdx, hdy); g.stroke();
    const [rx, ry] = at(h * 0.2 + dx * 0.95, 1.42 + dz * 0.95);
    g.strokeStyle = '#111'; g.lineWidth = Math.max(2, 0.05 * s);
    g.beginPath(); g.moveTo(hdx, hdy); g.lineTo(rx, ry); g.stroke();
    const rot = Math.atan2(ry - hdy, rx - hdx);
    g.save();
    g.translate(rx, ry);
    g.rotate(rot);
    g.fillStyle = '#151a22';
    g.beginPath(); g.ellipse(0, 0, 0.2 * s, 0.15 * s, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = p.hot ? COL.accent : color;
    g.beginPath(); g.ellipse(0, 0, 0.16 * s, 0.11 * s, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  armAngle(p) {
    if (p.charging) return p.charging === 'ready' ? 2.7 : 2.2; // lob wind-up
    const t = p.swingT;
    const rest = 0.75;
    if (t > 0.55) return rest;
    const smash = p.swingKind === 'smash';
    const back = smash ? 3.0 : p.swingKind === 'serve' ? 0.3 : 2.1;
    const end = smash ? 0.2 : p.swingKind === 'serve' ? 2.2 : p.swingKind === 'lob' ? 2.6 : -0.7;
    if (t < 0.06) return rest + (back - rest) * (t / 0.06);
    if (t < 0.3) return back + (end - back) * ((t - 0.06) / 0.24);
    return end + (rest - end) * ((t - 0.3) / 0.25);
  }

  ball(b) {
    const g = this.g;
    if (!b.visible) { this.trail.length = 0; return; }
    const [sx, sy, s] = this.P(b.x, b.y, b.z);
    const [gx, gy] = this.P(b.x, b.y, 0);
    // height guide: thin line from the shadow up to the ball
    if (b.z > 0.15) {
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(gx, gy); g.lineTo(sx, sy); g.stroke();
    }
    this.trail.push([sx, sy]);
    if (this.trail.length > 6) this.trail.shift();
    const r = Math.max(4.5, 0.09 * s); // exaggerated so it stays readable at the far end
    if (this.trail.length > 2 && b.active) {
      g.strokeStyle = 'rgba(232,245,58,0.3)';
      g.lineWidth = r;
      g.lineCap = 'round';
      g.beginPath();
      this.trail.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
    g.fillStyle = COL.ball;
    g.strokeStyle = COL.ballEdge;
    g.lineWidth = 1.5;
    g.beginPath(); g.arc(sx, sy, r, 0, Math.PI * 2); g.fill(); g.stroke();
  }

  floorRing(x, y, rad, color, width) {
    const g = this.g;
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const [px, py] = this.P(x + Math.cos(a) * rad, y + Math.sin(a) * rad, 0);
      if (i) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.stroke();
  }

  // Where the opponent's shot will bounce on your side.
  landingMarker(game) {
    const m = game.landing;
    if (!m) return;
    const pulse = 0.5 + 0.5 * Math.sin((game.t - m.t0) * 14);
    this.floorRing(m.x, m.y, 0.38, COL.accent, 2.5);
    this.floorRing(m.x, m.y, 0.12 + 0.1 * pulse, COL.accent, 2);
  }

  // Hit-window cue tied to the player: a bar over the head fills to the sweet-spot mark.
  timingBar(game) {
    const p = game.players[0];
    const cue = game.timingCue();
    p.hot = false;
    if (cue == null || cue > 0.9 || cue < -0.12 || game.lobCharge) return;
    const g = this.g;
    const [hx, hy] = this.P(p.x, p.y, 2.15);
    const w = 64, h = 8, x = Math.round(hx - w / 2), y = Math.round(hy - h);
    const MARK = 0.8;
    const f = Math.max(0, Math.min(1, MARK * (1 - cue / 0.9)));
    const inWindow = Math.abs(cue) < 0.09;
    p.hot = inWindow;
    if (inWindow) this.floorRing(p.x + p.hand * 0.3, p.y, 0.75, COL.accent, 3);
    g.fillStyle = COL.ink;
    g.fillRect(x - 2, y - 2, w + 4, h + 4);
    g.fillStyle = inWindow ? COL.accent : '#ffffff';
    g.fillRect(x, y, w * f, h);
    const band = (MARK * 0.045) / 0.9;
    g.fillStyle = 'rgba(255,212,0,0.45)';
    g.fillRect(x + w * (MARK - band), y, w * band * 2, h);
    g.fillStyle = COL.accent;
    g.fillRect(x + w * MARK - 1.5, y - 5, 3, h + 10);
  }

  // Small broadcast-style tag: ink box with an accent edge.
  tag(text, x, y, { px = 13, bg = COL.ink, fg = '#ffffff', edge = COL.accent, align = 'left' } = {}) {
    const g = this.g;
    g.font = FONT(px);
    const tw = g.measureText(text).width;
    const padX = 7, bh = px + 9;
    const bw = tw + padX * 2 + (edge ? 2 : 0);
    const bx = align === 'center' ? x - bw / 2 : align === 'right' ? x - bw : x;
    g.fillStyle = bg;
    g.fillRect(bx, y - bh / 2, bw, bh);
    if (edge) { g.fillStyle = edge; g.fillRect(bx, y - bh / 2, 4, bh); }
    g.fillStyle = fg;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(text, bx + padX + (edge ? 2 : 0), y + 1);
  }

  hint(game) {
    const k = game.hintKey;
    const p = game.players[0];
    if (k && HINTS[k]) {
      // centred above the player (over the timing bar), kept on screen
      const [px, py] = this.P(p.x, p.y, 2.15);
      const alpha = Math.sin(game.t * 7) > -0.6 ? 1 : 0.6;
      this.g.globalAlpha = alpha;
      this.g.font = FONT(14);
      const tw = this.g.measureText(HINTS[k](this.keys)).width + 22;
      const x = Math.max(6, Math.min(px - tw / 2, this.w - tw - 6));
      this.tag(HINTS[k](this.keys), x, py - 30, { px: 14 });
      this.g.globalAlpha = 1;
    }
    if (p.charging) {
      const [hx, hy] = this.P(p.x, p.y, 2.2);
      const ready = p.charging === 'ready';
      this.tag(ready ? 'LOB: RELEASE' : 'LOB...', hx, hy - 6, { px: 12, align: 'center', bg: ready ? COL.accent : COL.ink, fg: ready ? COL.ink : '#ffffff', edge: null });
    }
  }

  // Swing feedback next to the player: PERFECT / EARLY / LATE.
  popups(game) {
    const g = this.g;
    for (const q of game.popups) {
      const age = game.t - q.t0;
      const [px, py, s] = this.P(q.x, q.y, 1.7 + age * 0.4);
      g.globalAlpha = Math.max(0, Math.min(1, (1.0 - age) / 0.3));
      const perfect = q.text.startsWith('PERFECT');
      const miss = q.text.startsWith('TOO');
      this.tag(q.text, px - 0.35 * s - 8, py, {
        px: 15, align: 'right', edge: null,
        bg: perfect ? COL.accent : miss ? COL.ink : '#ffffff',
        fg: perfect || !miss ? COL.ink : '#ffffff',
      });
    }
    g.globalAlpha = 1;
  }

  draw(game) {
    const g = this.g;
    g.fillStyle = COL.bg;
    g.fillRect(0, 0, this.w, this.h);

    this.floor();
    this.backWall(L);
    this.sideWalls(true);

    const b = game.ball;
    const [p0, p1] = game.players;
    this.shadow(p1.x, p1.y, 0.35, 0.3);
    this.shadow(p0.x, p0.y, 0.35, 0.3);
    this.landingMarker(game);
    if (b.visible) this.shadow(b.x, b.y, 0.1, Math.max(0.2, 0.5 - b.z * 0.05));

    // depth-sorted entities around the net
    const items = [
      { y: p1.y, f: () => this.player(p1, COL.p1) },
      { y: p0.y, f: () => this.player(p0, COL.p0) },
      { y: b.y - 0.01, f: () => this.ball(b) },
      { y: NET_Y, f: () => this.net() },
    ].sort((a, c) => c.y - a.y);
    for (const it of items) it.f();

    this.nearWall();
    this.timingBar(game);
    this.popups(game);
    this.hint(game);
  }
}

