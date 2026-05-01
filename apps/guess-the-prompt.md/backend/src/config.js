const path = require("path");
const dotenv = require("dotenv");

dotenv.config();

const ALLOWED_ENVS = new Set(["development", "production"]);
const env = process.env.NODE_ENV || "development";

if (!ALLOWED_ENVS.has(env)) {
  throw new Error(
    `Invalid NODE_ENV "${env}". Allowed values: development, production.`
  );
}

const port = Number(process.env.PORT || 3000);
const logLevel = process.env.LOG_LEVEL || "info";
const frontendDir = path.resolve(__dirname, "../../frontend");
const dataDir = path.resolve(__dirname, "../data");
const databasePath = process.env.DATABASE_PATH || path.join(dataDir, "guess-the-prompt.sqlite");
const retentionHours = Number(process.env.RETENTION_HOURS || 24);
const retentionSweepIntervalMs = Number(
  process.env.RETENTION_SWEEP_INTERVAL_MS || 15 * 60 * 1000
);
const playerTokenSecret = process.env.PLAYER_TOKEN_SECRET || "";
const sessionCodeLength = Number(process.env.SESSION_CODE_LENGTH || 6);
const minimumPlayersToLock = Number(process.env.MIN_PLAYERS_TO_LOCK || 4);
const contributorPoolSize = Number(process.env.CONTRIBUTOR_POOL_SIZE || 8);
/** Multi-round plans split evenly; no pool smaller than this unless we borrow players across rounds. */
const contributorPoolMinPlayers = Number(process.env.CONTRIBUTOR_POOL_MIN_PLAYERS || 4);
const contributorGuessCount = Number(process.env.CONTRIBUTOR_GUESS_COUNT || 3);
const generationTimeoutMs = Number(process.env.GENERATION_TIMEOUT_MS || 60000);
const generationMaxRetries = Number(process.env.GENERATION_MAX_RETRIES || 2);
const generationPayloadVersion = process.env.GENERATION_PAYLOAD_VERSION || "v1";
const generationSelfCheckEnabled = process.env.GENERATION_SELF_CHECK_ENABLED !== "false";
const openaiApiKey = (process.env.OPENAI_API_KEY || "").trim();
const openaiModel = process.env.OPENAI_MODEL || "gpt-4.1-mini";

const envGenerationProvider = (process.env.GENERATION_PROVIDER || "").trim().toLowerCase();
let generationProvider;
if (envGenerationProvider === "mock" || envGenerationProvider === "openai") {
  generationProvider = envGenerationProvider;
} else if (envGenerationProvider) {
  generationProvider = envGenerationProvider;
} else if (openaiApiKey) {
  generationProvider = "openai";
} else {
  generationProvider = "mock";
}
const factNormalizationEnabled = process.env.FACT_NORMALIZATION_ENABLED === "true";
const factBlocklistTerms = (process.env.FACT_BLOCKLIST_TERMS || "slur-placeholder")
  .split(",")
  .map((term) => term.trim().toLowerCase())
  .filter(Boolean);
const voteScoringEnabled = process.env.VOTE_SCORING_ENABLED === "true";
const voteScoringStrictPuzzleB = process.env.VOTE_SCORING_STRICT_PUZZLE_B !== "false";

/** Synthetic players + facts for facilitator testing; off in production unless explicitly enabled. */
const allowSessionTestMode =
  env !== "production" || process.env.ALLOW_SESSION_TEST_MODE === "true";

if (env === "production" && !playerTokenSecret) {
  throw new Error("PLAYER_TOKEN_SECRET is required in production.");
}

module.exports = {
  env,
  isProduction: env === "production",
  port,
  logLevel,
  frontendDir,
  dataDir,
  databasePath,
  retentionHours,
  retentionSweepIntervalMs,
  playerTokenSecret,
  sessionCodeLength,
  minimumPlayersToLock,
  contributorPoolSize,
  contributorPoolMinPlayers,
  contributorGuessCount,
  generationProvider,
  generationTimeoutMs,
  generationMaxRetries,
  generationPayloadVersion,
  generationSelfCheckEnabled,
  openaiApiKey,
  openaiModel,
  factNormalizationEnabled,
  factBlocklistTerms,
  voteScoringEnabled,
  voteScoringStrictPuzzleB,
  allowSessionTestMode
};

