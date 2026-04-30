const crypto = require("crypto");
const config = require("../config");

function seedFromSessionId(sessionId) {
  const digest = crypto.createHash("sha256").update(sessionId).digest("hex");
  return parseInt(digest.slice(0, 8), 16) || 1;
}

function createSeededRandom(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function sampleWithoutReplacement(items, sampleSize, random) {
  const copy = [...items];

  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }

  return copy.slice(0, sampleSize);
}

function buildPoolSelection({ sessionId, eligiblePlayerIds }) {
  const n = config.contributorPoolSize;
  const seed = seedFromSessionId(sessionId);
  const random = createSeededRandom(seed);
  const allEligible = [...new Set(eligiblePlayerIds)];

  const poolPlayerIds =
    allEligible.length <= n ? allEligible : sampleWithoutReplacement(allEligible, n, random);

  const k = Math.min(config.contributorGuessCount, poolPlayerIds.length);
  const secretContributorIds = sampleWithoutReplacement(poolPlayerIds, k, random);

  return {
    n: poolPlayerIds.length,
    k,
    poolPlayerIds,
    secretContributorIds,
    seed
  };
}

module.exports = {
  buildPoolSelection
};
