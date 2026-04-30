const crypto = require("crypto");
const config = require("../config");

const DEFAULT_DEV_SECRET = "guess-the-prompt-dev-secret";

function getSecret() {
  if (config.playerTokenSecret) {
    return config.playerTokenSecret;
  }

  return DEFAULT_DEV_SECRET;
}

function base64UrlEncode(value) {
  return Buffer.from(value).toString("base64url");
}

function base64UrlDecode(value) {
  return Buffer.from(value, "base64url").toString("utf8");
}

function signRaw(payloadString) {
  return crypto.createHmac("sha256", getSecret()).update(payloadString).digest("base64url");
}

function signToken(payload) {
  const payloadWithIat = {
    ...payload,
    iat: Date.now()
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payloadWithIat));
  const signature = signRaw(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    throw new Error("Invalid token format.");
  }

  const [encodedPayload, signature] = token.split(".");
  if (!encodedPayload || !signature) {
    throw new Error("Invalid token format.");
  }

  const expected = signRaw(encodedPayload);
  const providedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (
    providedBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    throw new Error("Invalid token signature.");
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(encodedPayload));
  } catch (error) {
    throw new Error("Invalid token payload.");
  }

  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid token payload.");
  }

  return payload;
}

function extractBearerToken(headerValue) {
  if (!headerValue) {
    return null;
  }

  const [scheme, token] = String(headerValue).split(" ");
  if (scheme !== "Bearer" || !token) {
    return null;
  }

  return token;
}

module.exports = {
  signToken,
  verifyToken,
  extractBearerToken
};
