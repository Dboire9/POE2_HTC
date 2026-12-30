import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ModPicker, { type ModPickerProps } from './ModPicker';
import type { EngineMod } from '../../lib/engine';
import type { PatchData } from '../../../packages/engine/src/types.ts';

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

describe('ModPicker — what the row says about a modifier', () => {
  // `p`'s weight was never published (kept at the placeholder); `h`'s was estimated, which is not the same.
  const data = {
    patch: '9.9.9',
    mods: new Map([
      ['p', { tiers: [{ weightSource: 'placeholder:no-counterpart' }] }],
      ['h', { tiers: [{ weightSource: 'inferred:0.5.0' }] }],
    ]),
  } as unknown as PatchData;

  it('marks a modifier whose own weight nobody has published, with why behind the ⓘ', async () => {
    const user = userEvent.setup();
    show({ data });
    const row = screen.getByRole('button', { name: 'Add Fire Damage' });
    expect(document.getElementById(row.getAttribute('aria-describedby')!)).toHaveTextContent('odds unknown');
    expect(screen.getAllByText('odds unknown')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'About the odds of Fire Damage' }));
    expect(screen.getByRole('note', { name: 'About the odds of Fire Damage' }))
      .toHaveTextContent('Nobody has published this modifier’s weight for 9.9.9 yet');
  });

  it('marks one already on the item held, in the row’s name too', () => {
    show({ onItem: new Set(['p']) });
    expect(screen.getByRole('button', { name: 'Add Fire Damage, on your item' })).toHaveTextContent('on your item');
  });
});

describe('ModPicker: any elemental resistance', () => {
  const res = (el: string, ilvls: readonly number[]) => ({ ...mod(el, `+#% to ${el} Resistance`, 'suffix', ilvls), family: `${el}Resistance` });
  // At item level 13 Fire rolls its second tier, Cold and Lightning only their last.
  const three = [res('Fire', [40, 12, 1]), res('Cold', [40, 14, 1]), res('Lightning', [40, 15, 1])];
  const lists = { prefixes: [P], suffixes: [S, ...three] };
  const NAME = 'Any elemental resistance Fire, Cold or Lightning';

  it('adds the three in one press, at the best tier all of them can roll', async () => {
    const user = userEvent.setup();
    const onAddAnyOf = vi.fn();
    show({ lists, side: 'suffix', level: 13, onAddAnyOf });
    await user.click(screen.getByRole('button', { name: NAME }));
    expect(onAddAnyOf).toHaveBeenCalledWith(three, 3);
  });

  it('is not offered where one orb adds one modifier', () => {
    show({ lists, side: 'suffix' });
    expect(screen.queryByRole('button', { name: NAME })).toBeNull();
  });
  it('is not offered once one of the three is chosen', () => {
    show({ lists: { prefixes: [], suffixes: three.slice(1) }, side: 'suffix', onAddAnyOf: vi.fn() });
    expect(screen.queryByRole('button', { name: NAME })).toBeNull();
  });

  it('is found from the other side, under its heading, and says once why it is out', async () => {
    const user = userEvent.setup();
    show({ lists, side: 'prefix', onAddAnyOf: vi.fn(), blockFor: (m) => (m.type === 'suffix' ? 'This side is full (max 3)' : null) });
    expect(screen.queryByRole('button', { name: NAME })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Search modifiers' }), 'elemental');
    expect(screen.getByRole('heading', { name: 'Suffixes' })).toBeInTheDocument();
    expect(screen.queryByText('No matches')).toBeNull();
    const row = screen.getByRole('button', { name: NAME });
    expect(row).toBeDisabled();
    expect(document.getElementById(row.getAttribute('aria-describedby')!)).toHaveTextContent('This side is full (max 3)');
  });
});
