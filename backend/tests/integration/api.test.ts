import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CORRUPT_CONTENT } from '../helpers/fakes.js';
import { createTestContext, waitFor, type TestContext } from '../helpers/test-context.js';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

describe('REST API', () => {
  let ctx: TestContext;

  const upload = (fileName = 'meeting.mp3', query = '') =>
    request(ctx.app)
      .post(`/api/media${query}`)
      .attach('file', Buffer.from('fake media bytes'), fileName);

  const waitForStatus = (mediaId: string, status: string) =>
    waitFor(async () => {
      const res = await request(ctx.app).get(`/api/media/${mediaId}`);
      return res.body.data.status === status;
    });

  beforeEach(() => {
    ctx = createTestContext();
    ctx.container.queue.start();
  });

  afterEach(async () => {
    await ctx.dispose();
  });

  describe('GET /api/health', () => {
    it('reports capabilities and limits', async () => {
      const res = await request(ctx.app).get('/api/health').expect(200);

      expect(res.body.data).toMatchObject({
        status: 'ok',
        capabilities: { upload: true, transcription: true },
        limits: { maxUploadBytes: expect.any(Number) },
      });
    });
  });

  describe('POST /api/media (upload)', () => {
    it('stores the file, returns metadata and queues transcription', async () => {
      const res = await upload().expect(201);

      expect(res.headers.location).toBe(`/api/media/${res.body.data.id}`);
      expect(res.body.data).toMatchObject({
        name: 'meeting.mp3',
        kind: 'audio',
        extension: 'mp3',
        sizeBytes: 16,
        durationMs: 20_000,
        status: 'queued',
        playback: { status: 'ready' },
      });
    });

    it('can skip transcription with ?transcribe=false', async () => {
      const res = await upload('memo.mp3', '?transcribe=false').expect(201);

      expect(res.body.data.status).toBe('idle');
      expect(res.body.data.latestJob).toBeNull();
    });

    it('preserves UTF-8 file names', async () => {
      const res = await upload('réunion_会议.mp3').expect(201);

      expect(res.body.data.name).toBe('réunion_会议.mp3');
    });

    it('rejects unsupported extensions with 415', async () => {
      const res = await upload('notes.txt').expect(415);

      expect(res.body.error.code).toBe('UNSUPPORTED_FORMAT');
    });

    it('rejects corrupted media with 422 and leaves no stored file', async () => {
      const res = await request(ctx.app)
        .post('/api/media')
        .attach('file', Buffer.from(CORRUPT_CONTENT), 'broken.mp3')
        .expect(422);

      expect(res.body.error.code).toBe('MEDIA_CORRUPTED');
      expect((await request(ctx.app).get('/api/media')).body.meta.total).toBe(0);
    });

    it('rejects requests without a file', async () => {
      const res = await request(ctx.app).post('/api/media').field('x', 'y').expect(400);

      expect(res.body.error.code).toBe('FILE_REQUIRED');
    });

    it('enforces the maximum upload size with 413', async () => {
      await ctx.dispose();
      ctx = createTestContext({ MAX_UPLOAD_MB: '0.00001' });

      const res = await upload().expect(413);

      expect(res.body.error.code).toBe('FILE_TOO_LARGE');
    });
  });

  describe('POST /api/media/import', () => {
    it('imports a file from the import directory', async () => {
      const inbox = ctx.container.config.paths.import;
      mkdirSync(path.join(inbox, 'batch'), { recursive: true });
      writeFileSync(path.join(inbox, 'batch', 'call.wav'), 'bytes');

      const res = await request(ctx.app)
        .post('/api/media/import')
        .send({ path: 'batch/call.wav' })
        .expect(201);

      expect(res.body.data).toMatchObject({ name: 'call.wav', source: 'import' });
    });

    it('blocks path traversal outside the import directory', async () => {
      const res = await request(ctx.app)
        .post('/api/media/import')
        .send({ path: '../../etc/passwd' })
        .expect(400);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 404 for missing files', async () => {
      await request(ctx.app).post('/api/media/import').send({ path: 'nope.mp3' }).expect(404);
    });
  });

  describe('GET /api/media', () => {
    it('paginates newest first and supports search', async () => {
      await upload('alpha.mp3');
      await upload('beta.mp3');
      await upload('gamma.mp3');

      const page = await request(ctx.app).get('/api/media?page=1&pageSize=2').expect(200);
      expect(page.body.data.map((m: { name: string }) => m.name)).toEqual([
        'gamma.mp3',
        'beta.mp3',
      ]);
      expect(page.body.meta).toEqual({ page: 1, pageSize: 2, total: 3, totalPages: 2 });

      const search = await request(ctx.app).get('/api/media?search=alp').expect(200);
      expect(search.body.data).toHaveLength(1);
    });

    it('validates query parameters', async () => {
      const res = await request(ctx.app).get('/api/media?pageSize=1000').expect(400);

      expect(res.body.error.details.fields[0].field).toBe('pageSize');
    });
  });

  describe('GET /api/media/:id/content', () => {
    it('streams with HTTP range support', async () => {
      const { body } = await upload();

      const res = await request(ctx.app)
        .get(`/api/media/${body.data.id}/content`)
        .set('Range', 'bytes=0-3')
        .expect(206);

      expect(res.headers['content-range']).toBe('bytes 0-3/16');
      expect(res.headers['content-type']).toBe('audio/mpeg');
    });

    it('serves the converted rendition once available', async () => {
      const { body } = await upload('clip.avi');
      await waitForStatus(body.data.id, 'completed');

      const media = await request(ctx.app).get(`/api/media/${body.data.id}`).expect(200);
      expect(media.body.data.playback).toMatchObject({ status: 'ready', converted: true });

      const res = await request(ctx.app).get(`/api/media/${body.data.id}/content`).expect(200);
      expect(res.headers['content-type']).toBe('video/mp4');
    });
  });

  describe('transcription endpoints', () => {
    it('async: 202 + job polling + transcript retrieval', async () => {
      const { body } = await upload('talk.mp3', '?transcribe=false');

      const created = await request(ctx.app)
        .post(`/api/media/${body.data.id}/transcriptions`)
        .expect(202);
      expect(created.headers.location).toBe(`/api/jobs/${created.body.data.id}`);

      await waitFor(async () => {
        const job = await request(ctx.app).get(`/api/jobs/${created.body.data.id}`);
        return job.body.data.status === 'completed';
      });

      const transcript = await request(ctx.app)
        .get(`/api/media/${body.data.id}/transcript`)
        .expect(200);
      expect(transcript.body.data).toMatchObject({
        status: 'completed',
        isPartial: false,
        segmentCount: 4,
      });
      expect(transcript.body.data.segments[0]).toEqual({
        id: 0,
        startMs: 0,
        endMs: 4000,
        text: 'Hello from chunk_0.',
      });
    });

    it('sync: returns the finished transcript in the response', async () => {
      const { body } = await upload('short.mp3', '?transcribe=false');

      const res = await request(ctx.app)
        .post(`/api/media/${body.data.id}/transcriptions?mode=sync`)
        .expect(200);

      expect(res.body.data.segments).toHaveLength(4);
    });

    it('sync: refuses media longer than the sync limit', async () => {
      await ctx.dispose();
      ctx = createTestContext({ SYNC_MAX_DURATION_SECONDS: '5' });
      ctx.container.queue.start();

      const { body } = await upload('long.mp3', '?transcribe=false');
      const res = await request(ctx.app)
        .post(`/api/media/${body.data.id}/transcriptions?mode=sync`)
        .expect(422);

      expect(res.body.error.code).toBe('MEDIA_TOO_LONG_FOR_SYNC');
    });

    it('returns 409 when a job is already active', async () => {
      ctx.fakes.transcriber.hang = true;
      const { body } = await upload();

      const res = await request(ctx.app)
        .post(`/api/media/${body.data.id}/transcriptions`)
        .expect(409);

      expect(res.body.error.details.jobId).toBe(body.data.latestJob.id);
    });

    it('filters segments by time window', async () => {
      const { body } = await upload();
      await waitForStatus(body.data.id, 'completed');

      const res = await request(ctx.app).get(
        `/api/media/${body.data.id}/transcript?fromMs=9500&toMs=12000`,
      );

      expect(res.body.data.segments.map((s: { id: number }) => s.id)).toEqual([2]);
    });

    it('exports SRT and WebVTT', async () => {
      const { body } = await upload('talk.mp3');
      await waitForStatus(body.data.id, 'completed');

      const srt = await request(ctx.app).get(
        `/api/media/${body.data.id}/transcript?format=srt&download=true`,
      );
      expect(srt.headers['content-disposition']).toContain('talk.srt');
      expect(srt.text).toContain('00:00:00,000 --> 00:00:04,000');

      const vtt = await request(ctx.app).get(`/api/media/${body.data.id}/transcript?format=vtt`);
      expect(vtt.headers['content-type']).toContain('text/vtt');
      expect(vtt.text.startsWith('WEBVTT')).toBe(true);
    });

    it('cancels a running job', async () => {
      ctx.fakes.transcriber.hang = true;
      const { body } = await upload();
      await waitFor(() => ctx.fakes.transcriber.calls.length > 0);

      const res = await request(ctx.app)
        .post(`/api/jobs/${body.data.latestJob.id}/cancel`)
        .expect(200);
      expect(res.body.data.status).toBe('cancelled');

      await request(ctx.app).post(`/api/jobs/${body.data.latestJob.id}/cancel`).expect(409);
    });

    it('lists job history for a media file', async () => {
      const { body } = await upload();
      await waitForStatus(body.data.id, 'completed');
      await request(ctx.app).post(`/api/media/${body.data.id}/transcriptions`).expect(202);

      const res = await request(ctx.app)
        .get(`/api/media/${body.data.id}/transcriptions`)
        .expect(200);

      expect(res.body.data).toHaveLength(2);
    });
  });

  describe('DELETE /api/media/:id', () => {
    it('cancels in-flight work and removes the record and files', async () => {
      ctx.fakes.transcriber.hang = true;
      const { body } = await upload();
      await waitFor(() => ctx.fakes.transcriber.calls.length > 0);

      await request(ctx.app).delete(`/api/media/${body.data.id}`).expect(204);

      await request(ctx.app).get(`/api/media/${body.data.id}`).expect(404);
      await request(ctx.app).get(`/api/media/${body.data.id}/content`).expect(404);
    });
  });

  describe('errors', () => {
    it('returns a consistent 404 envelope for unknown ids and routes', async () => {
      const missing = await request(ctx.app).get(`/api/media/${MISSING_ID}`).expect(404);
      expect(missing.body.error).toMatchObject({
        code: 'NOT_FOUND',
        requestId: expect.any(String),
      });

      await request(ctx.app).get(`/api/media/${MISSING_ID}/transcript`).expect(404);
      await request(ctx.app).get('/api/does-not-exist').expect(404);
    });

    it('validates UUID path params', async () => {
      const res = await request(ctx.app).get('/api/jobs/not-a-uuid').expect(400);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects malformed JSON bodies', async () => {
      const res = await request(ctx.app)
        .post('/api/media/import')
        .set('Content-Type', 'application/json')
        .send('{"path":')
        .expect(400);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
