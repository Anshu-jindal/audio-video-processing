import { useQuery } from '@tanstack/react-query';

import { healthApi } from '@/lib/api/endpoints';
import { HEALTH_POLL_INTERVAL_MS } from '@/lib/constants';
import { queryKeys } from '@/lib/query-keys';

export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: healthApi.get,
    refetchInterval: HEALTH_POLL_INTERVAL_MS,
    staleTime: HEALTH_POLL_INTERVAL_MS,
    retry: 1,
  });
}
