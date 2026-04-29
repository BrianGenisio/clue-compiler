function log(level, message, meta = {}) {
  const payload = {
    level,
    message,
    ...meta,
    timestamp: new Date().toISOString()
  };

  console.log(JSON.stringify(payload));
}

function requestLogger(req, res, next) {
  const startedAt = Date.now();

  res.on("finish", () => {
    log("info", "http_request", {
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAt
    });
  });

  next();
}

module.exports = {
  log,
  requestLogger
};

