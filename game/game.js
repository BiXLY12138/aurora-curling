"use strict";
/*
 * Aurora Curling — an original, fully offline curling game.
 * Pure physics/scoring/AI helpers are exported for Node tests;
 * the browser UI only starts when a DOM is present.
 */

const SHEET = {
  width: 520,
  height: 960,
  centerX: 260,
  houseY: 205,
  houseRadii: [118, 86, 54, 24], // 12ft, 8ft, 4ft, button (stylised)
  hogY: 330,
  backY: 72,
  hackY: 852,
  sideMargin: 42,
  stoneRadius: 17,
};
const STONES_PER_END = 8;
const BASE_FRICTION = 58;      // px/s^2 deceleration on unswept ice
const SWEPT_FRICTION = 34;     // sweeping warms the ice: stone runs farther
const RESTITUTION = 0.92;      // stone-on-stone bounciness
const STOP_SPEED = 4;          // px/s below which a stone is at rest

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

function createStone(team, x, y) {
  return {
    team,                       // "red" | "gold"
    x: x === undefined ? SHEET.centerX : x,
    y: y === undefined ? SHEET.hackY : y,
    vx: 0, vy: 0,
    spin: 0,                    // -1..1, sign = curl direction
    moving: false,
    out: false,
    id: Math.random().toString(36).slice(2, 9),
  };
}

/* Launch a stone: angleDeg 0 = straight up the sheet, power 0..100. */
function launch(stone, angleDeg, power, spin) {
  // Calibrated against BASE_FRICTION: ~62% weight draws to the house,
  // 100% is takeout weight that can run through and out the back.
  const speed = 150 + (clamp(power, 0, 100) / 100) * 230; // 150..380 px/s
  const rad = (angleDeg * Math.PI) / 180;
  stone.vx = Math.sin(rad) * speed;
  stone.vy = -Math.cos(rad) * speed;
  stone.spin = clamp(spin, -1, 1);
  stone.moving = true;
  stone.out = false;
  return stone;
}

function cloneStones(stones) {
  return stones.map((s) => Object.assign({}, s));
}

/*
 * Advance physics by dt seconds (fixed sub-steps internally).
 * opts.sweeping reduces friction for moving stones of opts.sweepTeam.
 * Returns event flags: { collided: bool, anyMoving: bool }.
 */
function stepPhysics(stones, dt, opts) {
  const options = opts || {};
  const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / sub;
  let collided = false;

  for (let step = 0; step < sub; step++) {
    for (const s of stones) {
      if (!s.moving || s.out) continue;
      const speed = Math.hypot(s.vx, s.vy);
      if (speed < STOP_SPEED) { s.vx = 0; s.vy = 0; s.moving = false; continue; }

      const swept = options.sweeping && s.team === options.sweepTeam;
      const friction = swept ? SWEPT_FRICTION : BASE_FRICTION;
      // Curl: lateral acceleration, strongest as the stone slows down.
      const curlAccel = s.spin * 26 * clamp(1 - speed / 700, 0.15, 1);
      const px = -s.vy / speed, py = s.vx / speed; // perpendicular unit vector
      s.vx += px * curlAccel * h;
      s.vy += py * curlAccel * h;

      const newSpeed = Math.max(0, speed - friction * h);
      const scale = speed > 0 ? newSpeed / speed : 0;
      s.vx *= scale; s.vy *= scale;
      s.x += s.vx * h;
      s.y += s.vy * h;

      // Out of play: side lines or fully past the back line.
      if (s.x < SHEET.sideMargin || s.x > SHEET.width - SHEET.sideMargin ||
          s.y < SHEET.backY - SHEET.stoneRadius) {
        s.out = true; s.moving = false; s.vx = 0; s.vy = 0;
      }
    }

    // Elastic collisions between equal-mass stones.
    for (let i = 0; i < stones.length; i++) {
      for (let j = i + 1; j < stones.length; j++) {
        const a = stones[i], b = stones[j];
        if (a.out || b.out) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const minD = SHEET.stoneRadius * 2;
        if (d === 0 || d >= minD) continue;
        const nx = dx / d, ny = dy / d;
        const overlap = (minD - d) / 2;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const along = rvx * nx + rvy * ny;
        if (along < 0) {
          const impulse = (-(1 + RESTITUTION) * along) / 2;
          a.vx -= impulse * nx; a.vy -= impulse * ny;
          b.vx += impulse * nx; b.vy += impulse * ny;
          a.moving = Math.hypot(a.vx, a.vy) >= STOP_SPEED;
          b.moving = Math.hypot(b.vx, b.vy) >= STOP_SPEED;
          collided = true;
        }
      }
    }
  }
  return { collided, anyMoving: stones.some((s) => s.moving && !s.out) };
}

