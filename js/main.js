// Entry point: wires game, renderer, input, audio and the broadcast-style DOM overlay.
import { Game, DT } from './game.js';
import { Renderer } from './render.js';
import { Sfx } from './audio.js';
import { bindInput } from './input.js';

const $ = (id) => document.getElementById(id);
const storage = {
  get: (k) => { try { return localStorage.getItem(`padel.${k}`); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(`padel.${k}`, v); } catch { /* private mode */ } },
};
const params = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
document.body.classList.toggle('touch', isTouch);

const sfx = new Sfx(storage);
const renderer = new Renderer($('game'));
renderer.keys = isTouch ? { tap: 'TAP', hold: 'HOLD HIT' } : { tap: 'PRESS SPACE', hold: 'HOLD SPACE' };
const game = new Game({
  sound: (type, d) => sfx.play(type, d),
  loadBest: () => Number(storage.get('best') || 0),
  saveBest: (n) => storage.set('best', String(n)),
  loadHints: () => { try { return JSON.parse(storage.get('hints') || '{}'); } catch { return {}; } },
  saveHints: (seen) => storage.set('hints', JSON.stringify(seen)),
  onMatchEnd: (winner, score) => showStart(`${winner === 0 ? 'YOU WIN' : 'CPU WINS'}  ${score.label(0)}-${score.label(1)}`),
});
window.__game = game; // handy for debugging and automated smoke tests

let mode = storage.get('mode') || 'game';
let difficulty = storage.get('difficulty') || 'normal';
let paused = false;
let inMenu = true;

// ---------- start screen ----------
function syncChoices() {
  for (const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === mode);
  for (const b of document.querySelectorAll('[data-diff]')) b.classList.toggle('on', b.dataset.diff === difficulty);
  $('diffRow').classList.toggle('hidden', mode === 'endless');
}

function showStart(result) {
  inMenu = true;
  $('result').textContent = result || '';
  $('result').classList.toggle('hidden', !result);
  $('start').classList.remove('hidden');
  document.body.classList.add('menu-open');
  game.start('attract');
}

function startGame() {
  sfx.unlock();
  inMenu = false;
  paused = false;
  $('start').classList.add('hidden');
  $('pause').classList.add('hidden');
  document.body.classList.remove('menu-open');
  storage.set('mode', mode);
  storage.set('difficulty', difficulty);
  game.start(mode, difficulty);
}

for (const b of document.querySelectorAll('[data-mode]')) {
  b.addEventListener('pointerdown', (e) => { e.stopPropagation(); mode = b.dataset.mode; syncChoices(); });
}
for (const b of document.querySelectorAll('[data-diff]')) {
  b.addEventListener('pointerdown', (e) => { e.stopPropagation(); difficulty = b.dataset.diff; syncChoices(); });
}
$('start').addEventListener('pointerdown', (e) => { e.preventDefault(); startGame(); });

// ---------- pause / mute ----------
function setPaused(v) {
  if (inMenu) v = false;
  paused = v;
  $('pause').classList.toggle('hidden', !v);
  if (v) sfx.suspend(); else sfx.unlock();
}
function toggleMute() {
  sfx.setMuted(!sfx.muted);
  $('btnMute').textContent = sfx.muted ? 'SOUND OFF' : 'SOUND ON';
}
$('btnMute').textContent = sfx.muted ? 'SOUND OFF' : 'SOUND ON';
$('btnMute').addEventListener('click', toggleMute);
$('btnPause').addEventListener('click', () => setPaused(!paused));
$('pause').addEventListener('pointerdown', (e) => { e.preventDefault(); setPaused(false); });
$('btnMenu').addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); setPaused(false); showStart(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && !inMenu) setPaused(true); });
window.addEventListener('blur', () => { if (!inMenu) setPaused(true); });

bindInput({
  canvas: $('game'),
  hitBtn: $('btnHit'),
  lobBtn: $('btnLob'),
  onGesture: () => sfx.unlock(),
  onHitDown: () => {
    if (inMenu) return startGame();
    if (paused) return setPaused(false);
    return game.hitDown();
  },
  onHitUp: () => { if (!inMenu && !paused) game.hitUp(); },
  onLob: () => { if (!inMenu && !paused) game.lob(); },
  onPause: () => setPaused(!paused),
  onMute: toggleMute,
});

// ---------- layout ----------
function resize() {
  // HIT/LOB sit in the bottom corners: in landscape they clear the court, in portrait reserve room.
  const w = window.innerWidth, h = window.innerHeight;
  renderer.resize(w, h, w / h < 1 ? 100 : 16);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 150));
resize();

// ---------- scoreboard bug + lower third ----------
let bugCache = '';
let lowerCache = '';
function updateHud() {
  let bug = '';
  if (!inMenu && game.mode === 'endless') {
    bug = '<div class="bug-head">ENDLESS RALLY</div>'
      + `<div class="bug-row"><span class="srv"></span><span class="name you">RALLY</span><span class="pts">${game.rally}</span></div>`
      + `<div class="bug-row"><span class="srv"></span><span class="name cpu">BEST</span><span class="pts">${game.best}</span></div>`;
  } else if (!inMenu && game.score) {
    const s = game.score;
    const row = (i, name, cls) => `<div class="bug-row"><span class="srv${game.ref.server === i ? ' on' : ''}"></span>`
      + `<span class="name ${cls}">${name}</span><span class="pts">${s.label(i)}</span></div>`;
    bug = (s.mode === 'tiebreak' ? '<div class="bug-head">TIE-BREAK</div>' : '')
      + row(0, 'YOU', 'you') + row(1, 'CPU', 'cpu')
      + (s.isGoldenPoint() ? '<div class="bug-gold">GOLDEN POINT</div>' : '');
  }
  if (bug !== bugCache) {
    bugCache = bug;
    $('bug').innerHTML = bug;
    $('bug').classList.toggle('hidden', !bug);
  }
  const c = inMenu ? null : game.caption;
  const lower = c ? `${c.tag}|${c.text}` : '';
  if (lower !== lowerCache) {
    lowerCache = lower;
    $('lower').classList.add('hidden');
    if (c) {
      $('lower').querySelector('.tag').textContent = c.tag;
      $('lower').querySelector('.tag').classList.toggle('bad', !c.good);
      $('lower').querySelector('.cap').textContent = c.text;
      void $('lower').offsetWidth; // restart the slide-in animation
      $('lower').classList.remove('hidden');
    }
  }
}

// ---------- loop ----------
let last = performance.now();
let acc = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!paused && !window.__manual) {
    acc += dt;
    while (acc >= DT) {
      game.step(DT);
      acc -= DT;
    }
  }
  renderer.draw(game);
  updateHud();
  requestAnimationFrame(frame);
}

// Deterministic stepping for automated captures: set window.__manual = true, then call __advance(sec).
window.__advance = (sec) => {
  for (let i = 0; i < Math.round(sec / DT); i++) game.step(DT);
  renderer.draw(game);
  updateHud();
};
window.__start = (m, d) => { mode = m || mode; difficulty = d || difficulty; syncChoices(); startGame(); };

syncChoices();
if (params.has('play')) {
  window.__start(params.get('play') || mode, params.get('diff'));
} else {
  showStart();
}
requestAnimationFrame(frame);
