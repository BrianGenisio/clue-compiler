const { randomUUID } = require("crypto");
const { getDatabase } = require("./database");
const { assertValidTransition, SESSION_STATES } = require("../domain/sessionState");

const VALID_PUZZLE_LABELS = new Set(["A", "B", "C", "D"]);

function nowIso() {
  return new Date().toISOString();
}

function normalizeTrimmedString(value, fieldName, { required = false, maxLength = 80 } = {}) {
  if (value == null || value === "") {
    if (required) {
      throw new Error(`${fieldName} is required.`);
    }

    return null;
  }

  if (typeof value !== "string") {
    throw new Error(`${fieldName} must be a string.`);
  }

  const trimmed = value.trim();

  if (required && trimmed.length === 0) {
    throw new Error(`${fieldName} is required.`);
  }

  if (trimmed.length > maxLength) {
    throw new Error(`${fieldName} must be at most ${maxLength} characters.`);
  }

  return trimmed.length === 0 ? null : trimmed;
}

function serializeJson(value, fieldName) {
  try {
    return JSON.stringify(value);
  } catch (error) {
    throw new Error(`Unable to serialize ${fieldName} as JSON.`);
  }
}

function createSession({ code, state = "LOBBY", id = randomUUID(), testMode = false }) {
  if (!SESSION_STATES.includes(state)) {
    throw new Error(`Invalid session state "${state}".`);
  }

  const normalizedCode = normalizeTrimmedString(code, "code", { required: true, maxLength: 12 });

  const db = getDatabase();
  const createdAt = nowIso();

  db.prepare(
    `
      INSERT INTO sessions (id, code, state, created_at, test_mode)
      VALUES (?, ?, ?, ?, ?)
    `
  ).run(id, normalizedCode.toUpperCase(), state, createdAt, testMode ? 1 : 0);

  return getSessionById(id);
}

function getSessionById(sessionId) {
  const db = getDatabase();
  return db.prepare("SELECT * FROM sessions WHERE id = ?").get(sessionId) || null;
}

function getSessionByCode(code) {
  const normalizedCode = normalizeTrimmedString(code, "code", { required: true, maxLength: 12 });
  const db = getDatabase();
  return (
    db
      .prepare("SELECT * FROM sessions WHERE code = ?")
      .get(normalizedCode.toUpperCase()) || null
  );
}

function transitionSessionState({ sessionId, nextState }) {
  const db = getDatabase();
  const currentSession = getSessionById(sessionId);

  if (!currentSession) {
    throw new Error("Session not found.");
  }

  assertValidTransition(currentSession.state, nextState);

  const timestamp = nowIso();
  const updates = {
    state: nextState,
    locked_at: currentSession.locked_at,
    generation_started_at: currentSession.generation_started_at,
    generation_completed_at: currentSession.generation_completed_at
  };

  if (nextState === "LOCKED" && !updates.locked_at) {
    updates.locked_at = timestamp;
  }

  if (nextState === "GENERATING") {
    updates.generation_started_at = timestamp;
    updates.generation_completed_at = null;
  }

  if (nextState === "PUZZLE_A" && !updates.generation_completed_at) {
    updates.generation_completed_at = timestamp;
  }

  db.prepare(
    `
      UPDATE sessions
      SET state = ?, locked_at = ?, generation_started_at = ?, generation_completed_at = ?
      WHERE id = ?
    `
  ).run(
    updates.state,
    updates.locked_at,
    updates.generation_started_at,
    updates.generation_completed_at,
    sessionId
  );

  return getSessionById(sessionId);
}

function createPlayer({ sessionId, displayName = null, id = randomUUID() }) {
  const db = getDatabase();
  const timestamp = nowIso();
  const normalizedDisplayName = normalizeTrimmedString(displayName, "display_name", {
    required: false,
    maxLength: 80
  });

  db.prepare(
    `
      INSERT INTO players (id, session_id, display_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `
  ).run(id, sessionId, normalizedDisplayName, timestamp, timestamp);

  return getPlayerById(id);
}

