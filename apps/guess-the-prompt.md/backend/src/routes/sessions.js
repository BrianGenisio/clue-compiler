const express = require("express");
const crypto = require("crypto");
const config = require("../config");
const {
  createSession,
  getSessionById,
  getSessionByCode,
  createPlayer,
  upsertPlayerFacts,
  transitionSessionState,
  getSubmittedPlayersBySessionId,
  upsertSessionPool,
  getSessionPoolBySessionId,
  getPlayersBySessionId,
  getPuzzleRunBySessionAndRound,
  upsertVoteA,
  upsertVoteB,
  getVotesBySessionAndRound,
  getVoteByPlayer,
  setSessionMultiRoundPlan,
  bumpSessionPoolRound,
  getPlayerById,
  upsertGameRating,
  getGameRatingByPlayer
} = require("../db/repositories");
const { signToken, verifyToken, extractBearerToken } = require("../auth/token");
const { buildPoolSelection } = require("../domain/poolSelection");
const {
  buildMultiRoundPoolPlan,
  buildPoolSelectionForRoundChunk
} = require("../domain/poolRounds");
const { resolveSessionRoundIndex, allowsGameRatings } = require("../domain/sessionState");
const {
  enqueueGeneration,
  isGenerationInFlight,
  getGenerationFailure
} = require("../services/generationWorker");
const {
  validateFacts,
  normalizeFactForDisplay,
  normalizeWhitespace
} = require("../services/factSafety");
const { buildVoteSummary } = require("../services/voteSummary");
const { buildVoteScoringOptional } = require("../services/voteScoring");
const { buildFacilitatorProjectorPayload } = require("../services/facilitatorProjection");
const { seedTestModePlayers } = require("../services/testModeSeed");

const router = express.Router();

router.get("/sessions/lookup", (req, res) => {
  const raw = String(req.query.code ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  if (raw.length < 4) {
    return res.status(400).json({ error: "Enter a valid session join code." });
  }

  try {
    const session = getSessionByCode(raw);
    if (!session) {
      return res.status(404).json({ error: "No session found for that code." });
    }

    return res.json({
      session_id: session.id,
      state: session.state
    });
  } catch (_error) {
    return res.status(400).json({ error: "Invalid join code." });
  }
});

const ADVANCE_STATE_MAP = {
  PUZZLE_A: "PUZZLE_B"
};

function parseJson(value, fallback) {
  if (!value) {
    return fallback;
  }

  try {
    return JSON.parse(value);
  } catch (_error) {
    return fallback;
  }
}

function makeErrorResponse(res, statusCode, message) {
  return res.status(statusCode).json({
    error: message
  });
}

function getAuthPayload(req) {
  const rawToken = extractBearerToken(req.headers.authorization);
  if (!rawToken) {
    return null;
  }

  try {
    return verifyToken(rawToken);
  } catch (_error) {
    return null;
  }
}

function ensureFacilitator(req, res, sessionId) {
  const payload = getAuthPayload(req);

  if (!payload || payload.role !== "facilitator" || payload.sessionId !== sessionId) {
    makeErrorResponse(res, 401, "Facilitator authorization is required.");
    return null;
  }

  return payload;
}

function ensurePlayer(req, res, sessionId) {
  const payload = getAuthPayload(req);

  if (!payload || payload.role !== "player" || payload.sessionId !== sessionId) {
    makeErrorResponse(res, 401, "Player authorization is required.");
    return null;
  }

  return payload;
}

function getPoolPlayerIdSet(sessionId) {
  const pool = getSessionPoolBySessionId(sessionId);
  const ids = parseJson(pool?.pool_player_ids, []);
  return new Set(ids);
}

function makeSessionCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(config.sessionCodeLength);
  let code = "";

  for (let index = 0; index < config.sessionCodeLength; index += 1) {
    code += alphabet[bytes[index] % alphabet.length];
  }

  return code;
}

