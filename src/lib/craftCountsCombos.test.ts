import { describe, expect, it } from 'vitest';
import { combosOf, coresOf } from './craftCountsCombos';
import type { Craft, Wanted } from './craftCountsReport';

const SUFFIXES = 'STUV';
const mod = (words: string, tier = 1, from: Wanted['from'] = 'Rolled'): Wanted => ({ id: `${from}${words}`, words, tier, from, side: SUFFIXES.includes(words) ? 'suffix' : 'prefix', label: `${words} (T${tier})` });
/** "A B|C": A, and B or C. */
const craft = (base: string, slots: string, count = 1, outcome = 'solved'): Craft =>
  ({ base, outcome, count, slots: slots.split(' ').map((s) => s.split('|').map((w) => mod(w))) });
/** Two kinds of Boots are one item. */
const itemOf = (base: string): string => base.split('_')[0]!;
const combos = (...crafts: Craft[]): string[] => combosOf(crafts, itemOf).map((c) => `${c.item} ${c.parts.map((p) => p.words).join('+')} ${c.count}`);
const cores = (...crafts: Craft[]): string[] => coresOf(crafts, itemOf).map((c) => `${c.item} ${c.parts.map((p) => p.words).join('+')} ${c.count}/${c.of}`);

describe('a combination', () => {
  it('is the modifiers on a kind of item, whatever the order, the base, the ending, the tier or the source', () => {
    const other: Craft = { ...craft('Boots_dex', 'A S'), slots: [[mod('S', 3)], [mod('A', 2, 'Essence')]] };
    expect(combos(craft('Boots_str', 'S A', 2), other, craft('Boots_str', 'A S', 1, 'ranout'), craft('Rings', 'A S'))).toEqual(['Boots A+S 4', 'Rings A+S 1']);
  });

  it('lists prefixes first, and keeps a choice as one position', () => {
    expect(combos(craft('Rings', 'S B|A'))).toEqual(['Rings A or B+S 1']);
    expect(combos(craft('Rings', 'A|B S'), craft('Rings', 'A S'))).toHaveLength(2);
  });

  it('is two modifiers or more', () => {
    expect(combos(craft('Rings', 'A', 9), craft('Rings', 'A|B', 9))).toEqual([]);
  });

  it('comes most wanted first, and of equals the longer one', () => {
    expect(combos(craft('Rings', 'A B', 2), craft('Rings', 'A B S', 2), craft('Rings', 'A S', 3))).toEqual(['Rings A+S 3', 'Rings A+B+S 2', 'Rings A+B 2']);
  });
});

describe('what combinations share', () => {
  it('finds the modifiers different combinations of one item have in common', () => {
    expect(cores(craft('Rings', 'A S T'), craft('Rings', 'A S U'), craft('Rings', 'B V'))).toEqual(['Rings A+S 2/3']);
    expect(cores(craft('Rings', 'A S T'), craft('Belts', 'A S U'))).toEqual([]);
  });

  it('says the longest group when a shorter one is in exactly the same crafts, both when it is in more', () => {
    expect(cores(craft('Rings', 'A B S T'), craft('Rings', 'A B S U'))).toEqual(['Rings A+B+S 2/2']);
    expect(cores(craft('Rings', 'A B S T'), craft('Rings', 'A B S U'), craft('Rings', 'A B V'))).toEqual(['Rings A+B+S 2/3', 'Rings A+B 3/3']);
  });

  it('does not repeat a combination that nothing else holds', () => {
    expect(cores(craft('Rings', 'A S', 5), craft('Rings', 'B T', 5))).toEqual([]);
    expect(cores(craft('Rings', 'A S', 5), craft('Rings', 'A S T', 1))).toEqual(['Rings A+S 6/6']);
  });

  it('never pairs two choices for one position, and says what comes besides', () => {
    const shared = coresOf([craft('Rings', 'A|B S', 2), craft('Rings', 'A|B S T', 3)], itemOf);
    expect(shared.map((c) => c.parts.map((p) => p.words).join('+')).sort()).toEqual(['A+S', 'B+S']);
    expect(shared.find((c) => c.parts[0]!.words === 'A')!.besides).toEqual([['B', 5], ['T', 3]]);
  });

  it('stays quick on the biggest craft the server takes', () => {
    const big = Array.from({ length: 8 }, (_, i) => `${i}a|${i}b|${i}c`).join(' ');
    const began = performance.now();
    coresOf(Array.from({ length: 40 }, (_, i) => craft('Rings', `${big}x${i}`)), itemOf);
    expect(performance.now() - began).toBeLessThan(5000);
  });
});
