import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ModPicker, { type ModPickerProps } from './ModPicker';
import type { EngineMod } from '../../lib/engine';

const mod = (id: string, text: string, type: 'prefix' | 'suffix', ilvls: readonly number[]): EngineMod => ({
  id, text, type, family: id, source: 'normal',
  tiers: ilvls.map((ilvl, i) => ({ display: i + 1, name: `t${i}`, ilvl, label: '', range: '', values: [] })),
});
const P = mod('p', 'Fire Damage', 'prefix', [80, 40, 1]);
const HIGH = mod('h', 'Deep Damage', 'prefix', [75]);
const S = mod('s', 'Fire Resistance', 'suffix', [1]);

const show = (over: Partial<ModPickerProps> = {}) => {
  const props: ModPickerProps = {
    lists: { prefixes: [P, HIGH], suffixes: [S] }, side: 'prefix', level: 50,
    blockFor: () => null, onAdd: vi.fn(), onClose: vi.fn(), spare: { block: null, onAdd: vi.fn() }, ...over,
  };
  render(<ModPicker {...props} />);
  return props;
};

describe('ModPicker', () => {
  it('opens on its search box, one side’s modifiers and “Any prefix will do”', () => {
    show();
    expect(screen.getByRole('textbox', { name: 'Search modifiers' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Add Fire Resistance' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Any prefix will do' })).toBeInTheDocument();
  });

  it('adds at the best tier the item level can roll', async () => {
    const user = userEvent.setup();
    const { onAdd } = show();
    await user.click(screen.getByRole('button', { name: 'Add Fire Damage' }));
    expect(onAdd).toHaveBeenCalledWith(P, 2);
  });

  it('says in words why a modifier the item level cannot roll is out', () => {
    show();
    const row = screen.getByRole('button', { name: 'Add Deep Damage' });
    expect(row).toBeDisabled();
    expect(document.getElementById(row.getAttribute('aria-describedby')!)).toHaveTextContent('Needs item level 75');
  });

  it('searches both sides, the other under its own heading, and drops the “Any” row', async () => {
    const user = userEvent.setup();
    show();
    await user.type(screen.getByRole('textbox', { name: 'Search modifiers' }), 'fire');
    expect(screen.getByRole('heading', { name: 'Suffixes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Fire Resistance' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Any prefix will do' })).toBeNull();
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    const { onClose } = show();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
