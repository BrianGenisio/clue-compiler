const config = require("../config");
const { createPlayer, upsertPlayerFacts } = require("../db/repositories");
const { signToken } = require("../auth/token");
const {
  validateFacts,
  normalizeFactForDisplay,
  normalizeWhitespace
} = require("./factSafety");

/** Plausible, distinct facts (≤80 chars); kept in sync with scripts/seed.js SAMPLE_FACTS. */
const TEST_PLAYER_FACT_FIXTURES = [
  ["I can solve a Rubik cube blindfolded", "I collect vintage maps", "I almost adopted a llama"],
  ["I once won a pie-baking contest", "I juggle while walking meetings", "I have eaten durian in five countries"],
  ["I restore old typewriters", "I can identify birds by sound", "I got stuck overnight in an airport museum"],
  ["I can tie twenty knots from memory", "I keep a spreadsheet for hot sauce", "I learned to surf before I learned to drive"],
  ["I speak in movie quotes at breakfast", "I build tiny LEGO cities", "I was once a parade float driver"],
  ["I can whistle in harmony", "I practice calligraphy on receipts", "I camped on a glacier"],
  ["I bake bread every Sunday", "I have completed a silent retreat", "I keep a cactus named Turbo"],
  ["I have run a marathon in costume", "I sketch train stations for fun", "I once got lost in a hedge maze"]
];

function applyFactsForTestPlayer({ sessionId, playerId, factA, factB, factC }) {
  const rawFacts = { factA, factB, factC };
  const factValidation = validateFacts({
    ...rawFacts,
    blockedTerms: config.factBlocklistTerms
  });

  if (Object.keys(factValidation.fieldErrors).length > 0) {
    throw new Error(
      `Test fixture failed safety checks: ${JSON.stringify(factValidation.fieldErrors)}`
    );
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

  upsertPlayerFacts({
    sessionId,
    playerId,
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
}

/**
 * Creates synthetic players with facts already submitted (lobby-ready).
 * @returns {Array<{ player_id: string, display_name: string, player_token: string, player_url_path: string }>}
 */
function seedTestModePlayers(sessionId) {
  const targetCount = Math.min(
    TEST_PLAYER_FACT_FIXTURES.length,
    Math.max(config.minimumPlayersToLock, config.contributorPoolSize)
  );

  const out = [];

  for (let index = 0; index < targetCount; index += 1) {
    const facts = TEST_PLAYER_FACT_FIXTURES[index];
    const displayName = `Test player ${index + 1}`;
    const player = createPlayer({
      sessionId,
      displayName
    });

    applyFactsForTestPlayer({
      sessionId,
      playerId: player.id,
      factA: facts[0],
      factB: facts[1],
      factC: facts[2]
    });

    const playerToken = signToken({
      role: "player",
      sessionId,
      playerId: player.id
    });

    const qs = new URLSearchParams({
      player_id: player.id,
      player_token: playerToken
    });

    out.push({
      player_id: player.id,
      display_name: displayName,
      player_token: playerToken,
      player_url_path: `/play/${sessionId}?${qs.toString()}`
    });
  }

  return out;
}

module.exports = {
  TEST_PLAYER_FACT_FIXTURES,
  seedTestModePlayers
};
