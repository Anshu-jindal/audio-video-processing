import { cn } from '@/utils/cn';

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'animate-shimmer rounded-md bg-[length:200%_100%]',
        'bg-[linear-gradient(90deg,var(--surface-muted)_25%,var(--surface-hover)_50%,var(--surface-muted)_75%)]',
        className,
      )}
    />
  );
}
