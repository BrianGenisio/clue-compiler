#!/usr/bin/env node
/**
 * Simulate many players through a session (join → facts → optional full facilitator drive).
 *
 * Writes a roster JSON (player_id + player_token per bot) like scripts/loadtest-tokens-*.json.
 * With FACILITATOR_TOKEN (or --facilitator-token), also drives: lock → generate → each round:
 *   PUZZLE_A (all vote A) → advance → PUZZLE_B (valid trios from pool) → advance → REVEAL → advance
 *   until DONE (multi-round aware).
 *
 * Usage:
 *   # Lobby must be open. Creates 65 players, saves roster, drives game:
 *   FACILITATOR_TOKEN='eyJ...' node scripts/simulate-session-load.js \\
 *     https://sea-lion-app-pfg65.ondigitalocean.app d7dd4eb1-daf9-4b53-8a6f-5c5e0ef42e50 65
 *
 *   # Join + facts only (save roster, you facilitate manually):
 *   node scripts/simulate-session-load.js BASE_URL SESSION_ID 65 --no-drive
 *
 *   # Resume driving from a saved roster (session already left lobby):
 *   FACILITATOR_TOKEN='...' node scripts/simulate-session-load.js BASE_URL SESSION_ID 0 \\
 *     --roster ./simulate-roster-d7dd4eb1.json --drive-only
 *
 * Env:
 *   FACILITATOR_TOKEN — Bearer token from facilitator create-session response (same session).
 */

const fs = require("fs");
const path = require("path");

