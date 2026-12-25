import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InfoTip, placeTip } from './info-tip';

const tip = () => render(
  <div>
    <InfoTip label="About this cost">The white base is counted as free.</InfoTip>
    <button type="button">elsewhere</button>
  </div>,
);

describe('InfoTip', () => {
  it('keeps its text off the screen until asked', () => {
    tip();
    expect(screen.queryByText('The white base is counted as free.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About this cost' })).toHaveAttribute('aria-expanded', 'false');
  });

  // A phone has no hover: a tap must open it and keep it open.
  it('opens on a click or tap, and closes on the next one', async () => {
    const user = userEvent.setup();
    tip();
    const button = screen.getByRole('button', { name: 'About this cost' });
    await user.click(button);
    expect(screen.getByRole('note', { name: 'About this cost' })).toHaveTextContent('The white base is counted as free.');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await user.click(button);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('opens from the keyboard and closes on Escape', async () => {
    const user = userEvent.setup();
    tip();
    await user.tab();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('note')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About this cost' })).toHaveFocus();
  });

  it('closes on a click anywhere else', async () => {
    const user = userEvent.setup();
    tip();
    await user.click(screen.getByRole('button', { name: 'About this cost' }));
    await user.click(screen.getByRole('button', { name: 'elsewhere' }));
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('previews on mouse hover only', () => {
    tip();
    const button = screen.getByRole('button', { name: 'About this cost' });
    fireEvent.pointerEnter(button, { pointerType: 'touch' });
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    fireEvent.pointerEnter(button, { pointerType: 'mouse' });
    expect(screen.getByRole('note')).toBeInTheDocument();
    fireEvent.pointerLeave(button, { pointerType: 'mouse' });
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });
});

// A player's report (2026-12-25): the ⓘ near the bottom of the screen opened past it, where nothing can be read.
describe('where the text goes', () => {
  const icon = (top: number) => ({ top, bottom: top + 24, left: 200, width: 24 });
  const inside = (at: ReturnType<typeof placeTip>, height: number, vh: number): void => {
    expect(at.top).toBeGreaterThanOrEqual(16);
    expect(at.top + Math.min(height, at.maxHeight)).toBeLessThanOrEqual(vh - 16);
  };

  it('under the icon where there is room', () => {
    expect(placeTip(icon(100), 150, 400, 800).top).toBe(130);
  });

  it('above it, close to it, when the text would run past the bottom', () => {
    const at = placeTip(icon(740), 150, 400, 800);
    expect(at.top + 150).toBe(740 - 6);
    inside(at, 150, 800);
  });

  it('on the roomier side, cut to the screen, when neither side holds all of it', () => {
    for (const top of [40, 150, 200, 340, 380]) inside(placeTip(icon(top), 900, 400, 390), 900, 390);
  });
});
