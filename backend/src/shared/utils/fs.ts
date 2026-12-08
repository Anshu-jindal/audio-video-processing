import { constants } from 'node:fs';
import { access, mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}

export async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/** Remove a file or directory, ignoring "does not exist" errors. */
export async function removePath(target: string): Promise<void> {
  await rm(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
}

/**
 * Returns true when `candidate` resolves to a location inside `root`.
 * Used to block path-traversal attempts (e.g. `../../etc/passwd`).
 */
export function isPathInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));

  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Delete direct children of `dir` whose modification time is older than `maxAgeMs`. */
export async function removeEntriesOlderThan(dir: string, maxAgeMs: number): Promise<number> {
  if (!(await pathExists(dir))) {
    return 0;
  }

  const cutoff = Date.now() - maxAgeMs;
  const entries = await readdir(dir);
  let removed = 0;

  for (const entry of entries) {
    const fullPath = path.join(dir, entry);
    const info = await stat(fullPath).catch(() => null);

    if (info && info.mtimeMs < cutoff) {
      await removePath(fullPath);
      removed += 1;
    }
  }

  return removed;
}
