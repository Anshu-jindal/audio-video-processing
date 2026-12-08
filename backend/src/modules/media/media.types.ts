export type MediaKind = 'audio' | 'video';

export type MediaSource = 'upload' | 'import';

export interface MediaFile {
  id: string;
  originalName: string;
  source: MediaSource;
  storageKey: string;
  playbackKey: string | null;
  extension: string;
  mimeType: string | null;
  sizeBytes: number;
  kind: MediaKind;
  containerFormat: string | null;
  durationMs: number | null;
  bitRate: number | null;
  audioCodec: string | null;
  audioSampleRate: number | null;
  audioChannels: number | null;
  videoCodec: string | null;
  videoWidth: number | null;
  videoHeight: number | null;
  createdAt: string;
  updatedAt: string;
}

export type NewMediaFile = Omit<MediaFile, 'playbackKey' | 'createdAt' | 'updatedAt'>;

export interface MediaListQuery {
  page: number;
  pageSize: number;
  search?: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
