const config = require("../config");
const { getDatabase } = require("../db/database");
const { log } = require("../logger");

function runRetentionSweep() {
  const db = getDatabase();
  const cutoff = new Date(Date.now() - config.retentionHours * 60 * 60 * 1000).toISOString();

  const result = db
    .prepare("DELETE FROM sessions WHERE created_at < ?")
    .run(cutoff);

  if (result.changes > 0) {
    log("info", "retention_sweep_deleted_sessions", {
      deletedSessions: result.changes,
      cutoff
    });
  }

  return result.changes;
}

function startRetentionJob() {
  const timer = setInterval(() => {
    try {
      runRetentionSweep();
    } catch (error) {
      log("error", "retention_sweep_failed", { error: error.message });
    }
  }, config.retentionSweepIntervalMs);

  // Allow process shutdown even if timer is still active.
  timer.unref();

  return timer;
}

module.exports = {
  runRetentionSweep,
  startRetentionJob
};
