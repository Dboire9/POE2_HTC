import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { listMods } from './engine.ts';
import type { EngineMethodResult, Method, TargetInput } from './engineTypes.ts';
import { neverFinishes } from './methodWords.ts';
import { runSolve, type SolveProgress } from './solve.ts';
import { FIRST_MOVES_MAX, RULE_CAP } from '../../packages/optimizer/src/markovMethodFirstMoves.ts';

// "Check my method" end to end through `runSolve`, as the worker runs it: a Plan-tab solve first, then the
// method request handing back its table, so the best plan is not solved again. On the frozen sheet.

const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
const mods = listMods(eng.data, 'Wands');
const any = (id: string): TargetInput => {
  const m = [...mods.prefixes, ...mods.suffixes].find((x) => x.id === id)!;
  return { modId: id, tierDisplay: m.tiers.length };
};
const targets = [any('Wands/IncreasedMana'), any('Wands/WeaponSpellDamage'), any('Wands/Intelligence')];
const from = { baseId: 'Wands', level: 82 };
const lab = runSolve(eng, { kind: 'lab', from, targets, baseCost: 1 });
const best = { routes: lab.markov.routes!, bound: lab.markov.bound };

/** Up the rarities, bin a Magic item that misses, clean or bin a Rare. */
const expert: Method = {
  rules: [
    { when: [{ kind: 'rarity', is: 'normal' }], move: { currency: 'transmute', strength: 'base' } },
    { when: [{ kind: 'rarity', is: 'magic' }, { kind: 'junk', side: 'total', op: '>=', n: 1 }], move: { currency: 'restart' } },
    { when: [{ kind: 'rarity', is: 'magic' }], move: { currency: 'regal', strength: 'base' } },
    { when: [{ kind: 'junk', side: 'total', op: '>=', n: 2 }], move: { currency: 'restart' } },
    { when: [{ kind: 'junk', side: 'total', op: '=', n: 1 }], move: { currency: 'annul' } },
  ],
  otherwise: { currency: 'exalt', strength: 'base' },
};

const okOf = (r: EngineMethodResult | undefined) => {
  if (!r) throw new Error('not checked');
  if (!r.ok) throw new Error(r.stop.message);
  return r;
};

