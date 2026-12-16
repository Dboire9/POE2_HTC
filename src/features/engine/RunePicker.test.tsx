import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RunePicker from './RunePicker';

/** Each rune says what it allows in two or three words; the full sentence is behind one ⓘ (2026-12-15). */
describe('RunePicker', () => {
  it('names each rune’s effect briefly, and in full behind its ⓘ', async () => {
    const user = userEvent.setup();
    render(<RunePicker category="Gloves" value={[]} onChange={vi.fn()} />);
    expect(screen.getByRole('checkbox', { name: /Astrid’s Creativity\s*— 2nd crafted modifier/ })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Serle’s Triumph\s*— 4th suffix/ })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Kolr’s Hunt\s*— can roll Marksman/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'What the runes allow' }));
    const note = screen.getByRole('note', { name: 'What the runes allow' });
    expect(note).toHaveTextContent('Astrid’s Creativity allows a second crafted modifier — Essence, Perfect Essence or Alloy.');
    expect(note).toHaveTextContent('Serle’s Triumph allows a fourth suffix.');
    expect(note).toHaveTextContent('Kolr’s Hunt allows Marksman modifiers to be rolled on it.');
  });

  it('ticks a rune', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RunePicker category="Gloves" value={[]} onChange={onChange} />);
    await user.click(screen.getByRole('checkbox', { name: /Serle’s Triumph/ }));
    expect(onChange).toHaveBeenCalledWith(['serles-triumph']);
  });
});
