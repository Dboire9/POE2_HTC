import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TabletModPicker, oneIn } from './TabletModPicker';
import type { TabletBase } from '../../lib/tablets';

afterEach(cleanup);
const tablet: TabletBase = {
  id: 't', name: 'T Tablet', counted: true,
  prefixes: [{ id: 'p1', text: 'Pre one', side: 'prefix', share: 1 / 7, seen: 54, estimated: false }],
  suffixes: [],
};

describe('TabletModPicker', () => {
  it('says the odds, flags a thin sample, and shows an empty side', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const { container } = render(<TabletModPicker tablet={tablet} chosen={[]} ruledOut={new Map()} onToggle={onToggle} />);
    expect(container.textContent).toMatch(/1 in 7 rolls on this side · seen 54 times/);
    expect(screen.getByText('No matches')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add Pre one' }));
    expect(onToggle).toHaveBeenCalledWith('p1');
    await user.type(screen.getByLabelText('Search tablet modifiers'), 'zzz');
    expect(screen.getAllByText('No matches')).toHaveLength(2);
  });

  it('never writes a zero share as a number', () => {
    expect(oneIn(0)).toBe('1 in —');
  });
});
