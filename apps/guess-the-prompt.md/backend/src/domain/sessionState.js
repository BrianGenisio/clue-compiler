const SESSION_STATES = Object.freeze([
  "LOBBY",
  "LOCKED",
  "GENERATING",
  "PUZZLE_A",
  "PUZZLE_B",
  "REVEAL",
  "DONE"
]);

const SESSION_STATE_SET = new Set(SESSION_STATES);

const ALLOWED_TRANSITIONS = new Map([
  ["LOBBY", new Set(["LOCKED"])],
  ["LOCKED", new Set(["GENERATING"])],
  ["GENERATING", new Set(["PUZZLE_A", "LOCKED"])],
  ["PUZZLE_A", new Set(["PUZZLE_B"])],
  ["PUZZLE_B", new Set(["REVEAL"])],
  ["REVEAL", new Set(["DONE", "GENERATING"])],
  ["DONE", new Set([])]
]);

function isSessionState(value) {
  return SESSION_STATE_SET.has(value);
}

function assertSessionState(value) {
  if (!isSessionState(value)) {
    throw new Error(
      `Invalid session state "${value}". Allowed states: ${SESSION_STATES.join(", ")}`
    );
  }
}

function canTransition(currentState, nextState) {
  assertSessionState(currentState);
  assertSessionState(nextState);

  if (currentState === nextState) {
    return true;
  }

  return ALLOWED_TRANSITIONS.get(currentState).has(nextState);
}

function assertValidTransition(currentState, nextState) {
  if (!canTransition(currentState, nextState)) {
    throw new Error(
      `Illegal session transition "${currentState}" -> "${nextState}".`
    );
  }
}

/**
 * Active puzzle_run / votes: current pool round while playing or revealing that round.
 * DONE uses the last round (summary / thank-you).
 */
function resolveSessionRoundIndex(session) {
  const tot = Number(session.pool_round_total) || 1;
  if (session.state === "DONE") {
    return tot;
  }
  return Number(session.pool_round_current) || 1;
}

/** Session-wide game rating (final segment only for multi-round). */
function allowsGameRatings(session) {
  if (session.state === "DONE") {
    return true;
  }
  if (session.state !== "REVEAL") {
    return false;
  }
  const multi = Number(session.multi_pool_rounds) === 1;
  if (!multi) {
    return true;
  }
  const cur = Number(session.pool_round_current) || 1;
  const tot = Number(session.pool_round_total) || 1;
  return cur >= tot;
}

module.exports = {
  SESSION_STATES,
  ALLOWED_TRANSITIONS,
  isSessionState,
  canTransition,
  assertSessionState,
  assertValidTransition,
  resolveSessionRoundIndex,
  allowsGameRatings
};
