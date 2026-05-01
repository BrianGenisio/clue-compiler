const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const config = require("../config");
const { log } = require("../logger");
const { migrations } = require("./migrations");

let db;

function ensureDatabaseDirectory(databasePath) {
  const directory = path.dirname(databasePath);
  fs.mkdirSync(directory, { recursive: true });
}

function initializeMigrationsTable(connection) {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
}

function runMigrations(connection) {
  initializeMigrationsTable(connection);

  const appliedMigrationIds = new Set(
    connection.prepare("SELECT id FROM schema_migrations").all().map((row) => row.id)
  );

  for (const migration of migrations) {
    if (appliedMigrationIds.has(migration.id)) {
      continue;
    }

    if (migration.skipOuterTransaction) {
      connection.exec(migration.sql);
      if (!migration.recordsSelfInSchemaMigrations) {
        connection
          .prepare(
            "INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)"
          )
          .run(migration.id, new Date().toISOString());
      }
    } else {
      const transaction = connection.transaction(() => {
        connection.exec(migration.sql);
        connection
          .prepare(
            "INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)"
          )
          .run(migration.id, new Date().toISOString());
      });

      transaction();
    }
    log("info", "migration_applied", { migrationId: migration.id });
  }
}

function initializeDatabase() {
  if (db) {
    return db;
  }

  ensureDatabaseDirectory(config.databasePath);

  db = new Database(config.databasePath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  runMigrations(db);

  log("info", "database_initialized", {
    databasePath: config.databasePath
  });

  return db;
}

function getDatabase() {
  if (!db) {
    throw new Error("Database has not been initialized.");
  }

  return db;
}

function closeDatabase() {
  if (!db) {
    return;
  }

  db.close();
  db = null;
}

module.exports = {
  initializeDatabase,
  getDatabase,
  closeDatabase
};
