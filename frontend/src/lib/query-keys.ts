import type { ListMediaParams } from './api/endpoints';

/** Centralised React Query keys so invalidation is consistent across features. */
export const queryKeys = {
  health: ['health'] as const,
  media: {
    all: ['media'] as const,
    list: (params: ListMediaParams) => ['media', 'list', params] as const,
    detail: (id: string) => ['media', 'detail', id] as const,
    transcript: (id: string) => ['media', 'transcript', id] as const,
  },
};
