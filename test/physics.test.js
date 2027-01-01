'use strict';
/* Dependency-free tests for the Aurora Curling physics core.
 * Run: node test/physics.test.js
 */
const assert = require('node:assert');
const {
  SHEET, PHYSICS,
  speedForWeight, weightForSpeed,
  createStone, launch,
  stepPhysics, distanceToButton, inHouse, scoreEnd, anyMoving,
} = require('../game/game.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

function simulate(stones, sweeping = false, maxSeconds = 30) {
  const dt = 1 / 240;
  for (let t = 0; t < maxSeconds && anyMoving(stones); t += dt) {
    stepPhysics(stones, dt, sweeping);
  }
  return stones;
}

function thrown(aim, weight, curl, team = 0) {
  const stone = createStone(team, SHEET.centreX, SHEET.hackY);
  launch(stone, aim, weight, curl);
  return stone;
}

test('weight and speed conversions round-trip', () => {
  for (const w of [30, 55, 80, 100]) {
    assert.ok(Math.abs(weightForSpeed(speedForWeight(w)) - w) < 1e-9);
  }
  assert.ok(speedForWeight(100) > speedForWeight(30));
});

test('a straight draw at weight 80 stops in the house', () => {
  const [stone] = simulate([thrown(0, 80, 0)]);
  assert.strictEqual(stone.removed, false);
  assert.ok(inHouse(stone), `expected in house, stopped at y=${stone.y.toFixed(1)}`);
  assert.ok(Math.abs(stone.x - SHEET.centreX) < 1, 'no curl means no sideways drift');
});

test('friction eventually stops every stone', () => {
  const [stone] = simulate([thrown(3, 100, 60)]);
  assert.strictEqual(stone.moving, false);
  assert.strictEqual(stone.vx, 0);
  assert.strictEqual(stone.vy, 0);
});

test('spin curls the stone sideways, sign follows spin', () => {
  const [right] = simulate([thrown(0, 80, 100)]);
  const [left] = simulate([thrown(0, 80, -100)]);
  assert.ok(right.x > SHEET.centreX + 8, `right curl should bend right, x=${right.x.toFixed(1)}`);
  assert.ok(left.x < SHEET.centreX - 8, `left curl should bend left, x=${left.x.toFixed(1)}`);
});

test('sweeping makes the same throw travel farther', () => {
  const [plain] = simulate([thrown(0, 72, 0)], false);
  const [swept] = simulate([thrown(0, 72, 0)], true);
  assert.ok(swept.y < plain.y - 30, `swept y=${swept.y.toFixed(1)} vs plain y=${plain.y.toFixed(1)}`);
});

test('a head-on hit transfers momentum to the target stone', () => {
  const target = createStone(1, SHEET.centreX, SHEET.houseY);
  const shooter = thrown(0, 96, 0);
  simulate([shooter, target]);
  assert.ok(target.y < SHEET.houseY - 20 || target.removed,
    `target should be knocked back, y=${target.y.toFixed(1)} removed=${target.removed}`);
});

test('stones through the house and out the back are removed', () => {
  const [stone] = simulate([thrown(0, 100, 0)]);
  assert.strictEqual(stone.removed, true);
});

test('scoring: only the closest side scores, counting inside opponent best', () => {
  const mk = (team, dx, dy) => createStone(team, SHEET.centreX + dx, SHEET.houseY + dy);
  // Red has stones at 10 and 25; gold best is 40, gold also has 70.
  const stones = [mk(0, 10, 0), mk(0, 0, 25), mk(1, -40, 0), mk(1, 0, -70)];
  const result = scoreEnd(stones);
  assert.strictEqual(result.team, 0);
  assert.strictEqual(result.points, 2);
});

test('scoring: blank end when nobody is in the house', () => {
  const stones = [createStone(0, SHEET.centreX, 500), createStone(1, 100, 420)];
  const result = scoreEnd(stones);
  assert.strictEqual(result.team, -1);
  assert.strictEqual(result.points, 0);
});

test('scoring: removed and out-of-house stones never count', () => {
  const dead = createStone(1, SHEET.centreX, SHEET.houseY);
  dead.removed = true;
  const alive = createStone(0, SHEET.centreX + 50, SHEET.houseY);
  const result = scoreEnd([dead, alive]);
  assert.strictEqual(result.team, 0);
  assert.strictEqual(result.points, 1);
  assert.ok(distanceToButton(alive) > 0);
});

test('physics constants are sane', () => {
  assert.ok(PHYSICS.sweptFriction < PHYSICS.friction);
  assert.ok(PHYSICS.restitution > 0 && PHYSICS.restitution <= 1);
  assert.ok(SHEET.houseRadius > SHEET.stoneRadius * 3);
});

test('a full end of alternating draws stays on the sheet', () => {
  const stones = [];
  for (let i = 0; i < 16; i++) {
    const stone = thrown((i % 5) - 2, 76 + (i % 4) * 2, (i % 3 - 1) * 40, i % 2);
    stones.push(stone);
    simulate(stones);
  }
  const live = stones.filter((s) => !s.removed);
  assert.ok(live.length >= 8, `expected most stones in play, got ${live.length}`);
  for (const s of live) {
    assert.ok(s.x >= SHEET.wallLeft && s.x <= SHEET.wallRight, 'stone inside side walls');
  }
  const result = scoreEnd(stones);
  assert.ok(result.points >= 0 && result.points <= 8);
});

console.log(`\n${passed} tests passed`);
