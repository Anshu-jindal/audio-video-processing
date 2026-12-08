import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import { secondsToMs } from '../../shared/utils/time.js';
import { ProcessExitError, runProcess } from '../process/process-runner.js';

export interface MediaProbeResult {
  kind: 'audio' | 'video';
  containerFormat: string | null;
  durationMs: number | null;
  bitRate: number | null;
  audio: {
    codec: string | null;
    sampleRate: number | null;
    channels: number | null;
  };
  video: {
    codec: string;
    width: number | null;
    height: number | null;
  } | null;
}

export interface MediaProber {
  probe(filePath: string, signal?: AbortSignal): Promise<MediaProbeResult>;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  sample_rate?: string;
  channels?: number;
  width?: number;
  height?: number;
  duration?: string;
  disposition?: { attached_pic?: number };
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: {
    format_name?: string;
    duration?: string;
    bit_rate?: string;
  };
}

const PROBE_TIMEOUT_MS = 60_000;

export class FfprobeMediaProber implements MediaProber {
  constructor(private readonly ffprobePath: string) {}

  async probe(filePath: string, signal?: AbortSignal): Promise<MediaProbeResult> {
    let stdout: string;

    try {
      ({ stdout } = await runProcess(this.ffprobePath, {
        args: ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
        collectStdout: true,
        timeoutMs: PROBE_TIMEOUT_MS,
        signal,
      }));
    } catch (error) {
      if (error instanceof ProcessExitError) {
        throw corruptedError(error.stderrTail);
      }

      throw error;
    }

    return parseFfprobeOutput(stdout);
  }
}

/** Pure mapping from raw ffprobe JSON to our normalized metadata (unit-tested in isolation). */
export function parseFfprobeOutput(raw: string): MediaProbeResult {
  let output: FfprobeOutput;

  try {
    output = JSON.parse(raw) as FfprobeOutput;
  } catch {
    throw corruptedError('ffprobe returned malformed JSON');
  }

  const streams = output.streams ?? [];
  const audioStream = streams.find((stream) => stream.codec_type === 'audio');

  // Album art in MP3/M4A files is exposed as a video stream flagged as an attached picture.
  const videoStream = streams.find(
    (stream) => stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1,
  );

  if (!output.format && streams.length === 0) {
    throw corruptedError('No streams or container information found');
  }

  if (!audioStream) {
    throw new AppError(
      ErrorCode.NO_AUDIO_STREAM,
      'The file does not contain an audio track, so there is nothing to transcribe',
      { status: 422 },
    );
  }

  // Lenient demuxers (notably MP3) "find" an audio stream in random bytes; a stream with
  // no sample rate or channels can never be decoded, so treat it as corrupt up-front.
  if (!toNumber(audioStream.sample_rate) || !audioStream.channels) {
    throw corruptedError('Audio stream has no decodable sample rate or channel layout');
  }

  const durationSeconds = toNumber(output.format?.duration) ?? toNumber(audioStream.duration);

  return {
    kind: videoStream ? 'video' : 'audio',
    containerFormat: output.format?.format_name ?? null,
    durationMs: durationSeconds !== null ? secondsToMs(durationSeconds) : null,
    bitRate: toNumber(output.format?.bit_rate),
    audio: {
      codec: audioStream.codec_name ?? null,
      sampleRate: toNumber(audioStream.sample_rate),
      channels: audioStream.channels ?? null,
    },
    video: videoStream
      ? {
          codec: videoStream.codec_name ?? 'unknown',
          width: videoStream.width ?? null,
          height: videoStream.height ?? null,
        }
      : null,
  };
}

function toNumber(value: string | number | undefined): number | null {
  if (value === undefined || value === '' || value === 'N/A') {
    return null;
  }

  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : null;
}

const corruptedError = (detail: string) =>
  new AppError(
    ErrorCode.MEDIA_CORRUPTED,
    'The file could not be read. It may be corrupted, incomplete, or not a media file',
    { status: 422, details: { reason: detail.trim().split('\n').slice(-3).join(' ') } },
  );
