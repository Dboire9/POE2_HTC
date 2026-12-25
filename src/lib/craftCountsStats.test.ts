import { describe, expect, it } from 'vitest';
import type { Craft, Run, Totals, Wanted } from './craftCountsReport';
import { atLeast, craftKey, findingsOf, pairsOf, splitOf, tally, wentUp } from './craftCountsStats';

const mod = (words: string, tier = 1): Wanted => ({ id: words, words, side: 'prefix', tier, from: 'Rolled', label: `${words} (T${tier})` });
const craft = (base: string, outcome: string, count: number, slots: Wanted[][] = [[mod('Mana')]]): Craft => ({ base, outcome, count, slots });
const totals = (wanted: Craft[], over: Partial<Totals> = {}): Totals => {
  const crafts = wanted.reduce((n, c) => n + c.count, 0);
  return {
    crafts, wanted, unknown: 0, runs: [], uses: [], sizes: [{ cost: 'none', time: 'under 1 s', count: crafts }],
    ends: wanted.map((c) => ({ tab: 'plan', outcome: c.outcome, count: c.count })), bases: wanted.map((c) => ({ base: c.base, band: '82+', count: c.count })), ...over,
  };
};
const none = totals([]);
const texts = (now: Totals, ready = none, before: Totals | null = null): string[] => findingsOf(now, ready, before, 'the 7 days before').map((f) => f.text);

describe('the figures', () => {
  it('sorts endings into an exact cost, a bound and no answer', () => {
    const ends = ['solved', 'bound', 'ranout', 'toomany', 'impossible', 'failed', 'cancelled'].map((outcome) => ({ outcome, count: 2 }));
    expect(splitOf(ends)).toEqual({ exact: 2, bound: 2, none: 10 });
  });

  it('counts a craft once for a name it holds twice', () => {
    expect(tally([craft('Rings', 'solved', 3, [[mod('Mana', 1), mod('Mana', 2)]])], (c) => c.slots.flat().map((m) => m.words))).toEqual([['Mana', 3]]);
  });

  it('pairs what is wanted together, not two choices for one place', () => {
    expect(pairsOf(craft('Rings', 'solved', 1, [[mod('B'), mod('C')], [mod('A')]])).sort()).toEqual(['A + B', 'A + C']);
  });

  it('tells crafts apart by base and tier, not by ending', () => {
    expect(craftKey(craft('Rings', 'solved', 1))).toBe(craftKey(craft('Rings', 'ranout', 1)));
    expect(craftKey(craft('Rings', 'solved', 1))).not.toBe(craftKey(craft('Belts', 'solved', 1)));
    expect(craftKey(craft('Rings', 'solved', 1, [[mod('Mana', 2)]]))).not.toBe(craftKey(craft('Rings', 'solved', 1)));
  });

  // Wilson's interval, against values worked out by hand from its formula.
  it('knows how little a small count proves', () => {
    expect(atLeast(5, 10)).toBeCloseTo(0.2366, 4);
    expect(atLeast(500, 1000)).toBeCloseTo(0.4691, 4);
    expect(atLeast(0, 0)).toBe(0);
    expect(wentUp(6, 20, 3, 20)).toBe(false);
    expect(wentUp(60, 200, 30, 200)).toBe(true);
    expect(wentUp(30, 200, 60, 200)).toBe(false);
    expect(wentUp(5, 5, 0, 0)).toBe(false);
  });
});

