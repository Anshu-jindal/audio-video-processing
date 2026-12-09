import { z } from 'zod';

const booleanQuery = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

export const mediaIdParamsSchema = z.object({
  mediaId: z.uuid({ message: 'mediaId must be a valid UUID' }),
});

export const listMediaQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((value) => value || undefined),
  /** `all` (administrators only) lists every user's files. */
  scope: z.enum(['mine', 'all']).default('mine'),
});

export const uploadQuerySchema = z.object({
  /** Start transcription immediately after upload (default) or just store the file. */
  transcribe: booleanQuery.default(true),
});

export const importBodySchema = z.object({
  path: z.string().trim().min(1, 'path is required').max(1024),
  transcribe: z.boolean().default(true),
});

export const contentQuerySchema = z.object({
  variant: z.enum(['playback', 'original']).default('playback'),
  download: booleanQuery.default(false),
});
