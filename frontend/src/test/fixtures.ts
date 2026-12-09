import type { Job, Media, Segment, Transcript } from '@/lib/api/types';

export const makeJob = (overrides: Partial<Job> = {}): Job => ({
  id: 'job-1',
  mediaId: 'media-1',
  status: 'completed',
  stage: null,
  progress: 1,
  attempts: 1,
  maxAttempts: 3,
  chunks: { total: 1, completed: 1 },
  model: 'ggml-base.en',
  language: 'en',
  error: null,
  startedAt: '2026-01-01T00:00:00.000Z',
  finishedAt: '2026-01-01T00:01:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:01:00.000Z',
  ...overrides,
});

export const makeMedia = (overrides: Partial<Media> = {}): Media => ({
  id: 'media-1',
  name: 'interview.mp3',
  source: 'upload',
  kind: 'audio',
  extension: 'mp3',
  mimeType: 'audio/mpeg',
  sizeBytes: 1_048_576,
  durationMs: 125_000,
  format: {
    container: 'mp3',
    bitRate: 128_000,
    audioCodec: 'mp3',
    sampleRate: 44_100,
    channels: 2,
    videoCodec: null,
    width: null,
    height: null,
  },
  playback: {
    url: '/api/media/media-1/content',
    originalUrl: '',
    status: 'ready',
    converted: false,
  },
  links: {
    stream: '/api/media/media-1/content?token=t',
    original: '/api/media/media-1/content?variant=original&token=t',
    download: '/api/media/media-1/content?variant=original&download=true&token=t',
    transcript: {
      srt: '/api/media/media-1/transcript?format=srt&token=t',
      vtt: '/api/media/media-1/transcript?format=vtt&token=t',
      txt: '/api/media/media-1/transcript?format=txt&token=t',
    },
    expiresAt: '2026-01-01T06:00:00.000Z',
  },
  owner: { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' },
  status: 'completed',
  latestJob: makeJob(),
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

export const SEGMENTS: Segment[] = [
  { id: 0, startMs: 0, endMs: 3_600, text: 'Hello and welcome to the demo.' },
  { id: 1, startMs: 3_600, endMs: 8_700, text: 'This recording verifies speech to text.' },
  { id: 2, startMs: 8_700, endMs: 12_000, text: 'The quick brown fox jumps over the lazy dog.' },
  { id: 3, startMs: 12_000, endMs: 15_600, text: 'Thank you for listening to the demo.' },
];

export const makeTranscript = (overrides: Partial<Transcript> = {}): Transcript => ({
  id: 'transcript-1',
  mediaId: 'media-1',
  jobId: 'job-1',
  status: 'completed',
  isPartial: false,
  language: 'en',
  model: 'ggml-base.en',
  segmentCount: SEGMENTS.length,
  wordCount: 30,
  createdAt: '2026-01-01T00:00:00.000Z',
  completedAt: '2026-01-01T00:01:00.000Z',
  segments: SEGMENTS,
  ...overrides,
});
