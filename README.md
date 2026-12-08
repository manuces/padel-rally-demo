# Padel Rally (HTML5 prototype)

A small, original padel mini-game in plain HTML5 Canvas and vanilla JavaScript (ES modules).
No frameworks, no build step, no external assets: every shape is drawn in code and every sound is synthesized with WebAudio.

**Play:** https://manuces.github.io/padel-rally-demo/ · **Rule tests:** https://manuces.github.io/padel-rally-demo/tests.html

![Gameplay](media/gameplay.gif)

| Start | Mobile | Ruling |
| --- | --- | --- |
| ![Start screen](media/start-desktop.png) | ![Mobile](media/golden-point-mobile.png) | ![Lower third](media/lower-third.png) |

## Controls

Two buttons are always on screen: **HIT** and **LOB**.

| Action | Desktop | Mobile |
| --- | --- | --- |
| Drive | Tap Space (or click HIT / the court) | Tap HIT or the court |
| Lob | Hold Space, release after ~0.25 s, or Shift, or LOB, or right-click | Hold HIT and release, or tap LOB |
| Serve | First press bounces the ball, second press hits it | same |
| Pause / mute | P or Esc / M | on-screen |

Your player runs to the ball on its own; you only time the swing. A drive is timed at the moment you press, so a tap adds no latency.
Holding past the swing window turns it into a lob wind-up, timed at the release.

Reading the ball:

- The ball always casts a ground shadow, joined to the ball by a thin height line.
- After each CPU shot a yellow marker shows where it will bounce on your side.
- A timing bar above your player fills toward a sweet-spot mark; when the ball is in reach the racket and a ring under the player light up. Press when the bar hits the mark.
- Every swing gets feedback next to the player: **PERFECT**, **EARLY** (goes cross-court) or **LATE** (goes down the line), or **TOO EARLY / TOO LATE** on a miss.
- The first time each action is possible (bounce, serve, hit, smash, lob) a one-line hint appears above the player; once you have done it, it never shows again (stored in `localStorage`).

## Rules implemented

- Enclosed court: 3 m glass back walls with mesh above, side walls with glass near the back (3 m, then 2 m) and wire mesh in the middle, net 0.88 m in the centre and 0.92 m at the posts.
- The ball must bounce on the receiver's floor before touching any wall. Glass or mesh before the bounce = point lost by the hitter.
- After the bounce, the ball can rebound off the glass and still be returned. Mesh absorbs pace and deflects the ball at a random angle (lower restitution plus jitter).
- Playing the ball off your own wall to send it over is legal.
- Second bounce, ball into the net, ball that bounces back over the net, ball out of the court after a legal bounce: all scored.
- Serve: bounce the ball first, strike it at or below waist height (underarm), diagonally into the opposite service box. Out of the box, net, or bouncing into the mesh = fault; net cord that lands in the box = let; two faults = double fault. The serve must bounce before the receiver plays it.
- Scoring 0-15-30-40 with **golden point** at 40-40 (next point wins). Modes:
  - **1 Game**: first to win one game (you serve; serve side alternates every point).
  - **Tie-break**: first to 7, win by 2, serve rotation 1-2-2.
  - **Endless rally**: a cooperative CPU feeds the ball back; counts your legal returns, best stored in `localStorage`.
- The prototype is 1 vs 1 (singles padel) to keep it readable on a phone.

## AI

Three difficulties (`js/ai.js`, `DIFFICULTY`) tune reaction time, running speed, timing noise, positioning error, unforced-error rate, aggression and lob tendency.
The CPU uses the same physics prediction and the same swing timing model as the player, so its mistakes come from the same places: late reads, imperfect positioning, mistimed swings (nets, long balls, whiffs), and a higher error rate against fast balls, low balls and your perfect shots.

## File structure

```
index.html        page, HUD and menus (DOM)
style.css
js/main.js        wiring: loop (fixed 240 Hz physics step), resize/orientation, pause on tab hidden, scoreboard and lower third
js/court.js       dimensions, wall materials, service boxes
js/physics.js     ball integration: gravity, drag, floor, glass, mesh, net; emits events
js/rules.js       Referee: pure state machine from physics events to faults/points/lets
js/scoring.js     15-30-40 with golden point, tie-break, serve rotation
js/shots.js       timing -> shot quality/direction, launch velocity solver with net clearance
js/ai.js          interception prediction (shared with the player auto-move) and the CPU
js/game.js        serve flow, rally loop, tap/hold swing input, landing prediction, one-time hints, rulings (no DOM)
js/render.js      canvas renderer (flat broadcast palette), timing bar, landing marker, perspective camera for portrait/landscape
js/audio.js       WebAudio synthesized hit, floor, glass, mesh, net, point and fault sounds
js/input.js       keyboard, mouse and touch (HIT tap/hold, LOB)
tests.html        in-browser assertions: rules, scoring, physics, input scheme, hints (tests/tests.js, also runs in Node)
media/            README GIF and screenshots (captured with tools/smoke.mjs in headless Chrome)
tools/            dev scripts: headless CPU-vs-CPU soak test, balance sim, headless Chrome smoke test/capture
```

## Running locally

Any static server works (ES modules need http, not `file://`):

```
python -m http.server 8000
# open http://localhost:8000 and http://localhost:8000/tests.html
```

Dev checks (Node 20+, no npm install):

```
node --experimental-default-type=module tests/tests.js        # rule tests in Node
node --experimental-default-type=module tools/sim.mjs 10      # 10 simulated minutes of CPU vs CPU
node --experimental-websocket tools/smoke.mjs --n 200         # headless Chrome: console errors + capture
```

## Known rough edges

- Greybox art: billboard players, no ball spin, no player-ball collision or body hits.
- Singles only; no doubles positioning or partner AI.
- Out-of-court play (returning a ball that left through the door) is not modelled: a ball leaving the court after a legal bounce is a point for the hitter.
