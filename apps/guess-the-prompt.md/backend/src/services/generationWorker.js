const { randomUUID } = require("crypto");
const {
  getSessionById,
  getPlayersByIds,
  getSessionPoolBySessionId,
  savePuzzleRun,
  createGenerationArtifact,
  getPuzzleRunBySessionId,
  transitionSessionState
} = require("../db/repositories");
const { log } = require("../logger");

const inFlightSessions = new Set();

function createParagraphFromFacts(facts) {
  const sanitized = facts.map((fact) => String(fact).replace(/\.$/, ""));
  return `Someone in this room ${sanitized[0].toLowerCase()}, while also ${sanitized[1].toLowerCase()}; later, they mention that ${sanitized[2].toLowerCase()}.`;
}

function buildParagraphs(realParagraph) {
  return {
    A: realParagraph,
    B: "A mystery person hosts moonlit chess tournaments on rooftops, catalogs thunderstorm sounds, and once trained ravens to deliver snack reviews.",
    C: "An early riser paints tiny maps on napkins, practices synchronized hula-hooping in hallways, and swears their backpack predicts weather changes.",
    D: "One clue points to a traveler who inventories every elevator chime, ferments experimental lemonade, and narrates grocery trips like sports commentary."
  };
}

async function runGenerationJob(sessionId) {
  const pool = getSessionPoolBySessionId(sessionId);
  if (!pool) {
    throw new Error("Session pool was not created before generation.");
  }

  const parsedPoolIds = JSON.parse(pool.pool_player_ids);
  const parsedSecretIds = JSON.parse(pool.secret_contributor_ids);
  const secretPlayers = getPlayersByIds(parsedSecretIds);

  if (secretPlayers.length !== parsedSecretIds.length) {
    throw new Error("Missing secret contributors for generation.");
  }

  const facts = secretPlayers.flatMap((player) => [player.fact_a, player.fact_b, player.fact_c]);
  const realParagraph = createParagraphFromFacts(facts.slice(0, 3));
  const paragraphs = buildParagraphs(realParagraph);
  const realLabel = "A";

  const puzzleRun = savePuzzleRun({
    sessionId,
    poolPlayerIds: parsedPoolIds,
    secretContributorIds: parsedSecretIds,
    k: pool.k,
    n: pool.n,
    paragraphsByLabel: paragraphs,
    orderSeed: pool.order_seed,
    realLabel,
    generationPayloadVersion: "local-worker-v1"
  });

  createGenerationArtifact({
    sessionId,
    puzzleRunId: puzzleRun.id,
    retryIndex: 0,
    rawModelResponse: JSON.stringify({
      mode: "mock_generation",
      realParagraph
    }),
    finalParagraphs: paragraphs,
    selfCheckJson: {
      safe_for_work: true,
      leaks_pii: false,
      uses_real_names: false,
      matches_grounding: true
    },
    decoyRationale: [
      "Decoy B uses invented rooftop tournament details.",
      "Decoy C introduces synthetic behavioral clues.",
      "Decoy D leans on fabricated travel patterns."
    ]
  });

  transitionSessionState({
    sessionId,
    nextState: "PUZZLE_A"
  });

  return getPuzzleRunBySessionId(sessionId);
}

function enqueueGeneration(sessionId) {
  if (inFlightSessions.has(sessionId)) {
    return { enqueued: false, reason: "already_generating" };
  }

  inFlightSessions.add(sessionId);

  setImmediate(async () => {
    try {
      const session = getSessionById(sessionId);
      if (!session || session.state !== "GENERATING") {
        return;
      }

      await runGenerationJob(sessionId);
      log("info", "generation_completed", { sessionId });
    } catch (error) {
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

module.exports = {
  enqueueGeneration,
  isGenerationInFlight
};
