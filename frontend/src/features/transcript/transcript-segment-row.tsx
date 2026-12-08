import { memo } from 'react';

import type { Segment } from '@/lib/api/types';
import { cn } from '@/utils/cn';
import { formatClockMs } from '@/utils/format';
import { splitByQuery } from '@/utils/segments';

export interface TranscriptSegmentRowProps {
  segment: Segment;
  index: number;
  isActive: boolean;
  isPast: boolean;
  isCurrentMatch: boolean;
  query: string;
  onSeek: (ms: number) => void;
}

/**
 * Memoised: during playback only the rows whose `isActive`/`isPast` flags change
 * re-render, which keeps long transcripts smooth.
 */
export const TranscriptSegmentRow = memo(function TranscriptSegmentRow({
  segment,
  index,
  isActive,
  isPast,
  isCurrentMatch,
  query,
  onSeek,
}: TranscriptSegmentRowProps) {
  return (
    <li data-segment-index={index} className="content-auto">
      <button
        type="button"
        onClick={() => onSeek(segment.startMs)}
        aria-current={isActive ? 'true' : undefined}
        className={cn(
          'group flex w-full gap-3 rounded-lg border-l-2 px-3 py-2.5 text-left transition-colors duration-150',
          isActive
            ? 'border-accent bg-accent-soft'
            : 'border-transparent hover:bg-surface-hover',
          isCurrentMatch && !isActive && 'bg-warning-soft',
        )}
      >
        <span
          className={cn(
            'mt-0.5 w-12 shrink-0 font-mono text-xs tabular-nums transition-colors',
            isActive ? 'font-semibold text-accent' : 'text-fg-subtle group-hover:text-accent',
          )}
        >
          {formatClockMs(segment.startMs)}
        </span>

        <span
          className={cn(
            'text-[14px] leading-relaxed transition-colors',
            isActive ? 'text-fg' : isPast ? 'text-fg-muted' : 'text-fg',
          )}
        >
          {splitByQuery(segment.text, query).map((part, partIndex) =>
            part.match ? (
              <mark key={partIndex} className="rounded-sm bg-warning/30 px-0.5 text-fg">
                {part.text}
              </mark>
            ) : (
              <span key={partIndex}>{part.text}</span>
            ),
          )}
        </span>
      </button>
    </li>
  );
});
