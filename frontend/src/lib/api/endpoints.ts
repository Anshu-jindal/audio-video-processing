import { buildUrl, request } from './http-client';
import type {
  Health,
  Job,
  Media,
  PageMeta,
  Paginated,
  Transcript,
  TranscriptExportFormat,
} from './types';

export interface ListMediaParams {
  page?: number;
  pageSize?: number;
  search?: string;
}

export const mediaApi = {
  async list(params: ListMediaParams = {}): Promise<Paginated<Media>> {
    const { data, meta } = await request<Media[], PageMeta>('/api/media', { query: { ...params } });

    return { items: data, meta };
  },

  async get(id: string): Promise<Media> {
    return (await request<Media>(`/api/media/${id}`)).data;
  },

  async remove(id: string): Promise<void> {
    await request<void>(`/api/media/${id}`, { method: 'DELETE' });
  },

  downloadUrl(id: string): string {
    return buildUrl(`/api/media/${id}/content`, { variant: 'original', download: true });
  },
};

export const transcriptionApi = {
  async start(mediaId: string): Promise<Job> {
    return (await request<Job>(`/api/media/${mediaId}/transcriptions`, { method: 'POST' })).data;
  },

  async cancel(jobId: string): Promise<Job> {
    return (await request<Job>(`/api/jobs/${jobId}/cancel`, { method: 'POST' })).data;
  },

  async getTranscript(mediaId: string): Promise<Transcript> {
    return (await request<Transcript>(`/api/media/${mediaId}/transcript`)).data;
  },

  exportUrl(mediaId: string, format: TranscriptExportFormat, download = true): string {
    return buildUrl(`/api/media/${mediaId}/transcript`, { format, download });
  },
};

export const healthApi = {
  async get(): Promise<Health> {
    return (await request<Health>('/api/health')).data;
  },
};
