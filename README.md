# Aurora Curling

A complete, original curling game that runs fully offline in the browser.
No downloads, no CDN, no backend, no external images or fonts — open
`index.html` and play.

![Aiming the first stone](screenshots/screenshot-1-aiming.png)

## How to play

You (Red) face the Aurora AI (Gold), or switch to two-player same-screen.
Each side throws **8 stones per end**, alternating, over 2, 4 or 6 ends.

1. **Aim** — drag on the ice, use the Aim slider, or ←/→ arrow keys.
   The dotted line previews the stone's true simulated path, including curl.
2. **Weight** — the power slider (or ↑/↓). Around 56% draws to the house;
   85%+ is takeout weight that can run out the back.
3. **Curl** — spin bends the stone sideways, most strongly as it slows.
4. **Throw** — button or Space.
5. **Sweep** — hold the sweep button (or the S key) while your stone
   slides: warmed ice means less friction, so the stone runs farther
   and straighter. Timing a sweep is how you rescue a light throw.

### Scoring (real curling rules)

Only the side with the stone **closest to the button** scores — one point
for every one of its stones that sits closer than the opponent's best,
inside the house. Stones that cross the side lines or the back line are
removed. The side that did not score keeps the hammer (throws last) in
the next end. Highest total after the final end wins; draws are possible.

![Mid-end battle](screenshots/screenshot-2-mid-end.png)
![Scoring an end](screenshots/screenshot-3-scoring.png)

## The AI

Aurora AI does not use scripted shots. For every throw it **searches**:
it simulates a grid of angle × weight × spin candidates through the same
physics engine the player uses, scores each resulting position (shot
stone, counting stones, guards), and plays the best. Difficulty
(Club / Pro / Champion) adds human-like execution error after the search,
so Champion is close to optimal and Club occasionally misses.

## Technical notes

- `index.html` + `style.css` + `game.js` — zero dependencies, works from
  `file://` with no network. `main.ts` exposes the same engine with types.
- Physics: fixed-substep integration (240 Hz), ice friction, spin-induced
  lateral curl that grows as speed drops, elastic equal-mass stone
  collisions with positional separation, out-of-play removal.
- The aim preview and the AI share the exact `simulateThrow` code path
  with live play, so what you preview is what the ice does.
- All artwork is procedural (Canvas gradients, pebble texture, aurora
  sheen, drawn stones); sound is synthesized with WebAudio. Nothing is
  loaded from anywhere.
- Pure helpers (`stepPhysics`, `scoreEnd`, `aiChooseShot`, …) are
  exported for Node, with logic tests in `test/physics.test.js`:

```sh
node --check game.js
node test/physics.test.js
```

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page, controls, scoreboard |
| `style.css` | Layout and panel styling |
| `game.js` | Physics, scoring, AI search, Canvas rendering, input |
| `main.ts` | Typed entry point re-exporting the engine |
| `test/physics.test.js` | Node logic tests (friction, curl, collisions, scoring, AI) |
| `screenshots/` | Gameplay screenshots |

## License

MIT — see `LICENSE`.
