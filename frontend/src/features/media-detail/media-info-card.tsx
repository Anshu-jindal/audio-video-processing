import type { ReactNode } from 'react';

import { Card, CardHeader } from '@/components/ui/card';
import type { Media } from '@/lib/api/types';
import {
  formatBitRate,
  formatBytes,
  formatChannels,
  formatDateTime,
  formatDuration,
  formatSampleRate,
} from '@/utils/format';

export function MediaInfoCard({ media }: { media: Media }) {
  const { format } = media;

  const rows: [string, ReactNode][] = [
    ['File name', <span className="break-all">{media.name}</span>],
    ['Type', media.kind === 'video' ? 'Video' : 'Audio'],
    [
      'Format',
      `.${media.extension}${format.container ? ` (${format.container.split(',')[0]})` : ''}`,
    ],
    ['Size', formatBytes(media.sizeBytes)],
    ['Duration', formatDuration(media.durationMs)],
    ['Bit rate', formatBitRate(format.bitRate)],
    [
      'Audio',
      [
        format.audioCodec?.toUpperCase(),
        formatSampleRate(format.sampleRate),
        formatChannels(format.channels),
      ]
        .filter(Boolean)
        .join(' · '),
    ],
  ];

  if (media.kind === 'video') {
    rows.push([
      'Video',
      [
        format.videoCodec?.toUpperCase(),
        format.width && format.height ? `${format.width}×${format.height}` : null,
      ]
        .filter(Boolean)
        .join(' · ') || '—',
    ]);
  }

  rows.push(
    [
      'Browser playback',
      media.playback.converted
        ? 'Converted copy (original preserved)'
        : media.playback.status === 'ready'
          ? 'Original file'
          : 'Not available',
    ],
    ['Source', media.source === 'import' ? 'Imported from server' : 'Uploaded'],
    ['Added', formatDateTime(media.createdAt)],
  );

  if (media.latestJob?.model) {
    rows.push(['Speech model', `${media.latestJob.model} (${media.latestJob.language})`]);
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader title="File details" />
      {/* gap-px over a border-coloured background draws hairline dividers between cells. */}
      <dl className="grid grid-cols-1 gap-px bg-border sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex flex-col gap-0.5 bg-surface px-5 py-3 sm:odd:last:col-span-2"
          >
            <dt className="text-xs text-fg-subtle">{label}</dt>
            <dd className="text-[13px] font-medium text-fg">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
