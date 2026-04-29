# Engineering task list: Clue Compiler (`specs/guess-the-prompt.md`)

**Source spec:** `specs/guess-the-prompt.md` (v1.0)  
**Goal:** Ship an MVP that runs a full **LOBBY → … → REVEAL** session in ≤20 minutes with **one** post-lock generation burst.

**Legend:** `[P0]` ship blocker · `[P1]` expected for polished onsite · `[P2]` nice-to-have / stretch

---

## 0. Foundations

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| F-01 | `[P0]` Choose stack split (e.g. monorepo: web + API + worker, or serverless + static hosting) | Document in repo README or ADR; align with “one heavy generation” (spec §2). |
| F-02 | `[P0]` Define environments (`dev`, `staging`, `prod`) and config for **secrets** (model API keys, DB URL) | No keys in client bundles (user rule: never commit credentials). |
| F-03 | `[P0]` Add **structured logging** (request id, `session_id`, phase transitions) | Enables onsite debugging on bad Wi‑Fi. |
| F-04 | `[P1]` Add basic **metrics** (generation latency, retry count, vote participation %) | Spec §7 slippage / facilitator judgment. |

---

## 1. Domain model & persistence

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| D-01 | `[P0]` Schema: **Session** — `id`, `code` (join), `state` (enum per spec §5), `created_at`, `locked_at`, `generation_started_at`, `generation_completed_at` | State machine is linear; forbid illegal transitions server-side. |
| D-02 | `[P0]` Schema: **Player** — `id`, `session_id`, optional `display_name`, `fact_a`, `fact_b`, `fact_c`, `submitted_at`, optional `fact_*_raw` / `fact_*_display` if normalization ships (spec §4.2) | Enforce **trim**, **max length 80** per field (spec §4.1). |
| D-03 | `[P0]` Schema: **PuzzleRun** (or embed on Session) — `pool_player_ids` (length `N`), `secret_contributor_ids` (length `K`), `k`, `n`, paragraph map `A→text`, `order_seed`, `real_label` (which letter is REAL), `generation_payload_version` | Must persist **truth** for reveal (spec §9.3). |
| D-04 | `[P0]` Schema: **Votes** — store per `player_id` (or device token): `puzzle_a_choice` (`A\|B\|C\|D`), `puzzle_b_choices` (exactly 3 player ids), `updated_at` | Idempotent upsert; one ballot per player per phase (spec §9). |
| D-05 | `[P0]` Schema: **GenerationArtifact** — raw model responses, self-check JSON, retry index, final paragraphs, optional `decoy_rationale[]` (spec §9.3 item 3) | Helps postmortem if model misbehaves. |
| D-06 | `[P1]` Migrations + seed script for local dev | — |
| D-07 | `[P1]` **TTL / retention job** — delete session-scoped PII within configurable window (default **24h**, spec §10) | Cron or queue worker; configurable per tenant/env. |

---

## 2. Session lifecycle API (server)

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| A-01 | `[P0]` `POST /sessions` — create session, return `session_id`, human **`code`**, default `state=LOBBY` | Facilitator shares join code + QR URL (spec §7). |
| A-02 | `[P0]` `POST /sessions/:id/join` — body: optional `display_name`; returns `player_id` + **player token** (JWT or opaque cookie) | No login; token scopes player to session (spec §2). |
| A-03 | `[P0]` `PATCH /sessions/:id/players/me` — upsert three facts; validate length, blocklist (spec §4.1, §10) | Reject with field errors; server is source of truth. |
| A-04 | `[P0]` `POST /sessions/:id/lock` — facilitator-only auth; transitions `LOBBY → LOCKED`; runs **pool selection** (spec §6) | Reject if `<` minimum players (define constant, e.g. `P >= 4` or org choice). |
| A-05 | `[P0]` `POST /sessions/:id/generate` — facilitator-only; `LOCKED → GENERATING`; enqueue job; idempotent if already generating/done | Spec §5–8: single heavy generation. |
| A-06 | `[P0]` Worker: `GENERATING` pipeline completes → persist PuzzleRun → `GENERATING → PUZZLE_A` | On failure after retries → expose facilitator flag for fallback (spec §8.5). |
| A-07 | `[P0]` `POST /sessions/:id/advance` — facilitator transitions `PUZZLE_A → PUZZLE_B → REVEAL → DONE` with validation | Optional auto-advance by timer is `[P2]`. |
| A-08 | `[P1]` `GET /sessions/:id` — facilitator projection: state, submission %, pool size, errors | Powers projector “progress bar” (spec §7). |
| A-09 | `[P1]` `GET /sessions/:id/player` — player-safe DTO: hide secret contributors until `REVEAL` | Prevent cheating via network tab. |
| A-10 | `[P1]` Rate limits on join/fact updates | Mitigate abuse on shared Wi‑Fi. |

