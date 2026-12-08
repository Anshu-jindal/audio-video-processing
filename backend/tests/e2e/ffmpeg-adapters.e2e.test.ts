import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildConfig } from '../../src/config/env.js';
import { FfmpegAudioExtractor } from '../../src/infrastructure/ffmpeg/audio-extractor.js';
import { checkMediaTooling } from '../../src/infrastructure/ffmpeg/ffmpeg-health.js';
import { FfprobeMediaProber } from '../../src/infrastructure/ffmpeg/media-prober.js';
import { FfmpegPlaybackPreparer } from '../../src/infrastructure/ffmpeg/playback-preparer.js';
import { FfmpegWhisperTranscriber } from '../../src/infrastructure/ffmpeg/whisper-transcriber.js';
import { ErrorCode } from '../../src/shared/errors/error-codes.js';

/**
 * Exercises the real FFmpeg adapters against generated media. Skipped automatically when
 * FFmpeg (or, for the whisper test, the model) isn't installed, so CI without native
 * tooling still passes the rest of the suite.
 */
const config = buildConfig(process.env);
const { ffmpegPath, ffprobePath } = config.ffmpeg;

const ffmpegAvailable = spawnSync(ffmpegPath, ['-version']).status === 0;
const modelAvailable = existsSync(config.transcription.modelPath);

const ffmpeg = (...args: string[]) => {
  const result = spawnSync(ffmpegPath, ['-hide_banner', '-v', 'error', '-y', ...args]);
  if (result.status !== 0) throw new Error(result.stderr.toString());
};

describe.skipIf(!ffmpegAvailable)('FFmpeg adapters (real binaries)', () => {
  let dir: string;
  let wav: string;
  let avi: string;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'verbatim-e2e-'));
    wav = path.join(dir, 'tone.wav');
    avi = path.join(dir, 'clip.avi');

    ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=12', '-ar', '44100', '-ac', '2', wav);
    // prettier-ignore
    ffmpeg(
      '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15:duration=4',
      '-f', 'lavfi', '-i', 'sine=frequency=300:duration=4',
      '-c:v', 'mpeg4', '-c:a', 'libmp3lame', avi,
    );
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('probes audio and video metadata', async () => {
    const prober = new FfprobeMediaProber(ffprobePath);

    const audio = await prober.probe(wav);
    expect(audio).toMatchObject({
      kind: 'audio',
      durationMs: 12_000,
      audio: { sampleRate: 44_100, channels: 2 },
    });

    const video = await prober.probe(avi);
    expect(video).toMatchObject({
      kind: 'video',
      video: { codec: 'mpeg4', width: 320, height: 240 },
    });
  });

  it('rejects garbage bytes as corrupted', async () => {
    const garbage = path.join(dir, 'garbage.mp3');
    writeFileSync(garbage, Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919) % 256)));

    await expect(new FfprobeMediaProber(ffprobePath).probe(garbage)).rejects.toMatchObject({
      code: ErrorCode.MEDIA_CORRUPTED,
    });
  });

  it('extracts 16 kHz mono chunks that tile the full timeline', async () => {
    const out = path.join(dir, 'chunks');
    mkdirSync(out);
    const progress: number[] = [];

    const chunks = await new FfmpegAudioExtractor(ffmpegPath).extract(wav, out, {
      chunkSeconds: 5,
      enhance: true,
      onProgress: (ms) => progress.push(ms),
    });

    // The segment muxer cuts on packet boundaries (≈5 s, not exactly), which is why real
    // offsets are read from its CSV list rather than assumed. Chunks must be contiguous.
    expect(chunks).toHaveLength(3);
    expect(chunks[0]!.startMs).toBe(0);
    chunks.slice(1).forEach((chunk, i) => expect(chunk.startMs).toBe(chunks[i]!.endMs));
    expect(chunks.at(-1)!.endMs).toBeGreaterThanOrEqual(11_900);
    chunks
      .slice(0, -1)
      .forEach((chunk) => expect(Math.abs(chunk.endMs - chunk.startMs - 5_000)).toBeLessThan(250));

    const chunkProbe = await new FfprobeMediaProber(ffprobePath).probe(chunks[0]!.path);
    expect(chunkProbe.audio).toMatchObject({ codec: 'pcm_s16le', sampleRate: 16_000, channels: 1 });
    expect(progress.at(-1)).toBeGreaterThan(0);
  });

  it('transcodes an AVI into a browser-playable MP4', async () => {
    const output = path.join(dir, 'playback.mp4');

    await new FfmpegPlaybackPreparer(ffmpegPath, 60_000).prepare(avi, output, {
      kind: 'video',
      extension: 'mp4',
      videoAction: 'encode',
      audioAction: 'encode',
    });

    const probe = await new FfprobeMediaProber(ffprobePath).probe(output);
    expect(probe).toMatchObject({ video: { codec: 'h264' }, audio: { codec: 'aac' } });
  });

  it('reports tooling health', async () => {
    const status = await checkMediaTooling({
      ffmpegPath,
      ffprobePath,
      modelPath: config.transcription.modelPath,
    });

    expect(status.ffmpeg.ok).toBe(true);
    expect(status.ffprobe.ok).toBe(true);
  });

  it.skipIf(!modelAvailable)('runs the whisper filter end-to-end (tone → no speech)', async () => {
    const transcriber = new FfmpegWhisperTranscriber({ ffmpegPath, ...config.transcription });

    const segments = await transcriber.transcribe(wav);

    // A pure tone contains no speech; the call must succeed and return well-formed segments.
    expect(Array.isArray(segments)).toBe(true);
    for (const segment of segments) {
      expect(segment.endMs).toBeGreaterThanOrEqual(segment.startMs);
    }
  });
});
