import { ChevronDown, LogOut, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { useAuth, useCurrentUser } from '@/features/auth/auth-context';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/utils/cn';

/** Header account menu: identity, account settings, sign out. */
export function UserMenu() {
  const user = useCurrentUser();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const close = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);

    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);

    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const item =
    'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${user.name}`}
        className="flex items-center gap-2 rounded-full py-0.5 pr-2 pl-0.5 transition-colors hover:bg-surface-hover"
      >
        <Avatar name={user.name} size="sm" />
        <span className="hidden max-w-32 truncate text-[13px] font-medium text-fg sm:inline">
          {user.name}
        </span>
        <ChevronDown
          className={cn('size-3.5 text-fg-subtle transition-transform', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 z-30 mt-1.5 w-64 rounded-lg border border-border bg-surface p-1 shadow-pop animate-fade-in"
        >
          <div className="px-2.5 py-2">
            <p className="flex items-center gap-2 truncate text-[13px] font-semibold text-fg">
              {user.name}
              {user.role === 'admin' && <Badge tone="accent">Admin</Badge>}
            </p>
            <p className="truncate text-xs text-fg-subtle">{user.email}</p>
          </div>
          <div className="my-1 h-px bg-border" />
          <button
            type="button"
            role="menuitem"
            className={cn(item, 'text-fg hover:bg-surface-hover')}
            onClick={() => {
              setOpen(false);
              navigate('/account');
            }}
          >
            <UserRound className="size-4" /> Account & security
          </button>
          <button
            type="button"
            role="menuitem"
            className={cn(item, 'text-danger hover:bg-danger-soft')}
            onClick={() => {
              setOpen(false);
              void logout();
            }}
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
