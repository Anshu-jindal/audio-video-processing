import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { makeJob, makeMedia } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { MediaTable } from './media-table';

describe('<MediaTable>', () => {
  const items = [
    makeMedia({ id: 'a', name: 'board-meeting.mp4', kind: 'video', extension: 'mp4' }),
    makeMedia({
      id: 'b',
      name: 'podcast.mp3',
      status: 'processing',
      latestJob: makeJob({ status: 'processing', stage: 'transcribing', progress: 0.4 }),
    }),
  ];

  it('lists files with metadata and status', () => {
    renderWithProviders(<MediaTable items={items} onDelete={vi.fn()} />);

    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);

    expect(
      within(rows[0] as HTMLElement).getByRole('link', { name: 'board-meeting.mp4' }),
    ).toHaveAttribute('href', '/media/a');
    expect(within(rows[0] as HTMLElement).getByText('Ready')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('40%')).toBeInTheDocument();
  });

  it('asks the parent to delete from the actions menu', async () => {
    const onDelete = vi.fn();
    renderWithProviders(<MediaTable items={items} onDelete={onDelete} />);

    await userEvent.click(
      screen.getAllByRole('button', { name: 'More actions' })[1] as HTMLElement,
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    expect(onDelete).toHaveBeenCalledWith(items[1]);
  });
});
