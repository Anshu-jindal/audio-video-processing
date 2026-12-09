import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import { pathExists, removePath } from '../../shared/utils/fs.js';
import { runProcess } from '../process/process-runner.js';
import { classifyFfmpegError } from './ffmpeg-errors.js';
import { buildFilter } from './filter-escape.js';

/** A time-coded piece of text relative to the start of the transcribed audio file. */
export interface RawSegment {
  startMs: number;
  endMs: number;
  text: string;
}

export interface TranscribeOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Called with the position (ms into this file) whisper has reached. */
  onProgress?: (processedMs: number) => void;
}

export interface Transcriber {
  /** Short identifier stored with each transcript (e.g. `ggml-small.en`). */
  readonly modelName: string;
  readonly language: string;
  transcribe(audioPath: string, options?: TranscribeOptions): Promise<RawSegment[]>;
}

export interface WhisperTranscriberConfig {
  ffmpegPath: string;
  modelPath: string;
  vadModelPath: string | null;
  language: string;
  windowSeconds: number;
  useGpu: boolean;
}

/**
 * Speech-to-text via FFmpeg's native `whisper` audio filter (FFmpeg ≥ 8, built with
 * `--enable-whisper`). Everything runs locally and offline against a ggml model file.
 *
 * The filter writes JSON Lines (`{"start":ms,"end":ms,"text":"…"}`) to `destination`,
 * and logs `run transcription at <ms> ms` to stderr, which we use for progress.
 */
export class FfmpegWhisperTranscriber implements Transcriber {
  readonly modelName: string;
  readonly language: string;

  constructor(private readonly config: WhisperTranscriberConfig) {
    this.modelName = path.basename(config.modelPath).replace(/\.bin$/, '');
    this.language = config.language;
  }

  async transcribe(audioPath: string, options: TranscribeOptions = {}): Promise<RawSegment[]> {
    await this.assertModelAvailable();

    const outputPath = `${audioPath}.segments.jsonl`;
    await removePath(outputPath);

    const filter = buildFilter('whisper', {
      model: this.config.modelPath,
      language: this.config.language,
      queue: this.config.windowSeconds,
      use_gpu: this.config.useGpu,
      destination: outputPath,
      format: 'json',
      ...(this.config.vadModelPath && { vad_model: this.config.vadModelPath }),
    });

    try {
      await runProcess(this.config.ffmpegPath, {
        args: [
          '-hide_banner',
          '-nostdin',
          '-nostats',
          '-i',
          audioPath,
          '-af',
          filter,
          '-f',
          'null',
          '-',
        ],
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        onStderrLine: (line) => {
          const processedMs = parseWhisperProgressLine(line);
          if (processedMs !== null) options.onProgress?.(processedMs);
        },
      });
    } catch (error) {
      throw classifyFfmpegError(error, 'transcription');
    }

    // No speech at all → the filter never creates the file. That's a valid, empty result.
    if (!(await pathExists(outputPath))) {
      return [];
    }

    return parseWhisperJsonLines(await readFile(outputPath, 'utf8'));
  }

  private async assertModelAvailable(): Promise<void> {
    if (!(await pathExists(this.config.modelPath))) {
      throw new AppError(
        ErrorCode.MODEL_UNAVAILABLE,
        `Speech model not found at ${this.config.modelPath}. Run "npm run models:download"`,
        { status: 503, retryable: false },
      );
    }
  }
}

export function parseWhisperProgressLine(line: string): number | null {
  const match = /run transcription at (\d+) ms/.exec(line);

  return match ? Number(match[1]) : null;
}

/** Parse the filter's JSON Lines output, skipping blank or malformed lines. */
export function parseWhisperJsonLines(content: string): RawSegment[] {
  const segments: RawSegment[] = [];

  for (const line of content.split(/\r?\n/)) {
    if (!line.trim()) continue;

    try {
      const entry = JSON.parse(line) as { start?: unknown; end?: unknown; text?: unknown };

      if (
        typeof entry.start === 'number' &&
        typeof entry.end === 'number' &&
        typeof entry.text === 'string'
      ) {
        segments.push({ startMs: entry.start, endMs: entry.end, text: entry.text });
      }
    } catch {
      // A truncated last line (e.g. process killed mid-write) is ignored rather than failing the job.
    }
  }

  return segments;
}
