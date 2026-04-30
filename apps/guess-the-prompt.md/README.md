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

