# Guess the Prompt App

Implemented so far:

- Backend: Node.js (Express)
- Frontend: plain JavaScript, HTML, CSS
- Persistence: SQLite with migration runner
- Environments: `development` and `production` only
- Metrics: intentionally omitted for now

## Structure

- `backend/` - API and static hosting
- `frontend/` - browser client assets

## Run locally

1. Install backend dependencies:
   - `npm --prefix backend install`
2. Create env file:
   - `cp backend/.env.example backend/.env`
3. Run migrations:
   - `npm --prefix backend run migrate`
4. (Optional) Seed local data:
   - `npm --prefix backend run seed`
5. Start dev server:
   - `npm --prefix backend run dev`
6. Open:
   - [http://localhost:3000](http://localhost:3000)

### Facilitator test mode

When **`NODE_ENV` is not `production`**, the home page can offer **Test mode** before **Create session**. That sends `POST /sessions` with `{ "test_mode": true }`, which:

- Marks the session as a test session (`test_mode` on `sessions`).
- Inserts **Test player 1…N** with **distinct sample facts** already saved (same fixtures as `backend/scripts/seed.js`), where **N = max(MIN_PLAYERS_TO_LOCK, CONTRIBUTOR_POOL_SIZE)** capped by the built-in fixture list (8 rows).

The facilitator projector shows **deep links** (new tabs). Links embed **`player_id` + `player_token` in the URL hash** so each tab opens straight into that player’s lobby **without typing facts**. Treat this as **local tooling only** (tokens in URLs).

In **production**, test mode is **off** unless you set **`ALLOW_SESSION_TEST_MODE=true`** in the environment.

## Production run

- `npm --prefix backend run start`

## Persistence model (Step 1)

The backend now persists the core domain entities from Step 1:

- `sessions`
- `players`
- `puzzle_runs`
- `votes`
- `generation_artifacts`

The default SQLite file is written to `backend/data/guess-the-prompt.sqlite` and old session data is pruned by a retention job (default: 24h).

## Session lifecycle API (Step 2)

Implemented API endpoints:

- `POST /sessions`
- `POST /sessions/:id/join`
- `PATCH /sessions/:id/players/me`
- `POST /sessions/:id/lock`
- `POST /sessions/:id/generate`
- `POST /sessions/:id/advance`
- `GET /sessions/:id` (facilitator projection)
- `GET /sessions/:id/player` (player-safe projection)

Auth model:

- Facilitator endpoints require a bearer token returned by `POST /sessions`.
- Player endpoints require a bearer token returned by `POST /sessions/:id/join`.

## Pool selection tests (Step 3)

Run backend tests:

- `npm --prefix backend test`

Current test coverage includes:

- Pool edge cases for `P=3`, `P=8`, `P=9`, `P=80`
- Deterministic seeded selection behavior per `session_id`

## Generation pipeline (Step 4)

The generation worker now includes:

- Prompt templates for real composite, decoys, and self-check.
- Structured JSON parsing for model output.
- Output validation (`55-95` words and safety constraints).
- Deterministic A-D shuffle with persisted `order_seed` and `real_label`.
- Retry loop with artifact persistence per attempt.
- Hard timeout (`GENERATION_TIMEOUT_MS`, default `60000`).

Provider configuration:

- Default local mode: `GENERATION_PROVIDER=mock`
- Optional live model mode: `GENERATION_PROVIDER=openai` + `OPENAI_API_KEY`

## Content safety (Step 5)

Fact submission now includes:

- Server-side blocklist validation on `fact_a`, `fact_b`, `fact_c`
- Friendly field-level error responses (`field_errors`) on rejection
- Soft duplicate warning in successful submit response (`warnings`)
- Optional display normalization mode:
  - Enable with `FACT_NORMALIZATION_ENABLED=true`
  - Stores `fact_*_raw` + `fact_*_display`
  - Uses normalized display text in generation fields

## Voting (Step 6)

Endpoints:

- `POST /sessions/:id/votes/a` — body `{ "choice": "A"|"B"|"C"|"D" }` (player token; only in `PUZZLE_A`)
- `POST /sessions/:id/votes/b` — body `{ "player_ids": [uuid, uuid, uuid] }` (player token; only in `PUZZLE_B`; ids must be in the locked contributor pool)
- `POST /sessions/:id/ratings` — body `{ "rating": 0..10 }` (integer; player token; only in **`REVEAL`** or **`DONE`**). One row per player; resubmitting overwrites. Stored for aggregation only — facilitator APIs expose **histograms**, not per-player ratings.
- `GET /sessions/:id/votes/summary` — facilitator token; returns A–D histogram, top B-vote combinations, and participation counts

Votes are idempotent per player: updating the same field overwrites the previous value for that phase.

Optional scoring (off by default):

- Set `VOTE_SCORING_ENABLED=true` to include a `scoring` object on `GET /sessions/:id/votes/summary`.
- **Puzzle A:** plurality vote vs `real_label`; if they match, +1 point to each player who voted for the winning letter. Plurality ties break toward **A**, then **B**, **C**, **D**.
- **Puzzle B:** default **strict** (`VOTE_SCORING_STRICT_PUZZLE_B=true`, or unset): 3 points for an exact match to the secret contributor set, 0 otherwise; any pick outside the secret set scores 0.
- Set `VOTE_SCORING_STRICT_PUZZLE_B=false` for partial credit: 1 point per correct name, only when every pick is a secret contributor (still 0 if any pick is outside the secret set).

## Facilitator / projector UI (Step 7)

The static app drives the full onsite projector flow (P0–P2 below). Open the app root, **Create session**, then use hash routing `#/p/:sessionId` (stored facilitator token in `sessionStorage`).

**Generation policy (U-04):** the facilitator taps **Generate puzzle** after lock. Generation does **not** run automatically when entering `LOCKED`.

### Routes

| Route | Purpose |
|-------|---------|
| `#/` | Create session, health check |
| `#/p/:sessionId` | Facilitator projector (polls `GET /sessions/:id` every 2s) |
| `#/play` | Player: enter join code (looks up `GET /sessions/lookup`) |
| `#/play/:sessionId` | Player session (facts, puzzles, reveal); legacy `#/join/:id` redirects here |

### P0 (ship)

| ID | Behavior |
|----|-----------|
| **U-01** | After create: large **session code**, **QR** (join URL), **Copy join URL** in header and lobby |
| **U-02** | **Lobby** shows submission **progress %** and counts (from facilitator API) |
| **U-03** | **Lock** opens confirm modal (“no more edits”), then `POST .../lock` |
| **U-04** | **Generate** only when `LOCKED`; spinner + copy in `GENERATING` |
| **U-05** | **PUZZLE_A**: four paragraphs **A–D**, large type; **local timer** overlay (default 5:00, reset per puzzle phase) |
| **U-06** | **PUZZLE_B**: same four paragraphs + **pool roster** (8 or fewer; anonymous fallback names) |
| **U-07** | **REVEAL**: winning letter, real paragraph, **three contributors** with fact lines + template “clause” hints, **decoy one-liners**, then **pool roster players not in the composite** (their A/B/C facts) |
| **U-08** | **Advance** only when allowed; illegal transitions handled by API (button after each phase) |

### P1

| ID | Behavior |
|----|-----------|
| **U-09** | When generation fails (`generation_error` while `LOCKED`): **fallback panel** + **Retry generation** |
| **U-10** | **DONE**: read-only thank-you slide + link home |

### P2

| ID | Behavior |
|----|-----------|
| **U-11** | **Live vote tallies** sidebar when the API returns `vote_tallies` (histogram A–D, top B combos, participation; in **`REVEAL` / `DONE`** also **anonymous game ratings** 0–10 as a second histogram) |

### Facilitator API extras

`GET /sessions/:id` includes: `minimum_players_to_lock`, `puzzle` (paragraphs; **`real_label` only in `REVEAL` / `DONE`**), `pool_roster`, `reveal` (in `REVEAL` / `DONE`; includes **`pool_non_contributors`**, **`guess_leaders`** — who got A, B, or both right from stored votes), `vote_tallies` (from `PUZZLE_A` onward; in **`REVEAL` / `DONE`** adds **`rating_histogram`** — length-11 array of counts for scores 0–10 — and **`rating_submission_count`**), `generation_error`.

## Player UI (Step 8)

Players open **`#/play`**, enter the **session code** (same as facilitator header), then **optional display name** and join. The browser stores a **player token** in `sessionStorage` under `gtp_player_<sessionId>`.

### Routes

| Route | Purpose |
|-------|---------|
| `#/play` | Enter join code → `GET /sessions/lookup?code=…` → redirect to `#/play/:sessionId` |
| `#/play/:sessionId` | Join (if needed), then lobby / puzzles / reveal (polls `GET /sessions/:id/player` every ~2.5s) |

### API used by the player app

- `GET /sessions/lookup?code=` — resolve code to `session_id` (no auth)
- `POST /sessions/:id/join` — `{ display_name? }` → `player_id`, `player_token`
- `GET /sessions/:id/player` — bearer player token; `me`, `my_votes`, **`my_game_rating`** (null or 0–10 after they rate), `puzzle`, `reveal` (in **REVEAL** / **DONE**, same shape as facilitator: contributors, decoys, `pool_non_contributors`, real paragraph text)
- `PATCH /sessions/:id/players/me` — save facts (`fact_a`, `fact_b`, `fact_c`); validation errors in `field_errors`
- `POST /sessions/:id/votes/a` — `{ choice: "A"|…|"D" }` in `PUZZLE_A` (votes can be changed until advance)
- `POST /sessions/:id/votes/b` — `{ player_ids: [uuid×3] }` in `PUZZLE_B`

### UX (C-01–C-07)

- **Lobby:** three fact fields with live character counts; **Save facts** shows server `field_errors` inline.
- **After lock:** read-only summary if facts exist; in **`GENERATING`**, spinner + “compiling clues” copy.
- **PUZZLE_A / B:** large tap targets; A–D letter buttons; B uses multi-select (exactly 3) from the pool roster.
- **`#/join/:id`** redirects to **`#/play/:id`** for old QR links.

