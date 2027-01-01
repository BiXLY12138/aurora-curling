# Aurora Curling

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/BiXLY12138/aurora-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/BiXLY12138/aurora-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

Built for the [make.fun bounty](https://make.fun/bounty/best-curling-game-20261228-2125).


A complete curling game that runs entirely offline in the browser — no
downloads, no external assets, no build step. Open `game/index.html` and play,
or serve the folder:

```sh
node main.ts serve        # http://localhost:8321/
node main.ts dossier      # pack game/ + screenshots/ into dossier.json
node test/physics.test.js # physics and scoring tests
```

## The game

You (red) face the Aurora AI (gold) over 2, 4 or 8 ends, eight stones per
side per end, alternating throws. A same-screen two-player mode is included.

- **Aim, weight, curl** — three sliders, drag-on-ice aiming, and a dotted
  preview of the stone's predicted path, collisions included.
- **Real physics** — ice friction, spin that bends the stone harder as it
  slows, elastic stone-on-stone collisions, wall bounces, hog-line and
  back-line removals. Simulated at 240 Hz with substeps.
- **Sweeping** — hold the sweep button (or `S`) while a stone slides to make
  it run farther and curl less, just like warming the pebble.
- **Real scoring** — only the side holding the closest stone to the button
  scores, one point per stone inside the opponent's best. Blank ends, hammer
  passing to the side that did not score, match result at the end.
- **Three AI levels** — Rookie, Club and Pro differ in aim/weight error. The
  AI draws to the button, guards its counters, and plays takeouts when you
  are counting.
- **Original art** — the sheet, house, stones and aurora backdrop are drawn
  in code on a canvas; sounds are tiny WebAudio blips. Zero external files.

## Controls

| Input | Action |
| --- | --- |
| Drag on ice | Set aim and weight |
| ← / → | Fine aim |
| ↑ / ↓ | Fine weight |
| Space | Throw |
| Hold `S` or sweep button | Sweep the sliding stone |

## Layout

- `game/index.html`, `game/style.css`, `game/game.js` — the whole game;
  `game.js` also exports its physics core for Node.
- `main.ts` — entry point: builds the entry dossier via the vendored
  `vendor/makefun-game.ts`, or serves `game/` for a playtest.
- `test/physics.test.js` — dependency-free tests for friction, curl,
  collisions, sweeping and scoring.
- `screenshots/` — real captures of the running game.

## Strategy notes

- A draw weight of about 80% stops near the button on clean ice; add curl
  and aim off-line to bend around a guard.
- With hammer, blanking an end keeps last stone — sometimes worth more than
  a single point.
- Sweep early to hold the line, late to stretch the stone the last metre.

## License

MIT — see `LICENSE`.
