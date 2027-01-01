"use strict";
/* Logic tests for Aurora Curling physics / scoring / AI. Run: node test/physics.test.js */
const assert = require("node:assert");
const g = require("../game/game.js");

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("ok - " + name);
}

check("stone slides up-sheet and stops under friction", () => {
  const s = g.createStone("red");
  g.launch(s, 0, 62, 0);
  let t = 0;
  while (g.stepPhysics([s], 1 / 60, {}).anyMoving && t++ < 60 * 30) {}
  assert.strictEqual(s.moving, false);
  assert.ok(s.y < g.SHEET.hackY - 300, "stone travelled, y=" + s.y.toFixed(0));
  assert.ok(Math.abs(s.x - g.SHEET.centerX) < 1, "straight throw stays centred");
});

check("more power travels farther; sweeping extends the run", () => {
  const soft = g.simulateThrow([], "red", 0, 45, 0)[0];
  const hard = g.simulateThrow([], "red", 0, 80, 0)[0];
  assert.ok(hard.y < soft.y, "hard throw stops farther up-sheet");

  const swept = g.createStone("red");
  g.launch(swept, 0, 62, 0);
  let t = 0;
  while (g.stepPhysics([swept], 1 / 60, { sweeping: true, sweepTeam: "red" }).anyMoving && t++ < 60 * 30) {}
  const plain = g.simulateThrow([], "red", 0, 62, 0)[0];
  assert.ok(swept.y < plain.y - 40, "swept stone runs farther: " + swept.y.toFixed(0) + " vs " + plain.y.toFixed(0));
});

check("spin curls the stone sideways", () => {
  const right = g.simulateThrow([], "red", 0, 62, 1)[0];
  const left = g.simulateThrow([], "red", 0, 62, -1)[0];
  assert.ok(Math.abs(right.x - left.x) > 25,
    "opposite spins separate: " + right.x.toFixed(0) + " vs " + left.x.toFixed(0));
});

check("collision transfers momentum and separates stones", () => {
  const target = g.createStone("gold", g.SHEET.centerX, g.SHEET.houseY);
  const shooter = g.createStone("red", g.SHEET.centerX, g.SHEET.houseY + 220);
  shooter.vy = -420; shooter.moving = true;
  let collided = false, t = 0;
  while (t++ < 60 * 20) {
    const ev = g.stepPhysics([shooter, target], 1 / 60, {});
    collided = collided || ev.collided;
    if (!ev.anyMoving) break;
  }
  assert.ok(collided, "collision registered");
  assert.ok(target.y < g.SHEET.houseY - 20, "target knocked up-sheet, y=" + target.y.toFixed(0));
  const d = g.dist(shooter.x, shooter.y, target.x, target.y);
  assert.ok(d >= g.SHEET.stoneRadius * 2 - 0.5, "stones do not overlap, d=" + d.toFixed(1));
});

check("stones leaving the sheet are marked out", () => {
  const s = g.createStone("red");
  g.launch(s, 14, 100, 0);
  let t = 0;
  while (g.stepPhysics([s], 1 / 60, {}).anyMoving && t++ < 60 * 30) {}
  assert.ok(s.out || s.y < g.SHEET.houseY, "wild throw ends out or deep");
  const side = g.createStone("red", g.SHEET.sideMargin + 5, 500);
  side.vx = -300; side.moving = true;
  g.stepPhysics([side], 0.2, {});
  assert.strictEqual(side.out, true);
});

check("scoring: only shot-stone team counts, per closer stone", () => {
  const stones = [
    g.createStone("red", g.SHEET.centerX, g.SHEET.houseY + 10),       // closest
    g.createStone("red", g.SHEET.centerX + 40, g.SHEET.houseY),       // second
    g.createStone("gold", g.SHEET.centerX - 70, g.SHEET.houseY),      // rival best
    g.createStone("red", g.SHEET.centerX, g.SHEET.houseY + 95),       // behind rival best
    g.createStone("gold", g.SHEET.centerX, 700),                      // not in house
  ];
  const score = g.scoreEnd(stones);
  assert.deepStrictEqual(score, { red: 2, gold: 0, shotTeam: "red" });
  assert.deepStrictEqual(g.scoreEnd([]), { red: 0, gold: 0, shotTeam: null });
  const goldShot = g.scoreEnd([
    g.createStone("gold", g.SHEET.centerX, g.SHEET.houseY),
    g.createStone("red", g.SHEET.centerX + 60, g.SHEET.houseY),
  ]);
  assert.deepStrictEqual(goldShot, { red: 0, gold: 1, shotTeam: "gold" });
});

check("AI finds a legal, sensible shot on an empty sheet", () => {
  const shot = g.aiChooseShot([], "gold", "champion", () => 0.5);
  assert.ok(Math.abs(shot.angle) <= 12, "angle in range: " + shot.angle);
  assert.ok(shot.power >= 25 && shot.power <= 100, "power in range: " + shot.power);
  const result = g.simulateThrow([], "gold", shot.angle, shot.power, shot.spin);
  const d = g.dist(result[0].x, result[0].y, g.SHEET.centerX, g.SHEET.houseY);
  assert.ok(d < g.SHEET.houseRadii[0], "AI draw lands in the house, d=" + d.toFixed(0));
});

check("AI improves a losing position (takeout or draw)", () => {
  const stones = [g.createStone("red", g.SHEET.centerX, g.SHEET.houseY + 6)];
  const before = g.evaluatePosition(stones, "gold");
  const shot = g.aiChooseShot(stones, "gold", "champion", () => 0.5);
  const after = g.evaluatePosition(
    g.simulateThrow(stones, "gold", shot.angle, shot.power, shot.spin), "gold");
  assert.ok(after > before, "position improves: " + before.toFixed(0) + " -> " + after.toFixed(0));
});

console.log("\nAll " + passed + " Aurora Curling logic tests passed.");
