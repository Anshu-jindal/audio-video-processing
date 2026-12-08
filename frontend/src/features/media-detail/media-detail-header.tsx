import { ChevronRight, Download, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';

import { PageHeader } from '@/components/layout/page-header';
import { MediaStatusBadge } from '@/components/media/media-status-badge';
import { Button } from '@/components/ui/button';
import { mediaApi } from '@/lib/api/endpoints';
import type { Media } from '@/lib/api/types';
import { formatBytes, formatDuration } from '@/utils/format';
import { isActiveStatus } from '@/utils/media-status';

export interface MediaDetailHeaderProps {
  media: Media;
  onTranscribe: () => void;
  transcribing: boolean;
  onDelete: () => void;
}

export function MediaDetailHeader({
  media,
  onTranscribe,
  transcribing,
  onDelete,
}: MediaDetailHeaderProps) {
  const active = isActiveStatus(media.status);
  const hasRun = media.status !== 'idle';

  return (
    <PageHeader
      eyebrow={
        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[13px] text-fg-muted">
          <Link to="/" className="hover:text-fg">
            Library
          </Link>
          <ChevronRight className="size-3.5 text-fg-subtle" />
          <span className="max-w-[50vw] truncate text-fg-subtle">{media.name}</span>
        </nav>
      }
      title={media.name}
      description={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <MediaStatusBadge status={media.status} />
          <span>{media.extension.toUpperCase()}</span>
          <span aria-hidden>·</span>
          <span>{formatDuration(media.durationMs)}</span>
          <span aria-hidden>·</span>
          <span>{formatBytes(media.sizeBytes)}</span>
        </span>
      }
      actions={
        <>
          {!active && (
            <Button
              variant={hasRun ? 'secondary' : 'primary'}
              size="sm"
              onClick={onTranscribe}
              loading={transcribing}
              leadingIcon={
                hasRun ? <RotateCcw className="size-3.5" /> : <Sparkles className="size-3.5" />
              }
            >
              {hasRun ? 'Re-transcribe' : 'Transcribe'}
            </Button>
          )}
          <a
            href={mediaApi.downloadUrl(media.id)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-[13px] font-medium text-fg shadow-card transition-colors hover:bg-surface-hover"
          >
            <Download className="size-3.5" /> Download
          </a>
          <Button
            variant="ghost"
            size="sm"
            onClick={onDelete}
            leadingIcon={<Trash2 className="size-3.5" />}
            className="hover:text-danger"
          >
            Delete
          </Button>
        </>
      }
    />
  );
}
