import { ChevronDown, ChevronUp, Crosshair, FileQuestion, Loader2, MicOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SearchInput } from '@/components/ui/search-input';
import { Skeleton } from '@/components/ui/skeleton';
import { getErrorMessage } from '@/lib/api/api-error';
import type { Media, Transcript } from '@/lib/api/types';
import { cn } from '@/utils/cn';
import { isActiveStatus } from '@/utils/media-status';
import { findActiveSegmentIndex } from '@/utils/segments';
import { TranscriptDownloadMenu } from './transcript-download-menu';
import { TranscriptSegmentRow } from './transcript-segment-row';
import { useFollowPlayback } from './use-follow-playback';
import { useTranscriptSearch } from './use-transcript-search';

export interface TranscriptPanelProps {
  media: Media;
  transcript: Transcript | null | undefined;
  isLoading: boolean;
  error: unknown;
  currentTimeMs: number;
  onSeek: (ms: number) => void;
  className?: string;
}

const EMPTY_SEGMENTS: Transcript['segments'] = [];

export function TranscriptPanel({
  media,
  transcript,
  isLoading,
  error,
  currentTimeMs,
  onSeek,
  className,
}: TranscriptPanelProps) {
  const segments = transcript?.segments ?? EMPTY_SEGMENTS;
  const listRef = useRef<HTMLOListElement>(null);

  const hasSegments = segments.length > 0;
  const processing = isActiveStatus(media.status);

  const activeIndex = useMemo(
    () => findActiveSegmentIndex(segments, currentTimeMs),
    [segments, currentTimeMs],
  );
  const search = useTranscriptSearch(segments);
  const { following, setFollowing, resume, scrollToIndex } = useFollowPlayback(
    listRef,
    activeIndex,
    hasSegments,
  );

  // Jumping between search results scrolls to them and pauses auto-follow.
  const { currentMatchIndex, cursor } = search;

  useEffect(() => {
    if (currentMatchIndex === null) return;

    setFollowing(false);
    scrollToIndex(currentMatchIndex);
  }, [currentMatchIndex, cursor, setFollowing, scrollToIndex]);

  // Stable identity so memoised rows don't re-render on every playback tick.
  const handleSeek = useCallback(
    (ms: number) => {
      onSeek(ms);
      setFollowing(true);
    },
    [onSeek, setFollowing],
  );

  return (
    <Card className={cn('flex min-h-0 flex-col overflow-hidden', className)}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <h2 className="text-[15px] font-semibold text-fg">Transcript</h2>
          {transcript?.isPartial && processing ? (
            <Badge tone="accent" pulse>
              Live
            </Badge>
          ) : hasSegments ? (
            <span className="text-xs text-fg-subtle tabular-nums">
              {segments.length} segments
              {transcript?.wordCount ? ` · ${transcript.wordCount.toLocaleString()} words` : ''}
            </span>
          ) : null}
        </div>
        <TranscriptDownloadMenu
          links={media.links.transcript}
          disabled={!hasSegments || transcript?.isPartial}
        />
      </div>

      {hasSegments && (
        <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
          <SearchInput
            value={search.query}
            onChange={search.setQuery}
            placeholder="Search transcript"
            aria-label="Search transcript"
            className="h-8 flex-1"
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (event.shiftKey) search.previous();
                else search.next();
              }
            }}
            trailing={
              search.activeQuery && (
                <span className="shrink-0 text-xs text-fg-subtle tabular-nums">
                  {search.matches.length
                    ? `${search.cursor + 1}/${search.matches.length}`
                    : '0 results'}
                </span>
              )
            }
          />
          <IconButton
            label="Previous match"
            size="sm"
            onClick={search.previous}
            disabled={!search.matches.length}
          >
            <ChevronUp className="size-4" />
          </IconButton>
          <IconButton
            label="Next match"
            size="sm"
            onClick={search.next}
            disabled={!search.matches.length}
          >
            <ChevronDown className="size-4" />
          </IconButton>
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {isLoading ? (
          <TranscriptSkeleton />
        ) : error ? (
          <div className="p-5">
            <Alert tone="danger" title="Couldn't load the transcript">
              {getErrorMessage(error)}
            </Alert>
          </div>
        ) : hasSegments ? (
          <ol
            ref={listRef}
            className="scrollbar-thin h-full space-y-0.5 overflow-y-auto p-2"
            aria-label="Transcript segments"
          >
            {segments.map((segment, index) => (
              <TranscriptSegmentRow
                key={segment.id}
                segment={segment}
                index={index}
                isActive={index === activeIndex}
                isPast={index < activeIndex}
                isCurrentMatch={index === search.currentMatchIndex}
                query={search.matchSet.has(index) ? search.activeQuery : ''}
                onSeek={handleSeek}
              />
            ))}

            {processing && (
              <li className="flex items-center gap-2 px-3 py-3 text-xs text-fg-subtle">
                <Loader2 className="size-3.5 animate-spin" /> Transcribing the rest of the file…
              </li>
            )}
          </ol>
        ) : processing ? (
          <EmptyState
            icon={<Loader2 className="size-6 animate-spin" />}
            title="Transcribing…"
            description="Text will appear here as soon as the first part of the file is processed."
          />
        ) : transcript ? (
          <EmptyState
            icon={<MicOff className="size-6" />}
            title="No speech detected"
            description="The file was processed, but no spoken words were recognised. It may contain only music, silence or very low-quality audio."
          />
        ) : (
          <EmptyState
            icon={<FileQuestion className="size-6" />}
            title="No transcript yet"
            description="Start a transcription to generate time-synced text for this file."
          />
        )}

        {hasSegments && !following && activeIndex >= 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <Button
              size="sm"
              variant="primary"
              className="pointer-events-auto rounded-full shadow-pop animate-slide-up"
              leadingIcon={<Crosshair className="size-3.5" />}
              onClick={resume}
            >
              Follow playback
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

function TranscriptSkeleton() {
  return (
    <div className="space-y-4 p-5" aria-busy="true" aria-label="Loading transcript">
      {Array.from({ length: 7 }, (_, index) => (
        <div key={index} className="flex gap-3">
          <Skeleton className="h-3.5 w-10" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className={cn('h-3.5', index % 2 ? 'w-2/3' : 'w-4/5')} />
          </div>
        </div>
      ))}
    </div>
  );
}
