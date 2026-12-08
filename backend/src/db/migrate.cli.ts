import { buildConfig, loadEnvFile } from '../config/env.js';
import { openDatabase } from './database.js';
import { runMigrations } from './migrator.js';

loadEnvFile();

const config = buildConfig();
const db = openDatabase(config.paths.database);
const { applied } = runMigrations(db);

console.log(
  applied.length > 0 ? `Applied migrations:\n  ${applied.join('\n  ')}` : 'Database is up to date.',
);

db.close();
