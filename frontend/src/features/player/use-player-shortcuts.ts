import { useEffect } from 'react';

import { SEEK_STEP_SECONDS } from '@/lib/constants';
import type { PlayerControls } from './use-media-player';

export interface ShortcutHandlers {
  controls: PlayerControls;
  onToggleCaptions?: () => void;
  onToggleFullscreen?: () => void;
}

const isTypingTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

const isActivatable = (target: EventTarget | null) =>
  target instanceof HTMLElement && ['BUTTON', 'A', 'SUMMARY'].includes(target.tagName);

/**
 * YouTube-style keyboard shortcuts. Ignored while typing (e.g. transcript search) and
 * when a modifier key is held, so browser/OS shortcuts keep working.
 */
export function usePlayerShortcuts({
  controls,
  onToggleCaptions,
  onToggleFullscreen,
}: ShortcutHandlers) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;

      switch (event.key) {
        case ' ':
          // Space on a focused button already "clicks" it; don't toggle twice.
          if (isActivatable(event.target)) return;
          event.preventDefault();
          controls.toggle();
          break;
        case 'k':
          controls.toggle();
          break;
        case 'ArrowLeft':
          event.preventDefault();
          controls.seekBy(-SEEK_STEP_SECONDS);
          break;
        case 'ArrowRight':
          event.preventDefault();
          controls.seekBy(SEEK_STEP_SECONDS);
          break;
        case 'j':
          controls.seekBy(-10);
          break;
        case 'l':
          controls.seekBy(10);
          break;
        case 'm':
          controls.toggleMute();
          break;
        case 'c':
          onToggleCaptions?.();
          break;
        case 'f':
          onToggleFullscreen?.();
          break;
        default:
          return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [controls, onToggleCaptions, onToggleFullscreen]);
}