describe('what stands out', () => {
  it('concludes nothing from a few crafts, but an error is said at any count', () => {
    expect(texts(totals([craft('Rings', 'ranout', 29)]))).toEqual([]);
    expect(texts(totals([craft('Rings', 'failed', 1)]))).toEqual(['1 craft ended in an error.']);
  });

  it('names the base that fails more than the others, and none when they fail alike', () => {
    const one = totals([craft('Rings', 'solved', 90), craft('Rings', 'ranout', 10), craft('Bows', 'solved', 10), craft('Bows', 'ranout', 10)]);
    expect(texts(one)).toContain('Bows: 50% end without an answer.');
    expect(texts(one).some((t) => t.startsWith('Rings:'))).toBe(false);
    const alike = totals([craft('Rings', 'solved', 80), craft('Rings', 'ranout', 20), craft('Bows', 'solved', 15), craft('Bows', 'ranout', 5)]);
    expect(texts(alike).some((t) => t.includes('without an answer'))).toBe(false);
    // Nine of nine is worse than the rest, and still only nine.
    expect(texts(totals([craft('Rings', 'solved', 90), craft('Bows', 'ranout', 9)])).some((t) => t.startsWith('Bows'))).toBe(false);
  });

  it('calls a bound an answer', () => {
    expect(texts(totals([craft('Rings', 'solved', 90), craft('Bows', 'bound', 30)])).some((t) => t.includes('without an answer'))).toBe(false);
  });

  it('says what is slow, and on which base', () => {
    const run = (base: string, time: string, count: number): Run => ({ ...craft(base, 'solved', count), cost: 'none', time });
    const now = totals([craft('Rings', 'solved', 80), craft('Bows', 'solved', 20)], {
      sizes: [{ cost: 'none', time: '1 to 5 s', count: 80 }, { cost: 'none', time: '5 to 30 s', count: 20 }],
      runs: [run('Rings', '1 to 5 s', 80), run('Bows', '5 to 30 s', 20)],
    });
    expect(texts(now)).toEqual(expect.arrayContaining(['20% of crafts take over 5 seconds.', 'Bows: 100% take over 5 seconds.']));
  });

  it('says a base is asked for more than before past what chance does', () => {
    const before = totals([craft('Rings', 'solved', 90), craft('Bows', 'solved', 10)]);
    expect(texts(totals([craft('Rings', 'solved', 70), craft('Bows', 'solved', 30)]), none, before)).toContain('Bows are asked for more than before.');
    expect(texts(totals([craft('Rings', 'solved', 87), craft('Bows', 'solved', 13)]), none, before).some((t) => t.includes('more than before'))).toBe(false);
    // Twice as many crafts in all, in the same shares, is not more of one base.
    expect(texts(totals([craft('Rings', 'solved', 180), craft('Bows', 'solved', 20)]), none, before).some((t) => t.includes('more than before'))).toBe(false);
  });

  it('says where half of the crafts go, the most wanted and the tier', () => {
    const now = totals([craft('Rings', 'solved', 60), craft('Bows', 'solved', 20, [[mod('Life', 2)]]), craft('Belts', 'solved', 20, [[mod('Life', 3)]])]);
    const said = texts(now, totals([craft('Rings', 'solved', 50)]));
    expect(said).toEqual([
      'Half of all crafts are on one base: Rings.', 'The most wanted modifier is Mana.', '60% of modifiers are asked for at tier 1, the best.',
      '33% of answers are for a ready-made craft.',
    ]);
  });

  it('says the most wanted combination, and what an item is built around, once enough ask for it', () => {
    const now = totals([craft('Rings', 'solved', 40)]);
    const parts = [{ words: 'Life', side: 'prefix' }, { words: 'Strength', side: 'suffix' }] as const;
    const said = (top: number, core: number): string[] => findingsOf(now, none, null, '', { key: '', item: 'Rings', parts, crafts: [], count: top }, { item: 'Boots', parts, count: core, of: 30, besides: [] }).map((f) => f.text);
    expect(said(3, 10)).toEqual(expect.arrayContaining(['The most wanted combination: Rings with Life + Strength.', 'Boots are most often built around Life + Strength.']));
    expect(said(2, 9).some((t) => t.includes('Life'))).toBe(false);
  });

  it('puts what to fix before what to know', () => {
    const f = findingsOf(totals([craft('Rings', 'solved', 60), craft('Bows', 'impossible', 20), craft('Belts', 'cancelled', 20), craft('Boots', 'toomany', 25)]), none, null, '');
    const kinds = f.map((x) => x.fix === true);
    expect(kinds).toEqual([...kinds].sort((a, b) => Number(b) - Number(a)));
    expect(f.map((x) => x.text)).toEqual(expect.arrayContaining(['16% ask for something that can’t be made.', '16% are cancelled before the answer.', '20% name more modifiers than the solver takes.']));
  });
});
