import { modWords } from './modWords';
import { describe, it, expect } from 'vitest';
import { actionLabel, mapFrontier, mapMarkov, mapRoute } from './engineMap';
import type { ParetoResult } from '../../packages/optimizer/src/optimize';
import type { EngineMarkovResult } from './engineTypes';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve } from './solve';
import { outcomeOf } from './craftCounts';
import { stepFor } from './engine';
import { outcomeWords } from './stateWords';
import { STARTER_RECIPES, targetsAt } from './starterRecipes';

/**
 * Two DIFFERENT modifiers can print the same text, and a holding puts several on one line.
 *
 * Real on shipped data: 8 base/text collisions in 0.5.0, every one the `ItemFoundRarity` prefix and
 * suffix, which an item can carry at the same time. Rendered plainly it reads "Rarity + Rarity" and
 * looks like a bug rather than like the two modifiers it is.
 */
describe('mapMarkov — naming two positions that read alike', () => {
  const P = 'Amulets/ItemFoundRarityIncrease';
  const S = 'Amulets/ItemFoundRarityIncrease_';
  const data = {
    mods: new Map([
      [P, { id: P, text: '#% increased Rarity of Items found', type: 'prefix' }],
      [S, { id: S, text: '#% increased Rarity of Items found', type: 'suffix' }],
      ['x', { id: 'x', text: '+# to maximum Life', type: 'prefix' }],
    ]),
  } as unknown as Parameters<typeof mapMarkov>[0];

  const res = {
    expectedCost: 1, feasible: true, converged: true, bound: 'exact',
    nodes: [], edges: [], policy: new Map(),
    holdings: [
      { present: [[P], [S]], cost: 10, rarity: 'rare', key: '3:0:0:0:0:2' },
      { present: [[P], ['x']], cost: 20, rarity: 'magic', key: '5:0:0:0:0:1' },
    ],
  } as unknown as Parameters<typeof mapMarkov>[1];

  it('appends the side when two positions in one holding print the same text', () => {
    const out = mapMarkov(data, res);
    expect(out.holdings![0]!.present).toEqual([
      '#% increased Rarity of Items found (prefix)',
      '#% increased Rarity of Items found (suffix)',
    ]);
  });

  // A Chaos Orb landing one or the other: two buttons in the same words, on a craft that wants either.
  it('says the side in a state too, where the craft has both', () => {
    const node = { key: 's', present: [[P], ['x']], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: true, isGoal: false, depth: 0, visitRate: 1, expectedCost: 5 };
    const named = (positions: string[][]) => mapMarkov(data, { ...res, nodes: [node], routes: { positions, locate: { classes: [] }, slotMasks: [] } } as unknown as Parameters<typeof mapMarkov>[1]);
    expect(named([[P], [S], ['x']]).nodes[0]!.present.map((m) => m.text)).toEqual(['#% increased Rarity of Items found (prefix)', '+# to maximum Life']);
    expect(named([[P], ['x']]).nodes[0]!.present.map((m) => m.text)).toEqual(['#% increased Rarity of Items found', '+# to maximum Life']);
    // …and once only, in a row holding both.
    expect(named([[P], [S], ['x']]).holdings![0]!.present).toEqual(['#% increased Rarity of Items found (prefix)', '#% increased Rarity of Items found (suffix)']);
  });

  it('leaves a row alone when nothing collides', () => {
    const out = mapMarkov(data, res);
    expect(out.holdings![1]!.present).toEqual([
      '#% increased Rarity of Items found',
      '+# to maximum Life',
    ]);
  });

  // Two members of one class on one item read alike AND sit on one side: a side would tell them apart
  // no better, and "(prefix)" twice reads as a fault.
  it('adds no side to two positions that share both their text and their side', () => {
    const same = { ...res, holdings: [{ present: [[P], [P]], cost: 1, rarity: 'rare', key: 'k' }] } as unknown as Parameters<typeof mapMarkov>[1];
    expect(mapMarkov(data, same).holdings![0]!.present).toEqual([
      '#% increased Rarity of Items found', '#% increased Rarity of Items found',
    ]);
  });

  // The Lab draws the route from a row's state, and a Magic and a Rare row read differently.
  it('carries each row’s rarity and state through', () => {
    const out = mapMarkov(data, res);
    expect(out.holdings!.map((h) => [h.rarity, h.key])).toEqual([['rare', '3:0:0:0:0:2'], ['magic', '5:0:0:0:0:1']]);
  });
});