function getPlayerById(playerId) {
  const db = getDatabase();
  return db.prepare("SELECT * FROM players WHERE id = ?").get(playerId) || null;
}

function getPlayersBySessionId(sessionId) {
  const db = getDatabase();
  return db
    .prepare(
      `
        SELECT * FROM players
        WHERE session_id = ?
        ORDER BY created_at ASC
      `
    )
    .all(sessionId);
}

function getSubmittedPlayersBySessionId(sessionId) {
  const db = getDatabase();
  return db
    .prepare(
      `
        SELECT * FROM players
        WHERE session_id = ?
          AND fact_a IS NOT NULL
          AND fact_b IS NOT NULL
          AND fact_c IS NOT NULL
          AND length(trim(fact_a)) > 0
          AND length(trim(fact_b)) > 0
          AND length(trim(fact_c)) > 0
      `
    )
    .all(sessionId);
}

function getPlayersByIds(playerIds) {
  if (!Array.isArray(playerIds) || playerIds.length === 0) {
    return [];
  }

  const db = getDatabase();
  const placeholders = playerIds.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `
        SELECT * FROM players
        WHERE id IN (${placeholders})
      `
    )
    .all(...playerIds);

  const byId = new Map(rows.map((row) => [row.id, row]));
  return playerIds.map((playerId) => byId.get(playerId)).filter(Boolean);
}

function upsertPlayerFacts({
  sessionId,
  playerId,
  factA,
  factB,
  factC,
  factARaw = null,
  factADisplay = null,
  factBRaw = null,
  factBDisplay = null,
  factCRaw = null,
  factCDisplay = null
}) {
  const db = getDatabase();
  const timestamp = nowIso();
  const normalizedFactA = normalizeTrimmedString(factA, "fact_a", { required: true });
  const normalizedFactB = normalizeTrimmedString(factB, "fact_b", { required: true });
  const normalizedFactC = normalizeTrimmedString(factC, "fact_c", { required: true });

  const player = getPlayerById(playerId);
  if (!player || player.session_id !== sessionId) {
    throw new Error("Player not found in session.");
  }

  db.prepare(
    `
      UPDATE players
      SET
        fact_a = ?,
        fact_b = ?,
        fact_c = ?,
        fact_a_raw = ?,
        fact_a_display = ?,
        fact_b_raw = ?,
        fact_b_display = ?,
        fact_c_raw = ?,
        fact_c_display = ?,
        submitted_at = ?,
        updated_at = ?
      WHERE id = ? AND session_id = ?
    `
  ).run(
    normalizedFactA,
    normalizedFactB,
    normalizedFactC,
    normalizeTrimmedString(factARaw, "fact_a_raw"),
    normalizeTrimmedString(factADisplay, "fact_a_display"),
    normalizeTrimmedString(factBRaw, "fact_b_raw"),
    normalizeTrimmedString(factBDisplay, "fact_b_display"),
    normalizeTrimmedString(factCRaw, "fact_c_raw"),
    normalizeTrimmedString(factCDisplay, "fact_c_display"),
    timestamp,
    timestamp,
    playerId,
    sessionId
  );

  return getPlayerById(playerId);
}

