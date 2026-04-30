/**
 * Clue Compiler — client router (facilitator projector + minimal join for QR).
 * Generation policy: facilitator taps **Generate** after lock (not automatic). See README.
 */

const FACILITATOR_PREFIX = "gtp_facilitator_";
const PLAYER_PREFIX = "gtp_player_";
const PHASE_TIMER_SECONDS = 300;

let pollTimer = null;
let phaseTimerInterval = null;
let lastSessionState = null;
let phaseDeadline = null;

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
  const response = await fetch(path, init);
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
  return `${base}#/join/${sessionId}`;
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

function route() {
  stopPoll();
  stopPhaseTimer();
  lastSessionState = null;

  const hash = window.location.hash.slice(1) || "/";
  const joinMatch = hash.match(/^\/join\/([^/?#]+)/);
  const projectorMatch = hash.match(/^\/p\/([^/?#]+)/);

  if (joinMatch) {
    renderJoin(joinMatch[1]);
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
      <button type="button" class="btn btn-primary" id="btn-create">Create session</button>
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
    })
    .catch(() => {
      const el = $("health");
      if (el) {
        el.textContent = "unreachable";
      }
    });

  $("btn-create").addEventListener("click", async () => {
    try {
      const data = await api("/sessions", { method: "POST", body: {} });
      setStoredFacilitator(data.session_id, data.facilitator_token, data.code);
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
      maybeStartPhaseTimer(data.state);
      renderProjectorShell(sessionId, data, token, stored.code);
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

function renderProjectorShell(sessionId, data, token, codeHint) {
  const code = data.code || codeHint || "······";
  const joinUrl = joinUrlForSession(sessionId);
  const state = data.state;

  const voteSidebar =
    data.vote_tallies != null
      ? renderVoteSidebar(data.vote_tallies)
      : '<aside class="vote-sidebar"><h3>Live votes</h3><p style="color:var(--muted);font-size:0.85rem;">Available during puzzle phases.</p></aside>';

  const timerHtml =
    state === "PUZZLE_A" || state === "PUZZLE_B"
      ? '<div id="phase-timer" class="timer-overlay">5:00</div>'
      : "";

  const main = renderPhaseMain(sessionId, data, token);

  render(`
    <div class="projector">
      <header class="projector-header">
        <div class="brand">Clue Compiler — projector</div>
        <div class="session-meta">
          <span>Code <span class="session-code">${escapeHtml(code)}</span></span>
          <span class="state-pill">${escapeHtml(state)}</span>
          <button type="button" class="btn btn-ghost" id="btn-copy-url">Copy join URL</button>
        </div>
      </header>
      <div class="phase-main">
        ${timerHtml}
        ${main}
      </div>
      ${voteSidebar}
    </div>
  `);

  $("btn-copy-url")?.addEventListener("click", async () => {
    await copyText(joinUrl);
  });

  wirePhaseActions(sessionId, data, token);
}

function renderVoteSidebar(tallies) {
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
    .map(
      (c) =>
        `<li>${escapeHtml(c.count)}× ${c.player_ids.map((id) => id.slice(0, 8)).join(", ")}</li>`
    )
    .join("");

  const part = tallies.participation || {};

  return `
    <aside class="vote-sidebar">
      <h3>Live votes (P2)</h3>
      ${rows}
      <h3 style="margin-top:1rem">Top B combos</h3>
      <ul class="combo-list">${combos || "<li>—</li>"}</ul>
      <p style="margin-top:0.75rem;color:var(--muted);font-size:0.8rem;">
        A: ${part.puzzle_a_submissions ?? 0} / ${part.total_players ?? "?"} · B: ${part.puzzle_b_submissions ?? 0}
      </p>
    </aside>
  `;
}

function renderPhaseMain(sessionId, data, token) {
  const state = data.state;
  const minLock = data.minimum_players_to_lock ?? 4;

  if (state === "LOBBY") {
    return renderLobby(sessionId, data, minLock);
  }

  if (state === "LOCKED") {
    return renderLocked(sessionId, data);
  }

  if (state === "GENERATING") {
    return renderGenerating();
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
    return renderDone();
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
      </section>
    </div>
    <div id="lock-modal-root"></div>
  `;
}

function renderLocked(sessionId, data) {
  const err = data.generation_error;
  const inFlight = data.generation_in_flight;

  const fallback = err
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
        <button type="button" class="btn btn-primary" id="btn-generate" ${inFlight || err ? "disabled" : ""}>
          ${inFlight ? "Generating…" : "Generate puzzle"}
        </button>
        ${err && !inFlight ? "" : `<p class="advance-hint" style="margin:0;">Generation runs on button press (not automatic).</p>`}
      </div>
    </section>
  `;
}

function renderGenerating() {
  return `
    <div class="spinner-wrap">
      <div class="spinner" aria-hidden="true"></div>
      <p class="silly-copy">AI is compiling clues — give the room a grin while the riddle bakes.</p>
    </div>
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

  return `
    <h2 class="phase-title">Puzzle A — Which paragraph is the real composite?</h2>
    <div class="puzzle-grid">${cards}</div>
    <div class="advance-bar">
      <button type="button" class="btn btn-primary" id="btn-advance">Advance to Puzzle B</button>
      <span class="advance-hint">Local timer is a guide only (default ${PHASE_TIMER_SECONDS / 60} min).</span>
    </div>
  `;
}

function renderPuzzleB(data) {
  const p = data.puzzle?.paragraphs;
  const roster = data.pool_roster || [];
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

  const rosterHtml = roster
    .map(
      (r) => `
      <div class="roster-card">${escapeHtml(r.display_name)}</div>
    `
    )
    .join("");

  return `
    <h2 class="phase-title">Puzzle B — Pick the three contributors</h2>
    <div class="puzzle-grid">${cards}</div>
    <h3 class="phase-title" style="font-size:1.2rem;margin-top:1.5rem;">Mystery crew (${roster.length})</h3>
    <div class="roster-grid">${rosterHtml}</div>
    <div class="advance-bar">
      <button type="button" class="btn btn-primary" id="btn-advance">Advance to reveal</button>
    </div>
  `;
}

function renderReveal(data) {
  const rev = data.reveal;
  if (!rev) {
    return "<p>Reveal data not available.</p>";
  }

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
    <h3 class="phase-title">Contributors &amp; facts</h3>
    ${contributors}
    <div class="decoy-list">
      <h3>Decoy one-liners</h3>
      ${decoys}
    </div>
    <div class="advance-bar">
      <button type="button" class="btn btn-primary" id="btn-advance">End on thank-you slide</button>
    </div>
  `;
}

function renderDone() {
  return `
    <div class="done-screen">
      <h2>Thank you</h2>
      <p>That’s a wrap for this round. Applause, optional one-liner about how the model was prompted, then clear the room.</p>
      <p style="margin-top:1.5rem;"><a class="btn" href="#/">Start a new session</a></p>
    </div>
  `;
}

function wirePhaseActions(sessionId, data, token) {
  const state = data.state;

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
    root.innerHTML = `
      <div class="modal-overlay" id="lock-overlay" role="presentation">
        <div class="modal-card" role="dialog" aria-labelledby="lock-title">
          <h3 id="lock-title">Lock session?</h3>
          <p>No more edits to fun facts after this. Players stay joined for voting later.</p>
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
    $("lock-overlay")?.addEventListener("click", (e) => {
      if (e.target.id === "lock-overlay") {
        close();
      }
    });
    $("lock-confirm")?.addEventListener("click", async () => {
      try {
        await api(`/sessions/${sessionId}/lock`, { method: "POST", token });
        close();
      } catch (e) {
        alert(e.message);
      }
    });
  });

  $("btn-generate")?.addEventListener("click", async () => {
    try {
      await api(`/sessions/${sessionId}/generate`, { method: "POST", token });
    } catch (e) {
      alert(e.message);
    }
  });

  $("btn-retry-gen")?.addEventListener("click", async () => {
    try {
      await api(`/sessions/${sessionId}/generate`, { method: "POST", token });
    } catch (e) {
      alert(e.message);
    }
  });

  $("btn-advance")?.addEventListener("click", async () => {
    try {
      await api(`/sessions/${sessionId}/advance`, { method: "POST", token });
    } catch (e) {
      alert(e.message);
    }
  });
}

async function renderJoin(sessionId) {
  const stored = getStoredPlayer(sessionId);

  render(`
    <div class="join-page">
      <h1>Join session</h1>
      <p style="color:var(--muted);font-size:0.95rem;">Session <code>${escapeHtml(sessionId.slice(0, 8))}…</code></p>
      <label for="display-name">Display name (optional)</label>
      <input id="display-name" type="text" maxlength="80" placeholder="Sam" autocomplete="nickname" />
      <button type="button" class="btn btn-primary" id="btn-join">Join</button>
      <div id="join-feedback" class="join-status" style="display:none;"></div>
      ${stored ? `<p class="join-status">Already joined as player <code>${escapeHtml(stored.playerId.slice(0, 8))}…</code>. Step 8 adds facts &amp; voting UI.</p>` : ""}
      <p style="margin-top:1.5rem;font-size:0.9rem;"><a href="#/">Facilitator home</a></p>
    </div>
  `);

  $("btn-join")?.addEventListener("click", async () => {
    const name = $("display-name")?.value?.trim() || null;
    try {
      const data = await api(`/sessions/${sessionId}/join`, {
        method: "POST",
        body: { display_name: name }
      });
      setStoredPlayer(sessionId, data.player_id, data.player_token);
      const fb = $("join-feedback");
      if (fb) {
        fb.style.display = "block";
        fb.textContent = "Joined. Player token saved in this browser. Full phone UI (facts, votes) ships in Step 8.";
      }
    } catch (e) {
      alert(e.message);
    }
  });
}

window.addEventListener("hashchange", route);
window.addEventListener("load", route);
