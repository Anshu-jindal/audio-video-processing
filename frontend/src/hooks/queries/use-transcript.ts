import { useQuery } from '@tanstack/react-query';

import { ApiError } from '@/lib/api/api-error';
import { transcriptionApi } from '@/lib/api/endpoints';
import type { Transcript } from '@/lib/api/types';
import { TRANSCRIPT_POLL_INTERVAL_MS } from '@/lib/constants';
import { queryKeys } from '@/lib/query-keys';

/**
 * Current transcript for a media file. A 404 simply means "nothing yet" and resolves to
 * `null`. While processing, partial transcripts are polled so text appears progressively.
 */
export function useTranscript(mediaId: string, { live }: { live: boolean }) {
  return useQuery<Transcript | null>({
    queryKey: queryKeys.media.transcript(mediaId),
    queryFn: async () => {
      try {
        return await transcriptionApi.getTranscript(mediaId);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    refetchInterval: live ? TRANSCRIPT_POLL_INTERVAL_MS : false,
  });
}
