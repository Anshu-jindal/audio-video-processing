import type { z } from 'zod';

import { AppError } from '../shared/errors/app-error.js';

/** Parse untrusted input (params/query/body) or throw a 400 with field-level details. */
export function validate<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);

  if (!result.success) {
    const fields = result.error.issues.map((issue) => ({
      field: issue.path.join('.') || '(root)',
      message: issue.message,
    }));

    throw AppError.validation('Request validation failed', { fields });
  }

  return result.data;
}
