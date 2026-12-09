import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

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
  /** Preferred side; the menu flips automatically when there isn't room. */
  side?: 'top' | 'bottom';
  label?: string;
}

const GAP = 6;
const VIEWPORT_MARGIN = 8;

/**
 * Lightweight accessible menu. It renders in a portal with fixed positioning, so it is
 * never clipped by a scrolling or `overflow: hidden` ancestor (e.g. a table wrapper). It
 * closes on outside click, Escape and selection, and follows its trigger on scroll/resize.
 */
export function DropdownMenu({
  trigger,
  items,
  align = 'end',
  side = 'bottom',
  label,
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });
  const anchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();

  const reposition = useCallback(() => {
    const anchor = anchorRef.current?.getBoundingClientRect();
    const menu = menuRef.current;
    if (!anchor || !menu) return;

    const { offsetWidth: width, offsetHeight: height } = menu;
    const spaceBelow = window.innerHeight - anchor.bottom;
    const spaceAbove = anchor.top;
    const fits = (space: number) => space >= height + GAP + VIEWPORT_MARGIN;

    const below =
      side === 'bottom'
        ? fits(spaceBelow) || spaceBelow >= spaceAbove
        : !(fits(spaceAbove) || spaceAbove >= spaceBelow);

    const top = below ? anchor.bottom + GAP : anchor.top - height - GAP;
    const left = align === 'end' ? anchor.right - width : anchor.left;
    const clamp = (value: number, max: number) =>
      Math.min(Math.max(value, VIEWPORT_MARGIN), Math.max(VIEWPORT_MARGIN, max - VIEWPORT_MARGIN));

    setStyle({
      top: clamp(top, window.innerHeight - height),
      left: clamp(left, window.innerWidth - width),
      transformOrigin: `${align === 'end' ? 'right' : 'left'} ${below ? 'top' : 'bottom'}`,
    });
  }, [align, side]);

  // Measure before paint so the menu never flashes in the wrong place.
  useLayoutEffect(() => {
    if (!open) {
      setStyle({ visibility: 'hidden' });
      return;
    }

    reposition();
    window.addEventListener('resize', reposition);
    // Capture phase catches scrolling in any ancestor, not just the window.
    window.addEventListener('scroll', reposition, true);

    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, reposition]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!anchorRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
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

  // In fullscreen only the fullscreen element's subtree is visible, so portal into it.
  const portalTarget =
    typeof document === 'undefined' ? null : (document.fullscreenElement ?? document.body);

  return (
    <div ref={anchorRef} className="inline-flex">
      {trigger({ open, toggle: () => setOpen((value) => !value), id })}

      {open &&
        portalTarget &&
        createPortal(
          <div
            ref={menuRef}
            id={id}
            role="menu"
            aria-label={label}
            style={style}
            // React bubbles portal events through the component tree; keep menu clicks
            // from triggering parent handlers such as clickable table rows.
            onClick={(event) => event.stopPropagation()}
            className="fixed z-50 min-w-48 rounded-lg border border-border bg-surface p-1 shadow-pop animate-fade-in"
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
          </div>,
          portalTarget,
        )}
    </div>
  );
}
