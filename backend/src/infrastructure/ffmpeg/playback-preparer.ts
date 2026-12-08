import { runProcess } from '../process/process-runner.js';
import { classifyFfmpegError } from './ffmpeg-errors.js';

export type StreamAction = 'copy' | 'encode';

/** How to turn a source file into something every modern browser can play. */
export interface PlaybackPlan {
  kind: 'audio' | 'video';
  /** Target extension: `mp4` for video, `m4a` for audio. */
  extension: 'mp4' | 'm4a';
  videoAction: StreamAction | null;
  audioAction: StreamAction;
}

export interface PlaybackPreparer {
  prepare(
    inputPath: string,
    outputPath: string,
    plan: PlaybackPlan,
    signal?: AbortSignal,
  ): Promise<void>;
}

export class FfmpegPlaybackPreparer implements PlaybackPreparer {
  constructor(
    private readonly ffmpegPath: string,
    private readonly timeoutMs: number,
  ) {}

  async prepare(
    inputPath: string,
    outputPath: string,
    plan: PlaybackPlan,
    signal?: AbortSignal,
  ): Promise<void> {
    try {
      await runProcess(this.ffmpegPath, {
        args: buildPlaybackArgs(inputPath, outputPath, plan),
        signal,
        timeoutMs: this.timeoutMs,
      });
    } catch (error) {
      throw classifyFfmpegError(error, 'playback preparation');
    }
  }
}

const VIDEO_COPY = ['-c:v', 'copy'];
// prettier-ignore
const VIDEO_ENCODE = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p'];
const AUDIO_COPY = ['-c:a', 'copy'];
const AUDIO_ENCODE = ['-c:a', 'aac', '-b:a', '160k'];

export function buildPlaybackArgs(
  inputPath: string,
  outputPath: string,
  plan: PlaybackPlan,
): string[] {
  const videoArgs =
    plan.kind === 'video'
      ? ['-map', '0:v:0', ...(plan.videoAction === 'copy' ? VIDEO_COPY : VIDEO_ENCODE)]
      : ['-vn'];

  const audioArgs = ['-map', '0:a:0', ...(plan.audioAction === 'copy' ? AUDIO_COPY : AUDIO_ENCODE)];

  // Flag/value pairs are kept on one line for readability.
  // prettier-ignore
  return [
    '-hide_banner', '-nostdin', '-y',
    '-v', 'error',
    '-i', inputPath,
    ...videoArgs,
    ...audioArgs,
    '-sn', '-dn',
    // Put the index at the start of the file so playback/seeking can begin before download completes.
    '-movflags', '+faststart',
    outputPath,
  ];
}
