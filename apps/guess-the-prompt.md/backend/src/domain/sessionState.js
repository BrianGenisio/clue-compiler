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
  ["REVEAL", new Set(["DONE"])],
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

module.exports = {
  SESSION_STATES,
  ALLOWED_TRANSITIONS,
  isSessionState,
  canTransition,
  assertSessionState,
  assertValidTransition
};
