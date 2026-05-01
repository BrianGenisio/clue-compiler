const { SESSION_STATES } = require("../domain/sessionState");

const SESSION_STATES_SQL = SESSION_STATES.map((state) => `'${state}'`).join(", ");

const migrations = [
  {
    id: "001_initial_domain_model",
    sql: `
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL CHECK (state IN (${SESSION_STATES_SQL})),
        created_at TEXT NOT NULL,
        locked_at TEXT,
        generation_started_at TEXT,
        generation_completed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        display_name TEXT,
        fact_a TEXT,
        fact_b TEXT,
        fact_c TEXT,
        fact_a_raw TEXT,
        fact_a_display TEXT,
        fact_b_raw TEXT,
        fact_b_display TEXT,
        fact_c_raw TEXT,
        fact_c_display TEXT,
        submitted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (fact_a IS NULL OR length(trim(fact_a)) <= 80),
        CHECK (fact_b IS NULL OR length(trim(fact_b)) <= 80),
        CHECK (fact_c IS NULL OR length(trim(fact_c)) <= 80),
        CHECK (fact_a_raw IS NULL OR length(trim(fact_a_raw)) <= 80),
        CHECK (fact_a_display IS NULL OR length(trim(fact_a_display)) <= 80),
        CHECK (fact_b_raw IS NULL OR length(trim(fact_b_raw)) <= 80),
        CHECK (fact_b_display IS NULL OR length(trim(fact_b_display)) <= 80),
        CHECK (fact_c_raw IS NULL OR length(trim(fact_c_raw)) <= 80),
        CHECK (fact_c_display IS NULL OR length(trim(fact_c_display)) <= 80)
      );

      CREATE INDEX IF NOT EXISTS idx_players_session_id ON players(session_id);

      CREATE TABLE IF NOT EXISTS puzzle_runs (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,
        pool_player_ids TEXT NOT NULL,
        secret_contributor_ids TEXT NOT NULL,
        k INTEGER NOT NULL CHECK (k >= 1),
        n INTEGER NOT NULL CHECK (n >= 1),
        paragraph_a_text TEXT NOT NULL,
        paragraph_b_text TEXT NOT NULL,
        paragraph_c_text TEXT NOT NULL,
        paragraph_d_text TEXT NOT NULL,
        order_seed INTEGER NOT NULL,
        real_label TEXT NOT NULL CHECK (real_label IN ('A', 'B', 'C', 'D')),
        generation_payload_version TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS votes (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        puzzle_a_choice TEXT CHECK (puzzle_a_choice IN ('A', 'B', 'C', 'D')),
        puzzle_b_choices TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (session_id, player_id)
      );

      CREATE INDEX IF NOT EXISTS idx_votes_session_id ON votes(session_id);

      CREATE TABLE IF NOT EXISTS generation_artifacts (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        puzzle_run_id TEXT REFERENCES puzzle_runs(id) ON DELETE SET NULL,
        retry_index INTEGER NOT NULL CHECK (retry_index >= 0),
        raw_model_response TEXT NOT NULL,
        self_check_json TEXT,
        final_paragraphs_json TEXT,
        decoy_rationale_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_generation_artifacts_session_id
        ON generation_artifacts(session_id);
    `
  },
  {
    id: "002_add_session_pools",
    sql: `
      CREATE TABLE IF NOT EXISTS session_pools (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,
        pool_player_ids TEXT NOT NULL,
        secret_contributor_ids TEXT NOT NULL,
        n INTEGER NOT NULL CHECK (n >= 1),
        k INTEGER NOT NULL CHECK (k >= 1),
        order_seed INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_session_pools_session_id ON session_pools(session_id);
    `
  },
  {
    id: "003_sessions_test_mode",
    sql: `
      ALTER TABLE sessions ADD COLUMN test_mode INTEGER NOT NULL DEFAULT 0;
    `
  },
  {
    id: "004_session_game_ratings",
    sql: `
      CREATE TABLE IF NOT EXISTS session_game_ratings (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        rating INTEGER NOT NULL CHECK (rating >= 0 AND rating <= 10),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (session_id, player_id)
      );

      CREATE INDEX IF NOT EXISTS idx_session_game_ratings_session_id
        ON session_game_ratings(session_id);
    `
  },
  {
    id: "005_multi_pool_rounds",
    /** Inner BEGIN/COMMIT + PRAGMA foreign_keys — cannot nest inside db.transaction() */
    skipOuterTransaction: true,
    recordsSelfInSchemaMigrations: true,
    sql: `
      ALTER TABLE sessions ADD COLUMN multi_pool_rounds INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE sessions ADD COLUMN pool_round_plan_json TEXT;
      ALTER TABLE sessions ADD COLUMN pool_round_current INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE sessions ADD COLUMN pool_round_total INTEGER NOT NULL DEFAULT 1;

      PRAGMA foreign_keys = OFF;
      BEGIN TRANSACTION;

      CREATE TABLE puzzle_runs_new (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        round_index INTEGER NOT NULL DEFAULT 1,
        pool_player_ids TEXT NOT NULL,
        secret_contributor_ids TEXT NOT NULL,
        k INTEGER NOT NULL CHECK (k >= 1),
        n INTEGER NOT NULL CHECK (n >= 1),
        paragraph_a_text TEXT NOT NULL,
        paragraph_b_text TEXT NOT NULL,
        paragraph_c_text TEXT NOT NULL,
        paragraph_d_text TEXT NOT NULL,
        order_seed INTEGER NOT NULL,
        real_label TEXT NOT NULL CHECK (real_label IN ('A', 'B', 'C', 'D')),
        generation_payload_version TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (session_id, round_index)
      );

      INSERT INTO puzzle_runs_new (
        id, session_id, round_index, pool_player_ids, secret_contributor_ids,
        k, n, paragraph_a_text, paragraph_b_text, paragraph_c_text, paragraph_d_text,
        order_seed, real_label, generation_payload_version, created_at
      )
      SELECT
        id, session_id, 1, pool_player_ids, secret_contributor_ids,
        k, n, paragraph_a_text, paragraph_b_text, paragraph_c_text, paragraph_d_text,
        order_seed, real_label, generation_payload_version, created_at
      FROM puzzle_runs;

      DROP TABLE puzzle_runs;
      ALTER TABLE puzzle_runs_new RENAME TO puzzle_runs;

      CREATE TABLE votes_new (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        round_index INTEGER NOT NULL DEFAULT 1,
        puzzle_a_choice TEXT CHECK (puzzle_a_choice IN ('A', 'B', 'C', 'D')),
        puzzle_b_choices TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (session_id, player_id, round_index)
      );

      INSERT INTO votes_new (
        id, session_id, player_id, round_index, puzzle_a_choice, puzzle_b_choices,
        created_at, updated_at
      )
      SELECT
        id, session_id, player_id, 1, puzzle_a_choice, puzzle_b_choices,
        created_at, updated_at
      FROM votes;

      DROP TABLE votes;
      ALTER TABLE votes_new RENAME TO votes;

      CREATE INDEX IF NOT EXISTS idx_votes_session_id ON votes(session_id);

      INSERT INTO schema_migrations (id, applied_at) VALUES ('005_multi_pool_rounds', datetime('now'));

      COMMIT;
      PRAGMA foreign_keys = ON;
    `
  }
];

module.exports = {
  migrations
};
