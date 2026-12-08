import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/utils/cn';

type Tone = 'info' | 'success' | 'warning' | 'danger';

const STYLES: Record<Tone, { container: string; icon: ReactNode }> = {
  info: { container: 'bg-info-soft text-info', icon: <Info className="size-4" /> },
  success: { container: 'bg-success-soft text-success', icon: <CheckCircle2 className="size-4" /> },
  warning: {
    container: 'bg-warning-soft text-warning',
    icon: <AlertTriangle className="size-4" />,
  },
  danger: { container: 'bg-danger-soft text-danger', icon: <XCircle className="size-4" /> },
};

export interface AlertProps {
  tone?: Tone;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function Alert({ tone = 'info', title, children, action, className }: AlertProps) {
  const style = STYLES[tone];

  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
      className={cn('flex gap-3 rounded-lg px-4 py-3', style.container, className)}
    >
      <span className="mt-0.5 shrink-0">{style.icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold">{title}</p>
        {children && (
          <div className="mt-0.5 text-[13px] leading-relaxed text-fg-muted">{children}</div>
        )}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}
