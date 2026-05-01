/**
 * Clue Compiler — client router (facilitator projector + player phone UI).
 * Generation policy: facilitator taps **Generate** after lock (not automatic). See README.
 */

const FACILITATOR_PREFIX = "gtp_facilitator_";
const PLAYER_PREFIX = "gtp_player_";
const TEST_PLAYERS_STORAGE_PREFIX = "gtp_test_players_";
const PHASE_TIMER_SECONDS = 300;

let pollTimer = null;
let playerPollTimer = null;
let phaseTimerInterval = null;
let lastSessionState = null;
let phaseDeadline = null;
/** Set when the last player poll produced a full re-render; used to skip redundant polls (same DOM wipe steals focus / draft text). */
let lastPlayerPollSignature = null;

function getPlayerPollSignature(data) {
  const paras = data.puzzle?.paragraphs;
  const puzzleReady = Boolean(paras && paras.A != null);
  const ratingKey =
    data.my_game_rating === null || data.my_game_rating === undefined
      ? ""
      : String(data.my_game_rating);
  const pr = Array.isArray(data.prior_rounds_roster)
    ? data.prior_rounds_roster.map((r) => r.player_id).join(",")
    : "";
  const pool = Array.isArray(data.puzzle?.player_choices)
    ? data.puzzle.player_choices.map((c) => c.player_id).join(",")
    : "";
  const a = data.my_votes?.puzzle_a ?? "";
  const bJson = JSON.stringify(data.my_votes?.puzzle_b ?? []);
  const gr =
    data.multi_round?.allows_game_rating === undefined
      ? "x"
      : data.multi_round.allows_game_rating
        ? "1"
        : "0";
  const mrCur = Number(data.multi_round?.current_round) || 1;
  const mrTot = Number(data.multi_round?.total_rounds) || 1;
  return `${data.state}|${puzzleReady ? "p" : "n"}|r:${ratingKey}|a:${a}|b:${bJson}|pr:${pr}|pool:${pool}|gr:${gr}|mr:${mrCur}/${mrTot}`;
}

function roundBadgeHtml(multiRound) {
  const cur = Number(multiRound?.current_round) || 1;
  const tot = Number(multiRound?.total_rounds) || 1;
  const label = `Round ${cur} of ${tot}`;
  return `<span class="round-badge">${escapeHtml(label)}</span>`;
}

function renderPriorRoundsFactsBlock(roster, { heading } = {}) {
  if (!Array.isArray(roster) || roster.length === 0) {
    return "";
  }
  const title =
    heading ||
    "Earlier rounds — facts from players who already finished a pool";
  const cards = roster
    .map((row) => {
      const f = row.facts || {};
      const lines = [
        ["A", f.fact_a],
        ["B", f.fact_b],
        ["C", f.fact_c]
      ]
        .filter(([, t]) => t != null && String(t).trim().length > 0)
        .map(
          ([lab, t]) =>
            `<p class="prior-fact-line"><span class="prior-fact-lab">${escapeHtml(lab)}</span> ${escapeHtml(t)}</p>`
        )
        .join("");
      return `
        <div class="prior-fact-card">
          <h4 class="prior-fact-name">${escapeHtml(row.display_name || "Player")}</h4>
          ${lines}
        </div>`;
    })
    .join("");
  return `
    <section class="prior-rounds-block" aria-label="${escapeHtml(title)}">
      <h3 class="prior-rounds-heading">${escapeHtml(title)}</h3>
      <div class="prior-fact-grid">${cards}</div>
    </section>`;
}

function renderEveryoneFactsSection(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return "";
  }
  const inner = rows
    .map((row) => {
      const f = row.facts || {};
      const bits = [f.fact_a, f.fact_b, f.fact_c]
        .filter((t) => t != null && String(t).trim().length > 0)
        .map((t) => `<li>${escapeHtml(t)}</li>`)
        .join("");
      return `
        <div class="contributor-block contributor-block-muted">
          <h4>${escapeHtml(row.display_name || "Player")}</h4>
          <ul class="reveal-fact-list">${bits}</ul>
        </div>`;
    })
    .join("");
  return `
    <section class="reveal-extras">
      <h3 class="phase-title">Everyone’s clues</h3>
      <p class="reveal-section-lead">Every player who submitted before lock — full A/B/C facts.</p>
      ${inner}
    </section>`;
}

/** Pool names as chips (no facts). Optional heading; default for Puzzle A. */
function renderThisRoundPoolNamesOnly(roster, { heading = "This round’s pool" } = {}) {
  if (!Array.isArray(roster) || roster.length === 0) {
    return "";
  }
  const chips = roster
    .map(
      (row) =>
        `<div class="pool-name-chip">${escapeHtml(row.display_name || "Player")}</div>`
    )
    .join("");
  return `
    <section class="prior-rounds-block pool-names-only" aria-label="${escapeHtml(heading)}">
      <h3 class="prior-rounds-heading">${escapeHtml(heading)}</h3>
      <div class="pool-names-grid">${chips}</div>
    </section>`;
}

function normalizeSessionState(raw) {
  if (raw == null || typeof raw !== "string") {
    return "";
  }
  return raw.trim();
}

function hasGenerationFailure(err) {
  return Boolean(err && typeof err.message === "string" && err.message.trim().length > 0);
}