describe('a method request, end to end', () => {
  it('costs the method against the best plan the Plan tab solved, worded, with its spread', () => {
    expect(lab.markov.bound).toBe('exact');
    const seen: SolveProgress[] = [];
    const got = runSolve(eng, { kind: 'method', from, targets, baseCost: 1, method: expert, best }, (p) => seen.push(p));
    expect(got.kind).toBe('method');
    const m = okOf(got.method);
    expect(m.best).toEqual({ cost: lab.markov.expectedCost, bound: 'exact' });
    expect(m.gap).toBeCloseTo(m.cost - m.best.cost, 9);
    expect(m.gap!).toBeGreaterThan(0);
    // At most five rows, largest first; with what is left they account for the whole gap.
    expect(m.where.length).toBeGreaterThan(0);
    expect(m.where.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < m.where.length; i++) expect(m.where[i]!.costsYou).toBeLessThanOrEqual(m.where[i - 1]!.costsYou);
    const shown = m.where.reduce((s, r) => s + r.costsYou, 0) + (m.elsewhere?.costsYou ?? 0);
    expect(Math.abs(shown - m.gap!) / m.cost).toBeLessThan(1e-6);
    for (const row of m.where) {
      expect(row.rule).toMatch(/^(Rule [1-5]|Otherwise)$/);
      expect(row.where).toMatch(/^(A white base|Magic ·|Rare ·)/);
      expect(row.yourMove).not.toBe(row.bestMove);
      expect(row.visits).toBeGreaterThan(0);
    }
    // Played out as Play it out plays: the percentiles of what one craft costs.
    expect(m.replay?.costPercentiles).toHaveLength(101);
    expect(m.notes).toEqual([]);
    expect(seen[seen.length - 1]).toEqual({ phase: 'playMethod', fraction: 1 });
    for (let i = 1; i < seen.length; i++) expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
  });

  it('without the Plan tab’s table, solves the best plan once and gives the same answer', () => {
    const withTable = okOf(runSolve(eng, { kind: 'method', from, targets, baseCost: 1, method: expert, best }).method);
    const alone = okOf(runSolve(eng, { kind: 'method', from, targets, baseCost: 1, method: expert }).method);
    expect(alone.cost).toBeCloseTo(withTable.cost, 9);
    expect(alone.best.cost / withTable.best.cost).toBeCloseTo(1, 9);
  });

  it('a Fracturing Orb or a Forgemark that costs more than the whole craft: says it can never pay, or why it cannot be marked', () => {
    // The frozen sheet has no price for the orb.
    const priced = { ...eng, prices: { ...eng.prices, currency: { ...eng.prices.currency, fracture: 5_000 } } };
    const { markov } = runSolve(priced, { kind: 'lab', from, targets, baseCost: 1 });
    expect(markov.expectedCost).toBeLessThan(5_000);
    const play = (otherwise: Method['otherwise']): string => {
      const { method: m } = runSolve(priced, { kind: 'method', from, targets, baseCost: 1, method: { rules: expert.rules.slice(0, 1), otherwise },
        best: { routes: markov.routes!, bound: markov.bound } });
      if (!m) throw new Error('not checked');
      return m.ok ? 'finished' : m.stop.message;
    };
    expect(play({ currency: 'fracture' })).toMatch(/^Otherwise says Fracturing Orb, but it costs at least as much as starting over and finishing the craft, so it can never pay here\. /);
    expect(play({ currency: 'forgemark', strength: 'greater', marks: ['bone'] })).toMatch(/^Otherwise says a Forgemark, but there is nothing like that on the item to mark\. /);
  });

  it('an Exalt with catalysts on a Ring: costed, and said to be an estimate', () => {
    const { prices } = eng;
    const priced = { ...eng, prices: {
      ...prices, currency: { ...prices.currency, catalyst_life: 1 }, omens: { ...prices.omens, OmenofCatalysingExaltation: 5 },
    } };
    const craft = {
      from: { baseId: 'Rings', level: 82 }, baseCost: 1, spare: { prefixes: 2, suffixes: 3 },
      targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 3 }],
    };
    const { markov } = runSolve(priced, { kind: 'lab', ...craft });
    const notes = (catalyst?: 'life') => okOf(runSolve(priced, {
      kind: 'method', ...craft, best: { routes: markov.routes!, bound: markov.bound },
      method: {
        rules: [expert.rules[0]!, { when: [{ kind: 'rarity', is: 'magic' }], move: { currency: 'regal', strength: 'base' } },
          { when: [{ kind: 'slot', slot: 0, is: 'missing' }, { kind: 'open', side: 'prefix', op: '>=', n: 1 }], move: { currency: 'exalt', strength: 'base', ...(catalyst ? { catalyst } : {}) } }],
        otherwise: { currency: 'restart' },
      },
    }).method).notes;
    expect(notes('life')).toContain('How much a catalyst helps is an estimate: its modifiers are counted 4 times likelier.');
    expect(notes().join()).not.toMatch(/catalyst/);
  });

  it('a move the item cannot take: the rule, the move, the reason and the item, in one sentence', () => {
    const regalOnRare: Method = {
      rules: [
        { when: [{ kind: 'rarity', is: 'normal' }], move: { currency: 'transmute', strength: 'base' } },
        { when: [], move: { currency: 'regal', strength: 'base' } },
      ],
      otherwise: { currency: 'chaos' },
    };
    const got = runSolve(eng, { kind: 'method', from, targets, baseCost: 1, method: regalOnRare, best }).method;
    expect(got.ok).toBe(false);
    if (got.ok) return;
    expect(got.stop).toMatchObject({ kind: 'not-possible', rule: 'Rule 2', move: 'Regal', why: 'needs-magic' });
    expect(got.stop.message).toMatch(/^Rule 2 says Regal, but it works on a Magic item, and here the item is already Rare\. The item there: Rare · /);
  });

  it('an Orb of Alchemy on a Rare item says which items it works on', () => {
    const got = runSolve(eng, { kind: 'method', from, targets, baseCost: 1, method: { rules: [], otherwise: { currency: 'alchemy' } }, best }).method;
    if (got.ok) throw new Error('costed an Orb of Alchemy on a Rare');
    expect(got.stop.message).toMatch(/^Otherwise says Alchemy, but it works on a Normal or Magic item, and here the item is already Rare\. /);
  });

  it('a currency the player does not have', () => {
    const got = runSolve(eng, {
      kind: 'method', from, targets, baseCost: 1, excluded: ['regal'], method: expert,
    }).method;
    expect(got.ok).toBe(false);
    if (!got.ok) {
      expect(got.stop).toMatchObject({ kind: 'not-possible', rule: 'Rule 3', move: 'Regal', why: 'excluded' });
      expect(got.stop.message).toContain('it is in your “currency I don’t have” list');
    }
  });

  it('a method that never finishes says where', () => {
    const loop: Method = {
      rules: [
        { when: [{ kind: 'rarity', is: 'normal' }], move: { currency: 'transmute', strength: 'base' } },
        { when: [{ kind: 'open', side: 'prefix', op: '=', n: 1 }, { kind: 'open', side: 'suffix', op: '=', n: 1 }], move: { currency: 'augment', strength: 'base' } },
      ],
      otherwise: { currency: 'annul' },
    };
    const got = runSolve(eng, { kind: 'method', from, targets, baseCost: 1, method: loop, best }).method;
    expect(got.ok).toBe(false);
    if (!got.ok) {
      expect(got.stop).toMatchObject({ kind: 'never-finishes', rule: 'Otherwise', move: 'Annul' });
      expect(got.stop.message).toMatch(
        /^Your method never finishes: Otherwise plays Annul at the nearest it gets to the finished item, and from what follows, your rules only go round in a loop\. That item: Magic · /);
    }
  });
});

