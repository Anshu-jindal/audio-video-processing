import { copyFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';

import { ensureDir, isPathInside, pathExists, removePath } from '../../shared/utils/fs.js';
import type { StorageProvider } from './storage-provider.js';

export class LocalStorageProvider implements StorageProvider {
  constructor(private readonly rootDir: string) {}

  async moveIn(sourcePath: string, key: string): Promise<void> {
    const target = await this.getWritablePath(key);

    try {
      await rename(sourcePath, target);
    } catch (error) {
      // `rename` cannot cross filesystems/devices; fall back to copy + delete.
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') {
        throw error;
      }

      await copyFile(sourcePath, target);
      await unlink(sourcePath);
    }
  }

  async copyIn(sourcePath: string, key: string): Promise<void> {
    await copyFile(sourcePath, await this.getWritablePath(key));
  }

  async getLocalPath(key: string): Promise<string> {
    return this.resolveKey(key);
  }

  async getWritablePath(key: string): Promise<string> {
    const target = this.resolveKey(key);
    await ensureDir(path.dirname(target));

    return target;
  }

  async exists(key: string): Promise<boolean> {
    return pathExists(this.resolveKey(key));
  }

  async deletePrefix(prefix: string): Promise<void> {
    const target = this.resolveKey(prefix);
    await removePath(target);
  }

  private resolveKey(key: string): string {
    const resolved = path.resolve(this.rootDir, key);

    if (!isPathInside(this.rootDir, resolved)) {
      throw new Error(`Storage key escapes the storage root: ${key}`);
    }

    return resolved;
  }
}
