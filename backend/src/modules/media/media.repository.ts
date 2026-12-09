import type { Database } from '../../db/database.js';
import { nowIso } from '../../shared/utils/time.js';
import type { MediaFile, MediaListQuery, NewMediaFile, Page } from './media.types.js';

interface MediaRow {
  id: string;
  owner_id: string | null;
  original_name: string;
  source: MediaFile['source'];
  storage_key: string;
  playback_key: string | null;
  extension: string;
  mime_type: string | null;
  size_bytes: number;
  media_kind: MediaFile['kind'];
  container_format: string | null;
  duration_ms: number | null;
  bit_rate: number | null;
  audio_codec: string | null;
  audio_sample_rate: number | null;
  audio_channels: number | null;
  video_codec: string | null;
  video_width: number | null;
  video_height: number | null;
  created_at: string;
  updated_at: string;
}

const toMediaFile = (row: MediaRow): MediaFile => ({
  id: row.id,
  ownerId: row.owner_id,
  originalName: row.original_name,
  source: row.source,
  storageKey: row.storage_key,
  playbackKey: row.playback_key,
  extension: row.extension,
  mimeType: row.mime_type,
  sizeBytes: row.size_bytes,
  kind: row.media_kind,
  containerFormat: row.container_format,
  durationMs: row.duration_ms,
  bitRate: row.bit_rate,
  audioCodec: row.audio_codec,
  audioSampleRate: row.audio_sample_rate,
  audioChannels: row.audio_channels,
  videoCodec: row.video_codec,
  videoWidth: row.video_width,
  videoHeight: row.video_height,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** Escape LIKE wildcards so user search input is matched literally. */
const toLikePattern = (search: string) => `%${search.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

export class MediaRepository {
  constructor(private readonly db: Database) {}

  insert(media: NewMediaFile): MediaFile {
    const timestamp = nowIso();

    this.db
      .prepare(
        `INSERT INTO media_files (
           id, owner_id, original_name, source, storage_key, extension, mime_type, size_bytes,
           media_kind, container_format, duration_ms, bit_rate,
           audio_codec, audio_sample_rate, audio_channels,
           video_codec, video_width, video_height,
           created_at, updated_at
         ) VALUES (
           @id, @ownerId, @originalName, @source, @storageKey, @extension, @mimeType, @sizeBytes,
           @kind, @containerFormat, @durationMs, @bitRate,
           @audioCodec, @audioSampleRate, @audioChannels,
           @videoCodec, @videoWidth, @videoHeight,
           @createdAt, @updatedAt
         )`,
      )
      .run({ ...media, createdAt: timestamp, updatedAt: timestamp });

    return this.getById(media.id);
  }

  findById(id: string): MediaFile | null {
    const row = this.db
      .prepare<[string], MediaRow>('SELECT * FROM media_files WHERE id = ?')
      .get(id);

    return row ? toMediaFile(row) : null;
  }

  list({ page, pageSize, search, ownerId }: MediaListQuery): Page<MediaFile> {
    const conditions = [
      ...(ownerId !== undefined ? ['owner_id = @ownerId'] : []),
      ...(search ? [`original_name LIKE @pattern ESCAPE '\\'`] : []),
    ];
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const params = {
      ownerId: ownerId ?? null,
      pattern: search ? toLikePattern(search) : null,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    };

    const rows = this.db
      .prepare<typeof params, MediaRow>(
        `SELECT * FROM media_files ${where} ORDER BY created_at DESC LIMIT @limit OFFSET @offset`,
      )
      .all(params);

    const { total } = this.db
      .prepare<typeof params, { total: number }>(
        `SELECT COUNT(*) AS total FROM media_files ${where}`,
      )
      .get(params) ?? { total: 0 };

    return { items: rows.map(toMediaFile), total, page, pageSize };
  }

  setPlaybackKey(id: string, playbackKey: string): void {
    this.db
      .prepare('UPDATE media_files SET playback_key = ?, updated_at = ? WHERE id = ?')
      .run(playbackKey, nowIso(), id);
  }

  delete(id: string): boolean {
    return this.db.prepare('DELETE FROM media_files WHERE id = ?').run(id).changes > 0;
  }

  private getById(id: string): MediaFile {
    const media = this.findById(id);

    if (!media) {
      throw new Error(`Media ${id} disappeared immediately after insert`);
    }

    return media;
  }
}