async function createSessionWithUniqueCode({ testMode = false } = {}) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      return createSession({
        code: makeSessionCode(),
        testMode
      });
    } catch (error) {
      if (!String(error.message).includes("UNIQUE")) {
        throw error;
      }
    }
  }

  throw new Error("Unable to create session code.");
}

router.post("/sessions", async (req, res) => {
  try {
    const wantTest = Boolean(req.body?.test_mode);
    if (wantTest && !config.allowSessionTestMode) {
      return makeErrorResponse(res, 403, "Session test mode is disabled on this server.");
    }

    const session = await createSessionWithUniqueCode({ testMode: wantTest });
    const facilitatorToken = signToken({
      role: "facilitator",
      sessionId: session.id
    });

    let test_players;
    if (wantTest) {
      test_players = seedTestModePlayers(session.id);
    }

    res.status(201).json({
      session_id: session.id,
      code: session.code,
      state: session.state,
      facilitator_token: facilitatorToken,
      test_mode: wantTest,
      ...(test_players ? { test_players } : {})
    });
  } catch (error) {
    makeErrorResponse(res, 500, error.message);
  }
});

router.post("/sessions/:id/join", (req, res) => {
  const sessionId = req.params.id;
  const session = getSessionById(sessionId);
  if (!session) {
    return makeErrorResponse(res, 404, "Session not found.");
  }

  if (session.state !== "LOBBY") {
    return makeErrorResponse(res, 409, "Session is no longer accepting joins.");
  }

  try {
    const player = createPlayer({
      sessionId,
      displayName: req.body?.display_name ?? null
    });
    const playerToken = signToken({
      role: "player",
      sessionId,
      playerId: player.id
    });

    return res.status(201).json({
      session_id: sessionId,
      player_id: player.id,
      player_token: playerToken
    });
  } catch (error) {
    return makeErrorResponse(res, 400, error.message);
  }
});

router.patch("/sessions/:id/players/me", (req, res) => {
  const sessionId = req.params.id;
  const auth = ensurePlayer(req, res, sessionId);
  if (!auth) {
    return;
  }

  const session = getSessionById(sessionId);
  if (!session) {
    return makeErrorResponse(res, 404, "Session not found.");
  }

  if (session.state !== "LOBBY") {
    return makeErrorResponse(res, 409, "Facts can only be edited during LOBBY.");
  }

  try {
    const rawFacts = {
      factA: req.body?.fact_a,
      factB: req.body?.fact_b,
      factC: req.body?.fact_c
    };
    const factValidation = validateFacts({
      ...rawFacts,
      blockedTerms: config.factBlocklistTerms
    });

    if (Object.keys(factValidation.fieldErrors).length > 0) {
      return res.status(400).json({
        error: "One or more facts failed content safety checks.",
        field_errors: factValidation.fieldErrors
      });
    }

    const useNormalization = config.factNormalizationEnabled;
    const factAValue = useNormalization
      ? normalizeFactForDisplay(rawFacts.factA)
      : normalizeWhitespace(rawFacts.factA);
    const factBValue = useNormalization
      ? normalizeFactForDisplay(rawFacts.factB)
      : normalizeWhitespace(rawFacts.factB);
    const factCValue = useNormalization
      ? normalizeFactForDisplay(rawFacts.factC)
      : normalizeWhitespace(rawFacts.factC);

    const player = upsertPlayerFacts({
      sessionId,
      playerId: auth.playerId,
      factA: factAValue,
      factB: factBValue,
      factC: factCValue,
      factARaw: useNormalization ? normalizeWhitespace(rawFacts.factA) : null,
      factADisplay: useNormalization ? factAValue : null,
      factBRaw: useNormalization ? normalizeWhitespace(rawFacts.factB) : null,
      factBDisplay: useNormalization ? factBValue : null,
      factCRaw: useNormalization ? normalizeWhitespace(rawFacts.factC) : null,
      factCDisplay: useNormalization ? factCValue : null
    });

    return res.json({
      player_id: player.id,
      submitted_at: player.submitted_at,
      warnings: factValidation.warnings
    });
  } catch (error) {
    return makeErrorResponse(res, 400, error.message);
  }
});

