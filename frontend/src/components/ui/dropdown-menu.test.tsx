import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { DropdownMenu } from './dropdown-menu';

function renderMenu(onSelect = vi.fn(), onParentClick = vi.fn()) {
  render(
    <div data-testid="clipping-container" style={{ overflow: 'hidden' }} onClick={onParentClick}>
      <DropdownMenu
        label="Row actions"
        trigger={({ toggle }) => (
          <button type="button" onClick={toggle}>
            More
          </button>
        )}
        items={[{ key: 'delete', label: 'Delete', onSelect }]}
      />
    </div>,
  );
}

describe('<DropdownMenu>', () => {
  it('renders the menu outside its (possibly clipping) container', async () => {
    renderMenu();
    await userEvent.click(screen.getByRole('button', { name: 'More' }));

    const menu = screen.getByRole('menu', { name: 'Row actions' });
    expect(screen.getByTestId('clipping-container')).not.toContainElement(menu);
    expect(menu.parentElement).toBe(document.body);
    expect(menu).toHaveClass('fixed');
  });

  it('runs the action and closes without triggering parent click handlers', async () => {
    const onSelect = vi.fn();
    const onParentClick = vi.fn();
    renderMenu(onSelect, onParentClick);

    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    onParentClick.mockClear();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    expect(onSelect).toHaveBeenCalledOnce();
    expect(onParentClick).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes on outside click and Escape', async () => {
    renderMenu();
    const trigger = screen.getByRole('button', { name: 'More' });

    await userEvent.click(trigger);
    await userEvent.click(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await userEvent.click(trigger);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
