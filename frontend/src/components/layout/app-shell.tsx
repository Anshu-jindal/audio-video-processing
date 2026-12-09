import { AudioLines } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';

import { useCurrentUser } from '@/features/auth/auth-context';
import { UploadQueueProvider } from '@/features/library/upload/upload-queue-context';
import { cn } from '@/utils/cn';
import { HealthBanner } from './health-banner';
import { SystemStatus } from './system-status';
import { UserMenu } from './user-menu';

interface NavItem {
  to: string;
  label: string;
  /** Media detail pages live "inside" the library, so its tab stays active there. */
  matches: (pathname: string) => boolean;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Library', matches: (path) => path === '/' || path.startsWith('/media/') },
  {
    to: '/admin/users',
    label: 'Users',
    matches: (path) => path.startsWith('/admin'),
    adminOnly: true,
  },
];

/**
 * Layout for every signed-in page. The upload queue is mounted here (not app-wide) so it
 * lives for exactly one user's session and is discarded on sign-out.
 */
export function AppShell() {
  const user = useCurrentUser();
  const { pathname } = useLocation();
  const items = NAV_ITEMS.filter((item) => !item.adminOnly || user.role === 'admin');

  return (
    <UploadQueueProvider>
      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-20 border-b border-border bg-surface/85 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:gap-6 sm:px-6 lg:px-8">
            <Link to="/" className="flex items-center gap-2.5" aria-label="Verbatim home">
              <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-accent-fg shadow-card">
                <AudioLines className="size-[18px]" strokeWidth={2.25} />
              </span>
              <span className="hidden text-[15px] font-semibold tracking-tight sm:inline">
                Verbatim
              </span>
            </Link>

            <nav className="flex items-center gap-1" aria-label="Main">
              {items.map((item) => {
                const active = item.matches(pathname);

                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors',
                      active ? 'bg-surface-muted text-fg' : 'text-fg-muted hover:text-fg',
                    )}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <div className="ml-auto flex items-center gap-3">
              <SystemStatus />
              <UserMenu />
            </div>
          </div>
        </header>

        <HealthBanner />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <Outlet />
        </main>

        <footer className="border-t border-border">
          <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-5 text-xs text-fg-subtle sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <span>Verbatim · Self-hosted transcription</span>
            <span>
              Processed locally with FFmpeg + Whisper — your media never leaves this server.
            </span>
          </div>
        </footer>
      </div>
    </UploadQueueProvider>
  );
}
