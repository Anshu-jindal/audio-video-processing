import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '@/test/render';
import { makeJob, makeMedia, makeTranscript } from '@/test/fixtures';
import { TranscriptPanel, type TranscriptPanelProps } from './transcript-panel';

const renderPanel = (props: Partial<TranscriptPanelProps> = {}) => {
  const onSeek = vi.fn();

  renderWithProviders(
    <TranscriptPanel
      media={makeMedia()}
      transcript={makeTranscript()}
      isLoading={false}
      error={null}
      currentTimeMs={0}
      onSeek={onSeek}
      {...props}
    />,
  );

  return { onSeek };
};

const segmentButtons = () =>
  within(screen.getByRole('list', { name: 'Transcript segments' })).getAllByRole('button');

describe('<TranscriptPanel>', () => {
  it('renders every segment with its timestamp', () => {
    renderPanel();

    expect(segmentButtons()).toHaveLength(4);
    expect(screen.getByText('0:08')).toBeInTheDocument();
    expect(screen.getByText('The quick brown fox jumps over the lazy dog.')).toBeInTheDocument();
  });

  it('highlights the segment matching the playback position', () => {
    renderPanel({ currentTimeMs: 9_500 });

    const buttons = segmentButtons();
    expect(buttons[2]).toHaveAttribute('aria-current', 'true');
    expect(buttons[0]).not.toHaveAttribute('aria-current');
  });

  it('seeks to a segment when it is clicked', async () => {
    const { onSeek } = renderPanel();

    await userEvent.click(screen.getByText('This recording verifies speech to text.'));

    expect(onSeek).toHaveBeenCalledWith(3_600);
  });

  it('searches the transcript and highlights matches', async () => {
    renderPanel();

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search transcript' }), 'demo');

    expect(await screen.findByText('1/2')).toBeInTheDocument();
    expect(document.querySelectorAll('mark')).toHaveLength(2);

    await userEvent.click(screen.getByRole('button', { name: 'Next match' }));
    expect(screen.getByText('2/2')).toBeInTheDocument();
  });

  it('shows a live badge and progress hint for partial transcripts', () => {
    renderPanel({
      media: makeMedia({
        status: 'processing',
        latestJob: makeJob({ status: 'processing', stage: 'transcribing' }),
      }),
      transcript: makeTranscript({ isPartial: true, status: 'processing' }),
    });

    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByText(/Transcribing the rest of the file/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  });

  it('explains when no speech was detected', () => {
    renderPanel({ transcript: makeTranscript({ segments: [], segmentCount: 0 }) });

    expect(screen.getByText('No speech detected')).toBeInTheDocument();
  });

  it('prompts to transcribe when there is no transcript', () => {
    renderPanel({ media: makeMedia({ status: 'idle', latestJob: null }), transcript: null });

    expect(screen.getByText('No transcript yet')).toBeInTheDocument();
  });
});
