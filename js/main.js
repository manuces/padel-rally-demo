// Entry point: wires game, renderer, input, audio and the DOM HUD/menus.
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
const game = new Game({
  sound: (type, d) => sfx.play(type, d),
  loadBest: () => Number(storage.get('best') || 0),
  saveBest: (n) => storage.set('best', String(n)),
  onMatchEnd: (winner, score) => showMenu(winner === 0 ? 'You win!' : 'CPU wins',
    `${score.label(0)} - ${score.label(1)} · ${score.mode === 'tiebreak' ? 'Tie-break' : 'Golden point game'}`),
});
window.__game = game; // handy for debugging and automated smoke tests

let mode = storage.get('mode') || 'game';
let difficulty = storage.get('difficulty') || 'normal';
let paused = false;
let inMenu = true;

// ---------- menu ----------
function syncChoices() {
  for (const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === mode);
  for (const b of document.querySelectorAll('[data-diff]')) b.classList.toggle('on', b.dataset.diff === difficulty);
  $('diffRow').classList.toggle('hidden', mode === 'endless');
}

function showMenu(title, sub) {
  inMenu = true;
  $('menuTitle').textContent = title || 'Padel Rally';
  $('menuSub').textContent = sub || 'A tiny padel prototype: glass, mesh, golden point.';
  $('menu').classList.remove('hidden');
  document.body.classList.add('menu-open');
  if (!title) game.start('attract');
}

function startGame() {
  sfx.unlock();
  inMenu = false;
  paused = false;
  $('menu').classList.add('hidden');
  $('pause').classList.add('hidden');
  document.body.classList.remove('menu-open');
  storage.set('mode', mode);
  storage.set('difficulty', difficulty);
  game.start(mode, difficulty);
}

for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => { mode = b.dataset.mode; syncChoices(); });
for (const b of document.querySelectorAll('[data-diff]')) b.addEventListener('click', () => { difficulty = b.dataset.diff; syncChoices(); });
$('btnPlay').addEventListener('click', startGame);
$('btnMenu').addEventListener('click', () => { setPaused(false); showMenu(); });

// ---------- pause / mute ----------
function setPaused(v) {
  if (inMenu) v = false;
  paused = v;
  $('pause').classList.toggle('hidden', !v);
  if (v) sfx.suspend(); else sfx.unlock();
}
function toggleMute() {
  sfx.setMuted(!sfx.muted);
  $('btnMute').textContent = sfx.muted ? 'Sound off' : 'Sound on';
}
$('btnMute').textContent = sfx.muted ? 'Sound off' : 'Sound on';
$('btnMute').addEventListener('click', toggleMute);
$('btnPause').addEventListener('click', () => setPaused(!paused));
$('pause').addEventListener('pointerdown', (e) => { if (e.target === $('pause')) setPaused(false); });
$('btnResume').addEventListener('click', () => setPaused(false));
document.addEventListener('visibilitychange', () => { if (document.hidden && !inMenu) setPaused(true); });
window.addEventListener('blur', () => { if (!inMenu) setPaused(true); });

bindInput({
  canvas: $('game'),
  swingBtn: $('btnSwing'),
  lobBtn: $('btnLob'),
  onGesture: () => sfx.unlock(),
  onSwing: () => { if (paused) return setPaused(false); if (!inMenu) game.press(0, { lob: false }); },
  onLob: () => { if (paused) return setPaused(false); if (!inMenu) game.press(0, { lob: true }); },
  onPause: () => setPaused(!paused),
  onMute: toggleMute,
});

// ---------- layout ----------
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.resize(w, h, isTouch ? 96 : 16);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 150));
resize();

// ---------- HUD ----------
let hudCache = '';
function updateHud() {
  let score = '';
  if (inMenu) score = '';
  else if (game.mode === 'endless') score = `<b>RALLY ${game.rally}</b><span>BEST ${game.best}</span>`;
  else if (game.score) {
    const s = game.score;
    const srv = (i) => (game.ref.server === i ? '<i class="srv"></i>' : '<i></i>');
    score = `<div class="row">${srv(0)}<span class="who you">YOU</span><b>${s.label(0)}</b></div>`
      + `<div class="row">${srv(1)}<span class="who cpu">CPU</span><b>${s.label(1)}</b></div>`
      + (s.isGoldenPoint() ? '<div class="gold">GOLDEN POINT</div>' : '')
      + (s.mode === 'tiebreak' ? '<div class="tag">TIE-BREAK</div>' : '');
  }
  const html = `${score}|${game.message}|${inMenu ? '' : game.hint}`;
  if (html === hudCache) return;
  hudCache = html;
  $('score').innerHTML = score;
  $('score').classList.toggle('hidden', !score);
  $('msg').textContent = game.message;
  $('msg').classList.toggle('hidden', !game.message);
  $('hint').textContent = inMenu ? '' : game.hint;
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

syncChoices();
if (params.has('play')) {
  mode = params.get('play') || mode;
  if (params.get('diff')) difficulty = params.get('diff');
  syncChoices();
  startGame();
} else if (params.has('attract')) {
  game.start('attract');
  $('menu').classList.add('hidden');
  if (params.has('hud')) { inMenu = false; document.body.classList.remove('menu-open'); }
} else {
  showMenu();
}
requestAnimationFrame(frame);
