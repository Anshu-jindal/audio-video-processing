import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { cn } from '@/utils/cn';

export interface MenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  href?: string;
  download?: boolean;
  danger?: boolean;
  onSelect?: () => void;
}

export interface DropdownMenuProps {
  trigger: (props: { open: boolean; toggle: () => void; id: string }) => ReactNode;
  items: MenuItem[];
  align?: 'start' | 'end';
  side?: 'top' | 'bottom';
  label?: string;
}

/** Lightweight accessible menu: closes on outside click, Escape and selection. */
export function DropdownMenu({
  trigger,
  items,
  align = 'end',
  side = 'bottom',
  label,
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const itemClass = (danger?: boolean) =>
    cn(
      'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors',
      danger ? 'text-danger hover:bg-danger-soft' : 'text-fg hover:bg-surface-hover',
    );

  return (
    <div ref={containerRef} className="relative inline-flex">
      {trigger({ open, toggle: () => setOpen((value) => !value), id })}

      {open && (
        <div
          id={id}
          role="menu"
          aria-label={label}
          className={cn(
            'absolute z-30 min-w-48 rounded-lg border border-border bg-surface p-1 shadow-pop animate-fade-in',
            side === 'bottom' ? 'top-full mt-1.5' : 'bottom-full mb-1.5',
            align === 'end' ? 'right-0' : 'left-0',
          )}
        >
          {items.map((item) =>
            item.href ? (
              <a
                key={item.key}
                role="menuitem"
                href={item.href}
                download={item.download}
                className={itemClass(item.danger)}
                onClick={() => setOpen(false)}
              >
                {item.icon}
                {item.label}
              </a>
            ) : (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                className={itemClass(item.danger)}
                onClick={() => {
                  setOpen(false);
                  item.onSelect?.();
                }}
              >
                {item.icon}
                {item.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
