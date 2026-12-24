import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../packages/engine/src/index.ts';
import { familiesOf, resolveMod } from '../../packages/engine/src/pool.ts';
import {CURATED, CURATED_TIERS, ODDS_CREDIT, WATCH_TIERS, listTablets, oddsSource, setPriceKey, ruledOutBy, searchIsLoose, summarizePlan, tradeStatsFor, watchKey, watchList, watchText, type TabletBase, spendBreakdown, plainBreakEven, standInFilters } from './tablets';
import { shareWithin } from './profit';
import listed from '../../data/tablets/trade-counts.json';
import { SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';

const data = loadPatch(SHIPPED_PATCH_DIR);
const tablets = listTablets(data);
const tablet = (id: string): TabletBase => tablets.find((t) => t.id === id)!;
const ritual = tablet('Tablets_ritual');
const overseer = tablet('Tablets_overseer');
const temple = tablet('Tablets_temple');
const irradiated = tablet('Tablets_irradiated');
const breach = tablet('Tablets_breach');

describe('the tablets the tab offers', () => {
  it('is Ritual, Overseer, Temple, Irradiated and Breach, each with the modifiers it can roll', () => {
    expect(tablets.map((t) => t.name)).toEqual(['Ritual Tablet', 'Overseer Tablet', 'Temple Tablet', 'Irradiated Tablet', 'Breach Tablet']);
    expect(ritual.prefixes).toHaveLength(13);
    expect(ritual.suffixes).toHaveLength(20);
  });

  it('gives each modifier its share of the rolls on its side, commonest first', () => {
    for (const side of [ritual.prefixes, ritual.suffixes]) {
      expect(side.reduce((s, m) => s + m.share, 0)).toBeCloseTo(1, 12);
      expect([...side].sort((a, b) => b.share - a.share)).toEqual(side);
    }
    // Bountiful is one of the four commonest prefixes (weight 1000 of 7150).
    expect(ritual.prefixes[0]!.share).toBeCloseTo(1000 / 7150, 12);
  });

  it('carries how often each modifier was actually seen, for the ones read from few sightings', () => {
    const undertaking = ritual.suffixes.find((m) => m.id === 'Tablets/MapAdditionalModifier')!;
    expect(undertaking.seen).toBe(54);
    expect(ritual.prefixes[0]!.seen).toBeGreaterThan(1000);
  });

  it('reads Irradiated, which nobody counted, wholly from the modifiers the counted tablets share', () => {
    expect(tablets.filter((t) => !t.counted)).toEqual([irradiated, breach]);
    expect(irradiated.suffixes.some((m) => m.estimated)).toBe(false);
    expect([irradiated.prefixes.length, irradiated.suffixes.length]).toEqual([13, 11]);
    const on = (t: TabletBase): string[] => [...t.prefixes, ...t.suffixes].map((m) => m.id);
    for (const t of tablets.filter((x) => x.counted)) expect(on(t), t.name).toEqual(expect.arrayContaining(on(irradiated)));
    // Same prefixes as the rest, so the same odds; fewer suffixes, so each is likelier: 750 of 2,691 against 750 of 7,491.
    expect(irradiated.prefixes).toEqual(ritual.prefixes);
    const maps = (t: TabletBase): number => t.suffixes.find((m) => m.id === 'Tablets/MapDroppedMapsIncrease')!.share;
    expect(maps(irradiated)).toBeCloseTo(750 / 2691, 12);
    expect(maps(ritual)).toBeCloseTo(750 / 7491, 12);
  });

  it('reads Breach’s own suffixes off the listings, on the scale its known ones set', () => {
    const t = listed.tablets.Tablets_breach;
    const weight = (id: string): number => resolveMod(data, id).tiers[0]!.weight;
    const known = Object.entries(t.known);
    const perUnit = known.reduce((n, [, matched]) => n + matched, 0) / known.reduce((n, [id]) => n + weight(id), 0);
    // The known ones agree with each other: that is what makes the rest readable.
    for (const [id, matched] of known) expect(Math.abs(matched / (weight(id) * perUnit) - 1), id).toBeLessThan(0.05);
    const near = (w: number): number => listed.ladder.reduce((a, b) => (Math.abs(Math.log(w / b)) < Math.abs(Math.log(w / a)) ? b : a));
    for (const [id, { matched, weight: said }] of Object.entries(t.weights)) {
      expect(near(matched / perUnit), id).toBe(said);
      expect(weight(id), id).toBe(said);
    }
    // Exactly the ones no roll was recorded of: a missing one would have shipped with no odds at all.
    expect(breach.suffixes.filter((m) => m.estimated).map((m) => m.id).sort()).toEqual(Object.keys(t.weights).sort());
    expect([...breach.prefixes, ...breach.suffixes].filter((m) => m.seen === 0).every((m) => m.estimated)).toBe(true);
    expect(breach.prefixes).toEqual(ritual.prefixes);
  });

  it('says where the odds come from, and that nobody rolled that very tablet when nobody did', () => {
    expect(oddsSource(ritual)).toBe('The game publishes no odds for tablet modifiers. These are read from the rolls Morce Faster recorded.');
    expect(oddsSource(irradiated)).toMatch(/no recorded rolls of the Irradiated Tablet.*Ritual, Overseer and Temple Tablets.*Morce Faster/);
    expect(oddsSource(irradiated)).not.toMatch(/listed for sale/);
    expect(oddsSource(breach)).toMatch(/no recorded rolls of the Breach Tablet.*Morce Faster.*The 7 marked “estimated”.*listed for sale/);
  });

  it('credits the rolling data it rests on', () => {
    expect(ODDS_CREDIT.who).toBe('Morce Faster');
    expect(ODDS_CREDIT.rolls).toBe(19_147);
  });
});

describe('what one pick rules out', () => {
  it('rules out the same family on the OTHER side — the three tablet pairs', () => {
    const out = ruledOutBy(data, ['Tablets/MapAdditionalEssence']);
    expect(out.has('Tablets/MapAdditionalEssenceChance')).toBe(true);
    expect(out.get('Tablets/MapAdditionalEssenceChance')).toMatch(/one of these at a time/);
    expect(out.has('Tablets/MapDroppedGoldIncrease')).toBe(false);
  });

  it('rules out the same family on the same side, and never the pick itself', () => {
    const out = ruledOutBy(data, ['Tablets/MapAdditionalShrineChance']);
    expect(out.has('Tablets/MapAdditionalShrine')).toBe(true);
    expect(out.has('Tablets/MapAdditionalShrineChance')).toBe(false);
  });
});

describe('the valuable list', () => {
  const curated = CURATED_TIERS.flatMap((tier) => CURATED.tiers[tier]);
  const ids = (e: { mods: readonly { id: string }[] }): string => e.mods.map((m) => m.id).join(' + ');
  const shown = (t: TabletBase, targets: readonly string[] = []): string[] => watchList(t, targets).map(ids);

  it('names each modifier by id AND by what it reads in game, and the two agree', () => {
    // The ids are the game's internal names and can mislead — RitualMagicMonsters is the one that reads
    // "chance to be Rare" — so whoever edits the list writes both, and this holds them together.
    for (const e of curated) for (const m of e.mods) expect(resolveMod(data, m.id).text, m.id).toBe(m.reads);
  });

  it('prices only values a modifier can roll', () => {
    for (const e of curated) {
      for (const m of e.mods) {
        if (m.min === undefined && m.max === undefined) continue;
        const [lo, hi] = resolveMod(data, m.id).tiers[0]!.ranges[0]! as [number, number];
        expect(m.min ?? lo, m.id).toBeGreaterThanOrEqual(lo);
        expect(m.max ?? hi, m.id).toBeLessThanOrEqual(hi);
        expect(m.min ?? lo, m.id).toBeLessThanOrEqual(m.max ?? hi);
      }
    }
  });

  it('lists each set once per tablet, and only sets that tablet can hold', () => {
    for (const t of tablets) {
      const keys = curated.filter((e) => e.tablets.includes(t.id)).map((e) => watchKey(e.mods).sort().join(' + '));
      expect(new Set(keys).size, t.name).toBe(keys.length);
    }
    for (const e of curated) {
      expect(e.tablets.length, ids(e)).toBeGreaterThan(0);
      const families = e.mods.flatMap((m) => familiesOf(resolveMod(data, m.id)));
      expect(new Set(families).size, `${ids(e)} repeats a family`).toBe(families.length);
      for (const id of e.tablets) {
        const t = tablet(id);
        const on = (side: TabletBase['prefixes']): number => e.mods.filter((m) => side.some((x) => x.id === m.id)).length;
        expect(on(t.prefixes) + on(t.suffixes), `${t.name} cannot roll ${ids(e)}`).toBe(e.mods.length);
        expect(Math.max(on(t.prefixes), on(t.suffixes)), `${ids(e)} overfills a side`).toBeLessThanOrEqual(2);
      }
    }
  });

  it('shows each tablet the sets priced for it, best tier first', () => {
    // The same set sells differently per tablet: Unique Monsters alone is ~5 div on a Temple tablet and
    // ~5 chaos on the other two.
    const tierOf = (t: TabletBase, key: string) => watchList(t, []).find((e) => ids(e) === key)?.tier;
    expect(tierOf(temple, 'Tablets/MapAdditionalUniqueMonsterModifier')).toBe('jackpot');
    expect(tierOf(ritual, 'Tablets/MapAdditionalUniqueMonsterModifier')).toBe('good');
    // The reroll is a Ritual modifier; nothing about it reaches the other two.
    expect(shown(overseer).some((k) => k.includes('RitualAdditionalReroll'))).toBe(false);
    expect(watchList(ritual, []).filter((e) => e.tier === 'superJackpot')).toHaveLength(3);
    for (const t of tablets) {
      const order = watchList(t, []).map((e) => WATCH_TIERS.indexOf(e.tier));
      expect(order).toEqual([...order].sort((a, b) => a - b));
    }
    expect(tablets.map((t) => watchList(t, []).length)).toEqual([7, 17, 25, 0, 0]);
  });

  it('keeps the value a set was priced at', () => {
    const three = watchList(ritual, []).find((e) => e.tier === 'superJackpot' && e.mods.length === 1)!;
    expect(three.mods).toEqual([{ id: 'Tablets/RitualAdditionalReroll', min: 3, max: 3 }]);
    expect(watchText(resolveMod(data, 'Tablets/RitualAdditionalReroll').text!, three.mods[0]!))
      .toBe('Ritual Altars in Map allow rerolling Favours 3 additional times');
    expect(watchText('Map has # additional random Modifiers', { id: 'x', min: 1, max: 2 })).toBe('Map has 1–2 additional random Modifiers');
  });

  it('leaves out a set made only of what the player asked for, and nothing else', () => {
    const asked = ['Tablets/MapAdditionalUniqueMonsterModifier'];
    expect(shown(ritual, asked)).toEqual(shown(ritual).filter((k) => k !== 'Tablets/MapAdditionalUniqueMonsterModifier'));
  });
});

describe('the trade searches', () => {
  it('gives a search the ids for every modifier it knows, and skips what it does not', () => {
    const stats = tradeStatsFor(['Tablets/MapDroppedGoldIncrease', 'not-a-mod']);
    expect(stats).toHaveLength(1);
    expect(stats[0]!.ids.every((id) => id.startsWith('explicit.stat_'))).toBe(true);
  });

  it('says when a search would also list a near-identical modifier', () => {
    expect(searchIsLoose(['Tablets/MapDroppedGoldIncrease'])).toBe(true); // two spellings share the id set
    expect(searchIsLoose(['Tablets/RitualOmenChance'])).toBe(false);
  });
});

describe('reading a craft as an investment', () => {
  const pct = Array.from({ length: 101 }, (_, p) => p * 10); // p-th percentile = 10p

  it('says how often a craft finishes within a budget', () => {
    expect(shareWithin(pct, 500)).toBe(0.5);
    expect(shareWithin(pct, 505)).toBe(0.5);
    expect(shareWithin(pct, -1)).toBe(0);
    expect(shareWithin(pct, 1e9)).toBe(1);
  });

});

describe('saying how a plan works', () => {
  it('names the strategy from what the plan plays, counting the tablet you start from', () => {
    const fresh = summarizePlan({ restart: 71, transmute: 72, augment: 3.2, regal: 1, exalt: 2 });
    expect(fresh.strategy).toBe('fresh');
    expect(fresh.uses[0]).toEqual({ name: 'plain tablets', perCraft: 72 });
    expect(fresh.uses.find((u) => u.name.startsWith('Regal'))).toEqual({ name: 'Regal Orb', perCraft: 1 });
    expect(summarizePlan({ transmute: 1, regal: 1, chaos: 14 }).strategy).toBe('chaos');
    expect(summarizePlan({ restart: 5, chaos: 9, transmute: 6 }).strategy).toBe('mixed');
    expect(summarizePlan({ transmute: 1, augment: 1, regal: 1, exalt: 1 }).strategy).toBe('direct');
  });
});

describe('where a craft’s spend goes', () => {
  const move = (label: string, count: number, each: number) => ({ label, count, spent: count * each });

  it('adds up to exactly what the verdict spends, omens and the Exalts that fill the finished tablet included', () => {
    // 57 fresh starts and one sale on the way: 59 plain tablets. An omened Exalt is billed with its omen: billed as
    // a bare one, the rest had landed on "filling the finished tablet", 41 Exalts of it (2026-12-22).
    const spendByMove = [
      move('Transmute', 57, 1.25), move('Regal', 57, 2.3), move('Exalt', 90, 1), move('Exalt (Sinistral)', 4, 12), move('Chaos', 27, 63),
      move('Start over with a new base', 58, 130),
    ];
    const plain = 130;
    const meanCost = spendByMove.reduce((n, m) => n + m.spent, 0) + 2;
    const lines = spendBreakdown({ movesPerCraft: { exalt: 94, restart: 57, sell: 1 }, meanCost, spendByMove }, plain, 1);
    expect(lines.reduce((n, l) => n + l.total, 0)).toBeCloseTo(plain + meanCost, 9);
    expect(lines.find((l) => l.name === 'plain tablets')).toMatchObject({ count: 59, each: 130 });
    expect(lines.find((l) => l.name === 'Exalted Orbs filling the finished tablet')!.count).toBeCloseTo(2, 9);
    expect(lines.find((l) => l.name === 'Exalted Orbs (Sinistral)')).toMatchObject({ count: 4, each: 12 });
    expect(lines.find((l) => l.name === 'Chaos Orbs')).toMatchObject({ count: 27, each: 63 });
    // Dearest first.
    expect(lines.map((l) => l.total)).toEqual([...lines.map((l) => l.total)].sort((x, y) => y - x));
  });

  it('names one of something in the singular, and leaves out what was never used', () => {
    const lines = spendBreakdown({ movesPerCraft: { regal: 1 }, meanCost: 2.3, spendByMove: [move('Regal', 1, 2.3)] }, 10, 1);
    expect(lines.map((l) => l.name)).toEqual(['plain tablet', 'Regal Orb']);
    const alch = spendBreakdown({ movesPerCraft: { alchemy: 3 }, meanCost: 3.6, spendByMove: [move('Alchemy', 3, 1.2)] }, 10, 1);
    expect(alch.map((l) => l.name)).toEqual(['plain tablet', 'Orbs of Alchemy']);
    expect(summarizePlan({ alchemy: 3 }).uses.map((u) => u.name)).toEqual(['Orbs of Alchemy', 'plain tablet']);
  });
});

describe('the dearest plain tablet a craft still pays at', () => {
  const lines = [
    { name: 'plain tablets', count: 50, each: 2, total: 100, plain: true as const },
    { name: 'Chaos Orbs', count: 20, each: 1, total: 20 },
  ];

  it('is where the spend, held to this plan, meets what the craft brings back', () => {
    // 50 plain tablets and 20 of orbs, against 170 back: (170 − 20) / 50 = 3 a tablet.
    expect(plainBreakEven(lines, 170)).toBe(3);
  });

  it('sits on the side the verdict is on, when the verdict’s average is not the lines’', () => {
    // The lines come to 120; the solver's own average is 110. At 115 back the craft pays, at the price typed too.
    expect(plainBreakEven(lines, 115, 110)).toBeGreaterThan(2);
    expect(plainBreakEven(lines, 105, 110)).toBeLessThan(2);
  });

  it('is none when the orbs alone cost more than the craft brings back', () => {
    expect(plainBreakEven(lines, 15)).toBeUndefined();
  });
});

describe('missed tablets sold back', () => {
  // 57 misses and one set sold: plain tablets 130, a miss fetches 40, so the replay billed 57 × 90 + 1 × 130.
  const spendByMove = [
    { label: 'Transmute', count: 59, spent: 59 },
    { label: 'Start over with a new base', count: 57, spent: 57 * 90 },
    { label: 'Start over with a new base', count: 1, spent: 130 },
  ];
  const meanCost = 59 + 57 * 90 + 130;
  const lines = spendBreakdown({ movesPerCraft: { restart: 57, sell: 1, transmute: 59 }, meanCost, spendByMove }, 130, 1, 'plain', 40);

  it('shows the tablets at their price and what the misses brought back, adding up exactly', () => {
    expect(lines.find((l) => l.plain)).toMatchObject({ count: 59, each: 130 });
    expect(lines.find((l) => l.back)).toMatchObject({ name: 'Sold back: missed plain tablets', count: 57, each: -40, total: -2280 });
    expect(lines.reduce((n, l) => n + l.total, 0)).toBeCloseTo(130 + meanCost, 9);
    // Nothing left over to be mistaken for filling Exalts.
    expect(lines).toHaveLength(3);
  });

  it('finds the dearest plain tablet with the misses counted, above what a miss fetches and under it', () => {
    // Orbs 59. At price p ≥ 40: 59p − 2280 + 59 = income. Under 40 a miss only fetches p back: 2p + 59 = income.
    expect(plainBreakEven(lines, 59 * 100 - 2280 + 59)).toBeCloseTo(100, 9);
    expect(plainBreakEven(lines, 2 * 25 + 59)).toBeCloseTo(25, 9);
  });
});

describe('searching for a Magic tablet already rolled', () => {
  it('asks what the trade site answers: at most one empty slot on the OTHER side', () => {
    // Checked on the site (2026-09-23): empty SUFFIX ≤ 1 lists prefix-only Magic tablets, and
    // empty PREFIX ≤ 1 suffix-only ones.
    expect(standInFilters({ side: 'prefix', worth: 1 })).toEqual([
      { id: 'pseudo.pseudo_number_of_empty_suffix_mods', value: { max: 1 }, disabled: false },
    ]);
    expect(standInFilters({ side: 'suffix', worth: 1 })).toEqual([
      { id: 'pseudo.pseudo_number_of_empty_prefix_mods', value: { max: 1 }, disabled: false },
    ]);
  });
});

describe('a watch list the player changed', () => {
  const tablets = listTablets(loadPatch(SHIPPED_PATCH_DIR));
  const ritual = tablets.find((t) => t.id === 'Tablets_ritual')!;
  const omen = [{ id: 'Tablets/RitualOmenChance' }];
  const unique = [{ id: 'Tablets/MapAdditionalUniqueMonsterModifier' }];
  const key = (mods: readonly { id: string }[]) => setPriceKey(ritual.id, mods);

  it('puts the player’s own sets first, as theirs, and leaves out the curated ones they hid', () => {
    const mine = [[{ id: 'Tablets/MapPackSizeIncrease' }, { id: 'Tablets/RitualTributeIncrease' }]];
    const list = watchList(ritual, [], { mine, hidden: new Set([key(unique)]) });
    expect(list[0]).toEqual({ mods: mine[0], tier: 'yours' });
    expect(list.some((e) => key(e.mods) === key(unique))).toBe(false);
    expect(list.some((e) => key(e.mods) === key(omen))).toBe(true);
  });

  it('lists a curated set the player also added once, as theirs', () => {
    const list = watchList(ritual, [], { mine: [omen], hidden: new Set() });
    expect(list.filter((e) => key(e.mods) === key(omen)).map((e) => e.tier)).toEqual(['yours']);
  });
});

