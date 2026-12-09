import { cn } from '@/utils/cn';

export const PASSWORD_MIN_LENGTH = 10;

/**
 * Lightweight strength estimate for UX feedback only — the server enforces the real
 * policy (length + common-password deny-list).
 */
export function estimateStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (password.length < PASSWORD_MIN_LENGTH) return password.length === 0 ? 0 : 1;

  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((pattern) =>
    pattern.test(password),
  ).length;
  const lengthScore = password.length >= 20 ? 2 : password.length >= 14 ? 1 : 0;

  return Math.min(4, 2 + lengthScore + (classes >= 3 ? 1 : 0)) as 2 | 3 | 4;
}

const LABELS = ['', 'Too short', 'Okay', 'Good', 'Strong'] as const;
const COLORS = ['', 'bg-danger', 'bg-warning', 'bg-success', 'bg-success'] as const;

export function PasswordStrength({ password }: { password: string }) {
  const score = estimateStrength(password);

  return (
    <div className="space-y-1.5" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            className={cn(
              'h-1 flex-1 rounded-full transition-colors',
              step <= score ? COLORS[score] : 'bg-surface-muted',
            )}
          />
        ))}
      </div>
      <p className="text-xs text-fg-muted">
        {score === 0
          ? `Use at least ${PASSWORD_MIN_LENGTH} characters. A few random words make a strong passphrase.`
          : `Strength: ${LABELS[score]}`}
      </p>
    </div>
  );
}
