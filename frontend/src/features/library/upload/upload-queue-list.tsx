import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileAudio,
  FileVideo,
  RotateCcw,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Spinner } from '@/components/ui/spinner';
import { formatBytes, formatPercent } from '@/utils/format';
import { useUploads } from './upload-queue-context';
import type { UploadItem } from './use-upload-queue';
import { fileExtension } from './upload-validation';

const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'm4v',
  'mov',
  'avi',
  'mkv',
  'webm',
  'wmv',
  'flv',
  'mpeg',
  'mpg',
  '3gp',
  'ts',
]);

export function UploadQueueList() {
  const { items, cancel, retry, dismiss, clearFinished } = useUploads();

  if (items.length === 0) return null;

  const finishedCount = items.filter((item) =>
    ['done', 'error', 'cancelled'].includes(item.status),
  ).length;

  return (
    <Card className="overflow-hidden animate-fade-in">
      <div className="flex items-center justify-between border-b border-border px-5 py-3">
        <h2 className="text-[13px] font-semibold text-fg">Uploads</h2>
        {finishedCount > 0 && (
          <Button variant="ghost" size="sm" onClick={clearFinished}>
            Clear finished
          </Button>
        )}
      </div>

      <ul className="divide-y divide-border">
        {items.map((item) => (
          <UploadRow
            key={item.id}
            item={item}
            onCancel={() => cancel(item.id)}
            onRetry={() => retry(item.id)}
            onDismiss={() => dismiss(item.id)}
          />
        ))}
      </ul>
    </Card>
  );
}

interface UploadRowProps {
  item: UploadItem;
  onCancel: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}

function UploadRow({ item, onCancel, onRetry, onDismiss }: UploadRowProps) {
  const isVideo = VIDEO_EXTENSIONS.has(fileExtension(item.file.name));
  const Icon = isVideo ? FileVideo : FileAudio;
  const inFlight =
    item.status === 'pending' || item.status === 'uploading' || item.status === 'verifying';

  return (
    <li className="flex items-center gap-4 px-5 py-3">
      <Icon className="size-5 shrink-0 text-fg-subtle" aria-hidden />

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="truncate text-[13px] font-medium text-fg">{item.file.name}</p>
          <span className="shrink-0 text-xs text-fg-subtle tabular-nums">
            {formatBytes(item.file.size)}
          </span>
        </div>

        <div className="mt-1.5">
          <UploadStatusLine item={item} />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {item.status === 'done' && item.media && (
          <Link
            to={`/media/${item.media.id}`}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[13px] font-medium text-accent hover:bg-accent-soft"
          >
            Open <ArrowRight className="size-3.5" />
          </Link>
        )}
        {(item.status === 'error' || item.status === 'cancelled') && (
          <IconButton label="Retry upload" size="sm" onClick={onRetry}>
            <RotateCcw className="size-4" />
          </IconButton>
        )}
        <IconButton
          label={inFlight ? 'Cancel upload' : 'Dismiss'}
          size="sm"
          onClick={inFlight ? onCancel : onDismiss}
        >
          <X className="size-4" />
        </IconButton>
      </div>
    </li>
  );
}

function UploadStatusLine({ item }: { item: UploadItem }) {
  switch (item.status) {
    case 'pending':
      return <p className="text-xs text-fg-muted">Waiting…</p>;

    case 'uploading':
      return (
        <div className="flex items-center gap-3">
          <ProgressBar value={item.progress} size="xs" label={`Uploading ${item.file.name}`} />
          <span className="w-9 shrink-0 text-right text-xs text-fg-muted tabular-nums">
            {formatPercent(item.progress)}
          </span>
        </div>
      );

    case 'verifying':
      return (
        <p className="flex items-center gap-1.5 text-xs text-fg-muted">
          <Spinner className="size-3" /> Verifying file…
        </p>
      );

    case 'done':
      return (
        <p className="flex items-center gap-1.5 text-xs text-success">
          <CheckCircle2 className="size-3.5" /> Uploaded — transcription queued
        </p>
      );

    case 'error':
      return (
        <p className="flex items-center gap-1.5 text-xs text-danger">
          <AlertCircle className="size-3.5 shrink-0" />{' '}
          <span className="truncate">{item.error}</span>
        </p>
      );

    case 'cancelled':
      return <p className="text-xs text-fg-subtle">Cancelled</p>;
  }
}