---

## 3. Pool selection & constants (server logic)

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| P-01 | `[P0]` Implement constants `N=8`, `K=3` (config-driven) | Spec §6 table. |
| P-02 | `[P0]` On lock: filter players with **three non-empty** valid facts | Spec §6 step 1. |
| P-03 | `[P0]` If `P ≤ 8`: pool = all; set `K = min(3, P)`; adjust facilitator copy flags | Spec §6 step 2. |
| P-04 | `[P0]` If `P > 8`: sample **8** distinct `player_id`s using RNG **seeded by `session_id`** (deterministic replay) | Spec §6 step 3. |
| P-05 | `[P0]` Randomly choose **secret `K` contributors`** from pool; persist **never** send to player DTO before reveal | Spec §8.1 secret subset. |
| P-06 | `[P1]` Unit tests for edge cases: `P=3`, `P=8`, `P=9`, `P=80` | Correct pool sizes and `K` bounds. |

---

## 4. Generative AI pipeline (worker / server)

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| G-01 | `[P0]` Build **prompt templates** for: (1) `REAL` composite, (2) `DECOY_1..3`, (3) optional **self-check** pass | Incorporate grounding rules spec §8.2, decoy rules §8.3. |
| G-02 | `[P0]` Assemble model input bundle: full pool **8×3 facts**, labeled ids; server-side list of **ground truth** fact lines for `K` contributors; distractor facts for decoys (non-selected pool members and/or synthetic) | Spec §8.1–8.3. |
| G-03 | `[P0]` Enforce output constraints in prompt: **55–95 words**, English, present tense, **no proper names**, no job titles, no obvious trademarks | Post-validate word count; trim/regenerate if fail. |
| G-04 | `[P0]` Structured output: prefer **JSON schema** / tool calling for `{ paragraphs: [...] }` or strict delimiters | Parse failures → retry. |
| G-05 | `[P0]` **Shuffle** display labels `A–D` with stored `order_seed` and persist which label is `REAL` | Spec §9.1. |
| G-06 | `[P1]` Self-check model pass returning `{ safe_for_work, leaks_pii, uses_real_names, matches_grounding }` (spec §8.4) | Max **2** retries then surface error to facilitator. |
| G-07 | `[P1]` Generate **one-line decoy explanations** for reveal (spec §9.3) — either model or templated from distractor facts | — |
| G-08 | `[P1]` **Timeout** hard stop (~60s per spec §7); cancel in-flight; return structured error | Pair with facilitator UI messaging. |
| G-09 | `[P2]` **Precomputed backup puzzle** path (static JSON) selectable by facilitator if generation fails | Spec §7, §8.5. |

---

## 5. Content safety & validation

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| S-01 | `[P0]` Server-side **blocklist** (slurs, etc.) on fact save | Spec §10; return friendly rejection. |
| S-02 | `[P1]` Client-side duplicate check + soft warnings (“avoid customer names”) | Spec §10 facilitator script. |
| S-03 | `[P1]` Optional **display normalization** call on submit; if enabled, store raw+display and use display in generation only | Spec §4.2; reveal shows raw or both. |
| S-04 | `[P2]` Org-configurable policy flags (e.g. political content) | Spec §10 “optional org policy”. |

---

## 6. Voting & aggregation

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| V-01 | `[P0]` `POST /sessions/:id/votes/a` — body: `{ choice: "A"|"B"|"C"|"D" }` only in `PUZZLE_A` | Spec §9.1. |
| V-02 | `[P0]` `POST /sessions/:id/votes/b` — body: `{ player_ids: [uuid, uuid, uuid] }` validate **exactly 3** and all ∈ pool | Spec §9.2. |
| V-03 | `[P0]` `GET /sessions/:id/votes/summary` — facilitator-only: histogram for A–D; top combos for B; participation counts | For hand-count mode facilitator still needs truth on screen. |
| V-04 | `[P1]` Optional scoring: majority correct for A; strict set equality for B (spec §9.2 partial credit note) | If shipped, define where “points” display (probably omit for MVP). |

---

## 7. Facilitator / projector UI

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| U-01 | `[P0]` **Create session** view — shows join `code`, QR deep link, copy URL | Spec §7 0:00–1:30. |
| U-02 | `[P0]` **Lobby** view — submission progress `%` with polling or SSE/WebSocket | Spec §7 intake row. |
| U-03 | `[P0]` **Lock** button → confirm modal (“no more edits”) | Triggers A-04. |
| U-04 | `[P0]` **Generate** button (or auto after lock — pick one; document) | Triggers A-05; shows `GENERATING` spinner copy spec §7. |
| U-05 | `[P0]` **PUZZLE_A** screen — four paragraphs **A–D**, large type, timer overlay (local is fine) | Spec §7. |
| U-06 | `[P0]` **PUZZLE_B** screen — same paragraphs + **roster of 8** names | Spec §7; anonymous mode shows “Player n”. |
| U-07 | `[P0]` **REVEAL** screen — correct letter, 3 contributors, fact→clause mapping bullets, decoy one-liners | Spec §9.3. |
| U-08 | `[P0]` **Phase advance** controls + disabled states for illegal transitions | Spec §5. |
| U-09 | `[P1]` **Failure / fallback** panel when generation exhausts retries | Spec §8.5 messaging. |
| U-10 | `[P1]` Read-only **DONE** / thank-you slide | Spec §7 19:00–20:00. |
| U-11 | `[P2]` Optional: show live vote tallies updating on projector | Spec §9.1 resolution options. |

---

## 8. Player UI (phone / laptop)

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| C-01 | `[P0]` Join flow: enter code → optional name → receive player token | Pair with A-02. |
| C-02 | `[P0]` Three-field form with labels per spec §4.1 + live character count / 80 max | Clear validation errors. |
| C-03 | `[P0]` After lock: read-only thank-you or “wait for puzzle” state | Spec §7. |
| C-04 | `[P0]` **PUZZLE_A** UI — vote A–D; submit once with change allowed until facilitator advances (define policy) | Simplest: allow change until advance. |
| C-05 | `[P0]` **PUZZLE_B** UI — multi-select exactly 3 names from pool list | Enforce count client + server. |
| C-06 | `[P1]` Accessibility: large tap targets, landscape OK | Onsite usability. |
| C-07 | `[P2]` “Waiting” copy during `GENERATING` | Spec §7 optional. |

---

## 9. Realtime (optional vs required)

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| R-01 | `[P0]` Choose **polling vs SSE/WebSocket** for player + facilitator sync | MVP can poll `GET /sessions/:id` every N seconds if state changes are infrequent. |
| R-02 | `[P1]` If WebSocket: auth player/facilitator channels; broadcast `state` changes | Smoother projector during onsite. |

---

## 10. Testing & hardening

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| T-01 | `[P0]` Unit tests: state machine transitions (invalid → 409) | Covers A-07. |
| T-02 | `[P0]` Unit tests: vote validation (wrong phase, wrong count, ids outside pool) | Covers V-02. |
| T-03 | `[P1]` Integration test: golden-path API with **mocked LLM** | Deterministic CI. |
| T-04 | `[P1]` Contract tests on LLM JSON parser (fixtures for malformed output) | Covers G-04/G-06. |
| T-05 | `[P1]` Load smoke: 80 parallel joins + submits on staging | Spec §2 room size. |

---

## 11. Ops & onsite checklist (engineering-enabled)

| ID | Task | Notes / acceptance |
|----|------|-------------------|
| O-01 | `[P1]` Runbook: “generation stuck” steps (refresh, backup puzzle, skip to reveal) | Tie to U-09 / G-09. |
| O-02 | `[P1]` Feature flag to **disable** normalization or self-check if vendor rate-limits | — |
| O-03 | `[P2]` Facilitator “export” JSON of session for internal review | No PII beyond retention policy. |

---

## 12. Traceability: spec → tasks (quick map)

| Spec section | Primary tasks |
|--------------|----------------|
| §4 Intake | D-02, C-02, A-03, S-01–S-03 |
| §5 States | D-01, A-06–A-08, U-08, T-01 |
| §6 Pool | P-01–P-06, A-04 |
| §7 Timing / UX | U-01–U-07, C-03, G-08 |
| §8 GenAI | G-01–G-09, D-05 |
| §9 Puzzles | D-03, V-01–V-04, U-05–U-07, C-04–C-05 |
| §10 Safety | S-01–S-04, D-07 |
| §11 MVP checklist | Entire P0 column above |

---

## 13. Post-MVP (from spec §12 — do not block ship)

- Second micro-round with new `K` trio from same pool.  
- Configurable `K` / `N`.  
- Team pods / parallel sessions per table.

---

*Generated from `specs/guess-the-prompt.md`. Update this file when the spec changes.*
