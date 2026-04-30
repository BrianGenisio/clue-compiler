const express = require("express");
const path = require("path");
const config = require("./config");
const { log, requestLogger } = require("./logger");
const { initializeDatabase, closeDatabase } = require("./db/database");
const { startRetentionJob } = require("./jobs/retention");
const { sessionsRouter } = require("./routes/sessions");

const app = express();
initializeDatabase();
const retentionTimer = startRetentionJob();

app.use(express.json());
app.use(requestLogger);
app.use(sessionsRouter);

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    env: config.env,
    session_test_mode: config.allowSessionTestMode
  });
});

app.use(express.static(config.frontendDir));

app.get("*", (_req, res) => {
  res.sendFile(path.join(config.frontendDir, "index.html"));
});

const server = app.listen(config.port, () => {
  log("info", "server_started", {
    env: config.env,
    port: config.port
  });
});

function shutdown(signal) {
  log("info", "server_shutdown_start", { signal });
  clearInterval(retentionTimer);

  server.close(() => {
    closeDatabase();
    log("info", "server_shutdown_complete", { signal });
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

