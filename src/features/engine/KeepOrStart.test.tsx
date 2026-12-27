import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { pickUnit } from '../../lib/currency';
import KeepOrStart, { type StartOver } from './KeepOrStart';

afterEach(cleanup);

type Bound = 'exact' | 'upper' | 'lower';
const show = (keep: [number, Bound], start: Partial<StartOver>) => {
  cleanup();
  render(<KeepOrStart keep={{ exalts: keep[0], bound: keep[1] }} start={{ working: false, baseCost: '', setBaseCost: () => undefined, ...start }} unit={pickUnit(keep[0], { chaos: 15, divine: 400 })} />);
};
const white = (exalts: number, bound: 'exact' | 'upper' = 'exact') => ({ cost: { exalts, bound } });
const side = (name: string) => screen.getByRole('group', { name });
const cheaper = (name: string) => within(side(name)).queryByText(/cheaper$/)?.textContent ?? null;
const marks = () => [cheaper('Keep this item'), cheaper('Start from white')];

describe('start over or keep going', () => {
  it('shows both costs in one unit and marks the cheaper one, by how much', () => {
    show([7_340, 'exact'], white(419));
    expect(side('Keep this item')).toHaveTextContent('7,340 ex');
    expect(side('Start from white')).toHaveTextContent('419 ex');
    expect(marks()).toEqual([null, '94% cheaper']);
    show([419, 'exact'], white(7_340));
    expect(marks()).toEqual(['94% cheaper', null]);
    show([1_000, 'exact'], white(995));
    expect(marks()).toEqual([null, 'under 1% cheaper']);
    show([1_000, 'exact'], white(1_000));
    expect(marks()).toEqual([null, null]);
  });

  it('marks neither where a bound leaves it open, and says "at least" where it does not', () => {
    // "At most 7,340" can still end under 419.
    show([7_340, 'upper'], white(419));
    expect(marks()).toEqual([null, null]);
    // "At most 9,000" from white can still end under 7,340.
    show([7_340, 'exact'], white(9_000, 'upper'));
    expect(marks()).toEqual([null, null]);
    // An item that costs at least 419 may cost more than 7,340.
    show([419, 'lower'], white(7_340));
    expect(marks()).toEqual([null, null]);
    show([7_340, 'exact'], white(419, 'upper'));
    expect(side('Start from white')).toHaveTextContent('≤ 419 ex');
    expect(marks()).toEqual([null, 'at least 94% cheaper']);
    show([7_340, 'lower'], white(419));
    expect(marks()).toEqual([null, 'at least 94% cheaper']);
    show([419, 'upper'], white(7_340));
    expect(marks()).toEqual(['at least 94% cheaper', null]);
  });

  it('says whether the white bases are counted, and holds the button on what is not a price', () => {
    show([7_340, 'exact'], white(419));
    expect(side('Start from white')).toHaveTextContent('base free');
    show([7_340, 'exact'], { ...white(419), baseCost: '5' });
    expect(side('Start from white')).toHaveTextContent('incl. bases');
    show([7_340, 'exact'], { baseCost: 'cheap', onOpen: () => undefined });
    expect(side('Start from white')).toHaveTextContent('not a price');
    expect(screen.getByRole('button', { name: 'Plan it from white' })).toBeDisabled();
  });

  it('is there before the second cost is, and says when there is none to come', () => {
    show([7_340, 'exact'], { working: true });
    expect(side('Start from white')).toHaveTextContent('working it out…');
    show([7_340, 'exact'], { working: false });
    expect(side('Start from white')).toHaveTextContent('not worked out');
    expect(marks()).toEqual([null, null]);
    expect(screen.queryByText('base free')).toBeNull();
  });
});
