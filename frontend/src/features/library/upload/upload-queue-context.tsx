import { createContext, useContext, type ReactNode } from 'react';

import { useUploadQueue, type UploadQueue } from './use-upload-queue';

const UploadQueueContext = createContext<UploadQueue | null>(null);

/** Hosts the upload queue above the router so uploads continue while the user navigates. */
export function UploadQueueProvider({ children }: { children: ReactNode }) {
  const queue = useUploadQueue();

  return <UploadQueueContext.Provider value={queue}>{children}</UploadQueueContext.Provider>;
}

export function useUploads(): UploadQueue {
  const context = useContext(UploadQueueContext);

  if (!context) {
    throw new Error('useUploads must be used inside <UploadQueueProvider>');
  }

  return context;
}
