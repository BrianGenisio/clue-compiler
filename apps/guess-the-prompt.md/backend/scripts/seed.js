const { initializeDatabase, closeDatabase } = require("../src/db/database");
const {
  createSession,
  createPlayer,
  upsertPlayerFacts,
  savePuzzleRun
} = require("../src/db/repositories");
const { log } = require("../src/logger");

const SEED_SESSION_CODE = "SEED01";

const SAMPLE_FACTS = [
  ["I can solve a Rubik cube blindfolded", "I collect vintage maps", "I almost adopted a llama"],
  ["I once won a pie-baking contest", "I juggle while walking meetings", "I have eaten durian in five countries"],
  ["I restore old typewriters", "I can identify birds by sound", "I got stuck overnight in an airport museum"],
  ["I can tie twenty knots from memory", "I keep a spreadsheet for hot sauce", "I learned to surf before I learned to drive"],
  ["I speak in movie quotes at breakfast", "I build tiny LEGO cities", "I was once a parade float driver"],
  ["I can whistle in harmony", "I practice calligraphy on receipts", "I camped on a glacier"],
  ["I bake bread every Sunday", "I have completed a silent retreat", "I keep a cactus named Turbo"],
  ["I have run a marathon in costume", "I sketch train stations for fun", "I once got lost in a hedge maze"]
];

function seed() {
  initializeDatabase();

  const session = createSession({
    code: SEED_SESSION_CODE
  });

  const playerIds = SAMPLE_FACTS.map((facts, index) => {
    const player = createPlayer({
      sessionId: session.id,
      displayName: `Player ${index + 1}`
    });

    upsertPlayerFacts({
      sessionId: session.id,
      playerId: player.id,
      factA: facts[0],
      factB: facts[1],
      factC: facts[2]
    });

    return player.id;
  });

  savePuzzleRun({
    sessionId: session.id,
    roundIndex: 1,
    poolPlayerIds: playerIds,
    secretContributorIds: playerIds.slice(0, 3),
    k: 3,
    n: playerIds.length,
    paragraphsByLabel: {
      A: "A traveler maps coastlines in notebooks while kneading dough between dawn runs and plans one day to host a llama-friendly marathon.",
      B: "Someone whistles through museum halls, folds knots by moonlight, and leaves tiny city sketches near train stations before breakfast coffee cools.",
      C: "A collector of vintage maps balances juggling drills with silent retreat habits, then finishes each week with fresh sourdough and a cactus roll call.",
      D: "At dawn, a calligrapher navigates glacier camps, restores old machines, and studies birdsong to decide which hot sauce belongs in emergency kits."
    },
    orderSeed: 17,
    realLabel: "C",
    generationPayloadVersion: "seed-v1"
  });

  log("info", "seed_complete", {
    sessionId: session.id,
    code: session.code,
    playersSeeded: playerIds.length
  });
}

try {
  seed();
} catch (error) {
  log("error", "seed_failed", { error: error.message });
  process.exitCode = 1;
} finally {
  closeDatabase();
}
