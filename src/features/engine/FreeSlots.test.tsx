import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FreeSlotNote, FreeSlotRows } from './FreeSlots';

/**
 * The note under a target that leaves a slot free. Shortened 2026-12-15 (the text rule in CLAUDE.md):
 * one line and a chip on screen, the explanations behind ⓘs. The chip is a planner limit, so it stays.
 */
describe('FreeSlotNote', () => {
  it('says nothing without a free slot', () => {
    const { container } = render(<FreeSlotNote spare={{ prefixes: 0, suffixes: 0 }} fromWhite />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says a free slot may finish empty, and why, behind its ⓘ', async () => {
    const user = userEvent.setup();
    render(<FreeSlotNote spare={{ prefixes: 0, suffixes: 1 }} fromWhite={false} />);
    expect(screen.getByText(/may finish empty/).textContent).toBe('✦ A free slot may finish empty — Exalt to fill it after');
    await user.click(screen.getByRole('button', { name: 'About free slots' }));
    expect(screen.getByRole('note', { name: 'About free slots' }))
      .toHaveTextContent('you can always Exalt (or Desecrate) afterwards to fill it, and whatever lands counts');
  });

  /** On the Plan tab the step routes ignore the slot: a planner limit, shown as a chip, never dropped. */
  it('marks that the step plans do not use it, on a craft from a white base only', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<FreeSlotNote spare={{ prefixes: 1, suffixes: 0 }} fromWhite />);
    expect(document.querySelector('[data-chip="free-slot-routes"]')).toHaveTextContent(/^step plans don’t use it$/);
    await user.click(screen.getByRole('button', { name: 'Why the step plans don’t use it' }));
    expect(screen.getByRole('note', { name: 'Why the step plans don’t use it' }))
      .toHaveTextContent(/every step in a route has to name the mod it’s aiming at.*The true expected cost can, and does\./);
    rerender(<FreeSlotNote spare={{ prefixes: 1, suffixes: 0 }} fromWhite={false} />);
    expect(document.querySelector('[data-chip="free-slot-routes"]')).toBeNull();
  });
});

describe('FreeSlotRows', () => {
  it('draws one row per free slot, each saying anything or nothing may fill it', () => {
    render(<FreeSlotRows spare={{ prefixes: 1, suffixes: 2 }} onRemove={() => {}} />);
    expect(screen.getAllByText(/— anything, or empty/)).toHaveLength(3);
  });
});
