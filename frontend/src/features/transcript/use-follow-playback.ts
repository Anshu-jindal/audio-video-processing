import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/**
 * Keeps the active transcript row centred in its scroll container while media plays.
 * As soon as the user scrolls the transcript themselves, following pauses (so we don't
 * fight them) until they click "resume" or seek by clicking a segment.
 */
export function useFollowPlayback(
  containerRef: RefObject<HTMLElement | null>,
  activeIndex: number,
  /** Whether the scroll container is currently mounted. */
  mounted: boolean,
) {
  const [following, setFollowing] = useState(true);
  const programmaticScroll = useRef(false);

  const scrollToIndex = useCallback(
    (index: number, behavior: ScrollBehavior = 'smooth') => {
      const container = containerRef.current;
      const row = container?.querySelector<HTMLElement>(`[data-segment-index="${index}"]`);

      if (!container || !row) return;

      const top = row.offsetTop - container.clientHeight / 2 + row.clientHeight / 2;

      programmaticScroll.current = true;
      container.scrollTo({ top: Math.max(0, top), behavior });
      window.setTimeout(() => (programmaticScroll.current = false), 400);
    },
    [containerRef],
  );

  useEffect(() => {
    if (following && activeIndex >= 0) scrollToIndex(activeIndex);
  }, [activeIndex, following, scrollToIndex]);

  // Only genuine user input (wheel, touch, keyboard scrolling) should disable following.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onUserScroll = () => {
      if (!programmaticScroll.current) setFollowing(false);
    };

    container.addEventListener('wheel', onUserScroll, { passive: true });
    container.addEventListener('touchmove', onUserScroll, { passive: true });

    return () => {
      container.removeEventListener('wheel', onUserScroll);
      container.removeEventListener('touchmove', onUserScroll);
    };
  }, [containerRef, mounted]);

  const resume = useCallback(() => {
    setFollowing(true);
    if (activeIndex >= 0) scrollToIndex(activeIndex);
  }, [activeIndex, scrollToIndex]);

  return { following, setFollowing, resume, scrollToIndex };
}
