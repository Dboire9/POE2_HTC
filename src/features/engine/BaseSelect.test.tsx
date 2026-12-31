import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BaseSelect, { BaseOddsHint, baseWords } from './BaseSelect';
import type { EngineBase } from '../../lib/engine';

// A notice of the test's own: the shipped one marks categories only while it announces a game-data update.
vi.mock('../../../data/notice.json', () => ({
  default: { update: { enabled: true, id: 'test', badge: 'New', text: 'Two Hand Swords are in.', newCategories: ['TwoHand_Swords'] } },
}));

// The picker splits on ONE axis per category: attributes (armour) or spell element (wands, staves).
// Which one is decided from the suffixes actually present, not from a list of categories kept in step
// by hand — a category added to that list's blind spot would silently render raw ids at a player.
const base = (id: string, category: string, name = id): EngineBase => ({ id, name, category });

const ARMOUR: EngineBase[] = [
  base('Body_Armours_str', 'Body_Armours'),
  base('Body_Armours_int', 'Body_Armours'),
  base('Body_Armours_str_int', 'Body_Armours'),
];
const WANDS: EngineBase[] = [
  base('Wands', 'Wands', 'Acrid Wand, Attuned Wand, Critical Wand, Dueling Wand'),
  base('Wands_cold', 'Wands', 'Frigid Wand'),
  base('Wands_fire', 'Wands', 'Volatile Wand'),
  base('Wands_chaos', 'Wands', 'Primordial Wand, Withered Wand'),
];

describe('BaseSelect — spell-element variants', () => {
  const variantMenu = () => screen.getByRole('combobox', { name: /Variant/i });

  it('names the element and the real game bases behind each row', () => {
    render(<BaseSelect bases={WANDS} value="Wands_cold" onChange={vi.fn()} />);
    const menu = variantMenu();
    expect(within(menu).getByRole('option', { name: 'Cold only · Frigid Wand' })).toBeInTheDocument();
    expect(within(menu).getByRole('option', { name: 'Fire only · Volatile Wand' })).toBeInTheDocument();
    // Two bases fit; the row names both rather than picking one.
    expect(within(menu).getByRole('option', { name: 'Chaos only · Primordial Wand, Withered Wand' })).toBeInTheDocument();
  });

  // The unrestricted base is what the id `Wands` has always meant, and it leads the list because it is
  // what most bases are. Eight names do not fit a <select>, so two show and the rest are counted.
  it('leads with the unrestricted base and counts the names it cannot fit', () => {
    render(<BaseSelect bases={WANDS} value="Wands" onChange={vi.fn()} />);
    const options = within(variantMenu()).getAllByRole('option');
    expect(options[0]).toHaveTextContent('Any element · Acrid Wand, Attuned Wand +2');
    // …and the full list is still reachable rather than thrown away.
    expect(options[0]).toHaveAttribute('title', 'Acrid Wand, Attuned Wand, Critical Wand, Dueling Wand');
  });

  /**
   * Ordered by ELEMENT, not by name.
   *
   * Falling back to the attribute ranking leaves every element suffix at `indexOf` -1 — all equal — so
   * the list sorts by name and happens to put the unrestricted row first anyway. That made the
   * ordering look right while nothing chose it, and this fixture separates the two: by element the
   * order is Any, Fire, Cold, Chaos; by name it is Any, Cold ("Frigid"), Chaos ("Primordial"), Fire
   * ("Volatile").
   */
  it('orders the rows by element rather than by base name', () => {
    render(<BaseSelect bases={WANDS} value="Wands" onChange={vi.fn()} />);
    expect(within(variantMenu()).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual([
      'Wands', 'Wands_fire', 'Wands_cold', 'Wands_chaos',
    ]);
  });

  it('selects the variant the player picks', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<BaseSelect bases={WANDS} value="Wands" onChange={onChange} />);
    await user.selectOptions(variantMenu(), 'Wands_fire');
    expect(onChange).toHaveBeenCalledWith('Wands_fire');
  });

  // The other axis must be untouched: armour still reads as attributes plus a defence hint.
  it('leaves the attribute split alone', () => {
    render(<BaseSelect bases={ARMOUR} value="Body_Armours_str" onChange={vi.fn()} />);
    const menu = variantMenu();
    expect(within(menu).getByRole('option', { name: 'Str · Armour' })).toBeInTheDocument();
    expect(within(menu).getByRole('option', { name: 'Str/Int · Armour + ES' })).toBeInTheDocument();
    expect(within(menu).queryByRole('option', { name: /only/ })).toBeNull();
  });

  it('shows no variant menu for a category with one base', () => {
    render(<BaseSelect bases={[base('Amulets', 'Amulets')]} value="Amulets" onChange={vi.fn()} />);
    expect(screen.queryByRole('combobox', { name: /Variant/i })).toBeNull();
  });
});

