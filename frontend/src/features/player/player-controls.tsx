import {
  Captions,
  CaptionsOff,
  Gauge,
  Maximize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';

import { IconButton } from '@/components/ui/button';
import { DropdownMenu } from '@/components/ui/dropdown-menu';
import { PLAYBACK_RATES, SEEK_STEP_SECONDS } from '@/lib/constants';
import { cn } from '@/utils/cn';
import { formatClock } from '@/utils/format';
import { SeekBar } from './seek-bar';
import type { PlayerControls as Controls, PlayerState } from './use-media-player';

export interface PlayerControlsProps {
  state: PlayerState;
  controls: Controls;
  tone?: 'default' | 'inverted';
  captionsEnabled?: boolean;
  onToggleCaptions?: () => void;
  onToggleFullscreen?: () => void;
}

export function PlayerControls({
  state,
  controls,
  tone = 'default',
  captionsEnabled,
  onToggleCaptions,
  onToggleFullscreen,
}: PlayerControlsProps) {
  const VolumeIcon =
    state.muted || state.volume === 0 ? VolumeX : state.volume < 0.5 ? Volume1 : Volume2;
  const disabled = !state.ready;
  const iconTone = tone;

  return (
    <div className="space-y-2">
      <SeekBar
        currentTime={state.currentTime}
        duration={state.duration}
        bufferedEnd={state.bufferedEnd}
        onSeek={controls.seek}
        tone={tone}
      />

      <div className="flex items-center gap-1">
        <IconButton
          label={state.playing ? 'Pause (k)' : 'Play (k)'}
          tone={iconTone}
          onClick={controls.toggle}
          disabled={disabled}
        >
          {state.playing ? (
            <Pause className="size-5 fill-current" />
          ) : (
            <Play className="size-5 fill-current" />
          )}
        </IconButton>

        <IconButton
          label={`Back ${SEEK_STEP_SECONDS} seconds (←)`}
          tone={iconTone}
          size="sm"
          onClick={() => controls.seekBy(-SEEK_STEP_SECONDS)}
          disabled={disabled}
        >
          <RotateCcw className="size-4" />
        </IconButton>
        <IconButton
          label={`Forward ${SEEK_STEP_SECONDS} seconds (→)`}
          tone={iconTone}
          size="sm"
          onClick={() => controls.seekBy(SEEK_STEP_SECONDS)}
          disabled={disabled}
        >
          <RotateCw className="size-4" />
        </IconButton>

        <span
          className={cn(
            'ml-2 font-mono text-xs tabular-nums',
            tone === 'inverted' ? 'text-white/90' : 'text-fg-muted',
          )}
        >
          {formatClock(state.currentTime)} <span className="opacity-50">/</span>{' '}
          {formatClock(state.duration)}
        </span>

        <div className="ml-auto flex items-center gap-1">
          <div className="group/volume flex items-center">
            <IconButton
              label={state.muted ? 'Unmute (m)' : 'Mute (m)'}
              tone={iconTone}
              size="sm"
              onClick={controls.toggleMute}
            >
              <VolumeIcon className="size-4" />
            </IconButton>
            <input
              type="range"
              aria-label="Volume"
              min={0}
              max={1}
              step={0.05}
              value={state.muted ? 0 : state.volume}
              onChange={(event) => controls.setVolume(Number(event.target.value))}
              className={cn(
                'hidden h-1 w-0 cursor-pointer opacity-0 transition-all duration-200 sm:block',
                'group-hover/volume:w-20 group-hover/volume:opacity-100 focus:w-20 focus:opacity-100',
                tone === 'inverted' ? 'accent-white' : 'accent-[var(--accent)]',
              )}
            />
          </div>

          <DropdownMenu
            label="Playback speed"
            side="top"
            trigger={({ toggle }) => (
              <button
                type="button"
                onClick={toggle}
                aria-label="Playback speed"
                title="Playback speed"
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium tabular-nums transition-colors',
                  tone === 'inverted'
                    ? 'text-white/90 hover:bg-white/15'
                    : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
                )}
              >
                <Gauge className="size-3.5" />
                {state.rate}×
              </button>
            )}
            items={PLAYBACK_RATES.map((rate) => ({
              key: String(rate),
              label: rate === 1 ? 'Normal (1×)' : `${rate}×`,
              onSelect: () => controls.setRate(rate),
            }))}
          />

          {onToggleCaptions && (
            <IconButton
              label={captionsEnabled ? 'Hide captions (c)' : 'Show captions (c)'}
              tone={iconTone}
              size="sm"
              onClick={onToggleCaptions}
              aria-pressed={captionsEnabled}
            >
              {captionsEnabled ? (
                <Captions className="size-4" />
              ) : (
                <CaptionsOff className="size-4" />
              )}
            </IconButton>
          )}

          {onToggleFullscreen && (
            <IconButton
              label="Fullscreen (f)"
              tone={iconTone}
              size="sm"
              onClick={onToggleFullscreen}
            >
              <Maximize className="size-4" />
            </IconButton>
          )}
        </div>
      </div>
    </div>
  );
}
