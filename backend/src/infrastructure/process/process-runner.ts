import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';

const STDERR_TAIL_LINES = 40;

export interface RunProcessOptions {
  args: string[];
  cwd?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Buffer the whole stdout and return it (e.g. ffprobe JSON). */
  collectStdout?: boolean;
  onStdoutLine?: (line: string) => void;
  onStderrLine?: (line: string) => void;
}

export interface RunProcessResult {
  stdout: string;
  stderrTail: string;
}

/** A child process exited with a non-zero code. Callers classify it into a domain error. */
export class ProcessExitError extends Error {
  constructor(
    readonly command: string,
    readonly exitCode: number | null,
    readonly stderrTail: string,
  ) {
    super(`${command} exited with code ${exitCode}`);
    this.name = 'ProcessExitError';
  }
}

/**
 * Spawn a binary (never through a shell — arguments are passed as an array, so file
 * names can't inject commands), stream its output line by line, and enforce
 * cancellation and a hard timeout.
 */
export function runProcess(command: string, options: RunProcessOptions): Promise<RunProcessResult> {
  const {
    args,
    cwd,
    signal,
    timeoutMs,
    collectStdout = false,
    onStdoutLine,
    onStderrLine,
  } = options;

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(cancelledError());
      return;
    }

    const child = spawn(command, args, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks: string[] = [];
    const stderrTail: string[] = [];
    let settled = false;
    let terminationReason: AppError | null = null;

    const terminate = (reason: AppError) => {
      terminationReason = reason;
      child.kill('SIGKILL');
    };

    const onAbort = () => terminate(cancelledError());
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = timeoutMs
      ? setTimeout(
          () =>
            terminate(
              new AppError(
                ErrorCode.PROCESS_TIMEOUT,
                `${command} did not finish within ${timeoutMs} ms`,
                {
                  retryable: true,
                },
              ),
            ),
          timeoutMs,
        )
      : null;

    const finish = (callback: () => void) => {
      if (settled) {
        return;
      }

      settled = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      callback();
    };

    child.stdout.setEncoding('utf8');
    if (collectStdout) {
      child.stdout.on('data', (chunk: string) => stdoutChunks.push(chunk));
    }
    if (onStdoutLine) {
      createInterface({ input: child.stdout }).on('line', onStdoutLine);
    } else if (!collectStdout) {
      child.stdout.resume();
    }

    createInterface({ input: child.stderr }).on('line', (line) => {
      stderrTail.push(line);
      if (stderrTail.length > STDERR_TAIL_LINES) stderrTail.shift();
      onStderrLine?.(line);
    });

    child.on('error', (error: NodeJS.ErrnoException) => {
      finish(() => {
        if (error.code === 'ENOENT') {
          reject(
            new AppError(ErrorCode.FFMPEG_UNAVAILABLE, `Executable not found: ${command}`, {
              status: 503,
              cause: error,
            }),
          );
          return;
        }

        reject(error);
      });
    });

    child.on('close', (exitCode) => {
      finish(() => {
        if (terminationReason) {
          reject(terminationReason);
          return;
        }

        if (exitCode !== 0) {
          reject(new ProcessExitError(command, exitCode, stderrTail.join('\n')));
          return;
        }

        resolve({ stdout: stdoutChunks.join(''), stderrTail: stderrTail.join('\n') });
      });
    });
  });
}

const cancelledError = () =>
  new AppError(ErrorCode.JOB_CANCELLED, 'Processing was cancelled', { retryable: false });