describe('BaseSelect — what a game-data update added', () => {
  const BASES: EngineBase[] = [
    { id: 'TwoHand_Swords', name: 'TwoHand_Swords', category: 'TwoHand_Swords', oddsEstimated: true },
    { id: 'Rings', name: 'Rings', category: 'Rings' },
  ];

  // `update.newCategories` of the notice: the marks stand while it is on.
  it('marks a category the update added as new, and no other', () => {
    render(<BaseSelect bases={BASES} value="Rings" onChange={vi.fn()} />);
    const menu = screen.getByRole('combobox', { name: /Base/i });
    expect(within(menu).getByRole('option', { name: 'Two Hand Swords — new' })).toBeInTheDocument();
    expect(within(menu).getByRole('option', { name: 'Rings' })).toBeInTheDocument();
  });

  /** A chip on screen, the sentence one tap away behind its ⓘ (2026-12-15). */
  it('says the odds are estimated as soon as such a base is picked, and not on a base poe2db weighs', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<BaseOddsHint bases={BASES} value="TwoHand_Swords" />);
    expect(document.querySelector('[data-note="base-estimated"]')).toHaveTextContent(/^odds estimated$/);
    await user.click(screen.getByRole('button', { name: 'Why the odds are estimated' }));
    expect(screen.getByRole('note', { name: 'Why the odds are estimated' })).toHaveTextContent(
      'Odds on this base are estimated: poe2db has not published all of its modifier weights for this game patch yet.');
    rerender(<BaseOddsHint bases={BASES} value="Rings" />);
    expect(document.querySelector('[data-note="base-estimated"]')).toBeNull();
  });
});

describe('BaseSelect — bases that hold another number of modifiers', () => {
  const change = (prefixes: number, suffixes: number) => ({ prefixes: 3 + prefixes, suffixes: 3 + suffixes, crafted: 1, change: { prefixes, suffixes } });
  const AMULETS: EngineBase[] = [
    { ...base('Amulets_p1s5', 'Amulets', 'Tenebrous Amulet'), limits: change(-2, 2) },
    { ...base('Amulets_p2s3', 'Amulets', 'Lament Amulet, Twisted Amulet'), limits: change(-1, 0) },
    { ...base('Amulets_p4s2', 'Amulets', 'Dusk Amulet'), limits: change(1, -1) },
    base('Amulets', 'Amulets'),
  ];

  it('names each with what it holds, the usual ones first', () => {
    render(<BaseSelect bases={AMULETS} value="Amulets" onChange={vi.fn()} />);
    expect(within(screen.getByRole('combobox', { name: /Variant/i })).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Most Amulets · 3 prefixes, 3 suffixes', 'Dusk Amulet · 4 prefixes, 2 suffixes',
      'Lament Amulet or Twisted Amulet · 2 prefixes, 3 suffixes', 'Tenebrous Amulet · 1 prefix, 5 suffixes',
    ]);
  });

  it('says the base by its name on the closed line, and a usual one as before', () => {
    expect(baseWords(AMULETS, 'Amulets_p4s2')).toBe('Dusk Amulet');
    expect(baseWords(AMULETS, 'Amulets')).toBe('Amulet');
  });
});
