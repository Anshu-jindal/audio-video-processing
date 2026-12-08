import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { AudioChunk } from '../../../infrastructure/ffmpeg/audio-extractor.js';
import { ensureDir, pathExists, removePath } from '../../../shared/utils/fs.js';

interface ChunkManifest {
  chunkSeconds: number;
  chunks: AudioChunk[];
}

/**
 * Per-job scratch directory holding the extracted audio chunks and a manifest.
 * It survives retries (so a resumed job skips re-extraction) and is deleted once the
 * job reaches a terminal state.
 */
export class JobWorkspace {
  readonly dir: string;

  constructor(tempRoot: string, jobId: string) {
    this.dir = path.join(tempRoot, 'jobs', jobId);
  }

  private get manifestPath(): string {
    return path.join(this.dir, 'manifest.json');
  }

  async prepare(): Promise<void> {
    await ensureDir(this.dir);
  }

  /** Previously extracted chunks, if the manifest and every chunk file are still present. */
  async loadChunks(expectedChunkSeconds: number): Promise<AudioChunk[] | null> {
    if (!(await pathExists(this.manifestPath))) {
      return null;
    }

    try {
      const manifest = JSON.parse(await readFile(this.manifestPath, 'utf8')) as ChunkManifest;

      if (manifest.chunkSeconds !== expectedChunkSeconds) {
        return null;
      }

      const allPresent = await Promise.all(manifest.chunks.map((chunk) => pathExists(chunk.path)));

      return allPresent.every(Boolean) ? manifest.chunks : null;
    } catch {
      return null;
    }
  }

  async saveChunks(chunkSeconds: number, chunks: AudioChunk[]): Promise<void> {
    const manifest: ChunkManifest = { chunkSeconds, chunks };
    await writeFile(this.manifestPath, JSON.stringify(manifest, null, 2));
  }

  /** Wipe partial extraction output before starting extraction from scratch. */
  async reset(): Promise<void> {
    await removePath(this.dir);
    await ensureDir(this.dir);
  }

  async destroy(): Promise<void> {
    await removePath(this.dir);
  }
}
