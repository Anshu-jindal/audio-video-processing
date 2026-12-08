import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { makeJob, makeMedia } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { ProcessingStatusCard } from './processing-status-card';

const handlers = () => ({
  onRetry: vi.fn(),
  onCancel: vi.fn(),
  retrying: false,
  cancelling: false,
});

describe('<ProcessingStatusCard>', () => {
  it('shows progress, the active stage and chunk position while processing', () => {
    const media = makeMedia({
      status: 'processing',
      latestJob: makeJob({
        status: 'processing',
        stage: 'transcribing',
        progress: 0.55,
        chunks: { total: 6, completed: 2 },
      }),
    });

    renderWithProviders(<ProcessingStatusCard media={media} {...handlers()} />);

    expect(screen.getByText('55%')).toBeInTheDocument();
    expect(screen.getByText(/Transcribing part 3 of 6/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Transcription progress' })).toHaveAttribute(
      'aria-valuenow',
      '55',
    );
  });

  it('lets the user cancel an active job', async () => {
    const props = handlers();
    const media = makeMedia({
      status: 'queued',
      latestJob: makeJob({ id: 'job-9', status: 'queued', attempts: 0 }),
    });

    renderWithProviders(<ProcessingStatusCard media={media} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: /Cancel/ }));

    expect(props.onCancel).toHaveBeenCalledWith('job-9');
  });

  it('explains failures in plain language and offers a retry', async () => {
    const props = handlers();
    const media = makeMedia({
      status: 'failed',
      latestJob: makeJob({
        status: 'failed',
        attempts: 3,
        error: { code: 'MEDIA_CORRUPTED', message: 'raw' },
      }),
    });

    renderWithProviders(<ProcessingStatusCard media={media} {...props} />);

    expect(screen.getByText(/appears to be corrupted/)).toBeInTheDocument();
    expect(screen.getByText('Gave up after 3 attempts.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(props.onRetry).toHaveBeenCalled();
  });

  it('renders nothing for completed media', () => {
    renderWithProviders(<ProcessingStatusCard media={makeMedia()} {...handlers()} />);

    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