/** A Desecration can spend a bone grade and three omens at once; the label must name each one it pays for. */
describe('mapMarkov — naming a Desecration', () => {
  it('names the bone’s grade and every omen it spends', () => {
    const res = {
      expectedCost: 1, feasible: true, converged: true, bound: 'exact', edges: [], policy: new Map(),
      nodes: [{
        key: 's', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, isStart: true, isGoal: false,
        expectedCost: 1, rarity: 'rare', visitRate: 1, depth: 1,
        action: { currency: 'desecrate', ancient: true, side: 'suffix', echoes: true },
      }],
    } as unknown as Parameters<typeof mapMarkov>[1];
    const out = mapMarkov({ mods: new Map() } as unknown as Parameters<typeof mapMarkov>[0], res);
    expect(out.nodes[0]!.action).toBe('Desecrate (Ancient, Dextral, Omen of Abyssal Echoes)');
  });
});

describe('mapMarkov — naming a Chaos with the Omen of Whittling', () => {
  it('names the omen in full on the node, the edge and the replay’s bill, as the step planners do', () => {
    const chaos = { currency: 'chaos' };
    const whittled = { currency: 'chaos', whittling: true };
    const node = (key: string, action: object) => ({
      key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, isStart: key === 's', isGoal: false,
      expectedCost: 1, rarity: 'rare', visitRate: 1, depth: 1, action,
    });
    const res = {
      expectedCost: 1, feasible: true, converged: true, bound: 'exact', policy: new Map(),
      nodes: [node('s', whittled), node('t', chaos)],
      edges: [{ from: 's', to: 't', action: whittled, prob: 1, regress: false }],
      replay: {
        ok: true, runs: 1, seen: [], meanCost: 1, stdErr: 0, costPercentiles: [], movesPerCraft: 1,
        spendByMove: [{ action: whittled, count: 1, spent: 1 }, { action: chaos, count: 1, spent: 1 }],
      },
    } as unknown as Parameters<typeof mapMarkov>[1];
    const out = mapMarkov({ mods: new Map() } as unknown as Parameters<typeof mapMarkov>[0], res);
    expect(out.nodes.map((n) => n.action)).toEqual(['Chaos + Omen of Whittling', 'Chaos']);
    expect(out.edges[0]!.action).toBe('Chaos + Omen of Whittling');
    expect(out.replay!.spendByMove.map((m) => m.label)).toEqual(['Chaos + Omen of Whittling', 'Chaos']);
  });
});

/**
 * Each position of a policy state carries the three facts the graph lays out: the modifier, the SIDE it
 * sits on, and the TIER the target asked for. The last is the ask, not a roll — a present position
 * means "at that tier or better" and the state does not record which — so it is only ever as specific
 * as the ask was.
 */
