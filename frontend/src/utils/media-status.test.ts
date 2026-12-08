import { describe, expect, it } from 'vitest';

import { makeJob } from '@/test/fixtures';
import { describeProgress, explainJobError, isActiveStatus } from './media-status';

describe('media status helpers', () => {
  it('identifies active statuses', () => {
    expect(isActiveStatus('queued')).toBe(true);
    expect(isActiveStatus('processing')).toBe(true);
    expect(isActiveStatus('completed')).toBe(false);
    expect(isActiveStatus(undefined)).toBe(false);
  });

  it('describes progress for each state', () => {
    expect(describeProgress({ status: 'queued', latestJob: makeJob({ status: 'queued', attempts: 0 }) })).toBe(
      'Waiting in queue',
    );
    expect(describeProgress({ status: 'queued', latestJob: makeJob({ status: 'queued', attempts: 1 }) })).toBe(
      'Retrying (attempt 2 of 3)',
    );
    expect(
      describeProgress({
        status: 'processing',
        latestJob: makeJob({ status: 'processing', stage: 'transcribing', progress: 0.426 }),
      }),
    ).toBe('Transcribing speech · 43%');
    expect(describeProgress({ status: 'completed', latestJob: makeJob() })).toBe('Ready');
  });

  it('turns error codes into friendly explanations', () => {
    expect(explainJobError('NO_AUDIO_STREAM', 'raw')).toMatch(/no audio track/);
    expect(explainJobError('SOMETHING_NEW', 'Raw server message')).toBe('Raw server message');
    expect(explainJobError(undefined, null)).toMatch(/unknown reason/);
  });
});
