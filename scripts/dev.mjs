#!/usr/bin/env node
/**
 * Runs the backend API and the frontend dev server side by side with prefixed output.
 * Dependency-free alternative to `concurrently`. Ctrl+C stops both.
 */
import { spawn } from 'node:child_process';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const services = [
  { name: 'api', color: '\x1b[36m', args: ['run', 'dev', '--workspace', 'backend'] },
  { name: 'web', color: '\x1b[35m', args: ['run', 'dev', '--workspace', 'frontend'] },
];

const reset = '\x1b[0m';
const children = [];

for (const service of services) {
  const child = spawn(npm, service.args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  });
  const prefix = `${service.color}[${service.name}]${reset} `;

  const forward = (stream, target) => {
    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) target.write(prefix + line + '\n');
    });
  };

  forward(child.stdout, process.stdout);
  forward(child.stderr, process.stderr);

  child.on('exit', (code) => {
    console.log(`${prefix}exited with code ${code}`);
    shutdown(code ?? 0);
  });

  children.push(child);
}

let stopping = false;

function shutdown(code) {
  if (stopping) return;
  stopping = true;

  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }

  setTimeout(() => process.exit(code), 500);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
