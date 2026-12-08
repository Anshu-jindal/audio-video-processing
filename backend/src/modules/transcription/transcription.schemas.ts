import { z } from 'zod';

export const jobIdParamsSchema = z.object({
  jobId: z.uuid({ message: 'jobId must be a valid UUID' }),
});

export const createTranscriptionQuerySchema = z.object({
  /**
   * async (default) → 202 Accepted with the job; poll GET /api/jobs/:id
   * sync            → 200 OK with the finished transcript (short media only)
   */
  mode: z.enum(['async', 'sync']).default('async'),
});

export const transcriptQuerySchema = z
  .object({
    format: z.enum(['json', 'srt', 'vtt', 'txt']).default('json'),
    fromMs: z.coerce.number().int().min(0).optional(),
    toMs: z.coerce.number().int().min(0).optional(),
    download: z
      .enum(['true', 'false', '1', '0'])
      .transform((value) => value === 'true' || value === '1')
      .default(false),
  })
  .refine(
    (query) => query.fromMs === undefined || query.toMs === undefined || query.fromMs <= query.toMs,
    {
      message: 'fromMs must be less than or equal to toMs',
      path: ['fromMs'],
    },
  );