describe('mapMarkov — a position names its side and the tier it was asked at', () => {
  const data = {
    mods: new Map([
      ['p', { id: 'p', text: 'Spell Damage', type: 'prefix' }],
      ['s', { id: 's', text: 'Cast Speed', type: 'suffix' }],
      ['c', { id: 'c', text: 'Cold', type: 'prefix' }],
      ['l', { id: 'l', text: 'Lightning', type: 'prefix' }],
    ]),
  } as unknown as Parameters<typeof mapMarkov>[0];
  const withPositions = (present: string[][]) => ({
    feasible: true, expectedCost: 1, converged: true, bound: 'exact', policy: new Map(), edges: [],
    nodes: [{
      key: 's', present, blocked: [], junkPrefixes: 0, junkSuffixes: 0, isStart: true, isGoal: false,
      expectedCost: 1, rarity: 'rare', visitRate: 1, depth: 1,
    }],
  } as unknown as Parameters<typeof mapMarkov>[1]);

  /** The side is READ FROM THE DATA, which is the only source that has it — a suffix target must not
   *  be drawn on the prefix side because the first position happened to be one. */
  it('takes each side from the modifier, not from its neighbours', () => {
    const out = mapMarkov(data, withPositions([['p'], ['s']]), false,
      [{ modId: 'p', tierDisplay: 2 }, { modId: 's', tierDisplay: 1 }]);
    expect(out.nodes[0]!.present).toEqual([
      { text: 'Spell Damage', type: 'prefix', tier: 2 },
      { text: 'Cast Speed', type: 'suffix', tier: 1 },
    ]);
  });

  /**
   * A MERGED position holds several interchangeable modifiers, and they can have been asked at
   * different tiers — the case `mixedTierAlternatives` puts a note under. One number would then speak
   * for two asks, so none is shown.
   */
  it('shows no tier for a merged position whose members were asked at different tiers', () => {
    const agree = mapMarkov(data, withPositions([['c', 'l']]), false,
      [{ modId: 'c', tierDisplay: 3 }, { modId: 'l', tierDisplay: 3 }]);
    expect(agree.nodes[0]!.present[0]).toEqual({ text: 'Cold or Lightning', type: 'prefix', tier: 3 });

    const differ = mapMarkov(data, withPositions([['c', 'l']]), false,
      [{ modId: 'c', tierDisplay: 3 }, { modId: 'l', tierDisplay: 1 }]);
    expect(differ.nodes[0]!.present[0]).toEqual({ text: 'Cold or Lightning', type: 'prefix' });
  });

  /** No targets, no tiers — the side still comes through, and nothing is invented. */
  it('leaves the tier off when the caller gave no targets', () => {
    const out = mapMarkov(data, withPositions([['p']]), false);
    expect(out.nodes[0]!.present[0]).toEqual({ text: 'Spell Damage', type: 'prefix' });
  });
});

/**
 * A route from a starting item, in the shape `PolicyGraph` already draws. It costs what its root costs,
 * names its boxes exactly as the craft's own graph would, marks the fresh base it ends at, and leaves
 * the craft's table and rows behind.
 */
describe('mapRoute — a route from a starting item, for the graph', () => {
  const data = { mods: new Map([['c', { id: 'c', text: 'Cold', type: 'prefix' }], ['l', { id: 'l', text: 'Lightning', type: 'prefix' }]]) } as unknown as Parameters<typeof mapRoute>[0];
  const node = (key: string, over: object) => ({
    key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false,
    expectedCost: 0, visitRate: 0, depth: 0, ...over,
  });
  const route = {
    nodes: [
      node('1:0:0:0:0:2', { present: [['c', 'l']], isStart: true, expectedCost: 9, action: { currency: 'desecrate' }, actionCost: 1 }),
      node('0:0:0:0:0:0', { rarity: 'normal', isRestart: true, expectedCost: 13 }),
    ],
    edges: [{ from: '1:0:0:0:0:2', to: '0:0:0:0:0:0', action: { currency: 'desecrate' }, prob: 1, regress: true }],
  } as unknown as Parameters<typeof mapRoute>[1];
  const from = {
    applicable: true, feasible: true, converged: true, bound: 'exact', assumedOdds: false, expectedCost: 13,
    restartCost: 3, bareCost: 20, holdings: [], routes: {}, nodes: [], edges: [],
  } as unknown as EngineMarkovResult;

  it('draws it the way the craft’s own graph draws a state', () => {
    const out = mapRoute(data, route, from);
    expect(out.expectedCost).toBe(9);
    // A position, not a bare string: the side comes off the data even here, where `mapRoute` was given
    // no target list and so has no tier to add.
    expect(out.nodes[0]).toMatchObject({
      present: [{ text: 'Cold or Lightning', type: 'prefix' }], isStart: true, action: 'Desecrate',
    });
    expect(out.nodes[0]!.present[0]!.tier).toBeUndefined();
    expect(out.nodes[1]).toMatchObject({ isRestart: true, expectedCost: 13 });
    expect(out.nodes[0]!.isRestart).toBeUndefined();
    // A Desecration on THIS route leans on what a bone offers, whatever the craft's did.
    expect(out.assumedOdds).toBe(true);
    expect(out.restartCost).toBe(3);
    expect([out.routes, out.holdings, out.bareCost]).toEqual([undefined, undefined, undefined]);
  });
});

