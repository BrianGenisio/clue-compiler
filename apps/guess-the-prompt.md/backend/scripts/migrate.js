const { initializeDatabase, closeDatabase } = require("../src/db/database");
const { log } = require("../src/logger");

try {
  initializeDatabase();
  log("info", "migrations_complete");
} catch (error) {
  log("error", "migrations_failed", { error: error.message });
  process.exitCode = 1;
} finally {
  closeDatabase();
}