router.post("/sessions/:id/lock", (req, res) => {
  const sessionId = req.params.id;
  const auth = ensureFacilitator(req, res, sessionId);
  if (!auth) {
    return;
  }

  const session = getSessionById(sessionId);
  if (!session) {
    return makeErrorResponse(res, 404, "Session not found.");
  }

  if (session.state !== "LOBBY") {
    return makeErrorResponse(res, 409, "Session can only be locked from LOBBY.");
  }

  const submittedPlayers = getSubmittedPlayersBySessionId(sessionId);
  if (submittedPlayers.length < config.minimumPlayersToLock) {
    return makeErrorResponse(
      res,
      409,
      `At least ${config.minimumPlayersToLock} submitted players are required to lock.`
    );
  }

  try {
    const eligible = submittedPlayers.map((player) => player.id);
    const rawMulti = req.body?.multi_pool_rounds;
    const overPool = eligible.length > config.contributorPoolSize;
    const useMulti =
      rawMulti === undefined || rawMulti === null ? overPool : Boolean(rawMulti);

    const plan = buildMultiRoundPoolPlan({
      sessionId,
      eligiblePlayerIds: eligible,
      poolSize: config.contributorPoolSize,
      minPoolPlayers: config.contributorPoolMinPlayers
    });
    const reallyMulti = useMulti && plan.length > 1;

    let selection;
    if (reallyMulti) {
      setSessionMultiRoundPlan({
        sessionId,
        enabled: true,
        planRounds: plan,
        totalRounds: plan.length
      });
      selection = buildPoolSelectionForRoundChunk({
        sessionId,
        roundIndex: 1,
        chunkPlayerIds: plan[0]
      });
    } else {
      setSessionMultiRoundPlan({
        sessionId,
        enabled: false,
        planRounds: null,
        totalRounds: 1
      });
      selection = buildPoolSelection({
        sessionId,
        eligiblePlayerIds: eligible
      });
    }

    upsertSessionPool({
      sessionId,
      poolPlayerIds: selection.poolPlayerIds,
      secretContributorIds: selection.secretContributorIds,
      n: selection.n,
      k: selection.k,
      orderSeed: selection.seed
    });

    const updatedSession = transitionSessionState({
      sessionId,
      nextState: "LOCKED"
    });

    return res.json({
      session_id: updatedSession.id,
      state: updatedSession.state,
      pool_size: selection.n,
      contributor_guess_count: selection.k,
      multi_pool_rounds: reallyMulti,
      pool_round_total: reallyMulti ? plan.length : 1
    });
  } catch (error) {
    return makeErrorResponse(res, 409, error.message);
  }
});

router.post("/sessions/:id/generate", (req, res) => {
  const sessionId = req.params.id;
  const auth = ensureFacilitator(req, res, sessionId);
  if (!auth) {
    return;
  }

  const session = getSessionById(sessionId);
  if (!session) {
    return makeErrorResponse(res, 404, "Session not found.");
  }

  if (session.state === "GENERATING") {
    return res.status(202).json({
      session_id: sessionId,
      state: session.state,
      status: "already_generating"
    });
  }

  if (["PUZZLE_A", "PUZZLE_B", "REVEAL", "DONE"].includes(session.state)) {
    return res.json({
      session_id: sessionId,
      state: session.state,
      status: "already_generated"
    });
  }

  if (session.state !== "LOCKED") {
    return makeErrorResponse(res, 409, "Session must be LOCKED before generation.");
  }

  const sessionPool = getSessionPoolBySessionId(sessionId);
  if (!sessionPool) {
    return makeErrorResponse(res, 409, "Session pool missing. Lock session again.");
  }

  try {
    const updatedSession = transitionSessionState({
      sessionId,
      nextState: "GENERATING"
    });
    enqueueGeneration(sessionId);

    return res.status(202).json({
      session_id: updatedSession.id,
      state: updatedSession.state,
      status: "queued"
    });
  } catch (error) {
    return makeErrorResponse(res, 409, error.message);
  }
});

