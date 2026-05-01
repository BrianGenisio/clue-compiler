const crypto = require("crypto");
const { buildPoolSelection } = require("./poolSelection");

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

function distributeBalancedBucketSizes(total, bucketCount) {
  const base = Math.floor(total / bucketCount);
  const rem = total % bucketCount;
  const sizes = [];
  for (let i = 0; i < bucketCount; i += 1) {
    sizes.push(i < rem ? base + 1 : base);
  }
  return sizes;
}

function splitPermutedBySizes(permuted, sizes) {
  const rounds = [];
  let offset = 0;
  for (const sz of sizes) {
    rounds.push(permuted.slice(offset, offset + sz));
    offset += sz;
  }
  return rounds;
}

/**
 * Borrow players from elsewhere so each pool has at least minPlayers distinct members (caps at maxPool).
 * Only used when a balanced partition would leave a pool smaller than minPlayers.
 */
function padUndersizedPools(rounds, eligibleOrdered, minPlayers, maxPool, random) {
  const eligible = [...eligibleOrdered];
  return rounds.map((chunk) => {
    const inPool = new Set(chunk);
    let out = [...chunk];
    while (out.length < minPlayers && out.length < maxPool) {
      const outside = eligible.filter((id) => !inPool.has(id));
      let pick;
      if (outside.length > 0) {
        pick = outside[Math.floor(random() * outside.length)];
      } else {
        pick = eligible[Math.floor(random() * eligible.length)];
      }
      out.push(pick);
      inPool.add(pick);
    }
    return out;
  });
}

/**
 * Shuffle eligible players, then partition into rounds:
 * - If N <= maxPoolSize: one round with everyone (no reuse).
 * - If N > maxPoolSize: use R = ceil(N / maxPoolSize) pools with sizes as equal as possible (e.g. 9 → 5+4).
 *   Every pool has at least minPoolPlayers if mathematically possible; otherwise fall back to fixed-size
 *   chunks of maxPoolSize and pad small tails by reusing players from other pools.
 */
function buildMultiRoundPoolPlan({
  sessionId,
  eligiblePlayerIds,
  poolSize,
  minPoolPlayers = 4
}) {
  const K = Math.max(1, Number(poolSize) || 8);
  const MIN = Math.max(1, Number(minPoolPlayers) || 4);
  const unique = [...new Set(eligiblePlayerIds)];
  const N = unique.length;

  const seed = seedFromSessionId(`${sessionId}:multi_round_shuffle`);
  const random = createSeededRandom(seed);
  const permuted =
    unique.length <= 1 ? unique : sampleWithoutReplacement(unique, unique.length, random);

  if (N <= K) {
    return [permuted];
  }

  const R = Math.ceil(N / K);
  const sizes = distributeBalancedBucketSizes(N, R);
  const minChunk = Math.min(...sizes);

  if (minChunk >= MIN) {
    return splitPermutedBySizes(permuted, sizes);
  }

  const sequential = [];
  for (let i = 0; i < permuted.length; i += K) {
    sequential.push(permuted.slice(i, i + K));
  }
  return padUndersizedPools(sequential, permuted, MIN, K, random);
}

/**
 * Pick pool + secret contributors for one round chunk (same rules as buildPoolSelection,
 * but seed varies by round so pools differ across rounds).
 */
function buildPoolSelectionForRoundChunk({ sessionId, roundIndex, chunkPlayerIds }) {
  const syntheticId = `${sessionId}:round:${roundIndex}`;
  return buildPoolSelection({
    sessionId: syntheticId,
    eligiblePlayerIds: chunkPlayerIds
  });
}

module.exports = {
  buildMultiRoundPoolPlan,
  buildPoolSelectionForRoundChunk
};
