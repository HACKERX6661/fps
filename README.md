# RIVAL ARENA

A fast **1v1, round-based browser FPS** — every round you and your rival receive the *same* random weapon, and the first fighter to win 5 rounds takes the match. Built from scratch with three.js (r128, bundled locally — no CDN, no build step, no accounts).

**Play:** https://hackerx6661.github.io/fps/

## How it works
- One round = one random weapon from pistol, revolver, SMG, assault rifle, burst rifle, shotgun and sniper. You always carry a knife as your secondary.
- First to **5 round wins**. No health regen — 100 HP, gunfights are short.
- Rival skill: **Rookie**, **Rival** or **Ace** (reaction time, accuracy, strafing, dashes).
- Three original arenas: **Dockside**, **Sandstone Ruins** and **Neon Grid**.
- Earn coins from rounds won (+100 each, +400 for the match) and spend them on weapon skins: Standard, Gold (300), Cyber Neon (500), Lava Blaze (800).
- Fully translated into **15 languages** (en, de, es, fr, pt, it, pl, ru, uk, tr, ar, hi, zh, ja, ko), with right-to-left support for Arabic.

## Controls
| Keyboard | |
|---|---|
| WASD | move |
| Space | jump |
| Shift | dash (1.5 s cooldown) |
| C | crouch |
| Mouse | look / shoot |
| Right click | scope or aim |
| R | reload |
| 1 / 2 / Q | knife / weapon / swap |
| Esc, P | pause |

On phones and tablets: left pad moves, dragging the right side of the screen aims, and the on-screen buttons fire, jump, dash, reload, scope and swap weapons. Browsers without pointer lock (some webviews, file://) fall back to hold-and-drag aiming automatically.

## Files
- `index.html` — screens and HUD
- `style.css` — all UI styling
- `game.js` — rendering, arenas, weapons, rival AI, round flow, shops and settings
- `i18n.js` — the 15-language text pack
- `audio.js` — procedural WebAudio sound engine (no audio files)
- `three.min.js` — three.js r128, bundled for offline use

Progress (coins, owned skins, language, quality, sensitivity) is saved in your browser under `fps.save.v2`.

## Debug helpers (optional)
- `?debug=1` exposes a read-only `window.__RA` snapshot plus hooks for automated tests.
- `?nolock=1` skips pointer lock and uses drag-to-look.
- `?touch=1` forces touch controls on a desktop.

Original code and 3D assets — inspired by the round-based duel format, but not a copy of any other game.
