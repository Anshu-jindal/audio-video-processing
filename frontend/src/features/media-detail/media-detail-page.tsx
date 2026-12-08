import { FileX2 } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useMedia } from '@/hooks/queries/use-media';
import {
  useCancelJob,
  useDeleteMedia,
  useStartTranscription,
} from '@/hooks/queries/use-media-mutations';
import { useTranscript } from '@/hooks/queries/use-transcript';
import { ApiError, getErrorMessage } from '@/lib/api/api-error';
import { isActiveStatus } from '@/utils/media-status';
import { findActiveSegmentIndex } from '@/utils/segments';
import { MediaPlayer } from '../player/media-player';
import { useMediaPlayer } from '../player/use-media-player';
import { TranscriptPanel } from '../transcript/transcript-panel';
import { MediaDetailHeader } from './media-detail-header';
import { MediaInfoCard } from './media-info-card';
import { ProcessingStatusCard } from './processing-status-card';

export function MediaDetailPage() {
  const { mediaId = '' } = useParams<{ mediaId: string }>();
  const navigate = useNavigate();

  const mediaQuery = useMedia(mediaId);
  const media = mediaQuery.data;
  const live = isActiveStatus(media?.status);
  const transcriptQuery = useTranscript(mediaId, { live });

  const player = useMediaPlayer();
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const startTranscription = useStartTranscription();
  const cancelJob = useCancelJob(mediaId);
  const deleteMedia = useDeleteMedia();

  const { seek, play } = player.controls;
  const currentTimeMs = player.state.currentTime * 1000;

  // Clicking a transcript line jumps there and starts playback.
  const seekToMs = useCallback(
    (ms: number) => {
      seek(ms / 1000);
      play();
    },
    [seek, play],
  );

  const segments = transcriptQuery.data?.segments;
  const caption = useMemo(() => {
    if (!segments?.length) return null;

    const index = findActiveSegmentIndex(segments, currentTimeMs);
    const segment = index >= 0 ? segments[index] : undefined;

    // Hide the caption in silences longer than ~1.5s after the segment ends.
    return segment && currentTimeMs <= segment.endMs + 1500 ? segment.text : null;
  }, [segments, currentTimeMs]);

  const toggleCaptions = useCallback(() => setCaptionsEnabled((value) => !value), []);

  if (mediaQuery.isPending) {
    return <MediaDetailSkeleton />;
  }

  if (mediaQuery.isError || !media) {
    const notFound = mediaQuery.error instanceof ApiError && mediaQuery.error.status === 404;

    return notFound ? (
      <EmptyState
        icon={<FileX2 className="size-6" />}
        title="File not found"
        description="It may have been deleted, or the link is incorrect."
        action={
          <Button variant="primary" onClick={() => navigate('/')}>
            Back to library
          </Button>
        }
      />
    ) : (
      <Alert
        tone="danger"
        title="Couldn't load this file"
        action={
          <Button size="sm" onClick={() => mediaQuery.refetch()}>
            Retry
          </Button>
        }
      >
        {getErrorMessage(mediaQuery.error)}
      </Alert>
    );
  }

  return (
    <>
      <MediaDetailHeader
        media={media}
        onTranscribe={() => startTranscription.mutate(media.id)}
        transcribing={startTranscription.isPending}
        onDelete={() => setConfirmDelete(true)}
      />

      {/*
        Desktop: two columns (player + details | sticky transcript).
        Mobile: the left wrapper becomes `display: contents`, so `order-*` can place the
        transcript directly under the player instead of below the file details.
      */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="contents lg:col-span-7 lg:block lg:min-w-0 lg:space-y-6">
          <div className="order-1 min-w-0">
            <MediaPlayer
              media={media}
              player={player}
              caption={caption}
              captionsEnabled={captionsEnabled}
              onToggleCaptions={toggleCaptions}
            />
          </div>

          <div className="order-2 min-w-0 empty:hidden">
            <ProcessingStatusCard
              media={media}
              onRetry={() => startTranscription.mutate(media.id)}
              onCancel={(jobId) => cancelJob.mutate(jobId)}
              retrying={startTranscription.isPending}
              cancelling={cancelJob.isPending}
            />
          </div>

          <div className="order-4 min-w-0">
            <MediaInfoCard media={media} />
          </div>
        </div>

        <div className="order-3 min-w-0 lg:col-span-5">
          <TranscriptPanel
            media={media}
            transcript={transcriptQuery.data}
            isLoading={transcriptQuery.isPending}
            error={transcriptQuery.error}
            currentTimeMs={currentTimeMs}
            onSeek={seekToMs}
            className="h-[70vh] lg:sticky lg:top-20 lg:h-[calc(100dvh-7rem)]"
          />
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this file?"
        description={
          <>
            <span className="font-medium text-fg">{media.name}</span> and its transcript will be
            permanently removed.
          </>
        }
        confirmLabel="Delete"
        tone="danger"
        loading={deleteMedia.isPending}
        onConfirm={() =>
          deleteMedia.mutate(media.id, {
            onSuccess: () => navigate('/', { replace: true }),
            onSettled: () => setConfirmDelete(false),
          })
        }
        onClose={() => setConfirmDelete(false)}
      />
    </>
  );
}

function MediaDetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading file">
      <Skeleton className="mb-3 h-3.5 w-40" />
      <Skeleton className="mb-2 h-7 w-72" />
      <Skeleton className="mb-8 h-4 w-56" />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <Skeleton className="aspect-video w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
        <Skeleton className="h-[60vh] rounded-xl lg:col-span-5" />
      </div>
    </div>
  );
}
