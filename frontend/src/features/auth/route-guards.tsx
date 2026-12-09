import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router-dom';

import { EmptyState } from '@/components/ui/empty-state';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from './auth-context';

/**
 * Only allow same-app relative paths after login. `?next=https://evil.example` or
 * `?next=//evil.example` would otherwise turn the login page into an open redirect.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return '/';
  }

  return next;
}

function FullPageSpinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center" aria-busy="true">
      <Spinner className="size-6 text-accent" label="Checking your session" />
    </div>
  );
}

/** Protects everything below it; remembers where the user was heading. */
export function RequireAuth({ children }: { children?: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullPageSpinner />;

  if (status === 'anonymous') {
    const next = `${location.pathname}${location.search}`;
    return (
      <Navigate to={next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`} replace />
    );
  }

  return children ?? <Outlet />;
}

/**
 * UI-level gate for admin pages. This is a convenience, not the security boundary: every
 * admin API is independently enforced on the server.
 */
export function RequireAdmin({ children }: { children?: ReactNode }) {
  const { user } = useAuth();

  if (user?.role !== 'admin') {
    return (
      <EmptyState
        className="py-24"
        icon={<ShieldAlert className="size-6" />}
        title="Administrators only"
        description="You don't have permission to view this page."
      />
    );
  }

  return children ?? <Outlet />;
}

/** Login/register pages: signed-in users are sent on to where they were going. */
export function GuestOnly({ children }: { children?: ReactNode }) {
  const { status } = useAuth();
  const [params] = useSearchParams();

  if (status === 'loading') return <FullPageSpinner />;
  if (status === 'authenticated') return <Navigate to={safeNextPath(params.get('next'))} replace />;

  return children ?? <Outlet />;
}