/* Simulate a throw to rest on a clone; used by the AI and aim preview. */
function simulateThrow(stones, team, angleDeg, power, spin) {
  const sim = cloneStones(stones.filter((s) => !s.out));
  const stone = createStone(team);
  launch(stone, angleDeg, power, spin);
  sim.push(stone);
  let guard = 0;
  while (stepPhysics(sim, 1 / 60, {}).anyMoving && guard++ < 60 * 30) { /* run to rest */ }
  return sim;
}

/*
 * Real curling scoring: only the team holding shot stone (closest to the
 * button, inside the house) scores, one point per stone closer than the
 * opponent's best. Returns { red, gold, shotTeam }.
 */
function scoreEnd(stones) {
  const inHouse = stones
    .filter((s) => !s.out)
    .map((s) => ({ team: s.team, d: dist(s.x, s.y, SHEET.centerX, SHEET.houseY) }))
    .filter((s) => s.d <= SHEET.houseRadii[0] + SHEET.stoneRadius)
    .sort((a, b) => a.d - b.d);
  if (!inHouse.length) return { red: 0, gold: 0, shotTeam: null };
  const shotTeam = inHouse[0].team;
  const rivalBest = inHouse.find((s) => s.team !== shotTeam);
  const limit = rivalBest ? rivalBest.d : Infinity;
  const points = inHouse.filter((s) => s.team === shotTeam && s.d < limit).length;
  return shotTeam === "red"
    ? { red: points, gold: 0, shotTeam }
    : { red: 0, gold: points, shotTeam };
}

/* Position quality for `team`: rewards holding shot stone, punishes rivals. */
function evaluatePosition(stones, team) {
  const rival = team === "red" ? "gold" : "red";
  let value = 0;
  for (const s of stones) {
    if (s.out) continue;
    const d = dist(s.x, s.y, SHEET.centerX, SHEET.houseY);
    const closeness = Math.max(0, 1 - d / (SHEET.houseRadii[0] + 90));
    value += (s.team === team ? 1 : -1) * closeness * closeness * 100;
  }
  const score = scoreEnd(stones);
  value += (score[team] - score[rival]) * 160;
  return value;
}

/*
 * AI shot selection by search: simulate a grid of angle/power/spin
 * candidates on clones and keep the best resulting position.
 * Difficulty adds execution error after the search, like a human hand.
 */
function aiChooseShot(stones, team, difficulty, rng) {
  const random = rng || Math.random;
  let best = null;
  for (let angle = -9; angle <= 9; angle += 1.5) {
    for (let power = 46; power <= 92; power += 4.6) {
      for (const spin of [-0.55, 0, 0.55]) {
        const result = simulateThrow(stones, team, angle, power, spin);
        const value = evaluatePosition(result, team);
        if (!best || value > best.value) best = { angle, power, spin, value };
      }
    }
  }
  const error = difficulty === "champion" ? 0.25 : difficulty === "pro" ? 0.8 : 1.8;
  return {
    angle: best.angle + (random() * 2 - 1) * error,
    power: clamp(best.power + (random() * 2 - 1) * error * 2.2, 25, 100),
    spin: clamp(best.spin + (random() * 2 - 1) * error * 0.12, -1, 1),
  };
}

const api = {
  SHEET, STONES_PER_END, BASE_FRICTION, SWEPT_FRICTION,
  clamp, dist, createStone, launch, cloneStones,
  stepPhysics, simulateThrow, scoreEnd, evaluatePosition, aiChooseShot,
};
if (typeof module !== "undefined" && module.exports) module.exports = api;

