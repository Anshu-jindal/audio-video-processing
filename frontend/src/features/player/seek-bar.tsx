import { cn } from '@/utils/cn';
import { formatClock } from '@/utils/format';

export interface SeekBarProps {
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  onSeek: (seconds: number) => void;
  tone?: 'default' | 'inverted';
}

/**
 * Native range input (keyboard + screen-reader accessible) styled with a layered
 * background: played portion, buffered portion, remaining track.
 */
export function SeekBar({
  currentTime,
  duration,
  bufferedEnd,
  onSeek,
  tone = 'default',
}: SeekBarProps) {
  const safeDuration = duration > 0 ? duration : 0;
  const played = safeDuration ? (currentTime / safeDuration) * 100 : 0;
  const buffered = safeDuration ? (bufferedEnd / safeDuration) * 100 : 0;

  const track = tone === 'inverted' ? 'rgb(255 255 255 / 0.25)' : 'var(--surface-muted)';
  const bufferedColor = tone === 'inverted' ? 'rgb(255 255 255 / 0.45)' : 'var(--border-strong)';
  const playedColor = tone === 'inverted' ? '#ffffff' : 'var(--accent)';

  return (
    <input
      type="range"
      aria-label="Seek"
      aria-valuetext={`${formatClock(currentTime)} of ${formatClock(safeDuration)}`}
      min={0}
      max={safeDuration || 1}
      step={0.1}
      value={Math.min(currentTime, safeDuration || 0)}
      disabled={!safeDuration}
      onChange={(event) => onSeek(Number(event.target.value))}
      className={cn(
        'h-1.5 w-full cursor-pointer appearance-none rounded-full transition-[height] hover:h-2 disabled:cursor-default',
        '[&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full',
        '[&::-webkit-slider-thumb]:shadow-[0_0_0_3px_rgb(0_0_0_/_0.08)]',
        '[&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0',
        tone === 'inverted'
          ? '[&::-webkit-slider-thumb]:bg-white [&::-moz-range-thumb]:bg-white'
          : '[&::-webkit-slider-thumb]:bg-accent [&::-moz-range-thumb]:bg-accent',
      )}
      style={{
        background: `linear-gradient(to right, ${playedColor} 0%, ${playedColor} ${played}%, ${bufferedColor} ${played}%, ${bufferedColor} ${Math.max(buffered, played)}%, ${track} ${Math.max(buffered, played)}%, ${track} 100%)`,
      }}
    />
  );
}
