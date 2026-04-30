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