const POLL_MS = 1500;
const GENERATION_TIMEOUT_MS = 120_000;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseArgs(argv) {
  const out = {
    baseUrl: null,
    sessionId: null,
    count: 0,
    noDrive: false,
    driveOnly: false,
    rosterPath: null,
    facilitatorToken: process.env.FACILITATOR_TOKEN || "",
    outfile: null,
    lockMultiPool: null
  };

  const pos = [];
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--no-drive") {
      out.noDrive = true;
    } else if (a === "--drive-only") {
      out.driveOnly = true;
    } else if (a === "--roster" && argv[i + 1]) {
      out.rosterPath = argv[++i];
    } else if (a === "--out" && argv[i + 1]) {
      out.outfile = argv[++i];
    } else if (a === "--facilitator-token" && argv[i + 1]) {
      out.facilitatorToken = argv[++i];
    } else if (a === "--lock-multi-pool") {
      out.lockMultiPool = true;
    } else if (a === "--lock-single-pool") {
      out.lockMultiPool = false;
    } else if (!a.startsWith("--")) {
      pos.push(a);
    }
  }

  out.baseUrl = pos[0];
  out.sessionId = pos[1];
  out.count = Number(pos[2] || 0);

  if (!out.outfile && out.sessionId) {
    const short = String(out.sessionId).replace(/-/g, "").slice(0, 12);
    out.outfile = path.join(__dirname, `simulate-roster-${short}.json`);
  }

  return out;
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { _raw: text };
  }
  if (!res.ok) {
    const err = new Error(body.error || `${res.status} ${url}`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

async function getFacilitatorSession(baseUrl, sessionId, facToken) {
  const url = `${baseUrl.replace(/\/$/, "")}/sessions/${sessionId}`;
  return fetchJson(url, {
    headers: { Authorization: `Bearer ${facToken}` }
  });
}

async function facPost(baseUrl, sessionId, facToken, segment, method = "POST", jsonBody = null) {
  const url = `${baseUrl.replace(/\/$/, "")}/sessions/${sessionId}/${segment}`;
  const init = {
    method,
    headers: { Authorization: `Bearer ${facToken}` }
  };
  if (jsonBody != null) {
    init.body = JSON.stringify(jsonBody);
  }
  const res = await fetch(url, init);
  const text = await res.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { _raw: text };
  }
  if (!res.ok && res.status !== 202) {
    const err = new Error(body.error || `${res.status} ${url}`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

async function waitForState(baseUrl, sessionId, facToken, okStates, timeoutMs, label = "") {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const data = await getFacilitatorSession(baseUrl, sessionId, facToken);
    if (okStates.includes(data.state)) {
      return data;
    }
    process.stderr.write(
      `\r${label}waiting… state=${data.state} ${Math.round((Date.now() - start) / 1000)}s   `
    );
    await sleep(POLL_MS);
  }
  throw new Error(`Timeout waiting for one of [${okStates.join(", ")}] ${label}`);
}

async function parallelChunks(items, concurrency, fn) {
  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    await Promise.all(chunk.map((item, j) => fn(item, i + j)));
  }
}

function safeFacts(index) {
  const n = index + 1;
  return {
    fact_a: `Sim ${n} sounds fake but is true`,
    fact_b: `Sim ${n} hobby maps vinyl hiking`,
    fact_c: `Sim ${n} once missed a train in Madrid`
  };
}

function trioForVoter(i, poolIds) {
  const n = poolIds.length;
  if (n < 3) {
    throw new Error(`Pool size ${n} < 3`);
  }
  const s = i % n;
  return [poolIds[s], poolIds[(s + 1) % n], poolIds[(s + 2) % n]];
}

async function joinAndFacts(baseUrl, sessionId, count, outfile) {
  const players = [];
  const root = baseUrl.replace(/\/$/, "");

  for (let i = 0; i < count; i++) {
    const display_name = `Sim-${String(i + 1).padStart(3, "0")}`;
    const body = await fetchJson(`${root}/sessions/${sessionId}/join`, {
      method: "POST",
      body: JSON.stringify({ display_name })
    });
    players.push({
      display_name,
      player_id: body.player_id,
      player_token: body.player_token
    });
    if ((i + 1) % 10 === 0) {
      process.stderr.write(`\rjoined ${i + 1}/${count}   `);
    }
  }
  process.stderr.write(`\rjoined ${count}/${count}\n`);

  const factsBody = (idx) => ({ ...safeFacts(idx) });

  await parallelChunks(players, 15, async (p, idx) => {
    await fetchJson(`${root}/sessions/${sessionId}/players/me`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${p.player_token}` },
      body: JSON.stringify(factsBody(idx))
    });
  });

  const payload = {
    base_url: root,
    session_id: sessionId,
    saved_at: new Date().toISOString(),
    players
  };
  fs.writeFileSync(outfile, JSON.stringify(payload, null, 2), "utf8");
  process.stderr.write(`wrote roster ${outfile} (${players.length} players)\n`);
  return players;
}

function loadRoster(rosterPath) {
  const raw = fs.readFileSync(rosterPath, "utf8");
  const data = JSON.parse(raw);
  if (!data.players?.length) {
    throw new Error("roster JSON must contain players[]");
  }
  return data.players;
}

async function fetchPoolIds(baseUrl, sessionId, playerToken) {
  const root = baseUrl.replace(/\/$/, "");
  const data = await fetchJson(`${root}/sessions/${sessionId}/player`, {
    headers: { Authorization: `Bearer ${playerToken}` }
  });
  const choices = data.puzzle?.player_choices || [];
  return choices.map((c) => c.player_id);
}

async function postVoteA(baseUrl, sessionId, player, choice) {
  const root = baseUrl.replace(/\/$/, "");
  return fetchJson(`${root}/sessions/${sessionId}/votes/a`, {
    method: "POST",
    headers: { Authorization: `Bearer ${player.player_token}` },
    body: JSON.stringify({ choice })
  });
}

async function postVoteB(baseUrl, sessionId, player, playerIds) {
  const root = baseUrl.replace(/\/$/, "");
  return fetchJson(`${root}/sessions/${sessionId}/votes/b`, {
    method: "POST",
    headers: { Authorization: `Bearer ${player.player_token}` },
    body: JSON.stringify({ player_ids: playerIds })
  });
}

async function driveSession(baseUrl, sessionId, players, facToken, lockMultiPool) {
  const root = baseUrl.replace(/\/$/, "");
  const letters = ["A", "B", "C", "D"];

  let s = await getFacilitatorSession(root, sessionId, facToken);
  process.stderr.write(`[drive] start state=${s.state}\n`);

  if (s.state === "LOBBY") {
    const multi =
      lockMultiPool !== null ? lockMultiPool : players.length > 8;
    process.stderr.write(`[drive] POST lock multi_pool_rounds=${multi}\n`);
    await facPost(root, sessionId, facToken, "lock", "POST", {
      multi_pool_rounds: multi
    });
    s = await waitForState(root, sessionId, facToken, ["LOCKED"], 15_000, "lock→");
    process.stderr.write(`\n[drive] locked\n`);
  }

  let step = 0;
  const maxSteps = 500;

  while (step++ < maxSteps) {
    s = await getFacilitatorSession(root, sessionId, facToken);
    const st = s.state;
    process.stderr.write(`[drive] #${step} state=${st}`);

    if (st === "DONE") {
      process.stderr.write(" → finished\n");
      return;
    }

    if (st === "LOCKED") {
      process.stderr.write(" → generate\n");
      await facPost(root, sessionId, facToken, "generate", "POST");
      await sleep(800);
      continue;
    }

    if (st === "GENERATING") {
      process.stderr.write(" → …\n");
      try {
        await waitForState(
          root,
          sessionId,
          facToken,
          ["PUZZLE_A", "LOCKED"],
          GENERATION_TIMEOUT_MS,
          "gen→"
        );
      } catch (e) {
        const again = await getFacilitatorSession(root, sessionId, facToken);
        process.stderr.write(`\n[drive] generation issue: ${e.message} state=${again.state}\n`);
        throw e;
      }
      process.stderr.write(`\n`);
      continue;
    }

    if (st === "PUZZLE_A") {
      const mr = s.multi_round;
      process.stderr.write(
        mr?.enabled
          ? ` round ${mr.current_round}/${mr.total_rounds}`
          : ""
      );
      process.stderr.write(" → votes A\n");

      await parallelChunks(players, 20, async (p, i) => {
        const choice = letters[i % 4];
        await postVoteA(root, sessionId, p, choice);
      });
      await facPost(root, sessionId, facToken, "advance", "POST");
      await sleep(400);
      continue;
    }

    if (st === "PUZZLE_B") {
      process.stderr.write(" → votes B\n");
      const poolIds = await fetchPoolIds(root, sessionId, players[0].player_token);
      await parallelChunks(players, 20, async (p, i) => {
        const trio = trioForVoter(i, poolIds);
        await postVoteB(root, sessionId, p, trio);
      });
      await facPost(root, sessionId, facToken, "advance", "POST");
      await sleep(400);
      continue;
    }

    if (st === "REVEAL") {
      const mr = s.multi_round;
      process.stderr.write(
        mr?.allows_game_rating === false ? " (mid)" : " (final segment)"
      );
      process.stderr.write(" → advance\n");
      await facPost(root, sessionId, facToken, "advance", "POST");
      await sleep(800);
      continue;
    }

    process.stderr.write(" → sleep\n");
    await sleep(POLL_MS);
  }

  throw new Error("drive: max steps exceeded");
}

async function main() {
  const args = parseArgs(process.argv);

  if (!args.baseUrl || !args.sessionId) {
    console.error(`Usage:
  FACILITATOR_TOKEN=... node scripts/simulate-session-load.js BASE_URL SESSION_ID COUNT

Options:
  --no-drive              Only join + submit facts + write roster JSON
  --drive-only            Skip join; use --roster PATH (needs facilitator token)
  --roster PATH           Load players from prior JSON
  --out PATH              Roster output (default: scripts/simulate-roster-<id>.json)
  --facilitator-token T   Override env FACILITATOR_TOKEN
  --lock-multi-pool       Force multi_pool_rounds=true on lock
  --lock-single-pool      Force multi_pool_rounds=false on lock
`);
    process.exit(1);
  }

  let players;

  if (args.driveOnly) {
    if (!args.rosterPath) {
      console.error("--drive-only requires --roster PATH");
      process.exit(1);
    }
    players = loadRoster(args.rosterPath);
    if (!args.facilitatorToken?.trim()) {
      console.error("Set FACILITATOR_TOKEN or --facilitator-token for --drive-only");
      process.exit(1);
    }
    await driveSession(
      args.baseUrl,
      args.sessionId,
      players,
      args.facilitatorToken,
      args.lockMultiPool
    );
    console.log(JSON.stringify({ ok: true, mode: "drive-only", players: players.length }, null, 2));
    return;
  }

  if (!args.count || args.count < 1) {
    console.error("COUNT must be >= 1 (players to create)");
    process.exit(1);
  }

  players = await joinAndFacts(args.baseUrl, args.sessionId, args.count, args.outfile);

  if (args.noDrive || !args.facilitatorToken?.trim()) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          roster: args.outfile,
          players: players.length,
          hint: args.noDrive
            ? "Run again with FACILITATOR_TOKEN to auto-drive, or use --drive-only --roster ..."
            : "Set FACILITATOR_TOKEN and re-run with --drive-only --roster FILE same URL SESSION_ID 0"
        },
        null,
        2
      )
    );
    return;
  }

  await driveSession(
    args.baseUrl,
    args.sessionId,
    players,
    args.facilitatorToken,
    args.lockMultiPool
  );
  console.log(
    JSON.stringify(
      { ok: true, roster: args.outfile, players: players.length, drove: true },
      null,
      2
    )
  );
}

main().catch((e) => {
  console.error(e.message || e);
  if (e.body) {
    console.error(JSON.stringify(e.body));
  }
  process.exit(1);
});