function escapeHtml(text) {
  if (text == null) {
    return "";
  }
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function $(id) {
  return document.getElementById(id);
}

function getStoredFacilitator(sessionId) {
  try {
    const raw = sessionStorage.getItem(FACILITATOR_PREFIX + sessionId);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setStoredFacilitator(sessionId, token, code) {
  sessionStorage.setItem(
    FACILITATOR_PREFIX + sessionId,
    JSON.stringify({ token, code, savedAt: Date.now() })
  );
}

function getStoredPlayer(sessionId) {
  try {
    const raw = sessionStorage.getItem(PLAYER_PREFIX + sessionId);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setStoredPlayer(sessionId, playerId, token) {
  sessionStorage.setItem(
    PLAYER_PREFIX + sessionId,
    JSON.stringify({ playerId, token, savedAt: Date.now() })
  );
}

async function api(path, { method = "GET", token = null, body = null } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const init = { method, headers };
  if (body != null) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  const response = await fetch(path, { ...init, cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.error || response.statusText || "Request failed";
    throw new Error(message);
  }
  return data;
}

function stopPoll() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function stopPlayerPoll() {
  if (playerPollTimer) {
    clearInterval(playerPollTimer);
    playerPollTimer = null;
  }
  lastPlayerPollSignature = null;
}

function stopPhaseTimer() {
  if (phaseTimerInterval) {
    clearInterval(phaseTimerInterval);
    phaseTimerInterval = null;
  }
  phaseDeadline = null;
}

function maybeStartPhaseTimer(state) {
  if (state === "PUZZLE_A" || state === "PUZZLE_B") {
    if (lastSessionState !== state) {
      phaseDeadline = Date.now() + PHASE_TIMER_SECONDS * 1000;
    }
  } else {
    stopPhaseTimer();
    phaseDeadline = null;
  }
  lastSessionState = state;

  if (!phaseDeadline || (state !== "PUZZLE_A" && state !== "PUZZLE_B")) {
    stopPhaseTimer();
    return;
  }

  if (phaseTimerInterval) {
    return;
  }

  phaseTimerInterval = setInterval(() => {
    const el = document.getElementById("phase-timer");
    if (!el || !phaseDeadline) {
      return;
    }
    const left = Math.max(0, Math.ceil((phaseDeadline - Date.now()) / 1000));
    const m = Math.floor(left / 60);
    const s = left % 60;
    el.textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    el.classList.toggle("warn", left <= 60);
    if (left <= 0) {
      el.textContent = "0:00";
    }
  }, 500);
}

function joinUrlForSession(sessionId) {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#/play/${sessionId}`;
}

function qrDataUrl(sessionId) {
  const url = joinUrlForSession(sessionId);
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function render(html) {
  const app = $("app");
  if (!app) {
    return;
  }
  app.innerHTML = html;
}

/** Apply ?player_id=&player_token= from hash into sessionStorage, then strip those params (local test-mode links only). */
function consumePlayerAuthFromHash(sessionId) {
  const hash = window.location.hash.slice(1);
  const q = hash.indexOf("?");
  if (q === -1) {
    return;
  }
  const params = new URLSearchParams(hash.slice(q + 1));
  const pit = params.get("player_token");
  const pid = params.get("player_id");
  if (!pit || !pid) {
    return;
  }
  setStoredPlayer(sessionId, pid, pit);
  params.delete("player_token");
  params.delete("player_id");
  const pathOnly = hash.slice(0, q);
  const rest = params.toString();
  const newHash = rest ? `${pathOnly}?${rest}` : pathOnly;
  window.history.replaceState(
    null,
    "",
    `${window.location.pathname}${window.location.search}#${newHash}`
  );
}

function route() {
  stopPoll();
  stopPlayerPoll();
  stopPhaseTimer();
  lastSessionState = null;

  const hash = window.location.hash.slice(1) || "/";
  const joinMatch = hash.match(/^\/join\/([^/?#]+)/);
  const projectorMatch = hash.match(/^\/p\/([^/?#]+)/);
  const playMatch = hash.match(/^\/play\/([^/?#]+)/);
  const playEntry = hash === "/play" || hash === "/play/";

  if (joinMatch) {
    window.location.replace(`${window.location.pathname}#/play/${joinMatch[1]}`);
    return;
  }

  if (playEntry) {
    renderPlayerCodeEntry();
    return;
  }

  if (playMatch) {
    consumePlayerAuthFromHash(playMatch[1]);
    renderPlayerSession(playMatch[1]);
    return;
  }

  if (projectorMatch) {
    renderProjector(projectorMatch[1]);
    return;
  }

  renderHome();
}

function renderHome() {
  render(`
    <div class="landing">
      <h1>Clue Compiler</h1>
      <p class="lead">Facilitator projector for <strong>Guess the Prompt</strong>. Start a session, share the join link or QR, then drive phases from this screen.</p>
      <div id="test-mode-wrap" class="test-mode-wrap" hidden>
        <label class="test-mode-label">
          <input type="checkbox" id="chk-test-session" />
          Test mode — seed sample players with facts (faster dry runs)
        </label>
        <p class="test-mode-hint">Adds “Test player 1…N” with realistic facts so you can lock and generate without juggling phones. Deep links include player tokens (local testing only).</p>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:0.75rem;align-items:center;">
        <button type="button" class="btn btn-primary" id="btn-create">Create session</button>
        <a class="btn btn-ghost" href="#/play">Join as player</a>
      </div>
      <p class="lead" style="margin-top:2rem;font-size:0.9rem;">Health: <span id="health">…</span></p>
    </div>
  `);

  fetch("/api/health")
    .then((r) => r.json())
    .then((d) => {
      const el = $("health");
      if (el) {
        el.textContent = `OK (${d.env})`;
      }
      const wrap = $("test-mode-wrap");
      if (wrap && d.session_test_mode) {
        wrap.hidden = false;
      }
    })
    .catch(() => {
      const el = $("health");
      if (el) {
        el.textContent = "unreachable";
      }
    });

  $("btn-create").addEventListener("click", async () => {
    try {
      const body = {};
      const wrap = $("test-mode-wrap");
      if (wrap && !wrap.hidden && $("chk-test-session")?.checked) {
        body.test_mode = true;
      }
      const data = await api("/sessions", { method: "POST", body });
      setStoredFacilitator(data.session_id, data.facilitator_token, data.code);
      if (Array.isArray(data.test_players) && data.test_players.length > 0) {
        sessionStorage.setItem(
          TEST_PLAYERS_STORAGE_PREFIX + data.session_id,
          JSON.stringify(data.test_players)
        );
      }
      window.location.hash = `#/p/${data.session_id}`;
    } catch (e) {
      alert(e.message);
    }
  });
}

async function renderProjector(sessionId) {
  const stored = getStoredFacilitator(sessionId);
  if (!stored?.token) {
    render(`
      <div class="landing">
        <h1>Missing facilitator token</h1>
        <p class="lead">Open this projector from <a href="#/">home</a> after creating a session, or use the same browser where you created it.</p>
      </div>
    `);
    return;
  }

  const token = stored.token;

  async function load() {
    try {
      const data = await api(`/sessions/${sessionId}`, { token });
      maybeStartPhaseTimer(normalizeSessionState(data.state));

      const lockModalOpen = document.getElementById("lock-overlay") != null;
      if (lockModalOpen && normalizeSessionState(data.state) === "LOBBY") {
        return;
      }

      renderProjectorShell(sessionId, data, token, stored.code, load);
    } catch (e) {
      render(`
        <div class="landing">
          <h1>Could not load session</h1>
          <p class="lead">${escapeHtml(e.message)}</p>
          <p><a href="#/">Home</a></p>
        </div>
      `);
    }
  }

  await load();
  pollTimer = setInterval(load, 2000);
}

function renderProjectorShell(sessionId, data, token, codeHint, reloadSession) {
  const code = data.code || codeHint || "······";
  const joinUrl = joinUrlForSession(sessionId);
  const state = normalizeSessionState(data.state);
  const genErr = data.generation_error;
  const genFailed = hasGenerationFailure(genErr);

  const voteSidebar =
    data.vote_tallies != null
      ? renderVoteSidebar(data.vote_tallies, data.pool_roster)
      : '<aside class="vote-sidebar"><h3>Live votes</h3><p style="color:var(--muted);font-size:0.85rem;">Available during puzzle phases.</p></aside>';

  const timerHtml =
    state === "PUZZLE_A" || state === "PUZZLE_B"
      ? '<div id="phase-timer" class="timer-overlay">5:00</div>'
      : "";

  const main = renderPhaseMain(sessionId, data, token);
  const testBanner = renderProjectorTestBanner(sessionId, data.test_mode);

  const inFlight = data.generation_in_flight;
  const headerGenerate =
    state === "LOCKED"
      ? genFailed && !inFlight
        ? `<button type="button" class="btn btn-primary" id="btn-retry-gen-header">Retry generation</button>`
        : `<button type="button" class="btn btn-primary" id="btn-generate-header" ${
            inFlight || genFailed ? "disabled" : ""
          }">${inFlight ? "Generating…" : "Generate puzzle"}</button>`
      : state === "GENERATING"
        ? `<span class="header-gen-hint" role="status">Generating puzzle…</span>`
        : "";

  render(`
    <div class="projector">
      <header class="projector-header">
        <div class="brand">Clue Compiler — projector</div>
        <div class="session-meta">
          <span>Code <span class="session-code">${escapeHtml(code)}</span></span>
          ${roundBadgeHtml(data.multi_round)}
          <span class="state-pill">${escapeHtml(state || String(data.state ?? ""))}</span>
          ${headerGenerate}
          <button type="button" class="btn btn-ghost" id="btn-copy-url">Copy join URL</button>
        </div>
      </header>
      <div class="phase-main">
        ${testBanner}
        ${timerHtml}
        ${main}
      </div>
      ${voteSidebar}
    </div>
  `);

  $("btn-copy-url")?.addEventListener("click", async () => {
    await copyText(joinUrl);
  });

  $("btn-dismiss-test-banner")?.addEventListener("click", () => {
    sessionStorage.removeItem(TEST_PLAYERS_STORAGE_PREFIX + sessionId);
    if (typeof reloadSession === "function") {
      reloadSession();
    }
  });

  wirePhaseActions(sessionId, data, token, reloadSession);
}

function renderProjectorTestBanner(sessionId, testModeFromApi) {
  let links = [];
  try {
    const raw = sessionStorage.getItem(TEST_PLAYERS_STORAGE_PREFIX + sessionId);
    links = raw ? JSON.parse(raw) : [];
  } catch {
    links = [];
  }
  if (!testModeFromApi && links.length === 0) {
    return "";
  }

  const intro =
    links.length > 0
      ? "Open each link in a new tab to simulate phones. Facts are already saved for these test players."
      : "This session was created in test mode; seeded players remain on the server. Create a new test session to regenerate deep links in this browser.";

  const list =
    links.length > 0
      ? `<ul class="test-player-link-list">${links
          .map((row) => {
            const href = `#${row.player_url_path}`.replace(/"/g, "%22");
            return `<li><a target="_blank" rel="noopener" href="${href}">${escapeHtml(row.display_name)}</a></li>`;
          })
          .join("")}</ul>`
      : "";

  return `
    <div class="test-mode-banner" role="region" aria-label="Test session shortcuts">
      <strong>Test mode</strong>
      <p class="test-mode-banner-copy">${escapeHtml(intro)}</p>
      ${list}
      ${
        links.length > 0
          ? `<button type="button" class="btn btn-ghost test-mode-dismiss" id="btn-dismiss-test-banner">Dismiss link list</button>`
          : ""
      }
    </div>
  `;
}

function renderVoteSidebar(tallies, poolRoster = []) {
  const idToName = new Map(
    (poolRoster || []).map((row) => [
      row.player_id,
      row.display_name || `Player ${String(row.player_id).replace(/-/g, "").slice(0, 6)}`
    ])
  );

  function displayNameForPoolPlayer(playerId) {
    if (idToName.has(playerId)) {
      return idToName.get(playerId);
    }
    return `Player ${String(playerId).replace(/-/g, "").slice(0, 6)}`;
  }

  const h = tallies.puzzle_a_histogram || { A: 0, B: 0, C: 0, D: 0 };
  const rows = ["A", "B", "C", "D"]
    .map((label) => {
      const count = h[label] || 0;
      const max = Math.max(1, ...Object.values(h));
      const pct = Math.round((count / max) * 100);
      return `
        <div class="hist-row">
          <span class="hist-label">${label}</span>
          <div class="hist-bar-wrap"><div class="hist-bar" style="width:${pct}%"></div></div>
          <span class="hist-count">${count}</span>
        </div>
      `;
    })
    .join("");

  const combos = (tallies.puzzle_b_top_combos || [])
    .slice(0, 8)
    .map((c) => {
      const names = (c.player_ids || [])
        .map((id) => escapeHtml(displayNameForPoolPlayer(id)))
        .join(" · ");
      return `<li>${escapeHtml(String(c.count))}× ${names}</li>`;
    })
    .join("");

  const part = tallies.participation || {};

  const rh = tallies.rating_histogram;
  let ratingBlock = "";
  if (
    Array.isArray(rh) &&
    rh.length === 11 &&
    typeof tallies.rating_submission_count === "number"
  ) {
    const maxR = Math.max(1, ...rh);
    const ratingRows = rh
      .map((count, score) => {
        const pct = Math.round((count / maxR) * 100);
        return `
        <div class="hist-row hist-row--rating">
          <span class="hist-label">${score}</span>
          <div class="hist-bar-wrap"><div class="hist-bar hist-bar--rating" style="width:${pct}%"></div></div>
          <span class="hist-count">${count}</span>
        </div>`;
      })
      .join("");
    ratingBlock = `
      <h3 style="margin-top:1.25rem">Game ratings</h3>
      <p style="margin:0 0 0.5rem;color:var(--muted);font-size:0.8rem;line-height:1.35;">Anonymous — counts only, no names.</p>
      ${ratingRows}
      <p style="margin-top:0.5rem;color:var(--muted);font-size:0.8rem;">${tallies.rating_submission_count} response(s)</p>`;
  }

  return `
    <aside class="vote-sidebar">
      <h3>Live votes (P2)</h3>
      ${rows}
      <h3 style="margin-top:1rem">Top B combos</h3>
      <ul class="combo-list">${combos || "<li>—</li>"}</ul>
      <p style="margin-top:0.75rem;color:var(--muted);font-size:0.8rem;">
        A: ${part.puzzle_a_submissions ?? 0} / ${part.total_players ?? "?"} · B: ${part.puzzle_b_submissions ?? 0}
      </p>
      ${ratingBlock}
    </aside>
  `;
}

function renderPhaseMain(sessionId, data, token) {
  const state = normalizeSessionState(data.state);
  const minLock = data.minimum_players_to_lock ?? 4;

  if (state === "LOBBY") {
    return renderLobby(sessionId, data, minLock);
  }

  if (state === "LOCKED") {
    return renderLocked(sessionId, data);
  }

  if (state === "GENERATING") {
    return renderGenerating(data);
  }

  if (state === "PUZZLE_A") {
    return renderPuzzleA(data);
  }

  if (state === "PUZZLE_B") {
    return renderPuzzleB(data);
  }

  if (state === "REVEAL") {
    return renderReveal(data);
  }

  if (state === "DONE") {
    return renderDone(data);
  }

  return `<p>Unknown state: ${escapeHtml(state)}</p>`;
}

function renderLobby(sessionId, data, minLock) {
  const pct = data.submission_percentage ?? 0;
  const canLock =
    (data.submitted_players ?? 0) >= minLock && (data.total_players ?? 0) > 0;
  const joinUrl = joinUrlForSession(sessionId);

  return `
    <div class="lobby-grid">
      <section class="join-panel">
        <h2>Share the room</h2>
        <p style="color:var(--muted);margin:0 0 0.5rem;font-size:0.95rem;">Players scan or open this link on their phones (Step 8 player UI continues from here).</p>
        <div class="qr-row">
          <div class="qr-box">
            <img src="${qrDataUrl(sessionId)}" width="220" height="220" alt="QR code to join session" />
          </div>
          <div>
            <label class="sr-only" for="join-url">Join URL</label>
            <div class="url-row">
              <input id="join-url" readonly value="${escapeHtml(joinUrl)}" />
              <button type="button" class="btn" id="btn-copy-join">Copy</button>
            </div>
          </div>
        </div>
      </section>
      <section class="join-panel progress-block">
        <h2>Lobby — submissions</h2>
        <div class="progress-bar-outer">
          <div class="progress-bar-inner" style="width:${pct}%"></div>
        </div>
        <p class="progress-label">
          ${data.submitted_players ?? 0} / ${data.total_players ?? 0} submitted (${pct}%)
        </p>
        <div class="actions-row">
          <button type="button" class="btn btn-danger" id="btn-lock" ${canLock ? "" : "disabled"}>
            Lock session
          </button>
          ${canLock ? "" : `<span style="color:var(--muted);font-size:0.9rem;">Need at least ${minLock} submitted players to lock.</span>`}
        </div>
        ${
          canLock
            ? `<p class="advance-hint" style="margin-top:0.75rem;">The room is not locked until you confirm in the dialog. After lock, <strong>Generate puzzle</strong> appears in the header and in the locked panel.</p>`
            : ""
        }
      </section>
    </div>
    <div id="lock-modal-root"></div>
  `;
}

function renderLocked(sessionId, data) {
  const err = data.generation_error;
  const failed = hasGenerationFailure(err);
  const inFlight = data.generation_in_flight;

  const fallback = failed
    ? `
    <div class="fallback-panel">
      <h3>Generation needs a retry</h3>
      <p>The model step did not finish. You can try again, or use a backup slide out of band (spec §8.5).</p>
      <p style="font-size:0.85rem;color:var(--muted);">${escapeHtml(err.message || "")} · ${escapeHtml(err.failedAt || "")}</p>
      <button type="button" class="btn btn-primary" id="btn-retry-gen" ${inFlight ? "disabled" : ""}>
        Retry generation
      </button>
    </div>
  `
    : "";

  return `
    ${fallback}
    <section class="join-panel">
      <h2>Locked</h2>
      <p style="color:var(--muted);">Intake is closed. Pool size: <strong>${data.pool_size ?? "—"}</strong></p>
      <div class="actions-row">
        <button type="button" class="btn btn-primary" id="btn-generate" ${inFlight || failed ? "disabled" : ""}>
          ${inFlight ? "Generating…" : "Generate puzzle"}
        </button>
        ${failed && !inFlight ? "" : `<p class="advance-hint" style="margin:0;">Generation runs on button press (not automatic).</p>`}
      </div>
    </section>
  `;
}

function renderGenerating(data) {
  const prior = renderPriorRoundsFactsBlock(data?.prior_rounds_roster, {
    heading: "Earlier rounds — player facts"
  });
  return `
    <div class="spinner-wrap">
      <div class="spinner" aria-hidden="true"></div>
      <p class="silly-copy">AI is compiling clues — give the room a grin while the riddle bakes.</p>
    </div>
    ${prior}
  `;
}

function renderPuzzleA(data) {
  const p = data.puzzle?.paragraphs;
  if (!p) {
    return "<p>No puzzle loaded yet.</p>";
  }
  const cards = ["A", "B", "C", "D"]
    .map(
      (label) => `
      <div class="para-card">
        <div class="label">${label}</div>
        <div class="text">${escapeHtml(p[label])}</div>
      </div>
    `
    )
    .join("");
  const poolNames = renderThisRoundPoolNamesOnly(data.pool_roster || []);
  const prior = renderPriorRoundsFactsBlock(data.prior_rounds_roster, {
    heading: "Earlier rounds — player facts"
  });

  return `
    <h2 class="phase-title">Puzzle A — Which paragraph is the real composite?</h2>
    <div class="puzzle-grid">${cards}</div>
    ${poolNames}
    ${prior}
    <div class="advance-bar">
      <button type="button" class="btn btn-primary" id="btn-advance">Advance to Puzzle B</button>
      <span class="advance-hint">Local timer is a guide only (default ${PHASE_TIMER_SECONDS / 60} min).</span>
    </div>
  `;
}

function renderPuzzleB(data) {
  const p = data.puzzle?.paragraphs;
  if (!p) {
    return "<p>No puzzle loaded.</p>";
  }
  const cards = ["A", "B", "C", "D"]
    .map(
      (label) => `
      <div class="para-card">
        <div class="label">${label}</div>
        <div class="text">${escapeHtml(p[label])}</div>
      </div>
    `
    )
    .join("");

  const crew = renderThisRoundPoolNamesOnly(data.pool_roster || [], {
    heading: "Mystery crew"
  });
  const prior = renderPriorRoundsFactsBlock(data.prior_rounds_roster, {
    heading: "Earlier rounds — player facts"
  });

  return `
    <h2 class="phase-title">Puzzle B — Pick the three contributors</h2>
    <div class="puzzle-grid">${cards}</div>
    ${crew}
    ${prior}
    <div class="advance-bar">
      <button type="button" class="btn btn-primary" id="btn-advance">Advance to reveal</button>
    </div>
  `;
}

function renderRevealGuessLeadersSection(gl) {
  if (!gl) {
    return "";
  }
  const a = gl.correct_puzzle_a || [];
  const b = gl.correct_puzzle_b || [];
  const both = gl.correct_both || [];
  if (a.length === 0 && b.length === 0 && both.length === 0) {
    return "";
  }

  const listOrEmpty = (items, emptyPhrase) =>
    items.length > 0
      ? `<ul class="guess-leader-list">${items
          .map((x) => `<li>${escapeHtml(x.display_name)}</li>`)
          .join("")}</ul>`
      : `<p class="guess-leader-empty">${escapeHtml(emptyPhrase)}</p>`;

  return `
    <section class="reveal-guess-leaders">
      <h3 class="phase-title">Who guessed it?</h3>
      <p class="reveal-section-lead">From submitted votes: Puzzle A = winning letter; Puzzle B = exact contributor trio (order does not matter).</p>
      <div class="guess-leader-grid">
        <div class="guess-leader-card guess-leader-card--both">
          <h4>Both A &amp; B</h4>
          ${listOrEmpty(both, "Nobody got both.")}
        </div>
        <div class="guess-leader-card">
          <h4>Puzzle A correct</h4>
          ${listOrEmpty(a, "Nobody picked the winning letter.")}
        </div>
        <div class="guess-leader-card">
          <h4>Puzzle B exact trio</h4>
          ${listOrEmpty(b, "Nobody matched all three contributors.")}
        </div>
      </div>
    </section>
  `;
}

function renderReveal(data) {
  const rev = data.reveal;
  if (!rev) {
    return "<p>Reveal data not available.</p>";
  }

  const mr = data.multi_round;
  const intermediateMulti =
    mr?.enabled && Number(mr.current_round) < Number(mr.total_rounds);
  const advanceLabel = intermediateMulti
    ? "Next round (generating)"
    : "End on thank-you slide";
  const advanceHint = intermediateMulti
    ? `<p class="advance-hint" style="margin-top:0.5rem;">Per-round reveal — next up is a fresh puzzle for the following pool.</p>`
    : "";

  const contributors = (rev.secret_contributors || [])
    .map((c) => {
      const bullets = (c.clause_bullets || [])
        .map((b) => `<li><strong>${escapeHtml(b.fact_key)}</strong> — ${escapeHtml(b.text)}<br/><em style="font-size:0.9rem;color:var(--muted)">${escapeHtml(b.clause_hint)}</em></li>`)
        .join("");
      return `
        <div class="contributor-block">
          <h4>${escapeHtml(c.display_name)}</h4>
          <ul>${bullets}</ul>
        </div>
      `;
    })
    .join("");

  const decoys = (rev.decoys || [])
    .map(
      (d) => `
      <div class="decoy-item"><strong>${escapeHtml(d.label)}</strong> — ${escapeHtml(d.one_liner)}</div>
    `
    )
    .join("");

  const poolNonContributors = rev.pool_non_contributors || [];
  const othersHtml =
    poolNonContributors.length > 0
      ? `
    <section class="reveal-extras">
      <h3 class="phase-title">Mystery crew — not in the real paragraph</h3>
      <p class="reveal-section-lead">These people were on the puzzle roster; their facts were not woven into the winning composite. Wrong answers used invented details, not other players' facts.</p>
      ${poolNonContributors
        .map((p) => {
          const facts = p.facts || {};
          const rows = [
            ["A — sounds fake but true", facts.fact_a],
            ["B — weird skill or habit", facts.fact_b],
            ["C — place, food, or almost-happened", facts.fact_c]
          ]
            .filter(([, text]) => text != null && String(text).trim().length > 0)
            .map(
              ([label, text]) =>
                `<li><span class="fact-chip">${escapeHtml(label)}</span> ${escapeHtml(text)}</li>`
            )
            .join("");
          return `
        <div class="contributor-block contributor-block-muted">
          <h4>${escapeHtml(p.display_name)}</h4>
          <ul class="reveal-fact-list">${rows}</ul>
        </div>`;
        })
        .join("")}
    </section>`
      : "";

  const realPara = rev.real_paragraph_text || "";

  return `
    <div class="reveal-hero">
      <div class="reveal-letter">${escapeHtml(rev.real_label)}</div>
      <p style="font-size:1.2rem;margin:0;">was the real paragraph</p>
    </div>
    <section class="join-panel" style="max-width:52rem;">
      <h3 style="margin-top:0;">Real paragraph</h3>
      <p style="font-size:1.15rem;line-height:1.5;">${escapeHtml(realPara)}</p>
    </section>
    ${renderRevealGuessLeadersSection(rev.guess_leaders)}
    <h3 class="phase-title">Contributors &amp; facts</h3>
    ${contributors}
    <div class="decoy-list">
      <h3>Decoy one-liners</h3>
      ${decoys}
    </div>
    ${othersHtml}
    ${renderEveryoneFactsSection(rev.all_submitted_player_facts)}
    <div class="advance-bar">
      <button type="button" class="btn btn-primary" id="btn-advance">${escapeHtml(advanceLabel)}</button>
      ${advanceHint}
    </div>
  `;
}

function renderDone(data) {
  const leaders = renderRevealGuessLeadersSection(data?.reveal?.guess_leaders);
  const everyone = renderEveryoneFactsSection(data?.reveal?.all_submitted_player_facts);
  return `
    <div class="done-screen">
      <h2>Thank you</h2>
      ${leaders}
      ${everyone}
      <p>That’s a wrap for this round. Applause, optional one-liner about how the model was prompted, then clear the room.</p>
      <p style="margin-top:1.5rem;"><a class="btn" href="#/">Start a new session</a></p>
    </div>
  `;
}

function wirePhaseActions(sessionId, data, token, reloadSession) {
  async function refreshAfterMutation() {
    if (typeof reloadSession === "function") {
      await reloadSession();
    }
  }

  $("btn-copy-join")?.addEventListener("click", async () => {
    const input = $("join-url");
    if (input) {
      await copyText(input.value);
    }
  });

  $("btn-lock")?.addEventListener("click", () => {
    const root = $("lock-modal-root");
    if (!root) {
      return;
    }
    const poolSz = Number(data.contributor_pool_size) || 8;
    const submitted = Number(data.submitted_players) || 0;
    const defaultMulti = submitted > poolSz;
    root.innerHTML = `
      <div class="modal-overlay" id="lock-overlay" role="alertdialog" aria-modal="true" aria-labelledby="lock-title">
        <div class="modal-card" role="document">
          <h3 id="lock-title">Lock session?</h3>
          <p>No more edits to fun facts after this. Players stay joined for voting later.</p>
          <p class="modal-note">Use <strong>Lock</strong> to continue, or <strong>Cancel</strong> to stay in the lobby. Clicking outside this box does not lock the room.</p>
          <p class="modal-note" style="margin-top:0.75rem;">
            <label style="display:flex;gap:0.55rem;align-items:flex-start;cursor:pointer;">
              <input type="checkbox" id="lock-multi-pool" ${defaultMulti ? "checked" : ""} style="margin-top:0.2rem;flex-shrink:0;" />
              <span><strong>Multiple pool rounds</strong> — split the room into pools of about ${poolSz} for separate puzzles, then show everyone’s facts at the end. ${defaultMulti ? "On by default for this room size." : "Turn on if you want rounds even with a smaller group."}</span>
            </label>
          </p>
          <div class="modal-actions">
            <button type="button" class="btn btn-ghost" id="lock-cancel">Cancel</button>
            <button type="button" class="btn btn-danger" id="lock-confirm">Lock</button>
          </div>
        </div>
      </div>
    `;
    const close = () => {
      root.innerHTML = "";
    };
    $("lock-cancel")?.addEventListener("click", close);
    $("lock-confirm")?.addEventListener("click", async () => {
      try {
        const chk = $("lock-multi-pool");
        const multi_pool_rounds = chk ? chk.checked : false;
        await api(`/sessions/${sessionId}/lock`, {
          method: "POST",
          token,
          body: { multi_pool_rounds }
        });
        close();
        await refreshAfterMutation();
      } catch (e) {
        alert(e.message);
      }
    });
  });

  const wireGenerate = (id) => {
    $(id)?.addEventListener("click", async () => {
      try {
        await api(`/sessions/${sessionId}/generate`, { method: "POST", token });
        await refreshAfterMutation();
      } catch (e) {
        alert(e.message);
      }
    });
  };

  wireGenerate("btn-generate");
  wireGenerate("btn-generate-header");

  const wireRetryGen = (id) => {
    $(id)?.addEventListener("click", async () => {
      try {
        await api(`/sessions/${sessionId}/generate`, { method: "POST", token });
        await refreshAfterMutation();
      } catch (e) {
        alert(e.message);
      }
    });
  };

  wireRetryGen("btn-retry-gen");
  wireRetryGen("btn-retry-gen-header");

  $("btn-advance")?.addEventListener("click", async () => {
    try {
      await api(`/sessions/${sessionId}/advance`, { method: "POST", token });
      await refreshAfterMutation();
    } catch (e) {
      alert(e.message);
    }
  });
}

async function patchPlayerFacts(sessionId, token, body) {
  const response = await fetch(`/sessions/${sessionId}/players/me`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(body),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || "Could not save facts");
    err.field_errors = data.field_errors;
    throw err;
  }
  return data;
}

function renderPlayerCodeEntry() {
  render(`
    <div class="player-shell">
      <header class="player-header">
        <a href="#/" class="player-back">← Home</a>
        <span class="player-brand">Join a session</span>
      </header>
      <main class="player-main">
        <label class="player-label" for="join-code">Session code</label>
        <input id="join-code" class="player-input touch-target" type="text" maxlength="12" autocomplete="off" autocapitalize="characters" placeholder="e.g. ABC123" />
        <p id="lookup-error" class="player-error" role="alert" style="display:none;"></p>
        <button type="button" class="btn btn-primary touch-target" id="btn-lookup">Continue</button>
        <p class="player-hint">Ask the facilitator for the room code, or open the link from the QR.</p>
      </main>
    </div>
  `);

  $("btn-lookup")?.addEventListener("click", async () => {
    const raw = $("join-code")?.value?.trim().toUpperCase().replace(/\s+/g, "") || "";
    const errEl = $("lookup-error");
    if (errEl) {
      errEl.style.display = "none";
    }
    if (raw.length < 4) {
      if (errEl) {
        errEl.textContent = "Enter the join code.";
        errEl.style.display = "block";
      }
      return;
    }
    try {
      const data = await api(`/sessions/lookup?code=${encodeURIComponent(raw)}`);
      window.location.hash = `#/play/${data.session_id}`;
    } catch (e) {
      if (errEl) {
        errEl.textContent = e.message;
        errEl.style.display = "block";
      }
    }
  });
}

async function renderPlayerSession(sessionId) {
  const stored = getStoredPlayer(sessionId);
  if (!stored?.token) {
    renderPlayerJoinForm(sessionId);
    return;
  }

  const token = stored.token;

  async function load() {
    try {
      const data = await api(`/sessions/${sessionId}/player`, { token });
      const sig = getPlayerPollSignature(data);
      if (lastPlayerPollSignature !== null && sig === lastPlayerPollSignature) {
        return;
      }
      lastPlayerPollSignature = sig;
      renderPlayerShell(sessionId, data, token, load);
    } catch (e) {
      lastPlayerPollSignature = null;
      render(`
        <div class="player-shell">
          <p class="player-error">${escapeHtml(e.message)}</p>
          <p><a href="#/play">Try again</a></p>
        </div>
      `);
    }
  }

  await load();
  playerPollTimer = setInterval(load, 2500);
}

function renderPlayerJoinForm(sessionId) {
  render(`
    <div class="player-shell">
      <header class="player-header">
        <a href="#/play" class="player-back">← Code entry</a>
        <span class="player-brand">Join</span>
      </header>
      <main class="player-main">
        <p class="player-hint">Session <code>${escapeHtml(sessionId.slice(0, 8))}…</code></p>
        <label class="player-label" for="display-name">Display name <span class="optional">(optional)</span></label>
        <input id="display-name" class="player-input touch-target" type="text" maxlength="80" placeholder="Sam" autocomplete="nickname" />
        <button type="button" class="btn btn-primary touch-target" id="btn-player-join">Join session</button>
        <p id="join-err" class="player-error" style="display:none;" role="alert"></p>
      </main>
    </div>
  `);

  $("btn-player-join")?.addEventListener("click", async () => {
    const name = $("display-name")?.value?.trim() || null;
    const errEl = $("join-err");
    if (errEl) {
      errEl.style.display = "none";
    }
    try {
      const data = await api(`/sessions/${sessionId}/join`, {
        method: "POST",
        body: { display_name: name }
      });
      setStoredPlayer(sessionId, data.player_id, data.player_token);
      stopPlayerPoll();
      await renderPlayerSession(sessionId);
    } catch (e) {
      if (errEl) {
        errEl.textContent = e.message;
        errEl.style.display = "block";
      }
    }
  });
}

function renderPlayerShell(sessionId, data, token, reloadPlayer) {
  const state = data.state;
  const main =
    state === "LOBBY"
      ? renderPlayerLobby(data)
      : state === "LOCKED" || state === "GENERATING"
        ? renderPlayerWaitAfterLock(data)
        : state === "PUZZLE_A"
          ? renderPlayerPuzzleA(data)
          : state === "PUZZLE_B"
            ? renderPlayerPuzzleB(data)
            : state === "REVEAL"
              ? renderPlayerReveal(data)
              : state === "DONE"
                ? renderPlayerDone(data)
                : `<p class="player-hint">State: ${escapeHtml(state)}</p>`;

  render(`
    <div class="player-shell">
      <header class="player-header">
        <span class="player-brand">Clue Compiler</span>
        <div class="player-header-meta">
          ${roundBadgeHtml(data.multi_round)}
          <span class="state-pill player-state-pill">${escapeHtml(state)}</span>
        </div>
      </header>
      <main class="player-main">${main}</main>
    </div>
  `);

  wirePlayerHandlers(sessionId, data, token, reloadPlayer);
}

function renderPlayerLobby(data) {
  const me = data.me;
  const fa = me?.facts?.fact_a ?? "";
  const fb = me?.facts?.fact_b ?? "";
  const fc = me?.facts?.fact_c ?? "";

  return `
    <h1 class="player-title">Your three facts</h1>
    <p class="player-hint">Max 80 characters each. You can edit until the facilitator locks the room.</p>
    <div class="fact-field">
      <label for="fact-a">Something true that <em>sounds</em> fake</label>
      <textarea id="fact-a" class="player-textarea touch-target" maxlength="80" rows="2">${escapeHtml(fa)}</textarea>
      <span class="char-count" data-for="fact-a">0 / 80</span>
      <p id="err-fact-a" class="field-error" role="alert"></p>
    </div>
    <div class="fact-field">
      <label for="fact-b">A weird skill, hobby, or habit</label>
      <textarea id="fact-b" class="player-textarea touch-target" maxlength="80" rows="2">${escapeHtml(fb)}</textarea>
      <span class="char-count" data-for="fact-b">0 / 80</span>
      <p id="err-fact-b" class="field-error" role="alert"></p>
    </div>
    <div class="fact-field">
      <label for="fact-c">A place, food, or &quot;almost happened&quot; story</label>
      <textarea id="fact-c" class="player-textarea touch-target" maxlength="80" rows="2">${escapeHtml(fc)}</textarea>
      <span class="char-count" data-for="fact-c">0 / 80</span>
      <p id="err-fact-c" class="field-error" role="alert"></p>
    </div>
    <p id="facts-save-status" class="player-save-status" aria-live="polite"></p>
    <button type="button" class="btn btn-primary touch-target" id="btn-save-facts">Save facts</button>
  `;
}

function renderPlayerWaitAfterLock(data) {
  const me = data.me;
  const facts = me?.facts;
  const hasFacts = facts?.fact_a && facts?.fact_b && facts?.fact_c;

  if (data.state === "GENERATING") {
    const prior = renderPriorRoundsFactsBlock(data.prior_rounds_roster);
    return `
      <div class="player-wait-gen">
        <div class="spinner" aria-hidden="true"></div>
        <p class="player-gen-copy">Hang tight — the room is compiling clues. This usually takes under a minute.</p>
        <p class="player-hint">You can keep this tab open; voting starts when the facilitator advances.</p>
      </div>
      ${prior}
    `;
  }

  return `
    <h1 class="player-title">Intake is closed</h1>
    <p class="player-hint">Thanks for your facts. Wait for the facilitator to open the puzzles on the big screen.</p>
    ${
      hasFacts
        ? `<section class="player-readonly-facts">
        <p><strong>Your fact A:</strong> ${escapeHtml(facts.fact_a)}</p>
        <p><strong>Your fact B:</strong> ${escapeHtml(facts.fact_b)}</p>
        <p><strong>Your fact C:</strong> ${escapeHtml(facts.fact_c)}</p>
      </section>`
        : ""
    }
  `;
}

function renderPlayerPuzzleA(data) {
  const p = data.puzzle?.paragraphs;
  const selected = data.my_votes?.puzzle_a || null;
  if (!p) {
    return '<p class="player-hint">Puzzle loading…</p>';
  }

  const letters = ["A", "B", "C", "D"];
  const buttons = letters
    .map((letter) => {
      const isOn = selected === letter ? " is-selected" : "";
      return `<button type="button" class="vote-letter touch-target${isOn}" data-choice="${letter}" aria-pressed="${selected === letter}">${letter}</button>`;
    })
    .join("");

  const cards = letters
    .map(
      (label) => `
    <div class="player-para">
      <span class="player-para-label">${label}</span>
      <p>${escapeHtml(p[label])}</p>
    </div>
  `
    )
    .join("");

  const pool = data.puzzle?.player_choices || [];
  const poolNames = renderThisRoundPoolNamesOnly(pool);
  const prior = renderPriorRoundsFactsBlock(data.prior_rounds_roster);
  return `
    <h1 class="player-title">Which paragraph is the real composite?</h1>
    <p class="player-hint">Tap a letter. You can change your vote until the facilitator advances.</p>
    ${poolNames}
    <div class="vote-letter-row" role="group" aria-label="Choose A B C or D">${buttons}</div>
    <p id="vote-a-status" class="player-save-status" aria-live="polite"></p>
    <div class="player-para-list">${cards}</div>
    ${prior}
  `;
}

function renderPlayerPuzzleB(data) {
  const p = data.puzzle?.paragraphs;
  const choices = data.puzzle?.player_choices || [];
  const selected = new Set(data.my_votes?.puzzle_b || []);

  if (!p || choices.length === 0) {
    return '<p class="player-hint">Puzzle loading…</p>';
  }

  const roster = choices
    .map((c) => {
      const on = selected.has(c.player_id) ? " is-selected" : "";
      return `<button type="button" class="roster-pick touch-target${on}" data-player-id="${escapeHtml(c.player_id)}" aria-pressed="${selected.has(c.player_id)}">${escapeHtml(c.display_name)}</button>`;
    })
    .join("");

  const paras = ["A", "B", "C", "D"]
    .map(
      (label) => `
    <div class="player-para subtle">
      <span class="player-para-label">${label}</span>
      <p>${escapeHtml(p[label])}</p>
    </div>
  `
    )
    .join("");

  const prior = renderPriorRoundsFactsBlock(data.prior_rounds_roster);
  return `
    <h1 class="player-title">Pick three contributors</h1>
    <p class="player-hint">Select exactly three names. Tap again to deselect. You can change until the facilitator advances.</p>
    <p class="pick-count" id="pick-count">${selected.size} / 3 selected</p>
    <div class="roster-pick-grid" role="group" aria-label="Pick three players">${roster}</div>
    <p id="vote-b-status" class="player-save-status" aria-live="polite"></p>
    <details class="player-details">
      <summary>Paragraphs (reference)</summary>
      <div class="player-para-list">${paras}</div>
    </details>
    ${prior}
  `;
}

function renderPlayerGameRatingBlock(data) {
  const state = data.state;
  const ratingAllowed =
    state === "DONE" ||
    (state === "REVEAL" && (data.multi_round?.allows_game_rating ?? true));
  if (!ratingAllowed) {
    return "";
  }

  const cur = data.my_game_rating;
  const chips = Array.from({ length: 11 }, (_, i) => {
    const selected = cur === i;
    return `<button type="button" class="game-rating-btn touch-target${
      selected ? " is-selected" : ""
    }" data-rating="${i}" aria-pressed="${selected}">${i}</button>`;
  }).join("");

  const intro =
    cur != null
      ? `<p class="player-hint">You chose <strong>${escapeHtml(
          String(cur)
        )}</strong> / 10. Tap another number to update — still anonymous.</p>`
      : `<p class="player-hint">Anonymous: the projector only shows totals, not who picked what.</p>`;

  return `
    <section class="player-game-rating" aria-labelledby="game-rating-title">
      <h2 id="game-rating-title" class="player-reveal-h2">Rate the game</h2>
      ${intro}
      <p class="player-game-rating-scale">0 = not for me · 10 = loved it</p>
      <div class="game-rating-chips" role="group" aria-label="Rate from zero to ten">${chips}</div>
      <p id="game-rating-status" class="player-save-status" aria-live="polite"></p>
    </section>`;
}

function renderPlayerVoteRecap(data) {
  const rev = data.reveal;
  const votes = data.my_votes || {};
  const puzzle = data.puzzle;
  if (!rev || !rev.real_label) {
    return "";
  }

  const truthIds = new Set((rev.secret_contributors || []).map((c) => c.player_id));
  const nameById = new Map(
    (puzzle?.player_choices || []).map((row) => [row.player_id, row.display_name])
  );

  const myA = votes.puzzle_a;
  const myB = Array.isArray(votes.puzzle_b) ? votes.puzzle_b : [];
  const myBSet = new Set(myB);

  const aCorrect = typeof myA === "string" && myA.length > 0 && myA === rev.real_label;
  const bCorrect =
    myBSet.size === 3 &&
    truthIds.size === 3 &&
    [...myBSet].every((id) => truthIds.has(id));

  const bOverlap =
    myBSet.size > 0 ? [...myBSet].filter((id) => truthIds.has(id)).length : 0;

  const aLine =
    typeof myA === "string" && myA.length > 0
      ? `You chose paragraph <strong>${escapeHtml(myA)}</strong>.`
      : "You did not lock in a choice for Puzzle A.";

  const aPill = !myA
    ? `<span class="player-result-pill player-result-pill--skip">No vote</span>`
    : aCorrect
      ? `<span class="player-result-pill player-result-pill--ok">Correct</span>`
      : `<span class="player-result-pill player-result-pill--miss">Not quite</span>`;

  const bNames =
    myB.length > 0
      ? myB
          .map((id) => escapeHtml(nameById.get(id) || `Player ${String(id).replace(/-/g, "").slice(0, 6)}`))
          .join(", ")
      : null;

  const bLine =
    myB.length === 3
      ? `You picked <strong>${bNames}</strong>.`
      : myB.length > 0
        ? `You picked only ${myB.length} name(s) before the reveal — roster was <strong>${bNames}</strong>.`
        : "You did not submit a full Puzzle B pick (three names).";

  const bPill =
    myB.length < 3
      ? `<span class="player-result-pill player-result-pill--skip">Incomplete</span>`
      : bCorrect
        ? `<span class="player-result-pill player-result-pill--ok">Exact trio</span>`
        : `<span class="player-result-pill player-result-pill--miss">Not the trio</span>`;

  const bHint =
    myB.length === 3 && !bCorrect && truthIds.size > 0
      ? `<p class="player-vote-recap-hint">${bOverlap} of 3 names matched the real contributors.</p>`
      : "";

  let toneClass = "player-vote-recap--neutral";
  let bannerHtml = "";

  if (aCorrect && bCorrect) {
    toneClass = "player-vote-recap--perfect";
    bannerHtml = `
      <div class="player-reveal-perfect-banner" role="status">
        <p class="player-reveal-perfect-title">You nailed both rounds</p>
        <p class="player-reveal-perfect-sub">Right paragraph and the exact three contributors.</p>
      </div>`;
  } else if (aCorrect || bCorrect) {
    toneClass = "player-vote-recap--partial";
    bannerHtml = `
      <div class="player-reveal-partial-banner" role="status">
        <p class="player-reveal-partial-title">Strong round</p>
        <p class="player-reveal-partial-sub">${
          aCorrect ? "Puzzle A was spot on." : "Puzzle B was spot on."
        } Keep the streak next time on the other puzzle.</p>
      </div>`;
  }

  return `
    <section class="player-vote-recap ${toneClass}" aria-label="Your picks">
      ${bannerHtml}
      <h2 class="player-reveal-h2">Your picks</h2>
      <div class="player-pick-card">
        <div class="player-pick-card-head">
          <span class="player-pick-label">Puzzle A</span>
          ${aPill}
        </div>
        <p class="player-pick-body">${aLine}</p>
      </div>
      <div class="player-pick-card">
        <div class="player-pick-card-head">
          <span class="player-pick-label">Puzzle B</span>
          ${bPill}
        </div>
        <p class="player-pick-body">${bLine}</p>
        ${bHint}
      </div>
    </section>`;
}

function renderPlayerReveal(data) {
  const rev = data.reveal;
  const puzzle = data.puzzle?.paragraphs;
  if (!rev || !puzzle || !rev.real_label) {
    return "<p>Reveal loading…</p>";
  }

  const recap = renderPlayerVoteRecap(data);
  const realText = rev.real_paragraph_text || puzzle[rev.real_label] || "";

  const contributors = (rev.secret_contributors || [])
    .map((c) => {
      const bullets = (c.clause_bullets || [])
        .map(
          (b) =>
            `<li><strong>${escapeHtml(b.fact_key)}</strong> — ${escapeHtml(b.text)}</li>`
        )
        .join("");
      return `
        <div class="contributor-block contributor-block-compact">
          <h4>${escapeHtml(c.display_name)}</h4>
          <ul class="reveal-fact-list">${bullets}</ul>
        </div>`;
    })
    .join("");

  const decoys = (rev.decoys || [])
    .map(
      (d) => `
      <div class="player-decoy-line"><strong>${escapeHtml(d.label)}</strong> — ${escapeHtml(d.one_liner)}</div>
    `
    )
    .join("");

  const poolNon = rev.pool_non_contributors || [];
  const othersHtml =
    poolNon.length > 0
      ? `
    <h2 class="player-reveal-h2">Also in the pool</h2>
    <p class="player-hint">Their facts were not in the winning composite:</p>
    ${poolNon
      .map((p) => {
        const f = p.facts || {};
        const lines = [
          ["A", f.fact_a],
          ["B", f.fact_b],
          ["C", f.fact_c]
        ]
          .filter(([, t]) => t != null && String(t).trim().length > 0)
          .map(
            ([lab, t]) =>
              `<li><strong>${escapeHtml(lab)}</strong> — ${escapeHtml(t)}</li>`
          )
          .join("");
        return `
        <div class="contributor-block contributor-block-compact">
          <h4>${escapeHtml(p.display_name)}</h4>
          <ul class="reveal-fact-list">${lines}</ul>
        </div>`;
      })
      .join("")}`
      : "";

  return `
    <h1 class="player-title">Reveal</h1>
    ${renderPlayerGameRatingBlock(data)}
    ${recap}
    <p class="reveal-big">${escapeHtml(rev.real_label)} was the real paragraph.</p>
    <div class="player-para player-reveal-real">${escapeHtml(realText)}</div>
    <h2 class="player-reveal-h2">Secret contributors</h2>
    ${
      contributors ||
      '<p class="player-hint">Contributor breakdown is still loading.</p>'
    }
    ${
      decoys
        ? `<h2 class="player-reveal-h2">Decoy one-liners</h2><div class="player-decoy-list">${decoys}</div>`
        : ""
    }
    ${othersHtml}
    ${renderEveryoneFactsSection(rev.all_submitted_player_facts)}
    <p class="player-hint player-reveal-foot">The facilitator will advance when the room is ready.</p>
  `;
}

function renderPlayerDone(data) {
  const recap = renderPlayerVoteRecap(data);
  const everyone = renderEveryoneFactsSection(data?.reveal?.all_submitted_player_facts);
  return `
    <h1 class="player-title">Thanks for playing</h1>
    ${renderPlayerGameRatingBlock(data)}
    ${recap}
    ${everyone}
    <p class="player-hint">You can close this tab.</p>
    <p><a class="btn touch-target" href="#/play">Join another session</a></p>
  `;
}

function wirePlayerHandlers(sessionId, data, token, reloadPlayer) {
  ["fact-a", "fact-b", "fact-c"].forEach((id) => {
    const el = $(id);
    if (!el) {
      return;
    }
    const updateCount = () => {
      const count = el.value.length;
      const label = document.querySelector(`.char-count[data-for="${id}"]`);
      if (label) {
        label.textContent = `${count} / 80`;
      }
    };
    el.addEventListener("input", updateCount);
    updateCount();
  });

  $("btn-save-facts")?.addEventListener("click", async () => {
    const status = $("facts-save-status");
    const clearFieldErrors = () => {
      ["a", "b", "c"].forEach((k) => {
        const p = $(`err-fact-${k}`);
        if (p) {
          p.textContent = "";
        }
      });
    };
    clearFieldErrors();
    if (status) {
      status.textContent = "Saving…";
    }
    try {
      await patchPlayerFacts(sessionId, token, {
        fact_a: $("fact-a")?.value ?? "",
        fact_b: $("fact-b")?.value ?? "",
        fact_c: $("fact-c")?.value ?? ""
      });
      if (status) {
        status.textContent = "Saved.";
      }
    } catch (e) {
      if (status) {
        status.textContent = "";
      }
      const fe = e.field_errors || {};
      if (fe.fact_a) {
        const p = $("err-fact-a");
        if (p) {
          p.textContent = fe.fact_a;
        }
      }
      if (fe.fact_b) {
        const p = $("err-fact-b");
        if (p) {
          p.textContent = fe.fact_b;
        }
      }
      if (fe.fact_c) {
        const p = $("err-fact-c");
        if (p) {
          p.textContent = fe.fact_c;
        }
      }
      if (!fe.fact_a && !fe.fact_b && !fe.fact_c) {
        alert(e.message);
      }
    }
  });

  document.querySelectorAll(".vote-letter").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const choice = btn.getAttribute("data-choice");
      const status = $("vote-a-status");
      if (status) {
        status.textContent = "Submitting…";
      }
      try {
        await api(`/sessions/${sessionId}/votes/a`, {
          method: "POST",
          token,
          body: { choice }
        });
        if (status) {
          status.textContent = `Locked in: ${choice}`;
        }
        document.querySelectorAll(".vote-letter").forEach((b) => {
          b.classList.toggle("is-selected", b.getAttribute("data-choice") === choice);
          b.setAttribute("aria-pressed", b.getAttribute("data-choice") === choice);
        });
      } catch (e) {
        if (status) {
          status.textContent = "";
        }
        alert(e.message);
      }
    });
  });

  const selectedB = new Set(data.my_votes?.puzzle_b || []);

  document.querySelectorAll(".roster-pick").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pid = btn.getAttribute("data-player-id");
      if (selectedB.has(pid)) {
        selectedB.delete(pid);
      } else if (selectedB.size < 3) {
        selectedB.add(pid);
      } else {
        return;
      }

      btn.classList.toggle("is-selected", selectedB.has(pid));
      btn.setAttribute("aria-pressed", selectedB.has(pid));
      const countEl = $("pick-count");
      if (countEl) {
        countEl.textContent = `${selectedB.size} / 3 selected`;
      }

      if (selectedB.size !== 3) {
        return;
      }

      const status = $("vote-b-status");
      if (status) {
        status.textContent = "Submitting…";
      }
      try {
        await api(`/sessions/${sessionId}/votes/b`, {
          method: "POST",
          token,
          body: { player_ids: [...selectedB] }
        });
        if (status) {
          status.textContent = "Vote saved. You can still change until the facilitator advances.";
        }
      } catch (e) {
        if (status) {
          status.textContent = "";
        }
        alert(e.message);
      }
    });
  });

  document.querySelectorAll(".game-rating-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const rating = Number(btn.getAttribute("data-rating"));
      const status = $("game-rating-status");
      if (!Number.isInteger(rating) || rating < 0 || rating > 10) {
        return;
      }
      if (status) {
        status.textContent = "Sending…";
      }
      try {
        await api(`/sessions/${sessionId}/ratings`, {
          method: "POST",
          token,
          body: { rating }
        });
        if (status) {
          status.textContent = "Saved — thanks.";
        }
        if (typeof reloadPlayer === "function") {
          await reloadPlayer();
        }
      } catch (e) {
        if (status) {
          status.textContent = "";
        }
        alert(e.message);
      }
    });
  });
}

window.addEventListener("hashchange", route);
window.addEventListener("load", route);