function savePuzzleRun({
  sessionId,
  roundIndex = 1,
  poolPlayerIds,
  secretContributorIds,
  k,
  n,
  paragraphsByLabel,
  orderSeed,
  realLabel,
  generationPayloadVersion,
  id = randomUUID()
}) {
  if (!Array.isArray(poolPlayerIds) || poolPlayerIds.length !== n) {
    throw new Error("pool_player_ids length must equal n.");
  }

  if (!Array.isArray(secretContributorIds) || secretContributorIds.length !== k) {
    throw new Error("secret_contributor_ids length must equal k.");
  }

  if (!VALID_PUZZLE_LABELS.has(realLabel)) {
    throw new Error("real_label must be one of A, B, C, D.");
  }

  for (const label of VALID_PUZZLE_LABELS) {
    if (!paragraphsByLabel[label] || typeof paragraphsByLabel[label] !== "string") {
      throw new Error(`Missing paragraph for label ${label}.`);
    }
  }

  const db = getDatabase();
  const createdAt = nowIso();

  db.prepare(
    `
      INSERT INTO puzzle_runs (
        id,
        session_id,
        round_index,
        pool_player_ids,
        secret_contributor_ids,
        k,
        n,
        paragraph_a_text,
        paragraph_b_text,
        paragraph_c_text,
        paragraph_d_text,
        order_seed,
        real_label,
        generation_payload_version,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
  ).run(
    id,
    sessionId,
    roundIndex,
    serializeJson(poolPlayerIds, "pool_player_ids"),
    serializeJson(secretContributorIds, "secret_contributor_ids"),
    k,
    n,
    paragraphsByLabel.A.trim(),
    paragraphsByLabel.B.trim(),
    paragraphsByLabel.C.trim(),
    paragraphsByLabel.D.trim(),
    orderSeed,
    realLabel,
    generationPayloadVersion,
    createdAt
  );

  return getPuzzleRunBySessionAndRound(sessionId, roundIndex);
}

function getPuzzleRunBySessionAndRound(sessionId, roundIndex) {
  const db = getDatabase();
  return (
    db
      .prepare(
        "SELECT * FROM puzzle_runs WHERE session_id = ? AND round_index = ? ORDER BY created_at DESC LIMIT 1"
      )
      .get(sessionId, roundIndex) || null
  );
}

/** @deprecated use getPuzzleRunBySessionAndRound — kept for tests / callers passing single arg */
function getPuzzleRunBySessionId(sessionId) {
  const db = getDatabase();
  return (
    db
      .prepare(
        "SELECT * FROM puzzle_runs WHERE session_id = ? ORDER BY round_index DESC, created_at DESC LIMIT 1"
      )
      .get(sessionId) || null
  );
}

function upsertSessionPool({
  sessionId,
  poolPlayerIds,
  secretContributorIds,
  n,
  k,
  orderSeed,
  id = randomUUID()
}) {
  if (!Array.isArray(poolPlayerIds) || poolPlayerIds.length !== n) {
    throw new Error("pool_player_ids length must match n.");
  }

  if (!Array.isArray(secretContributorIds) || secretContributorIds.length !== k) {
    throw new Error("secret_contributor_ids length must match k.");
  }

  const db = getDatabase();
  const timestamp = nowIso();

  db.prepare(
    `
      INSERT INTO session_pools (
        id,
        session_id,
        pool_player_ids,
        secret_contributor_ids,
        n,
        k,
        order_seed,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id)
      DO UPDATE SET
        pool_player_ids = excluded.pool_player_ids,
        secret_contributor_ids = excluded.secret_contributor_ids,
        n = excluded.n,
        k = excluded.k,
        order_seed = excluded.order_seed,
        updated_at = excluded.updated_at
    `
  ).run(
    id,
    sessionId,
    serializeJson(poolPlayerIds, "pool_player_ids"),
    serializeJson(secretContributorIds, "secret_contributor_ids"),
    n,
    k,
    orderSeed,
    timestamp,
    timestamp
  );

  return getSessionPoolBySessionId(sessionId);
}

function getSessionPoolBySessionId(sessionId) {
  const db = getDatabase();
  return db.prepare("SELECT * FROM session_pools WHERE session_id = ?").get(sessionId) || null;
}

function upsertVoteA({ sessionId, playerId, choice, roundIndex }) {
  if (!VALID_PUZZLE_LABELS.has(choice)) {
    throw new Error("puzzle_a_choice must be one of A, B, C, D.");
  }

  return upsertVote({
    sessionId,
    playerId,
    roundIndex,
    puzzleAChoice: choice,
    puzzleBChoices: null
  });
}

function upsertVoteB({ sessionId, playerId, playerIds, roundIndex }) {
  if (!Array.isArray(playerIds) || playerIds.length !== 3) {
    throw new Error("puzzle_b_choices must contain exactly 3 player ids.");
  }

  if (new Set(playerIds).size !== playerIds.length) {
    throw new Error("puzzle_b_choices must contain unique player ids.");
  }

  return upsertVote({
    sessionId,
    playerId,
    roundIndex,
    puzzleAChoice: null,
    puzzleBChoices: playerIds
  });
}

function upsertVote({ sessionId, playerId, roundIndex, puzzleAChoice, puzzleBChoices }) {
  const db = getDatabase();
  const timestamp = nowIso();
  const ri = Number(roundIndex) || 1;

  db.prepare(
    `
      INSERT INTO votes (
        id, session_id, player_id, round_index, puzzle_a_choice, puzzle_b_choices, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (session_id, player_id, round_index)
      DO UPDATE SET
        puzzle_a_choice = COALESCE(excluded.puzzle_a_choice, votes.puzzle_a_choice),
        puzzle_b_choices = COALESCE(excluded.puzzle_b_choices, votes.puzzle_b_choices),
        updated_at = excluded.updated_at
    `
  ).run(
    randomUUID(),
    sessionId,
    playerId,
    ri,
    puzzleAChoice,
    puzzleBChoices ? serializeJson(puzzleBChoices, "puzzle_b_choices") : null,
    timestamp,
    timestamp
  );

  return getVoteByPlayer(sessionId, playerId, ri);
}

function getVoteByPlayer(sessionId, playerId, roundIndex = 1) {
  const db = getDatabase();
  return (
    db
      .prepare(
        "SELECT * FROM votes WHERE session_id = ? AND player_id = ? AND round_index = ?"
      )
      .get(sessionId, playerId, roundIndex) || null
  );
}

function getVotesBySessionId(sessionId) {
  const db = getDatabase();
  return db
    .prepare(
      `
        SELECT * FROM votes
        WHERE session_id = ?
        ORDER BY round_index ASC, updated_at ASC
      `
    )
    .all(sessionId);
}

function getVotesBySessionAndRound(sessionId, roundIndex) {
  const db = getDatabase();
  return db
    .prepare(
      `
        SELECT * FROM votes
        WHERE session_id = ? AND round_index = ?
        ORDER BY updated_at ASC
      `
    )
    .all(sessionId, roundIndex);
}

function setSessionMultiRoundPlan({ sessionId, enabled, planRounds, totalRounds }) {
  const db = getDatabase();
  const planJson =
    enabled && Array.isArray(planRounds) ? serializeJson(planRounds, "pool_round_plan") : null;
  db.prepare(
    `
      UPDATE sessions
      SET
        multi_pool_rounds = ?,
        pool_round_plan_json = ?,
        pool_round_total = ?,
        pool_round_current = 1
      WHERE id = ?
    `
  ).run(enabled ? 1 : 0, planJson, totalRounds, sessionId);
  return getSessionById(sessionId);
}

function bumpSessionPoolRound(sessionId) {
  const db = getDatabase();
  db.prepare(
    `
      UPDATE sessions
      SET pool_round_current = pool_round_current + 1
      WHERE id = ?
    `
  ).run(sessionId);
  return getSessionById(sessionId);
}

function createGenerationArtifact({
  sessionId,
  puzzleRunId = null,
  retryIndex,
  rawModelResponse,
  selfCheckJson = null,
  finalParagraphs = null,
  decoyRationale = null,
  id = randomUUID()
}) {
  const db = getDatabase();
  const createdAt = nowIso();

  db.prepare(
    `
      INSERT INTO generation_artifacts (
        id,
        session_id,
        puzzle_run_id,
        retry_index,
        raw_model_response,
        self_check_json,
        final_paragraphs_json,
        decoy_rationale_json,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
  ).run(
    id,
    sessionId,
    puzzleRunId,
    retryIndex,
    String(rawModelResponse),
    selfCheckJson ? serializeJson(selfCheckJson, "self_check_json") : null,
    finalParagraphs ? serializeJson(finalParagraphs, "final_paragraphs_json") : null,
    decoyRationale ? serializeJson(decoyRationale, "decoy_rationale_json") : null,
    createdAt
  );

  return getGenerationArtifactById(id);
}

function getGenerationArtifactById(artifactId) {
  const db = getDatabase();
  return db.prepare("SELECT * FROM generation_artifacts WHERE id = ?").get(artifactId) || null;
}

function getLatestFinalGenerationArtifactBySessionId(sessionId) {
  const db = getDatabase();
  return (
    db
      .prepare(
        `
          SELECT * FROM generation_artifacts
          WHERE session_id = ? AND puzzle_run_id IS NOT NULL
          ORDER BY created_at DESC
          LIMIT 1
        `
      )
      .get(sessionId) || null
  );
}

function getLatestFinalGenerationArtifactForPuzzleRun(puzzleRunId) {
  if (!puzzleRunId) {
    return null;
  }
  const db = getDatabase();
  return (
    db
      .prepare(
        `
          SELECT * FROM generation_artifacts
          WHERE puzzle_run_id = ?
          ORDER BY created_at DESC
          LIMIT 1
        `
      )
      .get(puzzleRunId) || null
  );
}

function upsertGameRating({ sessionId, playerId, rating }) {
  if (!Number.isInteger(rating) || rating < 0 || rating > 10) {
    throw new Error("rating must be an integer from 0 through 10.");
  }

  const db = getDatabase();
  const timestamp = nowIso();

  db.prepare(
    `
      INSERT INTO session_game_ratings (
        id, session_id, player_id, rating, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (session_id, player_id)
      DO UPDATE SET
        rating = excluded.rating,
        updated_at = excluded.updated_at
    `
  ).run(randomUUID(), sessionId, playerId, rating, timestamp, timestamp);

  return getGameRatingByPlayer(sessionId, playerId);
}

function getGameRatingByPlayer(sessionId, playerId) {
  const db = getDatabase();
  return (
    db
      .prepare(
        "SELECT * FROM session_game_ratings WHERE session_id = ? AND player_id = ?"
      )
      .get(sessionId, playerId) || null
  );
}

function getGameRatingHistogram(sessionId) {
  const db = getDatabase();
  const rows = db
    .prepare(
      `
        SELECT rating, COUNT(*) AS c
        FROM session_game_ratings
        WHERE session_id = ?
        GROUP BY rating
      `
    )
    .all(sessionId);

  const histogram = Array(11).fill(0);
  let submissionCount = 0;
  for (const row of rows) {
    const bucket = row.rating;
    const count = row.c;
    if (bucket >= 0 && bucket <= 10 && Number.isInteger(bucket)) {
      histogram[bucket] = count;
      submissionCount += count;
    }
  }

  return { histogram, submission_count: submissionCount };
}

module.exports = {
  createSession,
  getSessionById,
  getSessionByCode,
  transitionSessionState,
  createPlayer,
  getPlayerById,
  getPlayersBySessionId,
  getSubmittedPlayersBySessionId,
  getPlayersByIds,
  upsertPlayerFacts,
  savePuzzleRun,
  getPuzzleRunBySessionId,
  getPuzzleRunBySessionAndRound,
  upsertSessionPool,
  getSessionPoolBySessionId,
  upsertVoteA,
  upsertVoteB,
  getVoteByPlayer,
  getVotesBySessionId,
  getVotesBySessionAndRound,
  setSessionMultiRoundPlan,
  bumpSessionPoolRound,
  createGenerationArtifact,
  getGenerationArtifactById,
  getLatestFinalGenerationArtifactBySessionId,
  getLatestFinalGenerationArtifactForPuzzleRun,
  upsertGameRating,
  getGameRatingByPlayer,
  getGameRatingHistogram
};
