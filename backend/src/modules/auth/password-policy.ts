export const PASSWORD_MIN_LENGTH = 10;

/** Upper bound keeps hashing cost bounded (DoS) while allowing long passphrases. */
export const PASSWORD_MAX_LENGTH = 128;

/**
 * A small deny-list of the most common passwords that satisfy the length rule. Following
 * NIST SP 800-63B: favour length and block known-bad passwords over composition rules
 * ("must contain a symbol"), which mostly produce predictable variations.
 */
const COMMON_PASSWORDS = new Set([
  '1234567890',
  '0123456789',
  '12345678910',
  'qwertyuiop',
  'password123',
  'password1234',
  'passw0rd123',
  'iloveyou123',
  'abcdefghij',
  'abc1234567',
  'qwerty12345',
  '1q2w3e4r5t',
  'administrator',
  'letmein1234',
  'welcome123',
  'changeme123',
  'aaaaaaaaaa',
]);

/** Returns a human-readable problem, or null when the password is acceptable. */
export function checkPassword(
  password: string,
  context: { email?: string; name?: string } = {},
): string | null {
  const length = [...password].length;

  if (length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`;
  }

  if (length > PASSWORD_MAX_LENGTH) {
    return `Password must be at most ${PASSWORD_MAX_LENGTH} characters long`;
  }

  const lowered = password.toLowerCase();

  if (COMMON_PASSWORDS.has(lowered) || /^(.)\1+$/.test(password)) {
    return 'This password is too common. Choose something harder to guess';
  }

  const emailLocalPart = context.email?.split('@')[0]?.toLowerCase();

  if (emailLocalPart && emailLocalPart.length >= 4 && lowered.includes(emailLocalPart)) {
    return 'Password must not contain your email address';
  }

  return null;
}
