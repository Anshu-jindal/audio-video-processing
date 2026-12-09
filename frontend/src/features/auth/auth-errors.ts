import { ApiError, getErrorMessage } from '@/lib/api/api-error';

/** Turn auth API failures into copy suitable for a form-level alert. */
export function describeAuthError(error: unknown): string {
  if (!(error instanceof ApiError)) return getErrorMessage(error);

  const retryAfter = (error.details as { retryAfterSeconds?: number } | undefined)
    ?.retryAfterSeconds;
  const minutes = retryAfter ? Math.max(1, Math.ceil(retryAfter / 60)) : null;

  switch (error.code) {
    case 'INVALID_CREDENTIALS':
      return 'That email and password combination is incorrect.';
    case 'ACCOUNT_LOCKED':
      return `Too many failed attempts. For your security, sign-in is paused${minutes ? ` for about ${minutes} minute${minutes === 1 ? '' : 's'}` : ''}.`;
    case 'RATE_LIMITED':
      return 'Too many requests. Please wait a moment and try again.';
    case 'ACCOUNT_DISABLED':
      return 'This account has been disabled. Contact an administrator.';
    case 'SIGNUP_DISABLED':
      return 'New sign-ups are currently closed. Ask an administrator for access.';
    case 'EMAIL_TAKEN':
      return 'An account with this email already exists. Try signing in instead.';
    default:
      return error.message;
  }
}

/** Field-level messages from a 400 VALIDATION_ERROR (`details.fields[]`). */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION_ERROR') return {};

  const fields =
    (error.details as { fields?: { field: string; message: string }[] } | undefined)?.fields ?? [];

  return Object.fromEntries(fields.map(({ field, message }) => [field, message]));
}
