import { useMemo } from 'react';

import { cn } from '@/utils/cn';

const BAR_COUNT = 64;

/**
 * Decorative waveform for audio files. Bar heights come from a deterministic pseudo-random
 * sequence (stable across renders); the played portion is tinted to double as a progress cue.
 */
export function AudioVisualizer({ playing, progress }: { playing: boolean; progress: number }) {
  const bars = useMemo(
    () =>
      Array.from({ length: BAR_COUNT }, (_, index) => {
        const wave = Math.sin(index * 0.45) * 0.35 + Math.sin(index * 0.13 + 1) * 0.3;
        return 0.25 + Math.abs(wave) * 0.75;
      }),
    [],
  );

  const playedBars = Math.round(progress * BAR_COUNT);

  return (
    <div className="flex h-24 w-full max-w-xl items-center gap-[3px]" aria-hidden>
      {bars.map((height, index) => (
        <span
          key={index}
          className={cn(
            'flex-1 rounded-full transition-colors duration-300',
            index < playedBars ? 'bg-accent' : 'bg-accent/25',
            playing && 'animate-pulse',
          )}
          style={{ height: `${height * 100}%`, animationDelay: `${(index % 8) * 120}ms` }}
        />
      ))}
    </div>
  );
}
