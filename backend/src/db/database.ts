import path from 'node:path';
import { mkdirSync } from 'node:fs';

import BetterSqlite3 from 'better-sqlite3';

export type Database = BetterSqlite3.Database;

/**
 * Open the SQLite database with production-friendly pragmas:
 *  • WAL journal  – readers never block the single writer (API reads while the worker writes).
 *  • busy_timeout – wait instead of failing immediately on a locked database.
 *  • foreign_keys – SQLite has them OFF by default; cascades depend on them.
 */
export function openDatabase(filename: string): Database {
  if (filename !== ':memory:') {
    mkdirSync(path.dirname(filename), { recursive: true });
  }

  const db = new BetterSqlite3(filename);

  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  return db;
}
