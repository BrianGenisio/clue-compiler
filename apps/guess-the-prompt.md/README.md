# Guess the Prompt App (Step 0)

Step 0 creates the foundation for the game app:

- Backend: Node.js (Express)
- Frontend: plain JavaScript, HTML, CSS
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
3. Start dev server:
   - `npm --prefix backend run dev`
4. Open:
   - [http://localhost:3000](http://localhost:3000)

## Production run

- `npm --prefix backend run start`

