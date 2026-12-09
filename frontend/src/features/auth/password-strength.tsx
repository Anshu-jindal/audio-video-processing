import { AlertTriangle, Check, Circle } from 'lucide-react';

import { cn } from '@/utils/cn';

export const PASSWORD_MIN_LENGTH = 10;
const RECOMMENDED_LENGTH = 14;
const PASSPHRASE_LENGTH = 20;

export type StrengthScore = 0 | 1 | 2 | 3 | 4;

export interface PasswordCheck {
  key: string;
  label: string;
  met: boolean;
  required?: boolean;
}

export interface PasswordAnalysis {
  score: StrengthScore;
  label: string;
  checks: PasswordCheck[];
  /** Patterns that make the password easier to guess. */
  warnings: string[];
}

export interface PasswordContext {
  email?: string;
  name?: string;
}

const SEQUENCES = [
  '0123456789',
  'abcdefghijklmnopqrstuvwxyz',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
];
const COMMON_WORDS = ['password', 'passw0rd', 'letmein', 'welcome', 'qwerty', 'iloveyou', 'admin'];

function hasSequence(password: string, run = 4): boolean {
  const lowered = password.toLowerCase();

  return SEQUENCES.some((sequence) => {
    for (let start = 0; start + run <= sequence.length; start += 1) {
      const forward = sequence.slice(start, start + run);
      const backward = [...forward].reverse().join('');
      if (lowered.includes(forward) || lowered.includes(backward)) return true;
    }
    return false;
  });
}

function personalTokens({ email, name }: PasswordContext): string[] {
  const tokens = [email?.split('@')[0], ...(name?.split(/\s+/) ?? [])];
  return tokens
    .map((token) => token?.trim().toLowerCase() ?? '')
    .filter((token) => token.length >= 4);
}

/**
 * Explains password strength for UX feedback. The server enforces the real policy
 * (minimum length, common-password deny-list, no email); everything else here is advice.
 */
export function analyzePassword(password: string, context: PasswordContext = {}): PasswordAnalysis {
  const length = [...password].length;
  const lowered = password.toLowerCase();

  const checks: PasswordCheck[] = [
    {
      key: 'length',
      label: `At least ${PASSWORD_MIN_LENGTH} characters`,
      met: length >= PASSWORD_MIN_LENGTH,
      required: true,
    },
    {
      key: 'case',
      label: 'Upper and lowercase letters',
      met: /[a-z]/.test(password) && /[A-Z]/.test(password),
    },
    { key: 'number', label: 'A number', met: /\d/.test(password) },
    {
      key: 'symbol',
      label: 'A special character (e.g. ! ? # @ _)',
      met: /[^A-Za-z0-9]/.test(password),
    },
    {
      key: 'long',
      label: `${RECOMMENDED_LENGTH}+ characters for extra strength`,
      met: length >= RECOMMENDED_LENGTH,
    },
  ];

  const warnings: string[] = [];
  if (/(.)\1\1/.test(password))
    warnings.push('Avoid repeating the same character (like "aaa" or "111")');
  if (hasSequence(password))
    warnings.push('Avoid predictable sequences (like "1234", "abcd" or "qwerty")');
  if (COMMON_WORDS.some((word) => lowered.includes(word))) {
    warnings.push('Avoid common words like "password" or "welcome"');
  }
  if (personalTokens(context).some((token) => lowered.includes(token))) {
    warnings.push("Don't include your name or email address");
  }

  if (length === 0) return { score: 0, label: '', checks, warnings: [] };
  if (length < PASSWORD_MIN_LENGTH) {
    const missing = PASSWORD_MIN_LENGTH - length;
    return {
      score: 1,
      label: `Too short — add ${missing} more character${missing === 1 ? '' : 's'}`,
      checks,
      warnings,
    };
  }

  const variety = checks.filter(
    (check) => ['case', 'number', 'symbol'].includes(check.key) && check.met,
  ).length;
  let points = 2;
  if (variety >= 2) points += 1;
  if (variety === 3) points += 1;
  if (length >= RECOMMENDED_LENGTH) points += 1;
  // Long passphrases are strong even without symbols (NIST favours length over composition).
  if (length >= PASSPHRASE_LENGTH) points += 1;
  points -= warnings.length;

  const score = Math.max(1, Math.min(4, points)) as 1 | 2 | 3 | 4;
  const labels = { 1: 'Weak', 2: 'Fair', 3: 'Good', 4: 'Strong' } as const;

  return { score, label: labels[score], checks, warnings };
}

/** Kept for callers that only need the number. */
export function estimateStrength(password: string, context?: PasswordContext): StrengthScore {
  return analyzePassword(password, context).score;
}

const BAR_COLORS = ['', 'bg-danger', 'bg-warning', 'bg-success', 'bg-success'] as const;
const LABEL_COLORS = ['', 'text-danger', 'text-warning', 'text-success', 'text-success'] as const;

export function PasswordStrength({ password, ...context }: { password: string } & PasswordContext) {
  const { score, label, checks, warnings } = analyzePassword(password, context);

  return (
    <div className="space-y-2" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            className={cn(
              'h-1 flex-1 rounded-full transition-colors',
              step <= score ? BAR_COLORS[score] : 'bg-surface-muted',
            )}
          />
        ))}
      </div>

      {score === 0 ? (
        <p className="text-xs text-fg-muted">
          A few random words make a strong, memorable passphrase.
        </p>
      ) : (
        <p className="text-xs">
          <span className="text-fg-muted">Strength: </span>
          <span className={cn('font-medium', LABEL_COLORS[score])}>{label}</span>
          {score < 4 && (
            <span className="text-fg-muted"> · tick more boxes below to improve it</span>
          )}
        </p>
      )}

      <ul className="space-y-1" aria-label="Password requirements">
        {checks.map((check) => (
          <li
            key={check.key}
            className={cn(
              'flex items-center gap-1.5 text-xs transition-colors',
              check.met ? 'text-success' : 'text-fg-muted',
            )}
          >
            {check.met ? (
              <Check className="size-3.5 shrink-0" aria-hidden />
            ) : (
              <Circle className="size-3 shrink-0 opacity-60" aria-hidden />
            )}
            <span>
              {check.label}
              {check.required && !check.met && <span className="text-danger"> (required)</span>}
              <span className="sr-only">{check.met ? ' — done' : ' — missing'}</span>
            </span>
          </li>
        ))}
      </ul>

      {warnings.length > 0 && (
        <ul className="space-y-1">
          {warnings.map((warning) => (
            <li key={warning} className="flex items-start gap-1.5 text-xs text-warning">
              <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
              {warning}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
