import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface PlayerState {
  ready: boolean;
  playing: boolean;
  waiting: boolean;
  ended: boolean;
  /** Seconds. Updated ~20×/s while playing (smooth transcript sync). */
  currentTime: number;
  duration: number;
  /** End of the buffered range containing the playhead, in seconds. */
  bufferedEnd: number;
  volume: number;
  muted: boolean;
  rate: number;
  error: string | null;
}

export interface PlayerControls {
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seek: (seconds: number) => void;
  seekBy: (deltaSeconds: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setRate: (rate: number) => void;
}

const INITIAL_STATE: PlayerState = {
  ready: false,
  playing: false,
  waiting: false,
  ended: false,
  currentTime: 0,
  duration: 0,
  bufferedEnd: 0,
  volume: 1,
  muted: false,
  rate: 1,
  error: null,
};

/** Frame-driven time updates are throttled to this interval to limit re-renders. */
const TIME_UPDATE_INTERVAL_MS = 50;

const MEDIA_ERROR_MESSAGES: Record<number, string> = {
  1: 'Playback was aborted.',
  2: 'A network error interrupted playback.',
  3: 'The media could not be decoded by your browser.',
  4: 'This format cannot be played in your browser.',
};

/**
 * Wraps an <audio>/<video> element in React state + imperative controls.
 *
 * `timeupdate` only fires ~4×/s, which makes the highlighted transcript line lag; while
 * playing we sample `currentTime` on animation frames instead (throttled).
 */
export function useMediaPlayer() {
  const [element, setElement] = useState<HTMLMediaElement | null>(null);
  const [state, setState] = useState<PlayerState>(INITIAL_STATE);
  const frameRef = useRef<number | null>(null);

  const ref = useCallback((node: HTMLMediaElement | null) => setElement(node), []);

  useEffect(() => {
    if (!element) return;

    const patch = (partial: Partial<PlayerState>) =>
      setState((previous) => ({ ...previous, ...partial }));

    const readBuffered = () => {
      const { buffered, currentTime } = element;

      for (let index = 0; index < buffered.length; index += 1) {
        if (buffered.start(index) <= currentTime && currentTime <= buffered.end(index)) {
          return buffered.end(index);
        }
      }

      return 0;
    };

    let lastFrameUpdate = 0;

    const tick = (now: number) => {
      if (now - lastFrameUpdate >= TIME_UPDATE_INTERVAL_MS) {
        lastFrameUpdate = now;
        patch({ currentTime: element.currentTime });
      }

      frameRef.current = requestAnimationFrame(tick);
    };

    const stopTicking = () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };

    const handlers: Partial<Record<keyof HTMLMediaElementEventMap, () => void>> = {
      loadedmetadata: () =>
        patch({
          ready: true,
          duration: Number.isFinite(element.duration) ? element.duration : 0,
          error: null,
        }),
      durationchange: () =>
        patch({ duration: Number.isFinite(element.duration) ? element.duration : 0 }),
      play: () => {
        patch({ playing: true, ended: false });
        stopTicking();
        frameRef.current = requestAnimationFrame(tick);
      },
      pause: () => {
        stopTicking();
        patch({ playing: false, currentTime: element.currentTime });
      },
      ended: () => {
        stopTicking();
        patch({ playing: false, ended: true, currentTime: element.currentTime });
      },
      waiting: () => patch({ waiting: true }),
      playing: () => patch({ waiting: false }),
      canplay: () => patch({ waiting: false }),
      seeked: () => patch({ currentTime: element.currentTime }),
      timeupdate: () => {
        if (element.paused) patch({ currentTime: element.currentTime });
      },
      progress: () => patch({ bufferedEnd: readBuffered() }),
      volumechange: () => patch({ volume: element.volume, muted: element.muted }),
      ratechange: () => patch({ rate: element.playbackRate }),
      error: () => {
        stopTicking();
        patch({
          playing: false,
          waiting: false,
          error: MEDIA_ERROR_MESSAGES[element.error?.code ?? 0] ?? 'Playback failed.',
        });
      },
      emptied: () =>
        setState((previous) => ({
          ...INITIAL_STATE,
          volume: previous.volume,
          muted: previous.muted,
          rate: previous.rate,
        })),
    };

    const entries = Object.entries(handlers) as [keyof HTMLMediaElementEventMap, () => void][];
    entries.forEach(([event, handler]) => element.addEventListener(event, handler));

    // Element may already have metadata if it was cached.
    if (element.readyState >= 1) handlers.loadedmetadata?.();

    return () => {
      stopTicking();
      entries.forEach(([event, handler]) => element.removeEventListener(event, handler));
    };
  }, [element]);

  const controls = useMemo<PlayerControls>(() => {
    const clampTime = (seconds: number) =>
      Math.max(
        0,
        Math.min(
          seconds,
          element && Number.isFinite(element.duration) ? element.duration : seconds,
        ),
      );

    return {
      play: () => void element?.play().catch(() => undefined),
      pause: () => element?.pause(),
      toggle: () => {
        if (!element) return;
        if (element.paused) void element.play().catch(() => undefined);
        else element.pause();
      },
      seek: (seconds) => {
        if (!element) return;
        element.currentTime = clampTime(seconds);
        setState((previous) => ({ ...previous, currentTime: element.currentTime, ended: false }));
      },
      seekBy: (delta) => {
        if (!element) return;
        element.currentTime = clampTime(element.currentTime + delta);
        setState((previous) => ({ ...previous, currentTime: element.currentTime }));
      },
      setVolume: (volume) => {
        if (!element) return;
        element.volume = Math.max(0, Math.min(1, volume));
        element.muted = volume === 0;
      },
      toggleMute: () => {
        if (element) element.muted = !element.muted;
      },
      setRate: (rate) => {
        if (element) element.playbackRate = rate;
      },
    };
  }, [element]);

  return { ref, element, state, controls };
}

export type MediaPlayerApi = ReturnType<typeof useMediaPlayer>;
