import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type {
  AudioChunk,
  AudioExtractor,
  ExtractAudioOptions,
} from '../../src/infrastructure/ffmpeg/audio-extractor.js';
import type { MediaToolingStatus } from '../../src/infrastructure/ffmpeg/ffmpeg-health.js';
import type {
  MediaProbeResult,
  MediaProber,
} from '../../src/infrastructure/ffmpeg/media-prober.js';
import type {
  PlaybackPlan,
  PlaybackPreparer,
} from '../../src/infrastructure/ffmpeg/playback-preparer.js';
import type {
  RawSegment,
  TranscribeOptions,
  Transcriber,
} from '../../src/infrastructure/ffmpeg/whisper-transcriber.js';
import { AppError } from '../../src/shared/errors/app-error.js';
import { ErrorCode } from '../../src/shared/errors/error-codes.js';

export const audioProbe = (overrides: Partial<MediaProbeResult> = {}): MediaProbeResult => ({
  kind: 'audio',
  containerFormat: 'mp3',
  durationMs: 20_000,
  bitRate: 128_000,
  audio: { codec: 'mp3', sampleRate: 44_100, channels: 2 },
  video: null,
  ...overrides,
});

export const videoProbe = (overrides: Partial<MediaProbeResult> = {}): MediaProbeResult => ({
  kind: 'video',
  containerFormat: 'mov,mp4,m4a,3gp,3g2,mj2',
  durationMs: 20_000,
  bitRate: 1_000_000,
  audio: { codec: 'aac', sampleRate: 48_000, channels: 2 },
  video: { codec: 'h264', width: 1280, height: 720 },
  ...overrides,
});

/** Content that makes the fake prober reject a file, like ffprobe would for garbage bytes. */
export const CORRUPT_CONTENT = 'CORRUPT';

/** Decides the probe result from the extension and content, so tests control behaviour via uploads. */
export class FakeProber implements MediaProber {
  async probe(filePath: string): Promise<MediaProbeResult> {
    const content = await readFile(filePath, 'utf8');

    if (content.includes(CORRUPT_CONTENT)) {
      throw new AppError(ErrorCode.MEDIA_CORRUPTED, 'The file could not be read', { status: 422 });
    }

    if (filePath.endsWith('.avi')) {
      return videoProbe({
        containerFormat: 'avi',
        video: { codec: 'mpeg4', width: 640, height: 360 },
      });
    }

    if (filePath.endsWith('.mp4')) {
      return videoProbe();
    }

    return audioProbe();
  }
}

/** Emits `chunkCount` chunks of `chunkMs` each, writing placeholder files. */
export class FakeAudioExtractor implements AudioExtractor {
  calls = 0;

  constructor(
    public chunkCount = 2,
    public chunkMs = 10_000,
  ) {}

  async extract(
    _input: string,
    outputDir: string,
    options: ExtractAudioOptions,
  ): Promise<AudioChunk[]> {
    this.calls += 1;
    options.onProgress?.(this.chunkCount * this.chunkMs);

    const chunks: AudioChunk[] = [];

    for (let index = 0; index < this.chunkCount; index += 1) {
      const chunkPath = path.join(outputDir, `chunk_${index}.wav`);
      await writeFile(chunkPath, 'fake-audio');
      chunks.push({
        index,
        path: chunkPath,
        startMs: index * this.chunkMs,
        endMs: (index + 1) * this.chunkMs,
      });
    }

    return chunks;
  }
}

/**
 * Returns two segments per chunk. Can be scripted to fail (`failures`) or to block until
 * aborted (`hang`) to exercise retry and cancellation paths.
 */
export class FakeTranscriber implements Transcriber {
  readonly modelName = 'fake-model';
  readonly language = 'en';

  calls: string[] = [];
  failures: AppError[] = [];
  hang = false;

  async transcribe(audioPath: string, options: TranscribeOptions = {}): Promise<RawSegment[]> {
    this.calls.push(path.basename(audioPath));

    const failure = this.failures.shift();
    if (failure) throw failure;

    if (this.hang) {
      await new Promise<void>((_resolve, reject) => {
        options.signal?.addEventListener('abort', () =>
          reject(new AppError(ErrorCode.JOB_CANCELLED, 'Processing was cancelled')),
        );
      });
    }

    options.onProgress?.(5_000);
    const chunkName = path.basename(audioPath, '.wav');

    return [
      { startMs: 0, endMs: 4_000, text: ` Hello from ${chunkName}. ` },
      { startMs: 4_000, endMs: 9_000, text: `Second sentence of ${chunkName}.` },
    ];
  }
}

export class FakePlaybackPreparer implements PlaybackPreparer {
  plans: PlaybackPlan[] = [];
  shouldFail = false;

  async prepare(_input: string, outputPath: string, plan: PlaybackPlan): Promise<void> {
    this.plans.push(plan);

    if (this.shouldFail) {
      throw new AppError(ErrorCode.TRANSCRIPTION_FAILED, 'transcode failed', { retryable: true });
    }

    await writeFile(outputPath, 'converted');
  }
}

export const healthyTooling = async (): Promise<MediaToolingStatus> => ({
  ffmpeg: { ok: true, detail: 'fake ffmpeg' },
  ffprobe: { ok: true, detail: 'fake ffprobe' },
  whisperFilter: { ok: true, detail: 'fake whisper' },
  model: { ok: true, detail: 'fake model' },
});
