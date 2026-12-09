import { AudioLines, Lock, ShieldCheck, Zap } from 'lucide-react';
import type { ReactNode } from 'react';

const HIGHLIGHTS = [
  { icon: Lock, text: 'Your files are private to your account' },
  { icon: ShieldCheck, text: 'Processed locally — media never leaves this server' },
  { icon: Zap, text: 'Time-synced transcripts in minutes' },
];

/** Split layout for sign-in / sign-up: brand panel on large screens, form card everywhere. */
export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden bg-accent px-12 py-14 text-accent-fg lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 -right-32 size-[28rem] rounded-full bg-white/10 blur-3xl"
        />
        <div className="relative flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-white/15">
            <AudioLines className="size-5" strokeWidth={2.25} />
          </span>
          <span className="text-lg font-semibold tracking-tight">Verbatim</span>
        </div>

        <div className="relative max-w-md">
          <h2 className="text-3xl leading-tight font-semibold tracking-tight">
            Every word, right where it was said.
          </h2>
          <ul className="mt-8 space-y-4">
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-[15px] opacity-90">
                <span className="flex size-8 items-center justify-center rounded-lg bg-white/15">
                  <Icon className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-sm opacity-70">Self-hosted transcription · FFmpeg + Whisper</p>
      </aside>

      <main className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm animate-slide-up">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-accent-fg">
              <AudioLines className="size-[18px]" strokeWidth={2.25} />
            </span>
            <span className="text-[15px] font-semibold tracking-tight">Verbatim</span>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-fg">{title}</h1>
          <p className="mt-1.5 text-sm text-fg-muted">{subtitle}</p>

          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