/** The solver's own limit is not a rule of the game: what it refuses must not be shown, or counted, as impossible. */
it('a craft with more modifiers than the solver takes says so, from the solver to the counts', () => {
  const data = loadShippedPatch(SHIPPED_PATCH_DIR);
  const amulet = data.bases.get('Amulets')!;
  const targets = [
    ...amulet.pools.normal.prefixes.slice(0, 10).map((modId) => ({ modId, tierDisplay: 1, slot: 0 })),
    ...amulet.pools.normal.suffixes.slice(0, 1).map((modId) => ({ modId, tierDisplay: 1, slot: 1 })),
  ];
  const res = runSolve({ data, prices: loadFrozenPrices() }, {
    kind: 'lab', from: { baseId: 'Amulets', level: 82 }, targets,
  });
  expect(res.markov).toMatchObject({ feasible: false, tooMany: true });
  expect(res.markov.reason).toBe('this craft names 11 modifiers, counting every “or” choice, and the solver takes 9 at most — take 2 out to get a cost');
  expect(outcomeOf(res)).toEqual({ outcome: 'toomany', cost: null });
});

/** Nobody has published what a catalyst does to the odds, so every plan and list that plays one says so. */
describe('a plan that plays an Exalt with catalysts', () => {
  const data = { mods: new Map() } as unknown as Parameters<typeof mapMarkov>[0];
  const exalt = { currency: 'exalt', strength: 'greater', catalyst: 'life' };
  const solved = (...actions: object[]) => ({
    expectedCost: 5, feasible: true, converged: true, bound: 'exact', nodes: [], edges: [],
    policy: new Map(actions.map((a, i) => [String(i), a])),
  }) as unknown as Parameters<typeof mapMarkov>[1];

  it('is marked as an estimate in the step lists too', () => {
    const lists = (...steps: object[]) => mapFrontier({ patch: 't', mods: new Map(), bases: new Map() }, {
      frontier: [{ probability: 1, steps, cost: { expected: 1, perAttempt: 1, expectedAttempts: 1 }, result: { steps: steps.map(() => ({ prob: 1, target: 'X' })) } }], plansEvaluated: 1,
    } as unknown as ParetoResult);
    const step = { currency: 'exalt', add: 'X', catalyst: 'life' };
    expect(lists(step)).toMatchObject({ assumedOdds: true, assumedFrom: 'catalyst', catalysed: true });
    expect(lists(step, { currency: 'desecrate', add: 'X' })).toMatchObject({ assumedFrom: 'desecration', catalysed: true });
    expect(lists({ currency: 'exalt', add: 'X' })).toMatchObject({ assumedOdds: false });
  });

  it('is marked as an estimate, and names the other assumption beside it', () => {
    expect(mapMarkov(data, solved(exalt))).toMatchObject({ assumedOdds: true, assumedFrom: 'catalyst', catalysed: true });
    expect(mapMarkov(data, solved(exalt, { currency: 'desecrate' }))).toMatchObject({ assumedFrom: 'desecration', catalysed: true });
    const plain = mapMarkov(data, solved({ currency: 'exalt', strength: 'greater' }));
    expect([plain.assumedOdds, plain.assumedFrom, plain.catalysed]).toEqual([false, undefined, undefined]);
  });

  it('is marked for the moves the plan reaches, not for those of states it never does', () => {
    const node = { key: 's', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: true, isGoal: false, depth: 0, visitRate: 1, expectedCost: 5 };
    const reaching = (action: object): Parameters<typeof mapMarkov>[1] =>
      ({ ...solved({ currency: 'desecrate' }, exalt), nodes: [{ ...node, action }] }) as unknown as Parameters<typeof mapMarkov>[1];
    expect(mapMarkov(data, reaching({ currency: 'annul' })).assumedOdds).toBe(false);
    // A boss omen's three offers are an assumption too.
    expect(mapMarkov(data, reaching({ currency: 'desecrate', boss: 'liege' }))).toMatchObject({ assumedOdds: true, assumedFrom: 'desecration' });
  });

  it('names both omens where a side omen is used beside the catalysts', () => {
    expect(actionLabel(data, { currency: 'exalt', strength: 'perfect', catalyst: 'life', side: 'prefix' }))
      .toBe('Exalt (Perfect, Flesh Catalyst, Omen of Catalysing Exaltation, Sinistral)');
  });

  it('counts the catalysts by name', () => {
    const uses = { uses: [{ key: 'catalyst_life', kind: 'orb', count: 13.6, price: 2 }], restarts: 0, restartCost: 0, expectedCost: 5 };
    expect(mapMarkov(data, solved(exalt), false, [], uses as unknown as Parameters<typeof mapMarkov>[4]).uses?.[0]?.label).toBe('Flesh Catalyst');
  });

  it('says when a bone is used on the Mark of the Abyssal Lord, whose lowest level is an estimate', () => {
    expect(mapMarkov(data, solved({ currency: 'desecrate', marked: true }))).toMatchObject({ assumedFrom: 'desecration', marked: true });
    expect(mapMarkov(data, solved({ currency: 'desecrate' })).marked).toBeUndefined();
  });

  it('counts the Mark as half a step on, so the step list of an item you hold goes through it', () => {
    const at = (abyssalMark?: 'prefix') => mapMarkov(data, {
      ...solved({ currency: 'annul' }),
      nodes: [{ key: 's', present: [], blocked: [], junkPrefixes: 1, junkSuffixes: 0, isStart: true, isGoal: false, expectedCost: 1, rarity: 'rare',
        visitRate: 1, depth: 2, ...(abyssalMark ? { abyssalMark } : {}) }],
    } as unknown as Parameters<typeof mapMarkov>[1]).nodes[0]!.depth;
    expect([at(), at('prefix')]).toEqual([2, 1.5]);
  });

  it('is marked on a route from a bought item too', () => {
    const node = {
      key: 's', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: true, isGoal: false,
      expectedCost: 9, visitRate: 0, depth: 0, action: exalt, actionCost: 1,
    };
    const from = { applicable: true, feasible: true, converged: true, bound: 'exact', nodes: [], edges: [] } as unknown as EngineMarkovResult;
    expect(mapRoute(data, { nodes: [node], edges: [] } as unknown as Parameters<typeof mapRoute>[1], from)).toMatchObject({ assumedOdds: true, catalysed: true });
  });
});

