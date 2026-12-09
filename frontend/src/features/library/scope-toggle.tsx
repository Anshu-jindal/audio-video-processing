import { cn } from '@/utils/cn';

type Scope = 'mine' | 'all';

const OPTIONS: { value: Scope; label: string }[] = [
  { value: 'mine', label: 'My files' },
  { value: 'all', label: 'Everyone' },
];

/** Admin-only segmented control switching the library between own and all users' files. */
export function ScopeToggle({
  value,
  onChange,
}: {
  value: Scope;
  onChange: (value: Scope) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Show files from"
      className="flex h-9 shrink-0 rounded-lg bg-surface-muted p-0.5"
    >
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'flex-1 rounded-md px-3 text-[13px] font-medium transition-colors sm:flex-none',
            value === option.value
              ? 'bg-surface text-fg shadow-card'
              : 'text-fg-muted hover:text-fg',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
