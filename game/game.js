'use strict';
/*
 * Aurora Curling — an original, dependency-free curling game.
 * Physics core (also exported for the Node test suite):
 *   - linear ice friction, reduced while sweeping
 *   - curl: lateral acceleration from spin, growing as the stone slows
 *   - elastic stone-on-stone collisions with a little energy loss
 *   - real curling scoring: only the closest stone's side scores
 */

const SHEET = {
  width: 520,
  height: 760,
  wallLeft: 38,
  wallRight: 482,
  backLineY: 54,
  hogLineY: 302,
  hackY: 678,
  centreX: 260,
  houseY: 150,
  houseRadius: 96,
  stoneRadius: 14,
};

const PHYSICS = {
  friction: 118,        // px/s^2 deceleration on unswept ice
  sweptFriction: 74,    // sweeping warms the ice: the stone runs farther
  curlAccel: 30,        // max lateral px/s^2 at full spin, low speed
  restitution: 0.92,    // stone-on-stone bounciness
  wallRestitution: 0.55,
  stopSpeed: 4,         // below this a stone is considered at rest
};

function speedForWeight(weight) {
  // Slider 30..100 -> launch speed px/s. Weight ~80 draws to the button.
  return 180 + weight * 2.2;
}

function weightForSpeed(speed) {
  return (speed - 180) / 2.2;
}

function createStone(team, x, y) {
  return {
    team, x, y,
    vx: 0, vy: 0,
    spin: 0,          // -1 (curls left) .. 1 (curls right)
    angle: 0,         // handle rotation, purely visual
    moving: false,
    removed: false,
    trail: [],
  };
}

function launch(stone, aimDeg, weight, curl) {
  const speed = speedForWeight(weight);
  const rad = (aimDeg * Math.PI) / 180;
  stone.x = SHEET.centreX;
  stone.y = SHEET.hackY;
  stone.vx = Math.sin(rad) * speed;
  stone.vy = -Math.cos(rad) * speed;
  stone.spin = Math.max(-1, Math.min(1, curl / 100));
  stone.moving = true;
  stone.removed = false;
  stone.trail = [];
  return stone;
}

function stepStone(stone, dt, sweeping) {
  if (!stone.moving || stone.removed) return;
  const speed = Math.hypot(stone.vx, stone.vy);
  if (speed <= PHYSICS.stopSpeed) {
    stone.vx = 0; stone.vy = 0; stone.moving = false;
    return;
  }
  const ux = stone.vx / speed;
  const uy = stone.vy / speed;

  // Curl: spin bends the path sideways; the bend bites harder as the
  // stone slows, which is how real curl behaves on pebble ice.
  const curlFactor = Math.max(0, 1 - speed / 460);
  const sweptDamp = sweeping ? 0.45 : 1;
  const lateral = stone.spin * PHYSICS.curlAccel * curlFactor * sweptDamp;
  stone.vx += -uy * lateral * dt;
  stone.vy += ux * lateral * dt;

  // Friction opposes travel; sweeping lowers it.
  const friction = sweeping ? PHYSICS.sweptFriction : PHYSICS.friction;
  const newSpeed = Math.max(0, speed - friction * dt);
  const scale = speed > 0 ? newSpeed / speed : 0;
  stone.vx *= scale;
  stone.vy *= scale;

  stone.x += stone.vx * dt;
  stone.y += stone.vy * dt;
  stone.angle += stone.spin * dt * 2.4;

  // Side walls: a gentle bounce keeps stones in play on this sheet.
  const r = SHEET.stoneRadius;
  if (stone.x < SHEET.wallLeft + r) {
    stone.x = SHEET.wallLeft + r;
    stone.vx = Math.abs(stone.vx) * PHYSICS.wallRestitution;
  } else if (stone.x > SHEET.wallRight - r) {
    stone.x = SHEET.wallRight - r;
    stone.vx = -Math.abs(stone.vx) * PHYSICS.wallRestitution;
  }

  // Through the house and out the back, or off the near end: removed.
  if (stone.y < SHEET.backLineY - r || stone.y > SHEET.height - 6) {
    stone.removed = true;
    stone.moving = false;
    stone.vx = 0; stone.vy = 0;
  }
}

