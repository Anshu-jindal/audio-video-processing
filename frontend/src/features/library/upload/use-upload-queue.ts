import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';

import { useToast } from '@/components/feedback/toast-context';
import { useHealth } from '@/hooks/queries/use-health';
import { ApiError, getErrorMessage } from '@/lib/api/api-error';
import type { Media } from '@/lib/api/types';
import { uploadMedia, type UploadHandle } from '@/lib/api/upload';
import { MAX_PARALLEL_UPLOADS } from '@/lib/constants';
import { queryKeys } from '@/lib/query-keys';
import {
  DEFAULT_EXTENSIONS,
  DEFAULT_MAX_BYTES,
  validateFile,
  type UploadLimits,
} from './upload-validation';

/*
 *   pending ─▶ uploading ─▶ verifying ─▶ done
 *      │           │            │
 *      └───────────┴────────────┴─▶ error | cancelled   (retry → pending)
 *
 * "verifying" covers the gap after the last byte is sent while the server probes the file.
 */
export type UploadStatus = 'pending' | 'uploading' | 'verifying' | 'done' | 'error' | 'cancelled';

export interface UploadItem {
  id: string;
  file: File;
  status: UploadStatus;
  progress: number;
  error?: string;
  media?: Media;
}

type Action =
  | { type: 'add'; items: UploadItem[] }
  | { type: 'update'; id: string; patch: Partial<UploadItem> }
  | { type: 'remove'; id: string }
  | { type: 'clearFinished' };

function reducer(state: UploadItem[], action: Action): UploadItem[] {
  switch (action.type) {
    case 'add':
      return [...action.items, ...state];
    case 'update':
      return state.map((item) => (item.id === action.id ? { ...item, ...action.patch } : item));
    case 'remove':
      return state.filter((item) => item.id !== action.id);
    case 'clearFinished':
      return state.filter(
        (item) =>
          item.status === 'uploading' || item.status === 'pending' || item.status === 'verifying',
      );
  }
}

let sequence = 0;
const nextId = () => `upload-${Date.now()}-${++sequence}`;

export type UploadQueue = ReturnType<typeof useUploadQueue>;

/** Upload queue state machine. Mounted once via <UploadQueueProvider>; use `useUploads()`. */
export function useUploadQueue() {
  const [items, dispatch] = useReducer(reducer, []);
  const handles = useRef(new Map<string, UploadHandle>());
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: health } = useHealth();

  const limits = useMemo<UploadLimits>(
    () => ({
      extensions: health
        ? [...health.limits.supportedExtensions.audio, ...health.limits.supportedExtensions.video]
        : DEFAULT_EXTENSIONS,
      maxBytes: health?.limits.maxUploadBytes ?? DEFAULT_MAX_BYTES,
    }),
    [health],
  );

  const addFiles = useCallback(
    (files: File[]) => {
      const newItems = files.map<UploadItem>((file) => {
        const error = validateFile(file, limits);
        return {
          id: nextId(),
          file,
          status: error ? 'error' : 'pending',
          progress: 0,
          error: error ?? undefined,
        };
      });

      dispatch({ type: 'add', items: newItems });
    },
    [limits],
  );

  const start = useCallback(
    (item: UploadItem) => {
      const update = (patch: Partial<UploadItem>) =>
        dispatch({ type: 'update', id: item.id, patch });

      update({ status: 'uploading', progress: 0, error: undefined });

      const handle = uploadMedia(item.file, {
        onProgress: ({ loaded, total }) => {
          const progress = total ? loaded / total : 0;
          update(progress >= 1 ? { progress: 1, status: 'verifying' } : { progress });
        },
      });

      handles.current.set(item.id, handle);

      handle.promise
        .then((media) => {
          update({ status: 'done', progress: 1, media });
          void queryClient.invalidateQueries({ queryKey: queryKeys.media.all });
        })
        .catch((error: unknown) => {
          if (error instanceof ApiError && error.isAborted) {
            update({ status: 'cancelled' });
            return;
          }

          update({ status: 'error', error: getErrorMessage(error) });
          toast.error(`Upload failed: ${item.file.name}`, getErrorMessage(error));
        })
        .finally(() => handles.current.delete(item.id));
    },
    [queryClient, toast],
  );

  // Simple scheduler: keep at most MAX_PARALLEL_UPLOADS requests in flight.
  useEffect(() => {
    const inFlight = items.filter(
      (item) => item.status === 'uploading' || item.status === 'verifying',
    ).length;
    const capacity = MAX_PARALLEL_UPLOADS - inFlight;

    if (capacity <= 0) return;

    items
      .filter((item) => item.status === 'pending')
      .reverse() // items are stored newest-first; upload in the order they were added
      .slice(0, capacity)
      .forEach(start);
  }, [items, start]);

  // The queue lives at app level, so in-app navigation is safe; closing the tab is not.
  const hasActiveUploads = items.some((item) =>
    ['pending', 'uploading', 'verifying'].includes(item.status),
  );

  useEffect(() => {
    if (!hasActiveUploads) return;

    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);

    return () => window.removeEventListener('beforeunload', warn);
  }, [hasActiveUploads]);

  const cancel = useCallback((id: string) => {
    const handle = handles.current.get(id);

    if (handle) handle.abort();
    else dispatch({ type: 'update', id, patch: { status: 'cancelled' } });
  }, []);

  const retry = useCallback(
    (id: string) => {
      const item = items.find((candidate) => candidate.id === id);
      if (!item) return;

      const error = validateFile(item.file, limits);
      dispatch({
        type: 'update',
        id,
        patch: error ? { error } : { status: 'pending', error: undefined, progress: 0 },
      });
    },
    [items, limits],
  );

  const dismiss = useCallback((id: string) => dispatch({ type: 'remove', id }), []);
  const clearFinished = useCallback(() => dispatch({ type: 'clearFinished' }), []);

  return { items, limits, addFiles, cancel, retry, dismiss, clearFinished };
}
