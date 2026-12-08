import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Database } from './database.js';

const DEFAULT_MIGRATIONS_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'migrations',
);

export interface MigrationResult {
  applied: string[];
}

/**
 * Minimal forward-only migration runner.
 * Each `NNN_name.sql` file runs once, inside a transaction, in lexical order.
 */
export function runMigrations(
  db: Database,
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
): MigrationResult {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);

  const alreadyApplied = new Set(
    db
      .prepare<[], { name: string }>('SELECT name FROM schema_migrations')
      .all()
      .map((row) => row.name),
  );

  const pending = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .filter((file) => !alreadyApplied.has(file));

  const recordMigration = db.prepare(
    'INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)',
  );

  for (const file of pending) {
    const sql = readFileSync(path.join(migrationsDir, file), 'utf8');

    db.transaction(() => {
      db.exec(sql);
      recordMigration.run(file, new Date().toISOString());
    })();
  }

  return { applied: pending };
}
