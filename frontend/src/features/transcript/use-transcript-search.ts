import { useCallback, useEffect, useMemo, useState } from 'react';

import { useDebouncedValue } from '@/hooks/use-debounced-value';
import type { Segment } from '@/lib/api/types';
import { findMatchingSegments } from '@/utils/segments';

/** In-transcript search with next/previous navigation through matching segments. */
export function useTranscriptSearch(segments: readonly Segment[]) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const debouncedQuery = useDebouncedValue(query, 150);

  const matches = useMemo(
    () => findMatchingSegments(segments, debouncedQuery),
    [segments, debouncedQuery],
  );
  const matchSet = useMemo(() => new Set(matches), [matches]);

  useEffect(() => setCursor(0), [debouncedQuery]);

  const next = useCallback(() => {
    if (matches.length) setCursor((value) => (value + 1) % matches.length);
  }, [matches.length]);

  const previous = useCallback(() => {
    if (matches.length) setCursor((value) => (value - 1 + matches.length) % matches.length);
  }, [matches.length]);

  return {
    query,
    setQuery,
    activeQuery: debouncedQuery,
    matches,
    matchSet,
    currentMatchIndex: matches.length ? (matches[cursor] ?? null) : null,
    cursor,
    next,
    previous,
  };
}