router.post("/sessions/:id/advance", (req, res) => {
  const sessionId = req.params.id;
  const auth = ensureFacilitator(req, res, sessionId);
  if (!auth) {
    return;
  }

  const session = getSessionById(sessionId);
  if (!session) {
    return makeErrorResponse(res, 404, "Session not found.");
  }

  if (session.state === "PUZZLE_B") {
    try {
      const updatedSession = transitionSessionState({
        sessionId,
        nextState: "REVEAL"
      });
      return res.json({
        session_id: updatedSession.id,
        state: updatedSession.state
      });
    } catch (error) {
      return makeErrorResponse(res, 409, error.message);
    }
  }

  if (session.state === "REVEAL") {
    const multi = Number(session.multi_pool_rounds) === 1;
    const cur = Number(session.pool_round_current) || 1;
    const tot = Number(session.pool_round_total) || 1;

    if (multi && cur < tot) {
      try {
        bumpSessionPoolRound(sessionId);
        const after = getSessionById(sessionId);
        const plan = parseJson(after.pool_round_plan_json, []);
        const nextRound = Number(after.pool_round_current) || 1;
        const chunk = plan[nextRound - 1];
        if (!Array.isArray(chunk) || chunk.length === 0) {
          return makeErrorResponse(res, 409, "Pool plan is missing the next round.");
        }
        const selection = buildPoolSelectionForRoundChunk({
          sessionId,
          roundIndex: nextRound,
          chunkPlayerIds: chunk
        });
        upsertSessionPool({
          sessionId,
          poolPlayerIds: selection.poolPlayerIds,
          secretContributorIds: selection.secretContributorIds,
          n: selection.n,
          k: selection.k,
          orderSeed: selection.seed
        });
        const updatedSession = transitionSessionState({
          sessionId,
          nextState: "GENERATING"
        });
        enqueueGeneration(sessionId);
        return res.json({
          session_id: updatedSession.id,
          state: updatedSession.state,
          next_action: "next_pool_round"
        });
      } catch (error) {
        return makeErrorResponse(res, 409, error.message);
      }
    }

    try {
      const updatedSession = transitionSessionState({
        sessionId,
        nextState: "DONE"
      });
      return res.json({
        session_id: updatedSession.id,
        state: updatedSession.state
      });
    } catch (error) {
      return makeErrorResponse(res, 409, error.message);
    }
  }

  const nextState = ADVANCE_STATE_MAP[session.state];
  if (!nextState) {
    return makeErrorResponse(
      res,
      409,
      `Session cannot advance from state ${session.state}.`
    );
  }

  try {
    const updatedSession = transitionSessionState({
      sessionId,
      nextState
    });

    return res.json({
      session_id: updatedSession.id,
      state: updatedSession.state
    });
  } catch (error) {
    return makeErrorResponse(res, 409, error.message);
  }
});

router.post("/sessions/:id/votes/a", (req, res) => {
  const sessionId = req.params.id;
  const auth = ensurePlayer(req, res, sessionId);
  if (!auth) {
    return;
  }

  const session = getSessionById(sessionId);
  if (!session) {
    return makeErrorResponse(res, 404, "Session not found.");
  }

  if (session.state !== "PUZZLE_A") {
    return makeErrorResponse(res, 409, "Votes for puzzle A are only accepted during PUZZLE_A.");
  }

  const choice = req.body?.choice;
  const roundIndex = resolveSessionRoundIndex(session);
  try {
    const vote = upsertVoteA({
      sessionId,
      playerId: auth.playerId,
      choice,
      roundIndex
    });

    return res.json({
      session_id: sessionId,
      puzzle_a_choice: vote.puzzle_a_choice,
      updated_at: vote.updated_at
    });
  } catch (error) {
    return makeErrorResponse(res, 400, error.message);
  }
});

