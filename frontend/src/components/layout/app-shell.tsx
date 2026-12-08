import { AudioLines } from 'lucide-react';
import { Link, NavLink, Outlet } from 'react-router-dom';

import { cn } from '@/utils/cn';
import { HealthBanner } from './health-banner';
import { SystemStatus } from './system-status';

// Media detail pages live "inside" the library, so the Library tab stays active there too.
const NAV_ITEMS = [{ to: '/', label: 'Library', end: false }];

export function AppShell() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5" aria-label="Verbatim home">
            <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-accent-fg shadow-card">
              <AudioLines className="size-[18px]" strokeWidth={2.25} />
            </span>
            <span className="text-[15px] font-semibold tracking-tight">Verbatim</span>
          </Link>

          <nav className="flex items-center gap-1" aria-label="Main">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors',
                    isActive ? 'bg-surface-muted text-fg' : 'text-fg-muted hover:text-fg',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto">
            <SystemStatus />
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
  );
}