describe('a method that never finishes, in words', () => {
  it('names the rule where it loses its progress, what follows it, and whether any craft finishes', () => {
    expect(neverFinishes('Otherwise', 'Start over with a new base', 'restart', true, 'Magic · +# to Intelligence')).toBe(
      'Your method never finishes: Otherwise starts over at the nearest it gets to the finished item. That item: Magic · +# to Intelligence.');
    expect(neverFinishes('Rule 4', 'Chaos', 'loops', false, 'Rare · #% increased Spell Damage')).toBe(
      'Some crafts never finish with your method: Rule 4 plays Chaos at the nearest they get to the finished item, and from what follows, your rules only go round in a loop. That item: Rare · #% increased Spell Damage.');
    expect(neverFinishes('Rule 3', 'Annul', 'starts-over', true, 'Magic · +# to maximum Mana')).toBe(
      'Your method never finishes: Rule 3 plays Annul at the nearest it gets to the finished item, and from what follows, your rules only ever start over. That item: Magic · +# to maximum Mana.');
  });
});

// A craft whose plan no rules say exactly: Spell Damage or Gained as Fire fills the second slot, and no rule
// asks which of the two it is. (Spell Damage and its own Essence no longer do this: one family, one mod.)
const inSlot = (id: string, slot: number): TargetInput => ({ ...any(id), slot });
const either = [
  inSlot('Wands/IncreasedMana', 0), inSlot('Wands/WeaponSpellDamage', 1), inSlot('Wands/Intelligence', 2),
  inSlot('Wands/DamageGainedAsFire', 1),
];
const eitherLab = runSolve(eng, { kind: 'lab', from, targets: either, baseCost: 1 });
const eitherBest = { routes: eitherLab.markov.routes!, bound: eitherLab.markov.bound };

// A craft whose states every rule can tell apart (no slot that two modifiers can fill).
const plain = [any('Wands/IncreasedMana'), any('Wands/Intelligence'), any('Wands/IncreasedCastSpeed')];
const plainLab = runSolve(eng, { kind: 'lab', from, targets: plain, baseCost: 1 });
const plainBest = { routes: plainLab.markov.routes!, bound: plainLab.markov.bound };

