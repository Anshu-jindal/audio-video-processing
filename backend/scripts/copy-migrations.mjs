// `tsc` only emits JavaScript, so the SQL migration files are copied into the build output.
import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const to = fileURLToPath(new URL('../dist/db/migrations', import.meta.url));

cpSync(from, to, { recursive: true });

console.log('Copied SQL migrations to dist/db/migrations');
