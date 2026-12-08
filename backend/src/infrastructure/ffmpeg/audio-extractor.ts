import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { secondsToMs } from '../../shared/utils/time.js';
import { runProcess } from '../process/process-runner.js';
import { classifyFfmpegError } from './ffmpeg-errors.js';

/** A slice of normalized (16 kHz mono PCM) audio and its position in the original timeline. */
export interface AudioChunk {
  index: number;
  path: string;
  startMs: number;
  endMs: number;
}

export interface ExtractAudioOptions {
  chunkSeconds: number;
  enhance: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Called with the amount of source audio processed so far. */
  onProgress?: (processedMs: number) => void;
}

export interface AudioExtractor {
  extract(
    inputPath: string,
    outputDir: string,
    options: ExtractAudioOptions,
  ): Promise<AudioChunk[]>;
}

const SEGMENT_LIST_FILE = 'chunks.csv';

/** Whisper is trained on 16 kHz mono audio; converting once up-front avoids repeated resampling. */
const WHISPER_SAMPLE_RATE = 16_000;

/** Gentle clean-up for poor-quality recordings: strip rumble, even out loudness. */
const ENHANCEMENT_FILTER = 'highpass=f=80,dynaudnorm=f=150:g=15';

export class FfmpegAudioExtractor implements AudioExtractor {
  constructor(private readonly ffmpegPath: string) {}

  async extract(
    inputPath: string,
    outputDir: string,
    options: ExtractAudioOptions,
  ): Promise<AudioChunk[]> {
    const { chunkSeconds, enhance, signal, timeoutMs, onProgress } = options;

    // Flag/value pairs are kept on one line for readability.
    // prettier-ignore
    const args = [
      '-hide_banner', '-nostdin', '-y',
      '-v', 'error',
      '-progress', 'pipe:1', '-nostats',
      '-i', inputPath,
      // Audio only: drop video/subtitle/data streams, take the first audio track.
      '-map', '0:a:0', '-vn', '-sn', '-dn',
      ...(enhance ? ['-af', ENHANCEMENT_FILTER] : []),
      // 16 kHz mono 16-bit PCM: exactly what whisper consumes.
      '-ac', '1',
      '-ar', String(WHISPER_SAMPLE_RATE),
      '-c:a', 'pcm_s16le',
      // Split into fixed-length chunks so very long files are processed (and checkpointed) piecewise.
      '-f', 'segment',
      '-segment_time', String(chunkSeconds),
      '-segment_list', path.join(outputDir, SEGMENT_LIST_FILE),
      '-segment_list_type', 'csv',
      '-reset_timestamps', '1',
      path.join(outputDir, 'chunk_%05d.wav'),
    ];

    try {
      await runProcess(this.ffmpegPath, {
        args,
        signal,
        timeoutMs,
        onStdoutLine: (line) => {
          const processedMs = parseProgressLine(line);
          if (processedMs !== null) onProgress?.(processedMs);
        },
      });
    } catch (error) {
      throw classifyFfmpegError(error, 'audio extraction');
    }

    const segmentList = await readFile(path.join(outputDir, SEGMENT_LIST_FILE), 'utf8');

    return parseSegmentList(segmentList, outputDir);
  }
}

/** `-progress` emits `key=value` lines; `out_time_us` is the position in microseconds. */
export function parseProgressLine(line: string): number | null {
  const match = /^out_time_us=(\d+)$/.exec(line.trim());

  return match ? Math.floor(Number(match[1]) / 1000) : null;
}

/** Parse the segment muxer's CSV list (`file,start,end` per line) into ordered chunks. */
export function parseSegmentList(csv: string, outputDir: string): AudioChunk[] {
  return csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const [file, start, end] = line.split(',');

      if (!file || start === undefined || end === undefined) {
        throw new Error(`Malformed segment list line: "${line}"`);
      }

      return {
        index,
        path: path.join(outputDir, file),
        startMs: secondsToMs(Number(start)),
        endMs: secondsToMs(Number(end)),
      };
    });
}