/** A mod in the way of a target (markovSiblings.ts) is named like any position, with its side from the data. */
describe('mapMarkov — a mod in the way of a target', () => {
  it('names each obstacle on a node, and leaves nodes without one alone', () => {
    const data = {
      mods: new Map([['Tablets/MapAdditionalEssence', { id: 'Tablets/MapAdditionalEssence', text: 'Map contains an additional Essence', type: 'prefix' }]]),
    } as unknown as Parameters<typeof mapMarkov>[0];
    const node = { present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, isGoal: false, expectedCost: 1, rarity: 'rare', visitRate: 1, depth: 1 };
    const res = {
      expectedCost: 1, feasible: true, converged: true, bound: 'exact', edges: [], policy: new Map(),
      nodes: [
        { ...node, key: 'a', isStart: true, obstacles: [['Tablets/MapAdditionalEssence']] },
        { ...node, key: 'b', isStart: false },
      ],
    } as unknown as Parameters<typeof mapMarkov>[1];
    const out = mapMarkov(data, res);
    expect(out.nodes[0]!.obstacles).toEqual([{ text: 'Map contains an additional Essence', type: 'prefix' }]);
    expect(out.nodes[1]!.obstacles).toBeUndefined();
  });
});

/**
 * A position standing for a permutation class reads as the whole class (`namerFor`).
 *
 * The solve spells interchangeable positions one way (`encoderFor`): on a hard-hitting Bow at item level
 * 16 made without Essences, flat Fire and flat Cold weigh the same, so an item holding Cold is stored as
 * holding Fire. (With them, each excludes its own Essence's modifier and the two are told apart.) Named by
 * its canonical member, a Transmute's "Adds # to # Fire Damage lands" carried Cold's odds too, and a
 * pasted bow with Cold Damage read as holding Fire.
 */
