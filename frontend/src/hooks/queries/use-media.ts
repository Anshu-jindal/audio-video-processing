import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { ApiError } from '@/lib/api/api-error';
import { mediaApi, type ListMediaParams } from '@/lib/api/endpoints';
import type { MediaStatus } from '@/lib/api/types';
import { ACTIVE_POLL_INTERVAL_MS } from '@/lib/constants';
import { queryKeys } from '@/lib/query-keys';
import { isActiveStatus } from '@/utils/media-status';

/** Library listing; keeps polling while any visible item is still processing. */
export function useMediaList(params: ListMediaParams) {
  return useQuery({
    queryKey: queryKeys.media.list(params),
    queryFn: () => mediaApi.list(params),
    placeholderData: keepPreviousData,
    refetchInterval: (query) =>
      query.state.data?.items.some((media) => isActiveStatus(media.status))
        ? ACTIVE_POLL_INTERVAL_MS
        : false,
  });
}

/**
 * A single media file with live status updates. Polls while a job is active and, when
 * processing finishes, refreshes the transcript so the final version replaces the partial.
 */
export function useMedia(id: string) {
  const queryClient = useQueryClient();
  const previousStatus = useRef<MediaStatus | undefined>(undefined);

  const query = useQuery({
    queryKey: queryKeys.media.detail(id),
    queryFn: () => mediaApi.get(id),
    refetchInterval: (q) =>
      isActiveStatus(q.state.data?.status) ? ACTIVE_POLL_INTERVAL_MS : false,
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 404) && failureCount < 2,
  });

  const status = query.data?.status;

  useEffect(() => {
    if (isActiveStatus(previousStatus.current) && status && !isActiveStatus(status)) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.media.transcript(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.media.all });
    }

    previousStatus.current = status;
  }, [id, status, queryClient]);

  return query;
}
