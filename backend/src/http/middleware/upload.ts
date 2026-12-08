import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';

import multer from 'multer';

import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import {
  getExtension,
  isSupportedExtension,
  SUPPORTED_EXTENSIONS_LABEL,
} from '../../modules/media/supported-formats.js';

export interface UploadOptions {
  tempDir: string;
  maxBytes: number;
}

/**
 * Streams the multipart upload straight to disk (never buffered in memory), so memory
 * use stays flat regardless of file size. The extension check rejects obviously
 * unsupported files before any bytes are written.
 */
export function createUploadMiddleware({ tempDir, maxBytes }: UploadOptions) {
  mkdirSync(tempDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: tempDir,
    filename: (_req, file, callback) => {
      callback(null, `${randomUUID()}.${getExtension(file.originalname) || 'bin'}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: maxBytes, files: 1, fields: 10 },
    fileFilter: (_req, file, callback) => {
      const extension = getExtension(file.originalname);

      if (!isSupportedExtension(extension)) {
        callback(
          new AppError(
            ErrorCode.UNSUPPORTED_FORMAT,
            `Unsupported file type ".${extension || '?'}". Supported: ${SUPPORTED_EXTENSIONS_LABEL}`,
            { status: 415 },
          ),
        );
        return;
      }

      callback(null, true);
    },
  }).single('file');
}

/**
 * Browsers send multipart filenames as raw UTF-8 bytes, which busboy decodes as latin1.
 * Re-decode so names like "réunion.mp3" or "会议.mp4" are stored correctly.
 */
export function decodeOriginalName(name: string): string {
  const decoded = Buffer.from(name, 'latin1').toString('utf8');

  return decoded.includes('�') ? name : decoded;
}