function resolveCollisions(stones) {
  const r = SHEET.stoneRadius;
  const minDist = r * 2;
  let hits = 0;
  for (let i = 0; i < stones.length; i++) {
    const a = stones[i];
    if (a.removed) continue;
    for (let j = i + 1; j < stones.length; j++) {
      const b = stones[j];
      if (b.removed) continue;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      if (dist === 0) { dx = 0.01; dy = 0; dist = 0.01; }
      if (dist >= minDist) continue;

      const nx = dx / dist;
      const ny = dy / dist;
      // Separate overlapping stones evenly.
      const overlap = (minDist - dist) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap;
      b.x += nx * overlap; b.y += ny * overlap;

      // Equal-mass elastic exchange along the contact normal.
      const relNormal = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (relNormal < 0) {
        const impulse = (-(1 + PHYSICS.restitution) / 2) * relNormal;
        a.vx -= impulse * nx; a.vy -= impulse * ny;
        b.vx += impulse * nx; b.vy += impulse * ny;
        a.moving = Math.hypot(a.vx, a.vy) > PHYSICS.stopSpeed;
        b.moving = Math.hypot(b.vx, b.vy) > PHYSICS.stopSpeed;
        hits++;
      }
    }
  }
  return hits;
}

function stepPhysics(stones, dt, sweeping) {
  for (const stone of stones) stepStone(stone, dt, sweeping);
  return resolveCollisions(stones);
}

function distanceToButton(stone) {
  return Math.hypot(stone.x - SHEET.centreX, stone.y - SHEET.houseY);
}

function inHouse(stone) {
  return !stone.removed && distanceToButton(stone) <= SHEET.houseRadius + SHEET.stoneRadius;
}

/*
 * Real scoring: find the closest stone in the house; its side scores one
 * point per stone closer than the opponent's best. Blank end scores 0-0.
 */
function scoreEnd(stones) {
  const counting = stones.filter(inHouse)
    .map((s) => ({ team: s.team, dist: distanceToButton(s) }))
    .sort((p, q) => p.dist - q.dist);
  if (counting.length === 0) return { team: -1, points: 0, counting: [] };
  const winner = counting[0].team;
  const opponentBest = counting.find((c) => c.team !== winner);
  const limit = opponentBest ? opponentBest.dist : Infinity;
  const points = counting.filter((c) => c.team === winner && c.dist < limit).length;
  return { team: winner, points, counting };
}

function anyMoving(stones) {
  return stones.some((s) => s.moving && !s.removed);
}

