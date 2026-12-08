import { Download, Loader2, MonitorX, Pause, Play } from 'lucide-react';
import { useCallback, useRef } from 'react';

import { Button } from '@/components/ui/button';
import { mediaApi } from '@/lib/api/endpoints';
import type { Media } from '@/lib/api/types';
import { cn } from '@/utils/cn';
import { AudioVisualizer } from './audio-visualizer';
import { PlayerControls } from './player-controls';
import type { MediaPlayerApi } from './use-media-player';
import { usePlayerShortcuts } from './use-player-shortcuts';

export interface MediaPlayerProps {
  media: Media;
  player: MediaPlayerApi;
  /** Text of the segment currently being spoken (shown as a caption overlay on video). */
  caption: string | null;
  captionsEnabled: boolean;
  onToggleCaptions: () => void;
}

export function MediaPlayer({
  media,
  player,
  caption,
  captionsEnabled,
  onToggleCaptions,
}: MediaPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { state, controls } = player;
  const isVideo = media.kind === 'video';

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void containerRef.current?.requestFullscreen?.();
  }, []);

  usePlayerShortcuts({
    controls,
    onToggleCaptions: isVideo ? onToggleCaptions : undefined,
    onToggleFullscreen: isVideo ? toggleFullscreen : undefined,
  });

  if (media.playback.status !== 'ready') {
    return <PlaybackUnavailable media={media} />;
  }

  if (state.error) {
    return <PlaybackUnavailable media={media} error={state.error} />;
  }

  // `key` forces a fresh element when the source switches to a converted rendition.
  const sourceKey = `${media.id}-${media.playback.converted}`;

  if (isVideo) {
    return (
      <div
        ref={containerRef}
        className="group/player relative overflow-hidden rounded-xl bg-black shadow-card [&:fullscreen]:rounded-none"
      >
        <video
          key={sourceKey}
          ref={player.ref}
          src={media.playback.url}
          preload="metadata"
          playsInline
          onClick={controls.toggle}
          className="aspect-video w-full cursor-pointer bg-black object-contain [:fullscreen_&]:h-full"
        />

        {state.waiting && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Loader2 className="size-10 animate-spin text-white/80" />
          </div>
        )}

        {!state.playing && state.ready && !state.waiting && (
          <button
            type="button"
            aria-label="Play"
            onClick={controls.play}
            className="absolute inset-0 m-auto flex size-16 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-transform hover:scale-105"
          >
            <Play className="ml-1 size-7 fill-current" />
          </button>
        )}

        {captionsEnabled && caption && (
          <div className="pointer-events-none absolute inset-x-0 bottom-20 flex justify-center px-6 transition-[bottom] group-hover/player:bottom-24">
            <p className="max-w-[90%] rounded-md bg-black/75 px-3 py-1.5 text-center text-sm leading-snug text-white sm:text-base">
              {caption}
            </p>
          </div>
        )}

        <div
          className={cn(
            'absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-4 pt-10 pb-3',
            'transition-opacity duration-200',
            state.playing
              ? 'opacity-0 group-hover/player:opacity-100 focus-within:opacity-100'
              : 'opacity-100',
          )}
        >
          <PlayerControls
            state={state}
            controls={controls}
            tone="inverted"
            captionsEnabled={captionsEnabled}
            onToggleCaptions={onToggleCaptions}
            onToggleFullscreen={toggleFullscreen}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-card">
      <div className="relative flex h-44 items-center justify-center bg-gradient-to-br from-accent-soft via-surface to-surface-muted px-6 sm:h-52">
        <AudioVisualizer
          playing={state.playing}
          progress={state.duration ? state.currentTime / state.duration : 0}
        />

        <button
          type="button"
          aria-label={state.playing ? 'Pause' : 'Play'}
          onClick={controls.toggle}
          disabled={!state.ready}
          className="absolute flex size-16 items-center justify-center rounded-full bg-accent text-accent-fg shadow-pop transition-transform hover:scale-105 disabled:opacity-60"
        >
          {state.waiting ? (
            <Loader2 className="size-7 animate-spin" />
          ) : state.playing ? (
            <Pause className="size-7 fill-current" />
          ) : (
            <Play className="ml-1 size-7 fill-current" />
          )}
        </button>
      </div>

      <audio key={sourceKey} ref={player.ref} src={media.playback.url} preload="metadata" />

      <div className="border-t border-border px-4 py-3">
        <PlayerControls state={state} controls={controls} />
      </div>
    </div>
  );
}

function PlaybackUnavailable({ media, error }: { media: Media; error?: string }) {
  const pending = media.playback.status === 'pending' && !error;

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-border bg-surface-muted px-6 text-center shadow-card',
        media.kind === 'video' ? 'aspect-video' : 'h-56',
      )}
    >
      {pending ? (
        <>
          <Loader2 className="mb-3 size-8 animate-spin text-accent" />
          <p className="text-[15px] font-semibold text-fg">Preparing a browser-friendly preview…</p>
          <p className="mt-1 max-w-sm text-[13px] text-fg-muted">
            .{media.extension} files can't be played directly in browsers, so a compatible copy is
            being created. The transcript is processed at the same time.
          </p>
        </>
      ) : (
        <>
          <MonitorX className="mb-3 size-8 text-fg-subtle" />
          <p className="text-[15px] font-semibold text-fg">Preview not available</p>
          <p className="mt-1 max-w-sm text-[13px] text-fg-muted">
            {error ?? `This .${media.extension} file can't be played in the browser.`} You can still
            read the transcript or download the original.
          </p>
          <Button
            className="mt-4"
            size="sm"
            leadingIcon={<Download className="size-4" />}
            onClick={() => window.open(mediaApi.downloadUrl(media.id), '_self')}
          >
            Download original
          </Button>
        </>
      )}
    </div>
  );
}