/* ------------------------------------------------------------------ */
/* Browser UI                                                          */
/* ------------------------------------------------------------------ */
if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  const canvas = $("sheet");
  const ctx = canvas.getContext("2d");

  const state = {
    stones: [],
    scores: { red: 0, gold: 0 },
    end: 1,
    totalEnds: 4,
    thrown: { red: 0, gold: 0 },
    turn: "red",
    phase: "aim",           // aim | sliding | endDone | matchDone
    sweeping: false,
    sound: true,
    particles: [],
    trails: [],
    lastTime: 0,
    message: "",
  };

  const els = {
    aim: $("aim"), power: $("power"), spin: $("spin"),
    aimOut: $("aimOut"), powerOut: $("powerOut"), spinOut: $("spinOut"),
    powerMeter: $("powerMeter"),
    throwBtn: $("throwBtn"), sweepBtn: $("sweepBtn"),
    mode: $("mode"), difficulty: $("difficulty"), ends: $("ends"),
    restartBtn: $("restartBtn"), soundBtn: $("soundBtn"),
    redScore: $("redScore"), goldScore: $("goldScore"),
    redStones: $("redStones"), goldStones: $("goldStones"),
    redName: $("redName"), goldName: $("goldName"),
    endLabel: $("endLabel"), turnLabel: $("turnLabel"),
    message: $("message"), banner: $("banner"),
  };

  let audioCtx = null;
  function tone(freq, dur, type, gain) {
    if (!state.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = type || "sine";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(gain || 0.05, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
      osc.connect(g).connect(audioCtx.destination);
      osc.start(); osc.stop(audioCtx.currentTime + dur);
    } catch (e) { /* sound is optional */ }
  }

  function isAiTurn() {
    return els.mode.value === "ai" && state.turn === "gold" && state.phase === "aim";
  }
  function teamName(team) {
    if (els.mode.value === "2p") return team === "red" ? "Player 1 (Red)" : "Player 2 (Gold)";
    return team === "red" ? "You" : "Aurora AI";
  }

  function showBanner(text, ms) {
    els.banner.textContent = text;
    els.banner.classList.add("show");
    setTimeout(() => els.banner.classList.remove("show"), ms || 1900);
  }
  function say(text) { state.message = text; els.message.textContent = text; }

  function resetEnd(firstTeam) {
    state.stones = [];
    state.thrown = { red: 0, gold: 0 };
    state.turn = firstTeam;
    state.phase = "aim";
    state.particles = [];
    state.trails = [];
    updateHud();
    maybeAiThrow();
  }
  function resetMatch() {
    state.scores = { red: 0, gold: 0 };
    state.end = 1;
    state.totalEnds = parseInt(els.ends.value, 10);
    els.redName.textContent = els.mode.value === "2p" ? "Player 1" : "You";
    els.goldName.textContent = els.mode.value === "2p" ? "Player 2" : "Aurora AI";
    say("New match. Red throws first — the dotted line previews your line, weight decides where it stops.");
    resetEnd("red");
  }

  function updateHud() {
    els.redScore.textContent = state.scores.red;
    els.goldScore.textContent = state.scores.gold;
    els.redStones.textContent = (STONES_PER_END - state.thrown.red) + " stones left";
    els.goldStones.textContent = (STONES_PER_END - state.thrown.gold) + " stones left";
    els.endLabel.textContent = "End " + Math.min(state.end, state.totalEnds) + " / " + state.totalEnds;
    els.turnLabel.textContent =
      state.phase === "matchDone" ? "Match over" :
      state.phase === "sliding" ? "Stone sliding…" :
      teamName(state.turn) + " to throw";
    const humanAim = state.phase === "aim" && !isAiTurn();
    els.throwBtn.disabled = !humanAim;
    els.aim.disabled = els.power.disabled = els.spin.disabled = !humanAim;
    els.sweepBtn.disabled = state.phase !== "sliding";
  }

  function throwStone(angle, power, spin) {
    const stone = createStone(state.turn);
    launch(stone, angle, power, spin);
    state.stones.push(stone);
    state.thrown[state.turn]++;
    state.phase = "sliding";
    state.trails.push({ team: state.turn, points: [] });
    tone(180, 0.18, "triangle", 0.06);
    updateHud();
  }

  function maybeAiThrow() {
    if (!isAiTurn()) return;
    updateHud();
    say("Aurora AI is reading the ice…");
    setTimeout(() => {
      if (!isAiTurn()) return;
      const shot = aiChooseShot(state.stones, "gold", els.difficulty.value);
      els.aim.value = shot.angle.toFixed(1);
      els.power.value = Math.round(shot.power);
      els.spin.value = Math.round(shot.spin * 100);
      syncOutputs();
      throwStone(shot.angle, shot.power, shot.spin);
    }, 650);
  }

  function finishThrow() {
    state.sweeping = false;
    els.sweepBtn.classList.remove("active");
    const done = state.thrown.red >= STONES_PER_END && state.thrown.gold >= STONES_PER_END;
    if (done) return finishEnd();
    state.turn = state.turn === "red" ? "gold" : "red";
    state.phase = "aim";
    const live = scoreEnd(state.stones);
    say(live.shotTeam
      ? teamName(live.shotTeam) + " currently holds shot stone (" +
        (live.red || live.gold) + " counting). " + teamName(state.turn) + " to throw."
      : "Nobody is counting yet. " + teamName(state.turn) + " to throw.");
    updateHud();
    maybeAiThrow();
  }

  function finishEnd() {
    const result = scoreEnd(state.stones);
    state.scores.red += result.red;
    state.scores.gold += result.gold;
    const label = result.shotTeam
      ? teamName(result.shotTeam) + " scores " + (result.red || result.gold) +
        " in end " + state.end + "."
      : "Blank end — nobody scores.";
    showBanner(label);
    tone(result.shotTeam ? 660 : 330, 0.35, "sine", 0.06);
    if (state.end >= state.totalEnds) {
      state.phase = "matchDone";
      const winner = state.scores.red === state.scores.gold
        ? "Match drawn " + state.scores.red + "–" + state.scores.gold + "."
        : teamName(state.scores.red > state.scores.gold ? "red" : "gold") +
          " wins " + Math.max(state.scores.red, state.scores.gold) + "–" +
          Math.min(state.scores.red, state.scores.gold) + "!";
      say(label + " " + winner + " Press Restart match to play again.");
      setTimeout(() => showBanner(winner, 3200), 2000);
      updateHud();
      return;
    }
    state.end++;
    // Hammer: the side that did not score throws last, i.e. other side starts.
    const starter = result.shotTeam === "red" ? "red" : result.shotTeam === "gold" ? "gold" : state.turn;
    say(label + " End " + state.end + " begins.");
    setTimeout(() => resetEnd(starter), 2100);
    state.phase = "endDone";
    updateHud();
  }

  /* ---------------- drawing ---------------- */
  function drawSheet() {
    const W = SHEET.width, H = SHEET.height;
    const ice = ctx.createLinearGradient(0, 0, 0, H);
    ice.addColorStop(0, "#f4faff"); ice.addColorStop(0.55, "#e2f0fb"); ice.addColorStop(1, "#cfe6f7");
    ctx.fillStyle = ice; ctx.fillRect(0, 0, W, H);

    // Pebble texture + aurora sheen (all procedural, no images).
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    for (let i = 0; i < 260; i++) {
      const x = (i * 137.5) % W, y = (i * 89.3) % H;
      ctx.beginPath(); ctx.arc(x, y, 1.4, 0, Math.PI * 2); ctx.fill();
    }
    const sheen = ctx.createLinearGradient(0, 0, W, H);
    sheen.addColorStop(0, "rgba(46,196,182,0.10)");
    sheen.addColorStop(0.5, "rgba(124,93,250,0.06)");
    sheen.addColorStop(1, "rgba(46,196,182,0.10)");
    ctx.fillStyle = sheen; ctx.fillRect(0, 0, W, H);

    // Side boards.
    ctx.fillStyle = "#155e9c";
    ctx.fillRect(0, 0, SHEET.sideMargin - 14, H);
    ctx.fillRect(W - SHEET.sideMargin + 14, 0, SHEET.sideMargin - 14, H);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = "800 13px system-ui, sans-serif";
    ctx.save();
    ctx.translate(19, H / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = "center";
    ctx.fillText("A U R O R A   C U R L I N G", 0, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(W - 19, H / 2); ctx.rotate(Math.PI / 2); ctx.textAlign = "center";
    ctx.fillText("A U R O R A   C U R L I N G", 0, 0);
    ctx.restore();

    // House rings.
    const ringColors = ["#2f7fc4", "#ffffff", "#d63a4e", "#ffffff"];
    SHEET.houseRadii.forEach((r, i) => {
      ctx.beginPath();
      ctx.arc(SHEET.centerX, SHEET.houseY, r, 0, Math.PI * 2);
      ctx.fillStyle = ringColors[i]; ctx.fill();
      ctx.strokeStyle = "rgba(16,35,59,0.25)"; ctx.lineWidth = 1.5; ctx.stroke();
    });
    ctx.beginPath();
    ctx.arc(SHEET.centerX, SHEET.houseY, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#10233b"; ctx.fill();

    // Lines: centre, tee, hog, back, hack.
    ctx.strokeStyle = "rgba(21,94,156,0.55)"; ctx.lineWidth = 2;
    line(SHEET.centerX, 40, SHEET.centerX, H - 40);
    line(SHEET.sideMargin, SHEET.houseY, W - SHEET.sideMargin, SHEET.houseY);
    ctx.strokeStyle = "#d63a4e"; ctx.lineWidth = 5;
    line(SHEET.sideMargin, SHEET.hogY, W - SHEET.sideMargin, SHEET.hogY);
    ctx.fillStyle = "#d63a4e"; ctx.font = "700 11px system-ui, sans-serif"; ctx.textAlign = "left";
    ctx.fillText("HOG LINE", SHEET.sideMargin + 4, SHEET.hogY - 8);
    ctx.strokeStyle = "rgba(16,35,59,0.5)"; ctx.lineWidth = 2;
    line(SHEET.sideMargin, SHEET.backY, W - SHEET.sideMargin, SHEET.backY);
    ctx.fillStyle = "rgba(16,35,59,0.65)";
    ctx.fillText("BACK LINE", SHEET.sideMargin + 4, SHEET.backY - 8);
    // Hack.
    ctx.fillStyle = "#10233b";
    ctx.fillRect(SHEET.centerX - 26, SHEET.hackY + 14, 52, 8);
  }
  function line(x1, y1, x2, y2) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  function drawStone(s, ghost) {
    const r = SHEET.stoneRadius;
    ctx.save();
    if (ghost) ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.ellipse(s.x + 3, s.y + 5, r, r * 0.92, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(16,35,59,0.22)"; ctx.fill();
    const body = ctx.createRadialGradient(s.x - 6, s.y - 7, 3, s.x, s.y, r);
    body.addColorStop(0, "#fdfdfd"); body.addColorStop(0.65, "#cfd8e3"); body.addColorStop(1, "#8fa3b8");
    ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.fillStyle = body; ctx.fill();
    ctx.strokeStyle = "rgba(16,35,59,0.35)"; ctx.lineWidth = 1.2; ctx.stroke();
    // Coloured handle ring + grip, rotated by travel/spin for life.
    const color = s.team === "red" ? "#d63a4e" : "#e8a812";
    ctx.beginPath(); ctx.arc(s.x, s.y, r * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    const rot = Math.atan2(s.vy, s.vx) + (s.spin || 0) * 1.2;
    ctx.save();
    ctx.translate(s.x, s.y); ctx.rotate(isFinite(rot) ? rot : 0);
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.fillRect(-r * 0.48, -3, r * 0.96, 6);
    ctx.restore();
    ctx.beginPath(); ctx.arc(s.x, s.y, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = "#10233b"; ctx.fill();
    ctx.restore();
  }

  function drawAimPreview() {
    if (state.phase !== "aim" || isAiTurn()) return;
    const angle = parseFloat(els.aim.value);
    const power = parseFloat(els.power.value);
    const spin = parseFloat(els.spin.value) / 100;
    // Preview the true simulated path (without collisions) as dots.
    const ghost = createStone(state.turn);
    launch(ghost, angle, power, spin);
    const path = [];
    let guard = 0;
    while (ghost.moving && guard++ < 60 * 20) {
      stepPhysics([ghost], 1 / 60, {});
      if (guard % 4 === 0) path.push({ x: ghost.x, y: ghost.y });
    }
    ctx.save();
    path.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.4 - Math.min(2, i * 0.03), 0, Math.PI * 2);
      ctx.fillStyle = "rgba(14,124,134," + (0.75 - i * 0.012) + ")";
      ctx.fill();
    });
    if (!ghost.out) drawStone(ghost, true);
    ctx.restore();
    drawStone(createStone(state.turn), false);
  }

  function draw() {
    drawSheet();
    // Trails of thrown stones.
    for (const trail of state.trails) {
      ctx.save();
      ctx.strokeStyle = trail.team === "red" ? "rgba(214,58,78,0.30)" : "rgba(232,168,18,0.38)";
      ctx.lineWidth = 5; ctx.lineCap = "round";
      ctx.beginPath();
      trail.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
      ctx.restore();
    }
    drawAimPreview();
    for (const s of state.stones) if (!s.out) drawStone(s, false);
    // Ice spray particles.
    for (const p of state.particles) {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255," + p.life + ")"; ctx.fill();
    }
    // Sweeping indicator.
    if (state.phase === "sliding" && state.sweeping) {
      ctx.save();
      ctx.fillStyle = "rgba(14,124,134,0.92)";
      ctx.font = "800 20px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText("SWEEP! SWEEP!", SHEET.width / 2, SHEET.height - 34);
      ctx.restore();
    }
  }

  /* ---------------- main loop ---------------- */
  function frame(now) {
    const dt = Math.min(0.033, state.lastTime ? (now - state.lastTime) / 1000 : 0.016);
    state.lastTime = now;
    if (state.phase === "sliding") {
      const events = stepPhysics(state.stones, dt, {
        sweeping: state.sweeping,
        sweepTeam: state.turn,
      });
      if (events.collided) tone(920, 0.07, "square", 0.028);
      const active = state.stones[state.stones.length - 1];
      const trail = state.trails[state.trails.length - 1];
      if (active && trail && active.moving) {
        trail.points.push({ x: active.x, y: active.y });
        if (trail.points.length > 220) trail.points.shift();
        for (let i = 0; i < (state.sweeping ? 5 : 2); i++) {
          state.particles.push({
            x: active.x + (Math.random() - 0.5) * 26,
            y: active.y + 12 + Math.random() * 10,
            r: 1 + Math.random() * 2.4,
            life: 0.75,
          });
        }
      }
      if (!events.anyMoving) finishThrow();
    }
    state.particles = state.particles.filter((p) => (p.life -= dt * 1.6) > 0);
    draw();
    requestAnimationFrame(frame);
  }

  /* ---------------- input ---------------- */
  function syncOutputs() {
    els.aimOut.textContent = parseFloat(els.aim.value).toFixed(1) + "°";
    els.powerOut.textContent = els.power.value + "%";
    els.powerMeter.style.width = els.power.value + "%";
    const spin = parseInt(els.spin.value, 10);
    els.spinOut.textContent = spin === 0 ? "straight" : (spin > 0 ? "curls right " : "curls left ") + Math.abs(spin);
  }
  [els.aim, els.power, els.spin].forEach((el) => el.addEventListener("input", syncOutputs));

  els.throwBtn.addEventListener("click", () => {
    if (state.phase !== "aim" || isAiTurn()) return;
    throwStone(parseFloat(els.aim.value), parseFloat(els.power.value), parseFloat(els.spin.value) / 100);
  });

  function setSweep(on) {
    state.sweeping = on && state.phase === "sliding";
    els.sweepBtn.classList.toggle("active", state.sweeping);
  }
  els.sweepBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); setSweep(true); });
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) =>
    els.sweepBtn.addEventListener(ev, () => setSweep(false)));

  // Drag on the ice to aim: horizontal drag = angle, vertical = weight.
  let dragging = null;
  canvas.addEventListener("pointerdown", (e) => {
    if (state.phase !== "aim" || isAiTurn()) return;
    dragging = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = SHEET.width / rect.width;
    const dx = (e.clientX - dragging.x) * scaleX;
    const dy = (dragging.y - e.clientY) * (SHEET.height / rect.height);
    els.aim.value = clamp(dx / 14, -14, 14).toFixed(1);
    els.power.value = Math.round(clamp(56 + dy / 5, 25, 100));
    syncOutputs();
  });
  ["pointerup", "pointercancel"].forEach((ev) =>
    canvas.addEventListener(ev, () => { dragging = null; }));

  document.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      e.preventDefault();
      if (state.phase === "aim" && !isAiTurn()) els.throwBtn.click();
    } else if (e.key === "ArrowLeft") { els.aim.value = clamp(parseFloat(els.aim.value) - 0.4, -14, 14); syncOutputs(); }
    else if (e.key === "ArrowRight") { els.aim.value = clamp(parseFloat(els.aim.value) + 0.4, -14, 14); syncOutputs(); }
    else if (e.key === "ArrowUp") { els.power.value = clamp(parseFloat(els.power.value) + 2, 25, 100); syncOutputs(); }
    else if (e.key === "ArrowDown") { els.power.value = clamp(parseFloat(els.power.value) - 2, 25, 100); syncOutputs(); }
    else if (e.key.toLowerCase() === "s") setSweep(true);
  });
  document.addEventListener("keyup", (e) => {
    if (e.key.toLowerCase() === "s") setSweep(false);
  });

  els.restartBtn.addEventListener("click", resetMatch);
  [els.mode, els.ends].forEach((el) => el.addEventListener("change", resetMatch));
  els.soundBtn.addEventListener("click", () => {
    state.sound = !state.sound;
    els.soundBtn.textContent = "Sound: " + (state.sound ? "on" : "off");
    els.soundBtn.setAttribute("aria-pressed", String(state.sound));
  });

  syncOutputs();
  resetMatch();
  requestAnimationFrame(frame);
}