/* ------------------------------------------------------------------ */
/* Browser game (skipped under Node, where only the physics is used)  */
/* ------------------------------------------------------------------ */

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('rink');
  const ctx = canvas.getContext('2d');

  const AI_ERROR = {
    rookie: { aim: 2.6, weight: 9, curl: 45 },
    club: { aim: 1.4, weight: 5, curl: 30 },
    pro: { aim: 0.65, weight: 2.4, curl: 16 },
  };

  const state = {
    stones: [],
    thrown: [0, 0],       // stones delivered this end, per team
    scores: [0, 0],
    end: 1,
    endsTotal: 4,
    turn: 0,              // team to throw: 0 = red, 1 = gold
    hammer: 1,            // team throwing last this end
    phase: 'aim',         // aim | sliding | end-over | match-over
    sweeping: false,
    sound: true,
    lastDelivered: null,
  };

  let audioCtx = null;
  function beep(freq, dur, gain) {
    if (!state.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const amp = audioCtx.createGain();
      osc.frequency.value = freq;
      amp.gain.setValueAtTime(gain, audioCtx.currentTime);
      amp.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
      osc.connect(amp).connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + dur);
    } catch (err) { /* sound is decoration; never break the game */ }
  }

  function teamName(team) {
    if ($('mode').value === '2p') return team === 0 ? 'Red' : 'Gold';
    return team === 0 ? 'You' : 'Aurora AI';
  }

  function isHumanTurn() {
    return $('mode').value === '2p' || state.turn === 0;
  }

  function sliderValues() {
    return {
      aim: parseFloat($('aim').value),
      weight: parseFloat($('weight').value),
      curl: parseFloat($('curl').value),
    };
  }

  function syncOutputs() {
    const v = sliderValues();
    $('aim-out').textContent = v.aim.toFixed(1) + '°';
    $('weight-out').textContent = Math.round(v.weight) + '%';
    $('weight-fill').style.width = v.weight + '%';
    $('curl-out').textContent =
      v.curl === 0 ? 'straight'
        : v.curl > 0 ? 'curls right ' + Math.round(v.curl)
          : 'curls left ' + Math.round(-v.curl);
  }

  function refreshPanel() {
    $('name-a').textContent = teamName(0);
    $('name-b').textContent = teamName(1);
    $('score-a').textContent = state.scores[0];
    $('score-b').textContent = state.scores[1];
    $('stones-a').textContent = (8 - state.thrown[0]) + ' stones left';
    $('stones-b').textContent = (8 - state.thrown[1]) + ' stones left';
    $('end-label').textContent = 'End ' + state.end + ' / ' + state.endsTotal;
    document.querySelector('.team-a').classList.toggle('turn', state.turn === 0 && state.phase === 'aim');
    document.querySelector('.team-b').classList.toggle('turn', state.turn === 1 && state.phase === 'aim');

    const label = $('turn-label');
    if (state.phase === 'match-over') label.textContent = 'Match over';
    else if (state.phase === 'sliding') label.textContent = 'Stone sliding…';
    else if (state.phase === 'end-over') label.textContent = 'End complete';
    else label.textContent = isHumanTurn()
      ? (teamName(state.turn) === 'You' ? 'Your throw' : teamName(state.turn) + ' to throw')
      : 'Aurora AI is thinking…';

    $('throw').disabled = state.phase !== 'aim' || !isHumanTurn();
    $('sweep').disabled = state.phase !== 'sliding';
  }

  function showBanner(text, ms) {
    const banner = $('banner');
    banner.textContent = text;
    banner.hidden = false;
    if (ms) setTimeout(() => { banner.hidden = true; }, ms);
  }

  function resetEnd() {
    state.stones = [];
    state.thrown = [0, 0];
    state.turn = state.hammer === 0 ? 1 : 0; // non-hammer throws first
    state.phase = 'aim';
    state.lastDelivered = null;
    $('last-shot').textContent = 'No stones thrown yet this end.';
    refreshPanel();
    maybeAiThrow();
  }

  function restartMatch() {
    state.scores = [0, 0];
    state.end = 1;
    state.endsTotal = parseInt($('ends').value, 10);
    state.hammer = 1;
    $('banner').hidden = true;
    resetEnd();
  }

  function deliver(aim, weight, curl) {
    const stone = createStone(state.turn, SHEET.centreX, SHEET.hackY);
    launch(stone, aim, weight, curl);
    state.stones.push(stone);
    state.thrown[state.turn]++;
    state.lastDelivered = stone;
    state.phase = 'sliding';
    beep(180, 0.18, 0.05);
    refreshPanel();
  }

  function gauss() {
    let u = 0; let v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function aiPlan() {
    const err = AI_ERROR[$('level').value];
    const mine = state.stones.filter((s) => s.team === 1 && inHouse(s));
    const theirs = state.stones.filter((s) => s.team === 0 && inHouse(s))
      .sort((a, b) => distanceToButton(a) - distanceToButton(b));

    let targetX = SHEET.centreX;
    let targetY = SHEET.houseY;
    let extraSpeed = 1.0;
    if (theirs.length && (!mine.length || distanceToButton(theirs[0]) < Math.min(...mine.map(distanceToButton)))) {
      // Takeout: hit the opponent's counting stone with extra weight.
      targetX = theirs[0].x;
      targetY = theirs[0].y;
      extraSpeed = 1.22;
    } else if (mine.length) {
      // Guard the house in front of our counter.
      targetY = SHEET.houseY + SHEET.houseRadius + 34;
      targetX = SHEET.centreX + (Math.random() * 60 - 30);
    }

    const dx = targetX - SHEET.centreX;
    const dy = SHEET.hackY - targetY;
    const dist = Math.hypot(dx, dy);
    const neededSpeed = Math.sqrt(2 * PHYSICS.friction * dist) * extraSpeed;
    return {
      aim: (Math.atan2(dx, dy) * 180) / Math.PI + gauss() * err.aim,
      weight: Math.max(30, Math.min(100, weightForSpeed(neededSpeed) + gauss() * err.weight)),
      curl: Math.max(-100, Math.min(100, gauss() * err.curl)),
    };
  }

  function maybeAiThrow() {
    if (state.phase !== 'aim' || isHumanTurn()) return;
    setTimeout(() => {
      if (state.phase !== 'aim' || isHumanTurn()) return;
      const plan = aiPlan();
      $('aim').value = plan.aim;
      $('weight').value = plan.weight;
      $('curl').value = plan.curl;
      syncOutputs();
      setTimeout(() => {
        if (state.phase === 'aim' && !isHumanTurn()) deliver(plan.aim, plan.weight, plan.curl);
      }, 450);
    }, 650);
  }

  function settleEnd() {
    // A delivered stone that never crossed the hog line is removed.
    const d = state.lastDelivered;
    if (d && !d.removed && d.y > SHEET.hogLineY) {
      d.removed = true;
      $('last-shot').textContent = teamName(d.team) + ' hogged it — stone removed.';
    } else if (d && !d.removed) {
      const dist = Math.round(distanceToButton(d));
      $('last-shot').textContent = inHouse(d)
        ? teamName(d.team) + ' sits ' + dist + 'px from the button.'
        : teamName(d.team) + ' finishes outside the house.';
    }

    const thrownTotal = state.thrown[0] + state.thrown[1];
    if (thrownTotal < 16) {
      state.turn = state.turn === 0 ? 1 : 0;
      state.phase = 'aim';
      refreshPanel();
      maybeAiThrow();
      return;
    }

    state.phase = 'end-over';
    const result = scoreEnd(state.stones);
    if (result.team >= 0) {
      state.scores[result.team] += result.points;
      state.hammer = result.team === 0 ? 1 : 0; // scored side loses hammer
      showBanner(teamName(result.team) + ' scores ' + result.points + ' in end ' + state.end + '.', 2600);
    } else {
      showBanner('Blank end — no score.', 2600);
    }
    refreshPanel();

    setTimeout(() => {
      if (state.end >= state.endsTotal) {
        state.phase = 'match-over';
        const [a, b] = state.scores;
        showBanner(a === b
          ? 'Match tied ' + a + ' : ' + b + '.'
          : teamName(a > b ? 0 : 1) + ' wins ' + Math.max(a, b) + ' : ' + Math.min(a, b) + '!', 0);
        refreshPanel();
      } else {
        state.end++;
        resetEnd();
      }
    }, 2800);
  }

  /* ------------------------------ drawing ------------------------------ */

  function drawIce() {
    const g = ctx.createLinearGradient(0, 0, 0, SHEET.height);
    g.addColorStop(0, '#eaf6fc');
    g.addColorStop(0.5, '#dceef8');
    g.addColorStop(1, '#cfe6f4');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, SHEET.width, SHEET.height);

    // Pebble speckle, deterministic so the ice does not shimmer.
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    let seed = 42;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let i = 0; i < 420; i++) {
      ctx.fillRect(rand() * SHEET.width, rand() * SHEET.height, 2, 2);
    }

    // Side boards with the sheet name.
    ctx.fillStyle = '#1c6ea4';
    ctx.fillRect(0, 0, 26, SHEET.height);
    ctx.fillRect(SHEET.width - 26, 0, 26, SHEET.height);
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.translate(17, SHEET.height / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillText('A U R O R A   C U R L I N G', 0, 0);
    ctx.restore();
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.translate(SHEET.width - 9, SHEET.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillText('A U R O R A   C U R L I N G', 0, 0);
    ctx.restore();

    // House: blue, white, red rings and the button.
    const rings = [
      [SHEET.houseRadius, '#2f6fb2'],
      [64, '#ffffff'],
      [32, '#d64550'],
      [7, '#ffffff'],
    ];
    for (const [r, colour] of rings) {
      ctx.beginPath();
      ctx.arc(SHEET.centreX, SHEET.houseY, r, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
    }

    // Lines: back, tee, hog, centre.
    ctx.strokeStyle = 'rgba(22,50,74,0.55)';
    ctx.lineWidth = 2;
    line(SHEET.wallLeft, SHEET.backLineY, SHEET.wallRight, SHEET.backLineY);
    line(SHEET.wallLeft, SHEET.houseY, SHEET.wallRight, SHEET.houseY);
    ctx.strokeStyle = '#d64550';
    ctx.lineWidth = 4;
    line(SHEET.wallLeft, SHEET.hogLineY, SHEET.wallRight, SHEET.hogLineY);
    ctx.strokeStyle = 'rgba(22,50,74,0.35)';
    ctx.lineWidth = 1.5;
    line(SHEET.centreX, 30, SHEET.centreX, SHEET.height - 30);

    ctx.fillStyle = 'rgba(22,50,74,0.6)';
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('BACK LINE', SHEET.wallLeft + 4, SHEET.backLineY - 6);
    ctx.fillText('HOG LINE', SHEET.wallLeft + 4, SHEET.hogLineY - 8);

    // The hack.
    ctx.fillStyle = '#16324a';
    ctx.fillRect(SHEET.centreX - 22, SHEET.hackY + 16, 44, 6);
  }

  function line(x1, y1, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function drawStone(stone) {
    const r = SHEET.stoneRadius;
    ctx.beginPath();
    ctx.ellipse(stone.x + 3, stone.y + 5, r, r * 0.92, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(22,50,74,0.22)';
    ctx.fill();

    const body = ctx.createRadialGradient(stone.x - 5, stone.y - 6, 3, stone.x, stone.y, r);
    body.addColorStop(0, '#fdfdfd');
    body.addColorStop(0.7, '#c9d4dc');
    body.addColorStop(1, '#8fa3b0');
    ctx.beginPath();
    ctx.arc(stone.x, stone.y, r, 0, Math.PI * 2);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.strokeStyle = 'rgba(22,50,74,0.35)';
    ctx.stroke();

    // Coloured handle, rotating with the stone's spin.
    ctx.save();
    ctx.translate(stone.x, stone.y);
    ctx.rotate(stone.angle);
    ctx.fillStyle = stone.team === 0 ? '#d64550' : '#e8a91c';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.58, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillRect(-r * 0.5, -2.5, r, 5);
    ctx.restore();
  }

  function drawAimGuide() {
    if (state.phase !== 'aim' || !isHumanTurn()) return;
    const v = sliderValues();
    const ghost = createStone(state.turn, SHEET.centreX, SHEET.hackY);
    launch(ghost, v.aim, v.weight, v.curl);
    const clones = state.stones.filter((s) => !s.removed)
      .map((s) => Object.assign(createStone(s.team, s.x, s.y), { angle: s.angle }));
    const all = clones.concat([ghost]);
    ctx.fillStyle = 'rgba(14,124,134,0.55)';
    for (let i = 0; i < 900 && ghost.moving && !ghost.removed; i++) {
      stepPhysics(all, 1 / 240, false);
      if (i % 14 === 0) {
        ctx.beginPath();
        ctx.arc(ghost.x, ghost.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (!ghost.removed) {
      ctx.beginPath();
      ctx.arc(ghost.x, ghost.y, SHEET.stoneRadius, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(14,124,134,0.7)';
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // The stone about to be thrown, resting in the hack.
    drawStone(createStone(state.turn, SHEET.centreX, SHEET.hackY));
  }

  function draw() {
    drawIce();
    for (const stone of state.stones) {
      if (stone.trail.length > 1) {
        ctx.beginPath();
        ctx.moveTo(stone.trail[0][0], stone.trail[0][1]);
        for (const [x, y] of stone.trail) ctx.lineTo(x, y);
        ctx.strokeStyle = stone.team === 0 ? 'rgba(214,69,80,0.35)' : 'rgba(232,169,28,0.4)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }
    drawAimGuide();
    for (const stone of state.stones) if (!stone.removed) drawStone(stone);
    // Ring the current counting stone so players can read the house at a glance.
    if (state.phase !== 'sliding') {
      const inPlay = state.stones.filter(inHouse)
        .sort((a, b) => distanceToButton(a) - distanceToButton(b));
      if (inPlay.length) {
        ctx.beginPath();
        ctx.arc(inPlay[0].x, inPlay[0].y, SHEET.stoneRadius + 6, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(14,124,134,0.85)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    if (state.sweeping && state.phase === 'sliding') {
      ctx.fillStyle = 'rgba(14,124,134,0.9)';
      ctx.font = '800 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SWEEPING!', SHEET.centreX, SHEET.height - 24);
    }
  }

  /* ------------------------------ main loop ---------------------------- */

  let lastTime = performance.now();
  let accumulator = 0;
  function frame(now) {
    const elapsed = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    if (state.phase === 'sliding') {
      accumulator += elapsed;
      const dt = 1 / 240;
      let hits = 0;
      while (accumulator >= dt) {
        hits += stepPhysics(state.stones, dt, state.sweeping);
        accumulator -= dt;
      }
      if (hits > 0) beep(320 + Math.random() * 120, 0.07, 0.06);
      const d = state.lastDelivered;
      if (d && d.moving) {
        d.trail.push([d.x, d.y]);
        if (d.trail.length > 240) d.trail.shift();
      }
      if (!anyMoving(state.stones)) settleEnd();
    }
    draw();
    requestAnimationFrame(frame);
  }

  /* ------------------------------ input -------------------------------- */

  for (const id of ['aim', 'weight', 'curl']) {
    $(id).addEventListener('input', syncOutputs);
  }

  $('throw').addEventListener('click', () => {
    if (state.phase !== 'aim' || !isHumanTurn()) return;
    const v = sliderValues();
    deliver(v.aim, v.weight, v.curl);
  });

  const sweepBtn = $('sweep');
  const setSweep = (on) => {
    state.sweeping = on && state.phase === 'sliding';
    sweepBtn.classList.toggle('sweeping', state.sweeping);
  };
  sweepBtn.addEventListener('pointerdown', () => setSweep(true));
  sweepBtn.addEventListener('pointerup', () => setSweep(false));
  sweepBtn.addEventListener('pointerleave', () => setSweep(false));

  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      if (state.phase === 'aim' && isHumanTurn()) {
        const v = sliderValues();
        deliver(v.aim, v.weight, v.curl);
      }
    } else if (e.key === 's' || e.key === 'S') setSweep(true);
    else if (e.key === 'ArrowLeft') { $('aim').value = Math.max(-8, parseFloat($('aim').value) - 0.2); syncOutputs(); }
    else if (e.key === 'ArrowRight') { $('aim').value = Math.min(8, parseFloat($('aim').value) + 0.2); syncOutputs(); }
    else if (e.key === 'ArrowUp') { $('weight').value = Math.min(100, parseFloat($('weight').value) + 1); syncOutputs(); }
    else if (e.key === 'ArrowDown') { $('weight').value = Math.max(30, parseFloat($('weight').value) - 1); syncOutputs(); }
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === 's' || e.key === 'S') setSweep(false);
  });

  // Drag on the ice to aim: horizontal drag sets the angle, vertical sets weight.
  let dragging = false;
  canvas.addEventListener('pointerdown', (e) => {
    if (state.phase !== 'aim' || !isHumanTurn()) return;
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * SHEET.width;
    const y = ((e.clientY - rect.top) / rect.height) * SHEET.height;
    const dx = x - SHEET.centreX;
    const dy = SHEET.hackY - y;
    if (dy > 40) {
      $('aim').value = Math.max(-8, Math.min(8, (Math.atan2(dx, dy) * 180) / Math.PI));
      $('weight').value = Math.max(30, Math.min(100, 34 + (dy / SHEET.hackY) * 66));
      syncOutputs();
    }
  });
  canvas.addEventListener('pointerup', () => { dragging = false; });

  $('restart').addEventListener('click', restartMatch);
  $('mode').addEventListener('change', restartMatch);
  $('ends').addEventListener('change', restartMatch);
  $('sound').addEventListener('click', () => {
    state.sound = !state.sound;
    $('sound').textContent = 'Sound: ' + (state.sound ? 'on' : 'off');
    $('sound').setAttribute('aria-pressed', String(state.sound));
  });

  syncOutputs();
  restartMatch();
  requestAnimationFrame(frame);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SHEET, PHYSICS,
    speedForWeight, weightForSpeed,
    createStone, launch,
    stepStone, resolveCollisions, stepPhysics,
    distanceToButton, inHouse, scoreEnd, anyMoving,
  };
}
