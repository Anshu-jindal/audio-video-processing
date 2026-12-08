import { AlertCircle, Ban, CheckCircle2, Clock, Loader2, MinusCircle } from 'lucide-react';
import type { ReactNode } from 'react';

import { Badge, type BadgeTone } from '@/components/ui/badge';
import type { MediaStatus } from '@/lib/api/types';
import { STATUS_LABELS } from '@/utils/media-status';

const PRESENTATION: Record<MediaStatus, { tone: BadgeTone; icon: ReactNode }> = {
  idle: { tone: 'neutral', icon: <MinusCircle className="size-3" /> },
  queued: { tone: 'info', icon: <Clock className="size-3" /> },
  processing: { tone: 'accent', icon: <Loader2 className="size-3 animate-spin" /> },
  completed: { tone: 'success', icon: <CheckCircle2 className="size-3" /> },
  failed: { tone: 'danger', icon: <AlertCircle className="size-3" /> },
  cancelled: { tone: 'neutral', icon: <Ban className="size-3" /> },
};

export function MediaStatusBadge({ status, label }: { status: MediaStatus; label?: string }) {
  const { tone, icon } = PRESENTATION[status];

  return (
    <Badge tone={tone} icon={icon}>
      {label ?? STATUS_LABELS[status]}
    </Badge>
  );
}