describe('Start from the best plan', () => {
  it('the worker writes the best plan as short rules and checks them at once: no gap', () => {
    expect(plainLab.markov.bound).toBe('exact');
    const got = runSolve(eng, { kind: 'method', from, targets: plain, baseCost: 1, method: 'best', best: plainBest });
    const pre = got.prefilled!;
    // Short and exact: the whole plan, checked (2026-11-30: only such a plan is filled in whole).
    expect(pre.kind).toBe('whole');
    expect(pre.method.rules.length).toBeLessThanOrEqual(RULE_CAP);
    // Each rule keeps only some of what an exact rule says: the rarity, every slot, both junk counts, the bone.
    const exactTests = 1 + plain.length + 2 + 1;
    for (const rule of pre.method.rules) expect(rule.when.length).toBeLessThan(exactTests);
    expect(pre.method.otherwise).toEqual({ currency: 'restart' });
    // At the app's own tolerance, the gap is the solver's rounding: the panel says "nothing more".
    const m = okOf(got.method);
    expect(m.where).toEqual([]);
    expect(m.gap!).toBeLessThanOrEqual(1e-6 * m.best.cost);
    expect(m.replay?.costPercentiles).toHaveLength(101);
  });

  it('where two of the plan’s items read alike to every rule, it writes only the first moves, and checks nothing', () => {
    // The maintainer's call (2026-11-30): a plan no rules say exactly is filled in as its first moves, and
    // the player presses Check once they have added their own — first moves alone rarely finish a craft.
    const got = runSolve(eng, { kind: 'method', from, targets: either, baseCost: 1, method: 'best', best: eitherBest });
    expect(got.method).toBeUndefined();
    const pre = got.prefilled!;
    if (pre.kind !== 'first-moves') throw new Error('filled in whole');
    expect(pre.why).toBe('in-part');
    expect(pre.method.rules.length).toBeGreaterThan(0);
    expect(pre.method.rules.length).toBeLessThanOrEqual(FIRST_MOVES_MAX);
    expect(pre.method.rules[0]).toMatchObject({ when: [{ kind: 'rarity', is: 'normal' }] });
    // Those rules, checked as written: the check answers (whatever it finds).
    expect(runSolve(eng, { kind: 'method', from, targets: either, baseCost: 1, method: pre.method, best: eitherBest }).method).toBeDefined();
  });

  it('one later rule changed so every craft ends in a start over: the check names that rule, not Rule 1', () => {
    // A player's report (2026-11-26): the best plan's rules, Rule 4 changed, and "never finishes from: A
    // white base (Rule 1 plays Transmute (Greater) there)" — the start is the first state of any method
    // where nothing finishes. The rule that Annuls the Magic item the Essence would have made Rare is.
    // Since 2026-11-30 this craft's plan fills in as its first moves; the player changes one and checks.
    const pre = runSolve(eng, { kind: 'method', from, targets: either, baseCost: 1, method: 'best', best: eitherBest }).prefilled!;
    const r = pre.method.rules.findIndex((x) => x.move.currency === 'essence');
    expect(r).toBeGreaterThan(0);
    const changed: Method = { ...pre.method, rules: pre.method.rules.map((x, k) => (k === r ? { ...x, move: { currency: 'annul' } } : x)) };
    const got = runSolve(eng, { kind: 'method', from, targets: either, baseCost: 1, method: changed, best: eitherBest }).method;
    if (got.ok) throw new Error('costed a method that never finishes');
    expect(got.stop).toMatchObject({ kind: 'never-finishes', rule: `Rule ${r + 1}`, move: 'Annul' });
    expect(got.stop.message).toMatch(new RegExp(
      `^Your method never finishes: Rule ${r + 1} plays Annul at the nearest it gets to the finished item, and from what follows, your rules only ever start over\\. That item: Magic · `));
  });
});

