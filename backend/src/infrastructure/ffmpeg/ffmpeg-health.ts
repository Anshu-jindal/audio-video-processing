import { pathExists } from '../../shared/utils/fs.js';
import { runProcess } from '../process/process-runner.js';

export interface DependencyStatus {
  ok: boolean;
  detail: string;
}

export interface MediaToolingStatus {
  ffmpeg: DependencyStatus;
  ffprobe: DependencyStatus;
  whisperFilter: DependencyStatus;
  model: DependencyStatus;
}

export interface MediaToolingConfig {
  ffmpegPath: string;
  ffprobePath: string;
  modelPath: string;
}

/**
 * Verifies that every external dependency of the processing pipeline is usable.
 * The API stays up even when something is missing (uploads and playback still work);
 * the health endpoint surfaces the problem so the UI can warn the user.
 */
export async function checkMediaTooling(config: MediaToolingConfig): Promise<MediaToolingStatus> {
  const [ffmpeg, ffprobe, whisperFilter, modelPresent] = await Promise.all([
    readVersion(config.ffmpegPath),
    readVersion(config.ffprobePath),
    hasWhisperFilter(config.ffmpegPath),
    pathExists(config.modelPath),
  ]);

  return {
    ffmpeg,
    ffprobe,
    whisperFilter,
    model: {
      ok: modelPresent,
      detail: modelPresent
        ? config.modelPath
        : 'Model file missing — run "npm run models:download"',
    },
  };
}

async function readVersion(binary: string): Promise<DependencyStatus> {
  try {
    const { stdout } = await runProcess(binary, {
      args: ['-version'],
      collectStdout: true,
      timeoutMs: 10_000,
    });

    return { ok: true, detail: stdout.split('\n')[0]?.trim() ?? 'available' };
  } catch {
    return { ok: false, detail: `Unable to execute "${binary}"` };
  }
}

async function hasWhisperFilter(ffmpegPath: string): Promise<DependencyStatus> {
  try {
    const { stdout } = await runProcess(ffmpegPath, {
      args: ['-hide_banner', '-filters'],
      collectStdout: true,
      timeoutMs: 10_000,
    });

    const available = /\swhisper\s/.test(stdout);

    return {
      ok: available,
      detail: available
        ? 'whisper filter available'
        : 'This FFmpeg build lacks the whisper filter (requires FFmpeg 8+ built with --enable-whisper)',
    };
  } catch {
    return { ok: false, detail: 'Unable to list FFmpeg filters' };
  }
}
