const express = require("express");
const path = require("path");
const config = require("./config");
const { log, requestLogger } = require("./logger");

const app = express();

app.use(express.json());
app.use(requestLogger);

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    env: config.env
  });
});

app.use(express.static(config.frontendDir));

app.get("*", (_req, res) => {
  res.sendFile(path.join(config.frontendDir, "index.html"));
});

app.listen(config.port, () => {
  log("info", "server_started", {
    env: config.env,
    port: config.port
  });
});