router.post("/sessions/:id/votes/b", (req, res) => {
  const sessionId = req.params.id;
  const auth = ensurePlayer(req, res, sessionId);
  if (!auth) {
    return;
  }

  const session = getSessionById(sessionId);
  if (!session) {
    return makeErrorResponse(res, 404, "Session not found.");
  }

  if (session.state !== "PUZZLE_B") {
    return makeErrorResponse(res, 409, "Votes for puzzle B are only accepted during PUZZLE_B.");
  }

  const poolSet = getPoolPlayerIdSet(sessionId);
  if (poolSet.size === 0) {
    return makeErrorResponse(res, 409, "Contributor pool is not available for this session.");
  }

  const playerIds = req.body?.player_ids;
  if (!Array.isArray(playerIds)) {
    return makeErrorResponse(res, 400, "player_ids must be an array of exactly three UUIDs.");
  }

  for (const id of playerIds) {
    if (typeof id !== "string" || !poolSet.has(id)) {
      return makeErrorResponse(
        res,
        400,
        "Each player id must belong to the session contributor pool."
      );
    }
  }

  const roundIndex = resolveSessionRoundIndex(session);
  try {
    const vote = upsertVoteB({
      sessionId,
      playerId: auth.playerId,
      playerIds,
      roundIndex
    });

    return res.json({
      session_id: sessionId,
      puzzle_b_choices: parseJson(vote.puzzle_b_choices, []),
      updated_at: vote.updated_at
    });
  } catch (error) {
    return makeErrorResponse(res, 400, error.message);
  }
});

router.post("/sessions/:id/ratings", (req, res) => {
  const sessionId = req.params.id;
  const auth = ensurePlayer(req, res, sessionId);
  if (!auth) {
    return;
  }

  const session = getSessionById(sessionId);
  if (!session) {
    return makeErrorResponse(res, 404, "Session not found.");
  }

  if (!allowsGameRatings(session)) {
    return makeErrorResponse(
      res,
      409,
      "Game ratings are only open after the final reveal (or during thank-you)."
    );
  }

  const raw = req.body?.rating;
  const rating = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;

  try {
    const row = upsertGameRating({
      sessionId,
      playerId: auth.playerId,
      rating
    });

    return res.json({
      session_id: sessionId,
      rating: row.rating,
      updated_at: row.updated_at
    });
  } catch (error) {
    return makeErrorResponse(res, 400, error.message);
  }
});

router.get("/sessions/:id/votes/summary", (req, res) => {
  const sessionId = req.params.id;
  const auth = ensureFacilitator(req, res, sessionId);
  if (!auth) {
    return;
  }

  const session = getSessionById(sessionId);
  if (!session) {
    return makeErrorResponse(res, 404, "Session not found.");
  }

  const allPlayers = getPlayersBySessionId(sessionId);
  const roundIndex = resolveSessionRoundIndex(session);
  const votes = getVotesBySessionAndRound(sessionId, roundIndex);
  const summary = buildVoteSummary(votes, allPlayers.length);
  const puzzleRun = getPuzzleRunBySessionAndRound(sessionId, roundIndex);

  let scoring = { enabled: false };
  if (config.voteScoringEnabled) {
    scoring = buildVoteScoringOptional({
      votes,
      allPlayers,
      puzzleRun,
      puzzleAHistogram: summary.puzzle_a_histogram,
      strictPuzzleB: config.voteScoringStrictPuzzleB
    });
  }

  return res.json({
    session_id: session.id,
    state: session.state,
    ...summary,
    scoring
  });
});

