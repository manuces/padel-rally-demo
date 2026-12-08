// Synthesized sound effects (WebAudio). No audio files.
export class Sfx {
  constructor(storage) {
    this.storage = storage;
    this.muted = storage.get('muted') === '1';
    this.ctx = null;
    this.last = {};
  }

  // Must be called from a user gesture (autoplay policies).
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m) {
    this.muted = m;
    this.storage.set('muted', m ? '1' : '0');
    if (this.master) this.master.gain.value = m ? 0 : 0.55;
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend();
  }

  tone(f0, dur, type, vol, delay = 0, f1 = f0) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const gn = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  noise(dur, vol, filter, freq, q = 1, delay = 0) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const gn = c.createGain();
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(gn).connect(this.master);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  }

  // Game events -> sounds, lightly rate-limited.
  play(type, d = {}) {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const key = type === 'wall' ? d.mat : type;
    if (now - (this.last[key] || 0) < 0.04) return;
    this.last[key] = now;
    switch (type) {
      case 'hit': {
        const p = Math.min(1, (d.speed || 12) / 22);
        this.noise(0.05, 0.5 + 0.4 * p, 'bandpass', 1500 + 900 * p, 1.3);
        this.tone(200, 0.07, 'triangle', 0.45, 0, 90);
        if (d.kind === 'smash') this.tone(120, 0.12, 'sine', 0.5, 0, 50);
        break;
      }
      case 'floor':
        if ((d.impact || 0) < 1.2) return;
        this.tone(150, 0.07, 'sine', Math.min(0.4, 0.06 * d.impact), 0, 70);
        this.noise(0.03, 0.12, 'lowpass', 900);
        break;
      case 'wall':
        if (d.mat === 'glass') {
          this.tone(95, 0.09, 'sine', 0.35, 0, 60);
          this.tone(1240, 0.22, 'sine', 0.12, 0, 1190);
          this.tone(2610, 0.12, 'sine', 0.05);
          this.noise(0.04, 0.25, 'bandpass', 3200, 3);
        } else {
          for (let i = 0; i < 6; i++) this.noise(0.025, 0.32 * (1 - i / 6), 'bandpass', 2200 + i * 260, 0.9, i * 0.028);
        }
        break;
      case 'net':
        this.noise(0.12, 0.3, 'lowpass', 500);
        break;
      case 'point':
        if (d.win) { this.tone(880, 0.18, 'triangle', 0.25); this.tone(1320, 0.3, 'triangle', 0.22, 0.12); }
        else { this.tone(392, 0.2, 'triangle', 0.22); this.tone(294, 0.3, 'triangle', 0.2, 0.14); }
        break;
      case 'fault':
        this.tone(240, 0.16, 'square', 0.06, 0, 200);
        break;
      default:
    }
  }
}
