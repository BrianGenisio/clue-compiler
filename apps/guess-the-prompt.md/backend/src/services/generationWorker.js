const config = require("../config");
const {
  getSessionById,
  getPlayersByIds,
  getSessionPoolBySessionId,
  savePuzzleRun,
  createGenerationArtifact,
  getPuzzleRunBySessionAndRound,
  transitionSessionState
} = require("../db/repositories");
const { log } = require("../logger");
const { runGenerationPipeline } = require("./generation/pipeline");

const inFlightSessions = new Set();
const generationFailures = new Map();

async function runGenerationJob(sessionId) {
  const session = getSessionById(sessionId);
  if (!session) {
    throw new Error("Session not found.");
  }
  const roundIndex = Number(session.pool_round_current) || 1;

  const pool = getSessionPoolBySessionId(sessionId);
  if (!pool) {
    throw new Error("Session pool was not created before generation.");
  }

  const parsedPoolIds = JSON.parse(pool.pool_player_ids);
  const parsedSecretIds = JSON.parse(pool.secret_contributor_ids);
  const poolPlayers = getPlayersByIds(parsedPoolIds);
  const secretPlayers = getPlayersByIds(parsedSecretIds);

  if (poolPlayers.length !== parsedPoolIds.length) {
    throw new Error("Missing players in contributor pool.");
  }

  if (secretPlayers.length !== parsedSecretIds.length) {
    throw new Error("Missing secret contributors for generation.");
  }

  const generationResult = await runGenerationPipeline({
    sessionId,
    poolPlayers,
    secretContributors: secretPlayers,
    k: pool.k,
    orderSeed: pool.order_seed,
    onAttemptResult: async ({
      retryIndex,
      rawResponse,
      selfCheckJson,
      finalParagraphs,
      decoyRationale
    }) => {
      createGenerationArtifact({
        sessionId,
        retryIndex,
        rawModelResponse: rawResponse,
        selfCheckJson,
        finalParagraphs,
        decoyRationale
      });
    }
  });

  const puzzleRun = savePuzzleRun({
    sessionId,
    roundIndex,
    poolPlayerIds: parsedPoolIds,
    secretContributorIds: parsedSecretIds,
    k: pool.k,
    n: pool.n,
    paragraphsByLabel: generationResult.paragraphsByLabel,
    orderSeed: pool.order_seed,
    realLabel: generationResult.realLabel,
    generationPayloadVersion: config.generationPayloadVersion
  });

  createGenerationArtifact({
    sessionId,
    puzzleRunId: puzzleRun.id,
    retryIndex: generationResult.retryIndex,
    rawModelResponse: JSON.stringify({
      status: "finalized",
      generationPayloadVersion: config.generationPayloadVersion
    }),
    finalParagraphs: generationResult.paragraphsByLabel,
    selfCheckJson: generationResult.selfCheckJson,
    decoyRationale: generationResult.decoyRationale
  });

  transitionSessionState({
    sessionId,
    nextState: "PUZZLE_A"
  });

  return getPuzzleRunBySessionAndRound(sessionId, roundIndex);
}

function enqueueGeneration(sessionId) {
  if (inFlightSessions.has(sessionId)) {
    return { enqueued: false, reason: "already_generating" };
  }

  inFlightSessions.add(sessionId);
  generationFailures.delete(sessionId);

  setImmediate(async () => {
    try {
      const session = getSessionById(sessionId);
      if (!session || session.state !== "GENERATING") {
        return;
      }

      await runGenerationJob(sessionId);
      log("info", "generation_completed", { sessionId });
    } catch (error) {
      generationFailures.set(sessionId, {
        message: error.message,
        failedAt: new Date().toISOString()
      });

      try {
        const session = getSessionById(sessionId);
        if (session && session.state === "GENERATING") {
          transitionSessionState({
            sessionId,
            nextState: "LOCKED"
          });
        }
      } catch (stateError) {
        log("error", "generation_failure_state_transition_failed", {
          sessionId,
          error: stateError.message
        });
      }

      log("error", "generation_failed", {
        sessionId,
        error: error.message
      });
    } finally {
      inFlightSessions.delete(sessionId);
    }
  });

  return { enqueued: true };
}

function isGenerationInFlight(sessionId) {
  return inFlightSessions.has(sessionId);
}

function getGenerationFailure(sessionId) {
  return generationFailures.get(sessionId) || null;
}

module.exports = {
  enqueueGeneration,
  isGenerationInFlight,
  getGenerationFailure
};
