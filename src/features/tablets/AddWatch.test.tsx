import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AddWatch } from './AddWatch';
import type { TabletBase } from '../../lib/tablets';

afterEach(cleanup);
const tablet: TabletBase = {
  id: 't', name: 'T Tablet', counted: true,
  prefixes: [{ id: 'p1', text: 'Pre one', side: 'prefix', share: 0.5, seen: 200, estimated: false }],
  suffixes: [{ id: 's1', text: 'Suf one', side: 'suffix', share: 0.5, seen: 200, estimated: false }],
};

describe('AddWatch', () => {
  it('offers nothing crafted for, adds one or two modifiers, then resets', async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    render(<AddWatch tablet={tablet} chosen={[]} onAdd={onAdd} />);
    const add = screen.getByRole('button', { name: 'Add to the list' });
    expect(add).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('A modifier to watch for'), 'p1');
    await user.selectOptions(screen.getByLabelText('And a second one, on the tablet with it'), 's1');
    await user.click(add);
    expect(onAdd).toHaveBeenCalledWith([{ id: 'p1' }, { id: 's1' }]);
    expect(add).toBeDisabled();
  });

  it('adds a modifier picked twice only once, and leaves out the chosen ones', async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    render(<AddWatch tablet={tablet} chosen={['s1']} onAdd={onAdd} />);
    expect(screen.queryByRole('option', { name: 'Suf one' })).toBeNull();
    await user.selectOptions(screen.getByLabelText('A modifier to watch for'), 'p1');
    await user.selectOptions(screen.getByLabelText('And a second one, on the tablet with it'), 'p1');
    await user.click(screen.getByRole('button', { name: 'Add to the list' }));
    expect(onAdd).toHaveBeenCalledWith([{ id: 'p1' }]);
  });
});