describe('a check says what it is doing, and never solves the best plan again', () => {
  /** The stages a check reported, each once, in the order it reported them. */
  const stages = (seen: readonly SolveProgress[]): string[] => seen.map((p) => p.phase).filter((p, k, a) => p !== a[k - 1]);

  it('Start from the best plan: rebuilding, reading the best plan, shortening, checking, playing it out — forward only', () => {
    const seen: SolveProgress[] = [];
    runSolve(eng, { kind: 'method', from, targets: plain, baseCost: 1, method: 'best', best: plainBest }, (p) => seen.push(p));
    expect(stages(seen)).toEqual(['rebuild', 'bestPlan', 'shorten', 'check', 'playMethod']);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
    // The bar moves inside the stages, not only between them.
    expect(new Set(seen.filter((p) => p.phase === 'shorten').map((p) => p.fraction)).size).toBeGreaterThan(2);
    expect(seen.at(-1)).toEqual({ phase: 'playMethod', fraction: 1 });
  });

  it('first moves only: rebuilding, reading the best plan, shortening — and no check', () => {
    const seen: SolveProgress[] = [];
    runSolve(eng, { kind: 'method', from, targets: either, baseCost: 1, method: 'best', best: eitherBest }, (p) => seen.push(p));
    expect(stages(seen)).toEqual(['rebuild', 'bestPlan', 'shorten']);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
  });

  it('a plain check has no shortening', () => {
    const seen: SolveProgress[] = [];
    runSolve(eng, { kind: 'method', from, targets, baseCost: 1, method: expert, best }, (p) => seen.push(p));
    expect(stages(seen)).toEqual(['rebuild', 'bestPlan', 'check', 'playMethod']);
  });

  // The Plan tab's answer was the plan WITHOUT Desecration, given as a ceiling (markovBoneFree.ts): its
  // table is the craft without bones. The check rebuilt the craft with them, found no match, and solved the
  // best plan again from nothing on the request's clock — 15 s, then "raise Search effort", on a five-mod
  // T1 Wand at Standard (2026-11-26). A clock already past leaves no room for such a solve.
  const NO_CLOCK = { maxMillis: -1, maxNodes: 1, maxSweeps: 1, solver: 'policy' as const };
  const free = runSolve(eng, { kind: 'lab', from, targets, baseCost: 1, excluded: ['desecrate', 'desecrate_ancient'] });
  const ceiling = { routes: free.markov.routes!, bound: 'upper' as const, withoutBones: true as const };

  it('a ceiling without bones is read off its own table, on the craft without bones', () => {
    expect(free.markov.bound).toBe('exact');
    const m = okOf(runSolve(eng, { kind: 'method', from, targets, baseCost: 1, method: expert, best: ceiling, effort: NO_CLOCK }).method);
    expect(m.best).toEqual({ cost: free.markov.expectedCost, bound: 'upper' });
    expect(m.gap).toBeUndefined();
    const got = runSolve(eng, { kind: 'method', from, targets, baseCost: 1, method: 'best', best: ceiling, effort: NO_CLOCK });
    expect(got.prefilled!.method.rules.length).toBeGreaterThan(0);
    // The plan's own value at the app's tolerance against the rules' exact cost: alike to its rounding.
    expect(okOf(got.method).cost / free.markov.expectedCost).toBeCloseTo(1, 3);
  });

  it('a Desecration on that craft stops the check, saying the plan above is the one without it', () => {
    const desecrates: Method = {
      rules: [
        { when: [{ kind: 'rarity', is: 'normal' }], move: { currency: 'transmute', strength: 'base' } },
        { when: [{ kind: 'rarity', is: 'magic' }], move: { currency: 'regal', strength: 'base' } },
      ],
      otherwise: { currency: 'desecrate' },
    };
    const got = runSolve(eng, { kind: 'method', from, targets, baseCost: 1, method: desecrates, best: ceiling, effort: NO_CLOCK }).method;
    if (got.ok) throw new Error('costed a Desecration on the craft without bones');
    expect(got.stop).toMatchObject({ kind: 'not-possible', rule: 'Otherwise', why: 'without-desecration' });
    expect(got.stop.message).toContain('the best plan above is the one without Desecration');
    // The player's own exclusion still reads as theirs.
    const theirs = runSolve(eng, {
      kind: 'method', from, targets, baseCost: 1, method: desecrates, best: ceiling, effort: NO_CLOCK, excluded: ['desecrate'],
    }).method;
    expect(!theirs.ok && theirs.stop).toMatchObject({ why: 'excluded' });
  });
});

// No rule names the Omen of Whittling yet, so where the best plan plays it a method is held against the best plan without it.
describe('where the best plan plays the Omen of Whittling', () => {
  const omened = { data: eng.data, prices: { ...eng.prices, omens: { ...eng.prices.omens, OmenofWhittling: 1 } } };
  const pool = eng.data.bases.get('Wands')!.pools.normal;
  const pair = [pool.prefixes[0]!, pool.suffixes[0]!].map((modId) => ({ modId, tierDisplay: 1 }));
  const effort = { maxMillis: 60_000, maxNodes: 100, maxSweeps: 100_000, solver: 'policy' as const };
  const solved = (excluded: string[]) => runSolve(omened, { kind: 'lab', from, targets: pair, baseCost: 30, effort, excluded: ['desecrate', 'desecrate_ancient', ...excluded] }).markov;

  it('compares with the best plan without it, off the table already solved', () => {
    const on = solved([]);
    const without = solved(['OmenofWhittling']);
    expect(on.routes!.without).toBeDefined();
    const seen: SolveProgress[] = [];
    const got = runSolve(omened, { kind: 'method', from, targets: pair, baseCost: 30, effort, excluded: ['desecrate', 'desecrate_ancient'],
      method: expert, best: { routes: on.routes!, bound: on.bound } }, (p) => seen.push(p));
    const m = okOf(got.method);
    expect(m.best.cost / without.expectedCost).toBeCloseTo(1, 9);
    expect(m.best.cost).toBeGreaterThan(on.expectedCost);
    expect(m.gap!).toBeGreaterThan(0);
  });
});
