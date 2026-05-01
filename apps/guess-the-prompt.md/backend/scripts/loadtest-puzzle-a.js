#!/usr/bin/env node
/**
 * Pressure-test Puzzle A: mint player JWTs (same algorithm as src/auth/token.js)
 * and POST /votes/a for each player ID listed.
 *
 * Player IDs: export from SQLite on the server:
 *   sqlite3 "$DATABASE_PATH" "SELECT id FROM players WHERE session_id='YOUR_SESSION_UUID';"
 *
 * Usage:
 *   export PLAYER_TOKEN_SECRET='same-as-production'
 *   node scripts/loadtest-puzzle-a.js BASE_URL SESSION_ID PATH_TO_IDS_TXT [choice-mode]
 *
 * choice-mode:
 *   spread (default) — cycles A,B,C,D across players
 *   A | B | C | D    — everyone picks the same letter
 *
 * Example:
 *   node scripts/loadtest-puzzle-a.js https://sea-lion-app-pfg65.ondigitalocean.app \\
 *     9277c634-d6d4-4791-8252-5ba01a248015 /tmp/player-ids.txt spread
 */

const crypto = require("crypto");
const fs = require("fs");

function base64UrlEncode(value) {
  return Buffer.from(value).toString("base64url");
}

function signRaw(secret, payloadString) {
  return crypto.createHmac("sha256", secret).update(payloadString).digest("base64url");
}

function signPlayerToken(secret, sessionId, playerId) {
  const payloadWithIat = {
    role: "player",
    sessionId,
    playerId,
    iat: Date.now()
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payloadWithIat));
  const signature = signRaw(secret, encodedPayload);
  return `${encodedPayload}.${signature}`;
}

async function main() {
  const secret = process.env.PLAYER_TOKEN_SECRET || "";
  const [, , baseUrl, sessionId, idsPath, choiceArg = "spread"] = process.argv;

  if (!secret.trim()) {
    console.error("Set PLAYER_TOKEN_SECRET to the production secret (App Platform → Settings → env).");
    process.exit(1);
  }
  if (!baseUrl || !sessionId || !idsPath) {
    console.error(
      "Usage: PLAYER_TOKEN_SECRET=... node scripts/loadtest-puzzle-a.js BASE_URL SESSION_ID IDS_TXT [spread|A|B|C|D]"
    );
    process.exit(1);
  }

  const raw = fs.readFileSync(idsPath, "utf8");
  const ids = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (ids.length === 0) {
    console.error("No player IDs in file:", idsPath);
    process.exit(1);
  }

  const letters = ["A", "B", "C", "D"];
  let ok = 0;
  let fail = 0;

  for (let i = 0; i < ids.length; i++) {
    const playerId = ids[i];
    let choice;
    if (choiceArg === "spread") {
      choice = letters[i % 4];
    } else if (letters.includes(choiceArg.toUpperCase())) {
      choice = choiceArg.toUpperCase();
    } else {
      console.error("choice must be spread or A|B|C|D");
      process.exit(1);
    }

    const token = signPlayerToken(secret, sessionId, playerId);
    const url = `${baseUrl.replace(/\/$/, "")}/sessions/${sessionId}/votes/a`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ choice })
    });

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`FAIL ${playerId.slice(0, 8)}… ${choice} HTTP ${res.status}`, body.error || body);
      fail += 1;
    } else {
      ok += 1;
    }

    if ((i + 1) % 20 === 0) {
      console.error(`progress ${i + 1}/${ids.length}`);
    }
  }

  console.log(JSON.stringify({ submitted: ids.length, ok, fail, choiceMode: choiceArg }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
