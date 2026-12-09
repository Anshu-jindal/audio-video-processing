import { z } from 'zod';

import { PASSWORD_MAX_LENGTH } from './password-policy.js';

// Normalise first: autofill and copy-paste often add whitespace or capitals.
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'Enter a valid email address' }).max(254));

// Length/strength rules live in password-policy.ts (so they also apply to password changes);
// here we only bound the input size.
const password = z
  .string()
  .min(1, 'Password is required')
  .max(PASSWORD_MAX_LENGTH * 4);

const name = z.string().trim().min(1, 'Name is required').max(100);

export const registerBodySchema = z.object({ name, email, password });

export const loginBodySchema = z.object({ email: z.string().trim().min(1).max(254), password });

export const updateProfileBodySchema = z.object({ name });

export const changePasswordBodySchema = z.object({
  currentPassword: password,
  newPassword: password,
});

export const sessionIdParamsSchema = z.object({ sessionId: z.uuid() });