router.get("/sessions/:id", (req, res) => {
  const sessionId = req.params.id;
  const auth = ensureFacilitator(req, res, sessionId);
  if (!auth) {
    return;
  }

  const session = getSessionById(sessionId);
  if (!session) {
    return makeErrorResponse(res, 404, "Session not found.");
  }

  const allPlayers = getPlayersBySessionId(sessionId);
  const submittedPlayers = getSubmittedPlayersBySessionId(sessionId);
  const sessionPool = getSessionPoolBySessionId(sessionId);
  const generationFailure = getGenerationFailure(sessionId);
  const roundIndex = resolveSessionRoundIndex(session);
  const puzzleRun = getPuzzleRunBySessionAndRound(sessionId, roundIndex);
  const projector = buildFacilitatorProjectorPayload({
    sessionId,
    session,
    allPlayers,
    puzzleRun,
    sessionPool
  });

  return res.json({
    session_id: session.id,
    code: session.code,
    state: session.state,
    test_mode: Boolean(session.test_mode),
    total_players: allPlayers.length,
    submitted_players: submittedPlayers.length,
    submission_percentage:
      allPlayers.length === 0 ? 0 : Math.round((submittedPlayers.length / allPlayers.length) * 100),
    pool_size: sessionPool?.n ?? null,
    generation_in_flight: isGenerationInFlight(sessionId),
    generation_error: generationFailure,
    minimum_players_to_lock: config.minimumPlayersToLock,
    contributor_pool_size: config.contributorPoolSize,
    puzzle: projector.puzzle,
    pool_roster: projector.pool_roster,
    reveal: projector.reveal,
    vote_tallies: projector.vote_tallies,
    multi_round: projector.multi_round,
    prior_rounds_roster: projector.prior_rounds_roster
  });
});

router.get("/sessions/:id/player", (req, res) => {
  const sessionId = req.params.id;
  const auth = ensurePlayer(req, res, sessionId);
  if (!auth) {
    return;
  }

  const session = getSessionById(sessionId);
  if (!session) {
    return makeErrorResponse(res, 404, "Session not found.");
  }

  const roundIndex = resolveSessionRoundIndex(session);
  const puzzleRun = getPuzzleRunBySessionAndRound(sessionId, roundIndex);
  const sessionPool = getSessionPoolBySessionId(sessionId);
  const allPlayersForProjection = getPlayersBySessionId(sessionId);
  const projector = buildFacilitatorProjectorPayload({
    sessionId,
    session,
    allPlayers: allPlayersForProjection,
    puzzleRun,
    sessionPool
  });

  const playerChoices = (projector.pool_roster || []).map((row) => ({
    player_id: row.player_id,
    display_name: row.display_name,
    facts: row.facts
  }));

  const self = getPlayerById(auth.playerId);
  const voteRow = getVoteByPlayer(sessionId, auth.playerId, roundIndex);
  const ratingRow = getGameRatingByPlayer(sessionId, auth.playerId);

  return res.json({
    session_id: session.id,
    state: session.state,
    my_game_rating: ratingRow?.rating ?? null,
    me: self
      ? {
          player_id: self.id,
          display_name: self.display_name,
          submitted_at: self.submitted_at,
          facts: {
            fact_a: self.fact_a,
            fact_b: self.fact_b,
            fact_c: self.fact_c
          }
        }
      : null,
    my_votes: {
      puzzle_a: voteRow?.puzzle_a_choice ?? null,
      puzzle_b: parseJson(voteRow?.puzzle_b_choices, null)
    },
    puzzle:
      puzzleRun == null
        ? null
        : {
            paragraphs: {
              A: puzzleRun.paragraph_a_text,
              B: puzzleRun.paragraph_b_text,
              C: puzzleRun.paragraph_c_text,
              D: puzzleRun.paragraph_d_text
            },
            player_choices: playerChoices
          },
    reveal: projector.reveal,
    prior_rounds_roster: projector.prior_rounds_roster,
    multi_round: projector.multi_round
  });
});

module.exports = {
  sessionsRouter: router
};
