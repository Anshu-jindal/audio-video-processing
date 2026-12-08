import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import { ToastProvider } from '@/components/feedback/toast-provider';
import { UploadQueueProvider } from '@/features/library/upload/upload-queue-context';
import { ApiError } from '@/lib/api/api-error';

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        refetchOnWindowFocus: true,
        // Client errors (4xx) won't fix themselves; only retry network/server failures.
        retry: (failureCount, error) =>
          !(error instanceof ApiError && error.status >= 400 && error.status < 500) &&
          failureCount < 2,
      },
    },
  });
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <UploadQueueProvider>{children}</UploadQueueProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