describe('mapMarkov — a permutation class names all its members', () => {
  const data = loadShippedPatch(SHIPPED_PATCH_DIR);
  const text = (id: string) => data.mods.get(id)!.text;
  // Craft along reads names without their "#" (stateWords.ts).
  const said = (id: string) => modWords(text(id)!);

  it('in Craft along’s outcomes and states, on a starter recipe counted in what drops', () => {
    const eng = { data, prices: loadFrozenPrices() };
    const bow = STARTER_RECIPES.find((r) => r.weapon === 'Bow' && r.grade === 'easy')!;
    const res = runSolve(eng, { kind: 'lab', priceBasis: 'found', excluded: ['essence', 'essence_lesser', 'essence_greater'], from: { baseId: 'Bows', level: 16 }, targets: targetsAt(data, bow, 16)!.targets });
    if (res.kind !== 'lab') throw new Error('not lab');
    const m = res.markov;
    const fireOrCold = `${text('Bows/LocalFireDamage')} or ${text('Bows/LocalColdDamage')}`;
    // The premise: the two are one class in the table.
    const t = m.routes!;
    const at = (id: string) => t.positions.findIndex((p) => p.length === 1 && p[0] === id);
    expect(t.locate.classes).toContainEqual([at('Bows/LocalFireDamage'), at('Bows/LocalColdDamage')]);

    const step = stepFor(eng, m, t.keys[t.restartIdx]!)!;
    const words = step.edges.map((e) => outcomeWords(step.nodes[0]!, step.nodes.find((n) => n.key === e.to), e));
    expect(words).toContain(`${said('Bows/LocalFireDamage')} or ${said('Bows/LocalColdDamage')} lands`);
    expect(words).not.toContain(`${said('Bows/LocalFireDamage')} lands`);
    // The craft's own graph names the state the same way.
    expect(m.nodes.some((n) => n.present.some((p) => p.text === fireOrCold))).toBe(true);
    expect(m.nodes.some((n) => n.present.some((p) => p.text === text('Bows/LocalFireDamage')))).toBe(false);
  });

  // The starting items (`holdings`) already read "Cold or Lightning" — their positions list every member
  // (startingItem.ts) — so what this changes on a trade craft is the plan's states and Craft along's words.
  it('in the states and outcomes of an ordinary trade craft with interchangeable alternatives', () => {
    const wands = (id: string) => `Wands/${id}`;
    const any = (id: string) => data.mods.get(id)!.tiers.length;
    const eng = { data, prices: loadFrozenPrices() };
    const res = runSolve(eng, {
      kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [
        { modId: wands('DamageGainedAsCold'), tierDisplay: any(wands('DamageGainedAsCold')), slot: 0 },
        { modId: wands('DamageGainedAsLightning'), tierDisplay: any(wands('DamageGainedAsLightning')), slot: 0 },
        { modId: wands('IncreasedCastSpeed'), tierDisplay: any(wands('IncreasedCastSpeed')) },
      ],
    });
    if (res.kind !== 'lab') throw new Error('not lab');
    const either = `${text(wands('DamageGainedAsCold'))} or ${text(wands('DamageGainedAsLightning'))}`;
    const t = res.markov.routes!;
    const step = stepFor(eng, res.markov, t.keys[t.restartIdx]!)!;
    const words = step.edges.map((e) => outcomeWords(step.nodes[0]!, step.nodes.find((n) => n.key === e.to), e));
    expect(words).toContain(`${said(wands('DamageGainedAsCold'))} or ${said(wands('DamageGainedAsLightning'))} lands`);
    const texts = res.markov.nodes.flatMap((n) => n.present.map((p) => p.text));
    expect(texts).toContain(either);
    expect(texts).not.toContain(text(wands('DamageGainedAsCold')));
  });

  it('leaves a position in no class as it was', () => {
    const res = { ...base, routes: { positions: [['x'], ['y']], locate: { classes: [] } } } as unknown as Parameters<typeof mapMarkov>[1];
    expect(mapMarkov(labelData, res).nodes[0]!.present.map((p) => p.text)).toEqual(['+# to maximum Life']);
  });
});

const labelData = { mods: new Map([['x', { id: 'x', text: '+# to maximum Life', type: 'prefix', tiers: [] }]]) } as unknown as Parameters<typeof mapMarkov>[0];
const base = {
  expectedCost: 1, feasible: true, converged: true, bound: 'exact', edges: [], policy: new Map(),
  nodes: [{ key: '1:0:0:0:0:1', present: [['x']], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'magic', isStart: true, isGoal: false, depth: 1, expectedCost: 1, visitRate: 1 }],
};
