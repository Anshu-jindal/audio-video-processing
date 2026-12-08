import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { pathExists, removeEntriesOlderThan, removePath } from '../../shared/utils/fs.js';

/** Partially-written uploads older than this are assumed abandoned (e.g. dropped connection). */
const STALE_UPLOAD_AGE_MS = 60 * 60_000;

export interface SweepResult {
  removedJobWorkspaces: number;
  removedUploads: number;
}

export const uploadTempDir = (tempRoot: string) => path.join(tempRoot, 'uploads');

/**
 * Housekeeping run at startup:
 *  • job workspaces for jobs that are no longer active (finished/cancelled/deleted)
 *  • stale partial uploads left behind by interrupted requests
 */
export async function sweepTempFiles(
  tempRoot: string,
  activeJobIds: Set<string>,
): Promise<SweepResult> {
  const jobsDir = path.join(tempRoot, 'jobs');
  let removedJobWorkspaces = 0;

  if (await pathExists(jobsDir)) {
    for (const jobId of await readdir(jobsDir)) {
      if (!activeJobIds.has(jobId)) {
        await removePath(path.join(jobsDir, jobId));
        removedJobWorkspaces += 1;
      }
    }
  }

  const removedUploads = await removeEntriesOlderThan(uploadTempDir(tempRoot), STALE_UPLOAD_AGE_MS);

  return { removedJobWorkspaces, removedUploads };
}
