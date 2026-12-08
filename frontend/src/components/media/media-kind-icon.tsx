import { FileAudio, FileVideo } from 'lucide-react';

import type { MediaKind } from '@/lib/api/types';
import { cn } from '@/utils/cn';

export function MediaKindIcon({ kind, className }: { kind: MediaKind; className?: string }) {
  const Icon = kind === 'video' ? FileVideo : FileAudio;

  return (
    <span
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-lg',
        kind === 'video' ? 'bg-info-soft text-info' : 'bg-accent-soft text-accent',
        className,
      )}
      aria-label={kind === 'video' ? 'Video file' : 'Audio file'}
    >
      <Icon className="size-[18px]" />
    </span>
  );
}
