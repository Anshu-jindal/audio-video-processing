import { Search, X } from 'lucide-react';
import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';

import { cn } from '@/utils/cn';

export interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  value: string;
  onChange: (value: string) => void;
  trailing?: ReactNode;
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(function SearchInput(
  { value, onChange, trailing, className, placeholder = 'Search…', ...props },
  ref,
) {
  return (
    <div
      className={cn(
        'flex h-9 items-center gap-2 rounded-lg border border-border bg-surface px-3 transition-colors',
        'focus-within:border-accent focus-within:ring-3 focus-within:ring-[var(--ring)]',
        className,
      )}
    >
      <Search className="size-4 shrink-0 text-fg-subtle" aria-hidden />
      <input
        ref={ref}
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="h-full min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-subtle [&::-webkit-search-cancel-button]:hidden"
        {...props}
      />
      {trailing}
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange('')}
          className="rounded p-0.5 text-fg-subtle hover:text-fg"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
});
