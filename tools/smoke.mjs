// Browser smoke test + capture via headless Chrome and the DevTools protocol (no npm deps).
//   node --experimental-websocket tools/smoke.mjs [--frames out_dir] [--w 960 --h 540] [--url path]
// Serves the repo on a local port, loads the page, reports console errors and exceptions,
// optionally saves PNG frames (for the README GIF).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import os from 'node:os';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const W = Number(args.w || 960), H = Number(args.h || 540);
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.gif': 'image/gif' };

const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(0);
const port = server.address().port;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'padel-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  `--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((resolve) => {
  chrome.stderr.on('data', (d) => { const m = String(d).match(/ws:\/\/[^\s]+/); if (m) resolve(m[0]); });
});
const list = await (await fetch(wsUrl.replace('ws://', 'http://').replace(/\/devtools.*/, '/json/list'))).json();
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const problems = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result || m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') problems.push(`exception: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) problems.push(`console.${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push(`log: ${m.params.entry.text} ${m.params.entry.url || ''}`);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.value;

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: !!args.mobile });
if (args.mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
const url = `${args.base || `http://127.0.0.1:${port}/`}${args.url || ''}`;
await send('Page.navigate', { url });
await sleep(1500);

const report = {};
if ((args.url || '').startsWith('tests.html')) {
  report.title = await evalJs('document.title');
} else {
  // Start a game and play blind taps for a while (tests input path and the full loop).
  if (!args.attract) {
    await evalJs(`window.__start('${args.mode || 'game'}', '${args.diff || 'normal'}'); true`);
  }
  if (!args.attract && !args.idle) {
    // auto-player: taps at the timing cue so the run (and capture) shows real rallies
    await evalJs(`(() => { let done = -1; const tick = window.__tick = () => { const g = window.__game;
      if (g.holding && g.t - g.holdStart > (g.wantLob ? 0.3 : 0.06)) { g.hitUp(); }
      if (g.state !== 'serve') g.sw = null; else if (g.sw == null) g.sw = g.t;
      if (g.state === 'serve' && g.ref.server === 0 && !g.holding && g.t - g.sw > 0.9 && (g.serveStage === 'hold' || g.t - g.sw > 1.6)) { if (g.serveStage === 'hold' || (g.ref.dropBounced && g.t >= g.serveTc)) g.hitDown(); }
      const c = g.timingCue(); if (c != null && c < 0.012 && done !== g.shotCount) { done = g.shotCount; g.wantLob = false; if (Math.random() < 0.1) g.lob(); else g.hitDown(); } }; setInterval(() => { if (!window.__manual) tick(); }, 4); return 1; })()`);
  }
  if (args.eval) await evalJs(args.eval); // e.g. set up a scoreboard state for a capture
  const frames = args.frames;
  if (frames) fs.mkdirSync(frames, { recursive: true });
  const n = Number(args.n || 60);
  if (args.fps) await evalJs('window.__manual = true');
  for (let i = 0; i < n; i++) {
    if (args.captionShot && !report.captioned && await evalJs('!!(__game.caption && __game.t)')) {
      await sleep(300);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(args.captionShot, Buffer.from(shot.data, 'base64'));
      report.captioned = await evalJs('__game.message');
    }
    if (frames && i % Number(args.every || 1) === 0) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(frames, `f${String(i).padStart(4, '0')}.png`), Buffer.from(shot.data, 'base64'));
    }
    if (args.fps) {
      // manual mode: run the auto-player per small step so its timing stays exact
      await evalJs(`(() => { for (let k = 0; k < ${Math.round(240 / Number(args.fps || 25))}; k++) { window.__tick && window.__tick(); window.__game.step(); } window.__advance(0); })()`);
    } else await sleep(Number(args.dt || 50));
  }
  report.state = await evalJs(`JSON.stringify({ state: __game.state, shots: __game.shotCount, score: __game.score && __game.score.p, msg: __game.message })`);
  if (args.shot) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(args.shot, Buffer.from(shot.data, 'base64'));
  }
}
report.problems = problems;
console.log(JSON.stringify(report, null, 2));
ws.close();
chrome.kill();
server.close();
setTimeout(() => process.exit(problems.length ? 1 : 0), 300);
