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
const contributorGuessCount = Number(process.env.CONTRIBUTOR_GUESS_COUNT || 3);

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
  contributorGuessCount
};

