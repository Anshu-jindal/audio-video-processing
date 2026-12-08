import { cn } from '@/utils/cn';

export interface ProgressBarProps {
  /** 0 → 1. Omit for an indeterminate bar. */
  value?: number;
  tone?: 'accent' | 'success' | 'danger';
  size?: 'xs' | 'sm';
  label?: string;
  className?: string;
}

const TONES = { accent: 'bg-accent', success: 'bg-success', danger: 'bg-danger' } as const;

export function ProgressBar({
  value,
  tone = 'accent',
  size = 'sm',
  label = 'Progress',
  className,
}: ProgressBarProps) {
  const indeterminate = value === undefined;
  const percent = indeterminate ? 0 : Math.round(Math.min(1, Math.max(0, value)) * 100);

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : percent}
      className={cn(
        'w-full overflow-hidden rounded-full bg-surface-muted',
        size === 'xs' ? 'h-1' : 'h-1.5',
        className,
      )}
    >
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-500 ease-out',
          TONES[tone],
          indeterminate && 'w-1/3 animate-indeterminate',
        )}
        style={indeterminate ? undefined : { width: `${percent}%` }}
      />
    </div>
  );
}
