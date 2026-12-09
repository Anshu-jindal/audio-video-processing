import { cn } from '@/utils/cn';

export function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || '?'
  );
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full bg-accent-soft font-semibold text-accent-soft-fg',
        size === 'sm' ? 'size-7 text-[11px]' : 'size-9 text-xs',
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
