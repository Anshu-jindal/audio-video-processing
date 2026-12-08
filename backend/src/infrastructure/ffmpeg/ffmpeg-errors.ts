import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import { ProcessExitError } from '../process/process-runner.js';

const CORRUPTION_PATTERNS = [
  /invalid data found when processing input/i,
  /moov atom not found/i,
  /end of file/i,
  /could not find codec parameters/i,
  /error while decoding/i,
];

/**
 * Translate a raw FFmpeg failure into a domain error with the right retry semantics:
 * damaged input is permanent (retrying can't help), anything else may be transient.
 */
export function classifyFfmpegError(error: unknown, operation: string): unknown {
  if (!(error instanceof ProcessExitError)) {
    return error;
  }

  const reason = error.stderrTail.trim().split('\n').slice(-3).join(' ');

  if (CORRUPTION_PATTERNS.some((pattern) => pattern.test(error.stderrTail))) {
    return new AppError(
      ErrorCode.MEDIA_CORRUPTED,
      `The media could not be decoded during ${operation}. The file may be corrupted or incomplete`,
      { status: 422, retryable: false, details: { reason }, cause: error },
    );
  }

  return new AppError(ErrorCode.TRANSCRIPTION_FAILED, `FFmpeg failed during ${operation}`, {
    status: 500,
    retryable: true,
    details: { reason, exitCode: error.exitCode },
    cause: error,
  });
}
