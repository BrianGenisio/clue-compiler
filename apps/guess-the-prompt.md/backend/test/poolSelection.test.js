const test = require("node:test");
const assert = require("node:assert/strict");
const { buildPoolSelection } = require("../src/domain/poolSelection");

function makePlayerIds(count) {
  return Array.from({ length: count }, (_, index) => `player-${index + 1}`);
}

function assertSubset(superset, subset) {
  const supersetSet = new Set(superset);
  for (const item of subset) {
    assert.equal(
      supersetSet.has(item),
      true,
      `Expected "${item}" to be part of the superset.`
    );
  }
}

test("pool selection with P=3 keeps all players and clamps K", () => {
  const eligiblePlayerIds = makePlayerIds(3);
  const result = buildPoolSelection({
    sessionId: "session-p3",
    eligiblePlayerIds
  });

  assert.equal(result.n, 3);
  assert.equal(result.k, 3);
  assert.equal(new Set(result.poolPlayerIds).size, result.n);
  assert.deepEqual(result.poolPlayerIds, eligiblePlayerIds);
  assert.equal(new Set(result.secretContributorIds).size, result.k);
  assertSubset(result.poolPlayerIds, result.secretContributorIds);
});

test("pool selection with P=8 keeps all players", () => {
  const eligiblePlayerIds = makePlayerIds(8);
  const result = buildPoolSelection({
    sessionId: "session-p8",
    eligiblePlayerIds
  });

  assert.equal(result.n, 8);
  assert.equal(result.k, 3);
  assert.equal(new Set(result.poolPlayerIds).size, result.n);
  assert.deepEqual(result.poolPlayerIds, eligiblePlayerIds);
  assert.equal(new Set(result.secretContributorIds).size, result.k);
  assertSubset(result.poolPlayerIds, result.secretContributorIds);
});

test("pool selection with P=9 samples 8 unique players", () => {
  const eligiblePlayerIds = makePlayerIds(9);
  const result = buildPoolSelection({
    sessionId: "session-p9",
    eligiblePlayerIds
  });

  assert.equal(result.n, 8);
  assert.equal(result.k, 3);
  assert.equal(result.poolPlayerIds.length, 8);
  assert.equal(new Set(result.poolPlayerIds).size, 8);
  assertSubset(eligiblePlayerIds, result.poolPlayerIds);
  assert.equal(new Set(result.secretContributorIds).size, result.k);
  assertSubset(result.poolPlayerIds, result.secretContributorIds);
});

test("pool selection with P=80 still returns N=8 and K=3", () => {
  const eligiblePlayerIds = makePlayerIds(80);
  const result = buildPoolSelection({
    sessionId: "session-p80",
    eligiblePlayerIds
  });

  assert.equal(result.n, 8);
  assert.equal(result.k, 3);
  assert.equal(result.poolPlayerIds.length, 8);
  assert.equal(new Set(result.poolPlayerIds).size, 8);
  assertSubset(eligiblePlayerIds, result.poolPlayerIds);
  assert.equal(new Set(result.secretContributorIds).size, result.k);
  assertSubset(result.poolPlayerIds, result.secretContributorIds);
});

test("pool selection is deterministic for a given session id", () => {
  const eligiblePlayerIds = makePlayerIds(80);

  const firstResult = buildPoolSelection({
    sessionId: "deterministic-session",
    eligiblePlayerIds
  });
  const secondResult = buildPoolSelection({
    sessionId: "deterministic-session",
    eligiblePlayerIds
  });
  const thirdResult = buildPoolSelection({
    sessionId: "different-session",
    eligiblePlayerIds
  });

  assert.deepEqual(firstResult.poolPlayerIds, secondResult.poolPlayerIds);
  assert.deepEqual(firstResult.secretContributorIds, secondResult.secretContributorIds);
  assert.equal(firstResult.seed, secondResult.seed);

  // Different session ids should produce a different seed; pool can still coincidentally match.
  assert.notEqual(firstResult.seed, thirdResult.seed);
});
