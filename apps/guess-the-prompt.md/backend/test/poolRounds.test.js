const test = require("node:test");
const assert = require("node:assert/strict");
const { buildMultiRoundPoolPlan } = require("../src/domain/poolRounds");

test("9 players / max 8 → two disjoint pools of 5 and 4 (no reuse)", () => {
  const ids = Array.from({ length: 9 }, (_, i) => `p-${i}`);
  const plan = buildMultiRoundPoolPlan({
    sessionId: "sess-9",
    eligiblePlayerIds: ids,
    poolSize: 8,
    minPoolPlayers: 4
  });
  assert.equal(plan.length, 2);
  assert.deepEqual(plan.map((c) => c.length).sort((a, b) => b - a), [5, 4]);
  assert.equal(new Set(plan.flat()).size, 9);
});

test("12 players / max 8 → two pools of 6", () => {
  const ids = Array.from({ length: 12 }, (_, i) => `p-${i}`);
  const plan = buildMultiRoundPoolPlan({
    sessionId: "sess-12",
    eligiblePlayerIds: ids,
    poolSize: 8,
    minPoolPlayers: 4
  });
  assert.equal(plan.length, 2);
  assert.deepEqual(plan.map((c) => c.length).sort((a, b) => b - a), [6, 6]);
  assert.equal(new Set(plan.flat()).size, 12);
});

test("7 players / max 5 → padded pools, each size ≥ 4, union all players", () => {
  const ids = Array.from({ length: 7 }, (_, i) => `p-${i}`);
  const plan = buildMultiRoundPoolPlan({
    sessionId: "sess-7",
    eligiblePlayerIds: ids,
    poolSize: 5,
    minPoolPlayers: 4
  });
  assert.ok(plan.length >= 2);
  for (const chunk of plan) {
    assert.ok(chunk.length >= 4);
    assert.ok(chunk.length <= 5);
    assert.equal(new Set(chunk).size, chunk.length);
  }
  assert.equal(new Set(plan.flat()).size, 7);
});
