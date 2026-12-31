import { describe, it, expect } from 'vitest';
import { START_OVER } from './stateWords';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { MarkovProgress } from '../../packages/optimizer/src/markovFromItem.ts';
import {
  optimize, optimizeItem, optimizeItemMarkov, alternatives, listMods, routeFor, type ExistingItem,
} from './engine.ts';
import { mainLine } from './policyPath.ts';
import { listTablets, ruledOutBy, standIns, standInJunk } from './tablets.ts';
import { runSolve, toFraction, type SolveProgress, type SolveRequest } from './solve.ts';

// `runSolve` exists so a compute can cross a Worker boundary as a plain message. Its entire job is to
// dispatch to the same planner calls the UI used to make inline, so the thing worth testing is that it
// really is the same computation — a regrouping, not a rewrite. Everything else about the worker
// (postMessage plumbing, terminate-to-cancel) lives in files jsdom cannot exercise, which is exactly
// why the logic was pulled out to here.
const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const mods = listMods(eng.data, 'Wands');
const p0 = mods.prefixes[0]!.id;
const s0 = mods.suffixes[0]!.id;

// The item must NOT already satisfy `targets`. It used to: the item held p0 and s0 and the targets
// were p0 and s0 at the same tier, so the start state was already the goal — and `markovFromItem` now
// short-circuits that in ~1 ms without building a state space (see its `isAccepting` guard). Every
// test below that needs a real solve — progress messages, sweep limits — was silently measuring the
// solver grinding through a lattice for a craft that was already finished, and passed only because
// that waste existed. Hold ONE of them and ask for both.
const item: ExistingItem = {
  baseId: 'Wands', level: 82, rarity: 'rare',
  prefixes: [{ modId: p0, tierDisplay: 99 }], suffixes: [],
};
const targets = [{ modId: p0, tierDisplay: 99 }, { modId: s0, tierDisplay: 99 }];
/** "I don't have essences" — every level, as the currency list excludes them (currencyPrefs.ts). */
const NO_ESSENCES = ['essence_lesser', 'essence', 'essence_greater'] as const;

describe('a finished Magic item counts as done, when the request says so', () => {
  const frozen = { data: eng.data, prices: loadFrozenPrices() };
  const ask = { kind: 'lab' as const, from: { baseId: 'Wands', level: 82 }, targets, baseCost: 5 };

  it('from white: cheaper, ending on a Magic item, and a method on that craft is checked by the same rule', () => {
    const rare = runSolve(frozen, ask);
    const either = runSolve(frozen, { ...ask, magicCounts: true });
    if (rare.kind !== 'lab' || either.kind !== 'lab') throw new Error('wrong kind');
    expect(either.markov.bound).toBe('exact');
    expect(either.markov.expectedCost).toBeLessThan(rare.markov.expectedCost);
    expect(mainLine(either.markov).steps.length).toBeGreaterThan(0);
    const best = { routes: either.markov.routes!, bound: either.markov.bound };
    const check = runSolve(frozen, { kind: 'method', from: ask.from, targets, baseCost: 5, magicCounts: true, best, method: 'best' });
    if (check.kind !== 'method' || !check.method?.ok) throw new Error('not checked');
    // The plan written as rules and costed on its own lattice: the same number, to the solve’s tolerance.
    expect(Math.abs(check.method.cost / either.markov.expectedCost - 1)).toBeLessThan(1e-3);
  });

  it('from an item you hold: a Magic one with both modifiers costs nothing more', () => {
    const held: ExistingItem = { ...item, rarity: 'magic', suffixes: [{ modId: s0, tierDisplay: 99 }] };
    const got = runSolve(frozen, { kind: 'item', item: held, targets, magicCounts: true });
    if (got.kind !== 'item') throw new Error('wrong kind');
    expect(got.markov.expectedCost).toBe(0);
  });
});

describe('runSolve — dispatches to the same planners the UI called inline', () => {
  it('lab from a white base matches optimize()', () => {
    const got = runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets });
    expect(got.kind).toBe('lab');
    if (got.kind !== 'lab') return;
    expect(got.result).toEqual(optimize(eng, 'Wands', 82, targets));
    expect(got.alts).toBeNull(); // no budget ⇒ the near-miss question wasn't asked
  });

  it('lab from a carved item matches optimizeItem()', () => {
    const got = runSolve(eng, { kind: 'lab', from: { item }, targets });
    if (got.kind !== 'lab') throw new Error('wrong kind');
    expect(got.result).toEqual(optimizeItem(eng, item, targets));
  });

  /**
   * Socketed runes have to reach EVERY planner in a solve, exactly as `excluded` does: a frontier built
   * without them beside a model built with them would be two answers to different questions.
   *
   * Serle's Triumph is the visible case — four suffixes are refused outright without it — and it rides
   * in on the OPTIONS from white, where there is no item to carry it, and on the ITEM everywhere else.
   */
  /**
   * The Spirit Star Sceptre's craft: two Alloys, which need Astrid's Creativity, plus three rolled
   * modifiers to carry a white base up to Rare for them.
   *
   * Chosen over a four-suffix craft (Serle's Triumph, the other visible rune) because this one is small
   * enough to solve twice inside a test — the four-suffix lattice took 47 s here, which is a
   * measurement, not a check.
   */
  const twoAlloys = [
    'Sceptres/LocalIncreasedSpiritPercent', 'Sceptres/AlliesInPresenceAllResistances',
    'Sceptres/AlliesInPresenceAllDamage', 'Sceptres/PerfectEssence_MinionGainPuppetMasterOnCommand',
    'Sceptres/PerfectEssence_MaximumPuppeteerStacks',
  ].map((modId) => ({ modId, tierDisplay: 99 }));

  it('carries socketed runes to the from-white planners', () => {
    const runes = ['astrids-creativity'];
    const from = { baseId: 'Sceptres', level: 82 };
    const got = runSolve(eng, { kind: 'lab', from, targets: twoAlloys, runes });
    if (got.kind !== 'lab') throw new Error('wrong kind');
    expect(got.result).toEqual(optimize(eng, 'Sceptres', 82, twoAlloys, { runes }));
    // …and the same craft without the rune is a different answer: an item holds one crafted modifier.
    const bare = runSolve(eng, { kind: 'lab', from, targets: twoAlloys });
    if (bare.kind !== 'lab') throw new Error('wrong kind');
    expect(bare.result).not.toEqual(got.result);
    // ~17 s alone; over 60 s once the whole suite runs beside it (measured 62–69 s, 2026-09-23), so the
    // limit is set for the loaded machine — the same call craftedCap.test made.
  }, 300_000);

  it('carries them onto the item a from-item solve is handed', () => {
    const runes = ['astrids-creativity'];
    const got = runSolve(eng, { kind: 'item', item, targets, runes });
    if (got.kind !== 'item') throw new Error('wrong kind');
    expect(got.plan).toEqual(optimizeItem(eng, { ...item, runes }, targets));
  });

  // Declared timeout: the near-miss search runs a full Pareto solve per relaxed target, ~8s locally.
  // CI is slower than the 30s default allows for a test that is legitimately this expensive.
  it('lab with a budget also answers the near-miss question', () => {
    const got = runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, budget: 600 });
    if (got.kind !== 'lab') throw new Error('wrong kind');
    expect(got.alts).toEqual(alternatives(eng, 'Wands', 82, targets, 600));
  }, 60_000);

  // The UI passes '' when the budget box is empty and NaN can reach here from a half-typed number;
  // neither should be treated as "budget zero", which would claim nothing at all is affordable.
  it.each([undefined, 0, -5, NaN])('skips the budget search for %s', (budget) => {
    const got = runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, budget: budget as number });
    if (got.kind !== 'lab') throw new Error('wrong kind');
    expect(got.alts).toBeNull();
  });

  /**
   * The base price is the MDP's `restartCost`, and it is the number that decides whether "bin it and
   * roll another" beats repairing the item in hand. At 0 it beats nearly everything — measured at
   * 1,015 of 1,041 policy states choosing to start over — so a player for whom bases are NOT free was
   * getting advice built on someone else's economy. Two assertions, because the cost alone could move
   * for any number of reasons: the price has to reach the model AND change what it does.
   *
   * FROZEN prices, for the same reason the policy-iteration block below uses them: the claim is about
   * the SOLVER — that `restartCost` reaches the model and changes the policy — not about this week's
   * market. The second assertion counts "Start over" nodes in the returned graph, and that graph is
   * the visit-ranked closure, so its SHAPE moves with the sheet even when the model's behaviour has
   * not. A live refresh flipped the count 6/26 the wrong way on 2026-09-03 with no code change behind
   * it; the same run passed against the previous sheet.
   */
  it('charges the base price the player set, and stops binning items when it bites', () => {
    const frozenEng = { data: eng.data, prices: loadFrozenPrices() };
    const solveAt = (baseCost?: number) => {
      // Essences excluded: the claim is about binning, and since 2026-11-13 a rolled target may also be
      // forced by its Essence (essenceTwins.ts), which rebuilds this craft's whole graph around one
      // Magic → Rare step. Counted on the lattice the claim was measured on.
      const got = runSolve(frozenEng, {
        kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, excluded: [...NO_ESSENCES],
        ...(baseCost === undefined ? {} : { baseCost }),
      });
      if (got.kind !== 'lab') throw new Error('wrong kind');
      if (!got.markov.applicable || !got.markov.feasible) throw new Error('no model');
      return got.markov;
    };
    const free = solveAt(0);
    const dear = solveAt(50);
    expect(dear.expectedCost).toBeGreaterThan(free.expectedCost);
    const binning = (m: typeof free) =>
      m.nodes.filter((n) => n.action?.startsWith('Start over')).length;
    expect(binning(dear)).toBeLessThan(binning(free));
    // Omitted ⇒ WHITE_BASE_COST, which is 0 — so the default must agree with an explicit 0 rather
    // than quietly being some other number.
    expect(solveAt(undefined).expectedCost).toBeCloseTo(free.expectedCost, 6);
  }, 60_000);

  /**
   * A rolled target may also be met by its Essence (essenceTwins.ts) — the Greater Essence of Insulation
   * IS the rolled Fire Resistance T3. On a white base both planners now offer it, and the player's own
   * "I don't have essences" takes it away again. FROZEN prices: the claim is that the offer reaches both
   * planners and is played, not what this week's essence costs.
   */
  it('lets a rolled target come from its Essence, unless essences are excluded', () => {
    const frozenEng = { data: eng.data, prices: loadFrozenPrices() };
    const ring = [{ modId: 'Rings/IncreasedMana', tierDisplay: 3 }, { modId: 'Rings/FireResistance', tierDisplay: 3 }];
    const solveWith = (excluded: readonly string[]) => {
      const got = runSolve(frozenEng, { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: ring, excluded: [...excluded] });
      if (got.kind !== 'lab' || !got.markov.applicable || !got.markov.feasible) throw new Error('no model');
      return got;
    };
    const offered = solveWith([]);
    const without = solveWith(NO_ESSENCES);
    expect(offered.markov.bound).toBe('exact');
    expect(without.markov.bound).toBe('exact');
    expect(offered.markov.expectedCost).toBeLessThan(without.markov.expectedCost);
    // The true cost plays it, and names it…
    const acts = (m: typeof offered.markov) => m.nodes.map((n) => n.action ?? '');
    expect(acts(offered.markov).some((a) => a.startsWith('Greater Essence of'))).toBe(true);
    expect(acts(without.markov).some((a) => a.includes('Essence'))).toBe(false);
    // …excluded, none is even offered (no position spent on an Essence the player cannot buy)…
    const twinPositions = (m: typeof offered.markov) => (m.routes?.positions ?? []).flat().filter((id) => id.includes('/Essence_'));
    expect(twinPositions(offered.markov).length).toBeGreaterThan(0);
    expect(twinPositions(without.markov)).toEqual([]);
    // …and the step routes offer it too.
    const essenceStep = (r: typeof offered.result) => r.frontier.some((plan) => plan.steps.some((st) => st.currency === 'essence'));
    expect(essenceStep(offered.result)).toBe(true);
    expect(essenceStep(without.result)).toBe(false);
  }, 60_000);

  it('shows an Essence’s modifier at the tier of the target it stands in for', () => {
    // A Magic Ring that already has its Mana, asking three more: the Essence that makes it Rare lands one
    // of them, and the plan still has an Exalt or a bone to play — so the graph shows the twin ON the
    // item, mid-route. It must read T3 like the rolled target it replaces, not "1", which is the Greater
    // Essence's own level.
    const magic: ExistingItem = {
      baseId: 'Rings', level: 82, rarity: 'magic',
      prefixes: [{ modId: 'Rings/IncreasedMana', tierDisplay: 1 }], suffixes: [],
    };
    const got = runSolve({ data: eng.data, prices: loadFrozenPrices() }, {
      kind: 'item', item: magic,
      targets: [
        { modId: 'Rings/IncreasedMana', tierDisplay: 3 }, { modId: 'Rings/FireResistance', tierDisplay: 3 },
        { modId: 'Rings/ColdResistance', tierDisplay: 3 }, { modId: 'Rings/IncreasedLife', tierDisplay: 3 },
      ],
    });
    if (got.kind !== 'item' || !got.markov.applicable || !got.markov.feasible) throw new Error('no model');
    const positions = got.markov.routes!.positions;
    const twinBits = positions.reduce((m, ids, i) => (ids.some((id) => id.includes('/Essence_')) ? m | (1 << i) : m), 0);
    const withTwin = got.markov.nodes.filter((n) => !n.isGoal && (Number(n.key.split(':')[0]) & twinBits) !== 0);
    expect(withTwin.length).toBeGreaterThan(0);
    for (const n of withTwin) for (const p of n.present) expect(p.tier).toBe(3);
  }, 120_000);

  it('offers no Essence on an item you hold — a Rare cannot take one', () => {
    const at = (excluded: readonly string[]) => {
      const got = runSolve(eng, { kind: 'item', item, targets, excluded: [...excluded] });
      if (got.kind !== 'item') throw new Error('wrong kind');
      return got.markov;
    };
    expect(at([])).toEqual(at(NO_ESSENCES));
  });

  // A held item cannot be thrown away and re-bought, so the price must not reach that model at all.
  it('ignores a base price on a craft that starts from an item you hold', () => {
    const at = (baseCost: number) => {
      const got = runSolve(eng, { kind: 'lab', from: { item }, targets, baseCost });
      if (got.kind !== 'lab') throw new Error('wrong kind');
      return got.markov;
    };
    expect(at(50)).toEqual(at(0));
  });

  /**
   * Only a from-white Lab solve carries the solved policy. It is the one craft with an "instead" to
   * price — an item you buy against a white base — and the table is the whole lattice, so nothing else
   * pays to ship it. The echoed `restartCost` is what the Lab's "worth up to" is summed against, read
   * from the result because the Base cost field can change after the solve.
   */
  // Craft along follows the plan move by move on every tab, so every exact solve carries it — but only a
  // white base can start over, so only it carries a restart cost.
  it('carries the solved policy on every solve, and a restart cost only from a white base', () => {
    const white = runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, baseCost: 7 });
    const carved = runSolve(eng, { kind: 'lab', from: { item }, targets });
    const held = runSolve(eng, { kind: 'item', item, targets });
    if (white.kind !== 'lab' || carved.kind !== 'lab' || held.kind !== 'item') throw new Error('wrong kind');
    expect(white.markov.restartCost).toBe(7);
    for (const m of [white.markov, carved.markov, held.markov]) expect(m.routes).toBeDefined();
    for (const m of [carved.markov, held.markov]) expect(m.restartCost).toBeUndefined();
  });

  it('draws the route from any starting item of a Lab result, ready for the graph', () => {
    const got = runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, baseCost: 7 });
    if (got.kind !== 'lab') throw new Error('wrong kind');
    const m = got.markov;
    const starts = m.holdings!.filter((h) => h.present.length === 1);
    expect(new Set(starts.map((h) => h.rarity))).toEqual(new Set(['magic', 'rare']));
    for (const h of starts) {
      const route = routeFor(eng, m, h.key)!;
      expect(route.expectedCost).toBe(h.cost);
      // `holdings[].present` is still a list of labels; a graph NODE's positions carry the side and
      // the asked tier besides, so the two are compared on the text they share.
      expect(route.nodes[0]!).toMatchObject({ isStart: true, rarity: h.rarity });
      expect(route.nodes[0]!.present.map((p) => p.text)).toEqual(h.present);
      // A route answers one question; the craft's table, rows and bare cost stay with the craft.
      expect(route.routes).toBeUndefined();
      expect(route.holdings).toBeUndefined();
      expect(route.restartCost).toBe(7);
      const fresh = route.nodes.filter((n) => n.isRestart);
      expect(fresh.length).toBeLessThanOrEqual(1);
      for (const n of fresh) expect(n.expectedCost).toBe(m.expectedCost);
    }
    expect(routeFor(eng, m, 'not-a-state')).toBeNull();
  });

  // "Play it out" on the gear tabs: the same solve, its plan then played on real items to a clock of its own
  // — seconds, which the bar has to show moving, under its own label, to the end.
  it('plays the plan out when asked, on both gear tabs, and only then', () => {
    const plain = runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, baseCost: 7 });
    if (plain.kind !== 'lab') throw new Error('wrong kind');
    expect(plain.markov.replay).toBeUndefined();
    for (const req of [
      { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, baseCost: 7, playOut: true },
      { kind: 'item', item, targets, playOut: true },
    ] satisfies SolveRequest[]) {
      const seen: SolveProgress[] = [];
      const m = runSolve(eng, req, (p) => seen.push(p)).markov;
      const r = m.replay!;
      expect(r.runs).toBeGreaterThan(1_000);
      expect(r.seen).toEqual([]);
      expect(r.costPercentiles).toHaveLength(101);
      // The line-by-line bill adds up to what the crafts spent — restarts included, at the base price.
      expect(r.spendByMove.reduce((a, l) => a + l.spent, 0)).toBeCloseTo(r.meanCost, 6);
      expect(seen.filter((p) => p.phase === 'playout').length).toBeGreaterThan(1);
      for (let i = 1; i < seen.length; i++) expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
      expect(seen[seen.length - 1]).toEqual({ phase: 'playout', fraction: 1 });
      if (req.kind === 'lab') {
        expect(m.expectedCost).toBeCloseTo(plain.markov.expectedCost, 9);
        expect(r.spendByMove.find((l) => l.label === 'Start over with a new base')?.count).toBeGreaterThan(0);
      }
    }
  });

  it('item returns both the frontier and the MDP, matching the direct calls', () => {
    const got = runSolve(eng, { kind: 'item', item, targets });
    if (got.kind !== 'item') throw new Error('wrong kind');
    expect(got.plan).toEqual(optimizeItem(eng, item, targets));
    // With the solved policy kept, as the Item tab asks for it (Craft along reads it).
    expect(got.markov).toEqual(optimizeItemMarkov(eng, item, targets, { keepRoutes: true }));
  });

  // A progress callback must not perturb the answer — it is observation, not participation.
  it('produces identical results with and without a progress callback', () => {
    const quiet = runSolve(eng, { kind: 'item', item, targets });
    const noisy = runSolve(eng, { kind: 'item', item, targets }, () => {});
    expect(noisy).toEqual(quiet);
  });
});

describe('an item the player can buy again', () => {
  const alone = runSolve(eng, { kind: 'item', item, targets });
  if (alone.kind !== 'item' || !alone.markov.applicable) throw new Error('expected a solved item');
  const solveAt = (another: number, onProgress?: (p: SolveProgress) => void) => {
    const r = runSolve(eng, { kind: 'item', item, targets, another }, onProgress);
    if (r.kind !== 'item' || !r.markov.applicable) throw new Error('expected a solved item');
    return r.markov;
  };

  it('starts over at the price typed, and never costs more than the only one would', () => {
    expect(alone.markov.applicable && alone.markov.restartCost).toBeUndefined();
    const only = alone.markov.applicable ? alone.markov.expectedCost : NaN;
    const free = solveAt(0);
    const cheap = solveAt(1);
    const dear = solveAt(1e6);
    expect(free).toMatchObject({ restartCost: 0, bound: 'exact' });
    expect(cheap).toMatchObject({ restartCost: 1, bound: 'exact' });
    // A cheap one is worth giving up on; one nobody would buy again leaves the only item's plan.
    expect(free.expectedCost).toBeLessThan(cheap.expectedCost);
    expect(cheap.expectedCost).toBeLessThan(only);
    expect(Math.abs(dear.expectedCost - only) / only).toBeLessThan(1e-5);
  });

  it('keeps its bar moving forward through every stage, to the end', () => {
    const seen: number[] = [];
    solveAt(1, (p) => seen.push(p.fraction));
    expect(seen.length).toBeGreaterThan(5);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThanOrEqual(seen[i - 1]!);
    expect(seen[seen.length - 1]).toBe(1);
  });
});

describe('progress reporting', () => {
  it('advances monotonically and finishes at 1', () => {
    const seen: SolveProgress[] = [];
    runSolve(eng, { kind: 'item', item, targets }, (p) => seen.push(p));
    expect(seen.length).toBeGreaterThan(1);
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
    }
    expect(seen[0]!.fraction).toBe(0);
    expect(seen[seen.length - 1]!.fraction).toBe(1);
  });

  // The phases are weighted by the time they take, and that depends on how the craft is solved: one that can be started over
  // is nearly all building, a held item that cannot be is mostly sweeping. One set of weights for both left the bar standing
  // still for 21 s of a 36 s solve (2026-12-25). The ordering, the endpoints and room at both ends, not the constants.
  it('weights the phases by how the craft is solved, and leaves neither one a cliff', () => {
    const built = (['costed', 'swept'] as const).map((how) => {
      expect(toFraction({ phase: 'actions', done: 0, total: 100 }, how)).toBe(0);
      expect(toFraction({ phase: 'solve', done: 1, total: 1 }, how)).toBe(1);
      return toFraction({ phase: 'actions', done: 100, total: 100 }, how);
    });
    expect(built[0]).toBeGreaterThan(0.5);
    expect(built[0]).toBeLessThanOrEqual(0.9);
    expect(built[1]).toBeLessThan(0.5);
    expect(built[1]).toBeGreaterThan(0);
  });

  // The whole bar of a craft with every kind of work in it, against the solver's own steps: smaller crafts, the solve without
  // bones, a Fracturing Orb's locked items, then each plan costed. The longest jump is what a player sees as standing still.
  it('moves in small steps through a craft whose items can be locked', () => {
    const wand = eng.data.bases.get('Wands')!.pools.normal;
    const seen: SolveProgress[] = [];
    runSolve({ data: eng.data, prices: { ...loadFrozenPrices(), currency: { ...loadFrozenPrices().currency, fracture: 50 } } }, {
      kind: 'lab', from: { baseId: 'Wands', level: 82 },
      targets: [wand.prefixes[0]!, wand.prefixes[1]!, wand.suffixes[0]!].map((modId) => ({ modId, tierDisplay: 2 })),
      effort: { maxMillis: 60_000, maxNodes: 100, maxSweeps: 100_000, solver: 'policy' },
    }, (p) => seen.push(p));
    const shown = seen.map((p) => p.fraction).filter((f, i, all) => f !== all[i - 1]);
    const steps = shown.map((f, i) => f - (shown[i - 1] ?? 0));
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steps.slice(0, -1))).toBeLessThan(0.05);
    expect(steps.at(-1)).toBeLessThan(0.15); // how many rounds of plans it takes is known only once nothing is left to gain
    expect(new Set(seen.map((p) => p.phase))).toEqual(new Set(['plan', 'withoutBones', 'actions', 'solve']));
  });

  it('keeps room at the end for the pass with the Omen of Whittling, where it is in play', () => {
    const prices = { ...loadFrozenPrices(), omens: { ...loadFrozenPrices().omens, OmenofWhittling: 1 } };
    const wand = eng.data.bases.get('Wands')!.pools.normal;
    const run = (excluded: readonly string[]) => {
      const seen: SolveProgress[] = [];
      const got = runSolve({ data: eng.data, prices }, {
        kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [wand.prefixes[0]!, wand.suffixes[0]!].map((modId) => ({ modId, tierDisplay: 1 })),
        baseCost: 30, effort: { maxMillis: 60_000, maxNodes: 100, maxSweeps: 100_000, solver: 'policy' }, excluded: ['desecrate', 'desecrate_ancient', ...excluded],
      }, (p) => seen.push(p));
      if (got.kind !== 'lab') throw new Error('expected a lab result');
      for (let i = 1; i < seen.length; i++) expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
      expect(seen.at(-1)!.fraction).toBe(1);
      return { seen, got };
    };
    const on = run([]);
    const first = on.seen.find((p) => p.phase === 'omen')!;
    expect(first.fraction).toBeLessThan(0.95);
    expect(on.got.markov.nodes.some((n) => n.action?.includes('Omen of Whittling'))).toBe(true);
    // Excluded, it is not in play: no such phase, and the same bar as ever.
    const off = run(['OmenofWhittling']);
    expect(off.seen.some((p) => p.phase === 'omen')).toBe(false);
    expect(off.got.markov.expectedCost).toBeGreaterThan(on.got.markov.expectedCost);
  });

  it('goes on through the smaller crafts of a held item that ran out, and never back', () => {
    const seen: SolveProgress[] = [];
    const other = eng.data.bases.get('Wands')!.pools.normal.suffixes.find((id) => id !== s0)!;
    // An "or": without one, this craft with nothing to lock has no smaller one.
    const choice = [{ modId: p0, tierDisplay: 99, slot: 0 }, { modId: s0, tierDisplay: 99, slot: 1 }, { modId: other, tierDisplay: 99, slot: 1 }];
    runSolve(eng, { kind: 'item', item, targets: choice, effort: { maxMillis: 60_000, maxNodes: 100, maxSweeps: 3 } }, (p) => seen.push(p));
    for (let i = 1; i < seen.length; i++) expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
    expect(seen.some((p) => p.phase === 'solve')).toBe(true);
    expect(seen.some((p) => p.phase === 'narrowed' && p.fraction < 1)).toBe(true);
    expect(seen.at(-1)).toEqual({ phase: 'narrowed', fraction: 1 });
  });

  it('never divides by zero when a phase has nothing to do', () => {
    for (const phase of ['actions', 'solve'] as const) {
      const f = toFraction({ phase, done: 0, total: 0 } satisfies MarkovProgress);
      expect(Number.isFinite(f)).toBe(true);
    }
  });

  // A lab compute WITH a budget is slow — the budget search visits up to 200 nodes, each a full Pareto
  // run (~7.3s at 6 targets) — but it used to report nothing at all, so the bar sat at 0% for the whole
  // wait while only the elapsed counter moved. It now follows the node count.
  it('reports progress through the budget search, which is the slow half of a lab compute', () => {
    const seen: SolveProgress[] = [];
    runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, budget: 600 }, (p) => seen.push(p));
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.some((p) => p.phase === 'alternatives')).toBe(true);
    // Monotone ACROSS phases too — planning must hand over to the search without the bar going back.
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
    }
    expect(seen[0]!.fraction).toBeLessThan(0.2);
    // …and it must finish AT the top. The node cap is a ceiling, not a forecast, so a search that
    // stops early (196 of 200 is typical) would otherwise strand the bar just short of done.
    expect(seen[seen.length - 1]!.fraction).toBe(1);
  });

  // REGRESSION. A from-scratch compute with no budget reported nothing at all — the bar sat at 0%
  // while the elapsed counter ticked. Both of its phases report now: the step planner, then the
  // true-cost model, which is the slow one when there is no budget search to follow.
  it('reports through both phases of a lab compute with no budget', () => {
    const seen: SolveProgress[] = [];
    runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets }, (p) => seen.push(p));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.some((p) => p.phase === 'plan')).toBe(true);
    // The model's own phases — a bar that went quiet through them is what this test exists to stop.
    expect(seen.some((p) => p.phase === 'actions' || p.phase === 'solve')).toBe(true);
    expect(seen[seen.length - 1]!.fraction).toBe(1);
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
    }
  });

  // With a budget, planning is ~1% of the wall clock (64ms against 7.3s at 6 targets), so it must not
  // eat the bar — otherwise the search that follows would have almost none of it left.
  it('keeps planning to a thin slice when a budget search follows it', () => {
    const seen: SolveProgress[] = [];
    runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, budget: 600 }, (p) => seen.push(p));
    const planned = seen.filter((p) => p.phase === 'plan');
    expect(planned.length).toBeGreaterThan(0);
    for (const p of planned) expect(p.fraction).toBeLessThanOrEqual(0.1);
  });

  // A watch list adds a replay that runs to its own ~2s clock after a model that, on a tablet, is done in
  // ~30ms. It reported nothing, so the bar sat full through the whole replay — which reads as hung.
  it('reports through the replay a watch list adds, and gives it most of the bar', () => {
    const seen: SolveProgress[] = [];
    runSolve(eng, {
      kind: 'lab', from: { baseId: 'Tablets_ritual', level: 100 }, baseCost: 1,
      targets: [{ modId: 'Tablets/MapDroppedGoldIncrease', tierDisplay: 1 }],
      watch: [['Tablets/MapAdditionalModifier']],
    }, (p) => seen.push(p));
    const replayed = seen.filter((p) => p.phase === 'replay');
    expect(replayed.length).toBeGreaterThan(10);
    for (const p of seen.filter((q) => q.phase === 'actions' || q.phase === 'solve')) {
      expect(p.fraction).toBeLessThanOrEqual(0.4);
    }
    expect(replayed[0]!.fraction).toBeLessThan(0.5);
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
    }
    // …and it ends on the replay's own label, not by jumping back to the model's.
    expect(seen[seen.length - 1]).toEqual({ phase: 'replay', fraction: 1 });
  });

  it('leaves the budget search results unchanged when a progress callback is attached', () => {
    const req = { kind: 'lab' as const, from: { baseId: 'Wands', level: 82 }, targets, budget: 600 };
    expect(runSolve(eng, req, () => {})).toEqual(runSolve(eng, req));
  });
});

/**
 * The Search-effort setting has to REACH the solver, and this is the only test that can tell.
 *
 * `maxIters` was a hardcoded 100,000 the ladder could not touch, so on a craft that exhausts its
 * sweeps the clock never bound and "Patient — several minutes" bought exactly nothing. Asserting the
 * preset table alone cannot catch that: a preset can carry a perfectly good number that no one passes
 * on. Deleting the one line in `runSolve` that threads it left every other test green.
 *
 * So this test is behavioural. One sweep cannot converge anything; a full budget converges this
 * craft. If the wiring goes, the two runs stop differing and the test fails.
 */
/**
 * TODO 20: with a bone priced, a from-white craft is solved without bones first and that plan seeds the
 * solve with them (markovBoneFree.ts). The frozen sheet prices a Wand's bone; three Wand targets a tier
 * below the top. How much faster that is, and which crafts it rescues at Standard, is a measurement
 * (docs/validation.md): a sweep window that separated the two solves here closed when the junk-family
 * correction (TODO 23) changed how fast both converge, so this pins what the page shows instead.
 */
describe('a from-white craft with a bone priced', () => {
  const frozen = { data: eng.data, prices: loadFrozenPrices() };
  const wand = eng.data.bases.get('Wands')!.pools.normal;
  const three = [wand.prefixes[0]!, wand.prefixes[1]!, wand.suffixes[0]!].map((modId) => ({ modId, tierDisplay: 2 }));
  const capped = { maxMillis: 60_000, maxNodes: 100, maxSweeps: 100_000, solver: 'policy' as const };
  const white = { baseId: 'Wands', level: 82, rarity: 'normal' as const, prefixes: [], suffixes: [] };

  it('is solved without bones first, and reaches the two-phase solve’s exact answer', () => {
    const alone = optimizeItemMarkov(frozen, white, three, { restartCost: 0, solver: 'policy' });
    expect(alone).toMatchObject({ feasible: true, bound: 'exact' });

    const seen: SolveProgress[] = [];
    const got = runSolve(frozen, { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: three, effort: capped }, (p) => seen.push(p));
    expect(got.markov).toMatchObject({ applicable: true, feasible: true, bound: 'exact' });
    expect(got.markov.withoutBones).toBeUndefined();
    expect(got.markov.expectedCost).toBeCloseTo(alone.expectedCost, 6);
    // The bar: the solve without bones under its own label, then the one with them, never backwards.
    const labels = seen.map((p) => p.phase);
    expect(labels.indexOf('withoutBones')).toBeGreaterThan(-1);
    expect(labels.lastIndexOf('withoutBones')).toBeLessThan(labels.lastIndexOf('solve'));
    for (let i = 1; i < seen.length; i++) expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
    expect(seen[seen.length - 1]).toEqual({ phase: 'solve', fraction: 1 });
  });

  it('keeps an item held to one solve of its own', () => {
    const seen: SolveProgress[] = [];
    const carved = runSolve(frozen, { kind: 'lab', from: { item: { ...item, prefixes: [] } }, targets: three, effort: capped }, (p) => seen.push(p));
    expect(carved.markov.withoutBones).toBeUndefined();
    expect(seen.some((p) => p.phase === 'withoutBones')).toBe(false);
  });
});

/**
 * A from-white craft of four or more slot groups is built up from smaller crafts first (markovBuildUp.ts),
 * which report under their own label over a thin slice at the front of the model's span. Whether a craft
 * is built up is known only once the first of them reports, so a craft that is not must keep the bar it
 * always had. Four Ring targets on the frozen sheet, each request ~0.2–0.4 s.
 */
describe('a from-white craft built up from smaller crafts', () => {
  const frozen = { data: eng.data, prices: loadFrozenPrices() };
  const four = ['IncreasedLife', 'IncreasedMana', 'ColdResistance', 'ChaosResistance']
    .map((m) => ({ modId: `Rings/${m}`, tierDisplay: 99 }));
  const standard = { maxMillis: 60_000, maxNodes: 100, maxSweeps: 100_000, solver: 'policy' as const };
  // Without Desecration the craft is solved once; with it, the solve without bones is the one built up.
  const ring = (targets: typeof four, excluded: string[]): SolveRequest =>
    ({ kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets, excluded, effort: standard });
  const progress = (req: SolveRequest): SolveProgress[] => {
    const seen: SolveProgress[] = [];
    runSolve(frozen, req, (p) => seen.push(p));
    return seen;
  };

  it('reports the smaller crafts first, under their own label, and never moves the bar backwards', () => {
    for (const excluded of [['desecrate'], []]) {
      const seen = progress(ring(four, excluded));
      const phases = seen.map((p) => p.phase);
      const first = phases.indexOf('smaller');
      const last = phases.lastIndexOf('smaller');
      expect(first).toBeGreaterThan(-1);
      // After planning and before any solve they seed — and the solve after them starts where they end.
      expect(phases.slice(0, first).every((p) => p === 'plan')).toBe(true);
      expect(phases.slice(first, last + 1).every((p) => p === 'smaller')).toBe(true);
      expect(seen[last + 1]!.fraction).toBe(seen[last]!.fraction);
      for (let i = 1; i < seen.length; i++) expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
      expect(seen[seen.length - 1]).toEqual({ phase: 'solve', fraction: 1 });
    }
  });

  it('keeps a craft of three targets on the bar it had before', () => {
    for (const excluded of [['desecrate'], []]) {
      const seen = progress(ring(four.slice(0, 3), excluded));
      expect(seen.some((p) => p.phase === 'smaller')).toBe(false);
      // The model's first report sits exactly where planning ended: no slice is held for the smaller
      // crafts a three-target craft never solves.
      const model = seen.findIndex((p) => p.phase !== 'plan');
      expect(seen[model]!.fraction).toBe(seen[model - 1]!.fraction);
      for (let i = 1; i < seen.length; i++) expect(seen[i]!.fraction).toBeGreaterThanOrEqual(seen[i - 1]!.fraction);
      expect(seen[seen.length - 1]).toEqual({ phase: 'solve', fraction: 1 });
    }
  });

  // At 2,000 sweeps the full craft settles only from the smaller crafts' seed (phase A alone refuses it —
  // see the policy-iteration block below), so a callback that changed what they do would show here.
  it('gives the same answer with and without a progress callback', () => {
    const req: SolveRequest = { ...ring(four, ['desecrate']), effort: { ...standard, maxSweeps: 2_000 } };
    const quiet = runSolve(frozen, req);
    expect(quiet.kind === 'lab' && quiet.markov.bound).toBe('exact');
    expect(runSolve(frozen, req, () => {})).toEqual(quiet);
  });
});

describe('Search effort reaches value iteration, not just the preset table', () => {
  const generous = { maxMillis: 60_000, maxNodes: 200 };
  const run = (maxSweeps: number) =>
    runSolve(eng, { kind: 'item', item, targets, effort: { ...generous, maxSweeps } });

  it('a one-sweep budget cannot converge', () => {
    const got = run(1);
    if (got.kind !== 'item') throw new Error('wrong kind');
    expect(got.markov?.converged).toBe(false);
  });

  it('a full budget does', () => {
    const got = run(100_000);
    if (got.kind !== 'item') throw new Error('wrong kind');
    expect(got.markov?.converged).toBe(true);
  });
});

/**
 * The whole point of putting policy iteration on every rung, asserted end to end through `runSolve`.
 *
 * Value iteration stops on a residual TOLERANCE, so when it runs out the app can only say "at most x".
 * Policy iteration stops on a CERTIFICATE — the policy stopped changing, so no action anywhere improves
 * on it — and returns the exact cost. Measured across 18 crafts, PI produced a ceiling zero times.
 *
 * Bounded by SWEEPS rather than by the clock, deliberately: a wall-clock cap would make this flaky by
 * construction, green on a slow machine and red on a fast one. Sweep counts are deterministic.
 */
/**
 * A planner that DECLINES a craft must not take the other planner's answer with it.
 *
 * `markovOrReason` has always protected the frontier from a model failure. Nothing protected the
 * reverse until it became reachable: the step planner throws on a lone essence-only target ("needs a
 * Magic item first — include at least one rollable mod"), and the MDP learned to buy an Essence on
 * 2026-08-28 — so from that day the app was throwing away an answer it had.
 */
describe('a planner that declines does not delete the other one', () => {
  const essenceOnly = (): SolveRequest => {
    const wands = listMods(eng.data, 'Wands');
    const ess = [...wands.prefixes, ...wands.suffixes].find((m) => m.source === 'essence')!;
    return {
      kind: 'lab', from: { baseId: 'Wands', level: 82 },
      targets: [{ modId: ess.id, tierDisplay: 99 }],
    };
  };

  it('a lone essence target still returns the model’s answer', () => {
    const got = runSolve(eng, essenceOnly());
    if (got.kind !== 'lab') throw new Error('wrong kind');
    // The step planner refused the shape…
    expect(got.result.frontier).toEqual([]);
    expect(got.result.reason).toMatch(/step planner can.t lay out this craft/i);
    expect(got.result.reason).toMatch(/rollable mod/i); // …carrying its OWN sentence, not a generic one
    // …and the model answered anyway, which is the whole point.
    expect(got.markov?.feasible).toBe(true);
    expect(got.markov.expectedCost).toBeGreaterThan(0);
    expect(Number.isFinite(got.markov.expectedCost)).toBe(true);
  }, 120_000);

  it('leaves a craft both planners CAN do completely untouched', () => {
    const got = runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets });
    if (got.kind !== 'lab') throw new Error('wrong kind');
    expect(got.result.frontier.length).toBeGreaterThan(0);
    expect(got.result.reason).toBeUndefined(); // no reason means nothing was caught
  });

  /**
   * The budgeted path survives too.
   *
   * The near-miss search runs the SAME planner per relaxed target, so it can throw the same way — but
   * it does not on THIS input, and the test says so rather than pretending otherwise: relaxing a
   * one-target craft produces sub-crafts that never hit the lone-essence guard. Its catch in
   * `runSolve` is therefore defensive, reachable only when every relaxation still leaves an
   * essence-only target standing alone. What this pins is the property that matters either way — a
   * budget must not turn a working compute into a thrown one.
   */
  it('survives the budgeted path too', () => {
    const got = runSolve(eng, { ...essenceOnly(), budget: 600 } as SolveRequest);
    if (got.kind !== 'lab') throw new Error('wrong kind');
    expect(got.markov?.feasible).toBe(true);
    expect(got.result.reason).toMatch(/step planner can.t lay out this craft/i);
  }, 120_000);
});

describe('policy iteration answers where value iteration can only bound', () => {
  // FROZEN prices for this block alone. The claim is about the SOLVERS — that policy iteration is
  // exact where value iteration can only bound, at the same sweep budget — but whether a given craft
  // is hard enough to separate them depends on what the orbs cost, and the sheet now refreshes hourly.
  // On 2026-09-02 the omens went live from poe.ninja's Ritual feed and this craft became easy enough
  // that VI settled it too, so the test failed while asserting something still true of the solvers.
  // Everything else in this file keeps reading the shipped sheet.
  //
  // Desecration excluded for the same reason. Until 2026-09-10 a price gate kept bones off this ring
  // (the collarbone is 7.69ex on this sheet, over three Exalts); bones now compete at any price, and
  // with them the craft is easy enough to settle inside 2,000 sweeps, so "too small for either" had
  // nothing left to refuse. Excluding them is the lattice these numbers were measured on.
  const frozen = { data: eng.data, prices: loadFrozenPrices() };
  //
  // Essences excluded for the same reason again (2026-11-13): a rolled target may now be forced by its
  // Essence (essenceTwins.ts), and with that the craft settles at 5,000 sweeps under value iteration too.
  const ring = {
    kind: 'lab', from: { baseId: 'Rings', level: 82 }, excluded: ['desecrate', ...NO_ESSENCES],
    targets: [
      { modId: 'Rings/IncreasedLife', tierDisplay: 99 }, { modId: 'Rings/IncreasedMana', tierDisplay: 99 },
      { modId: 'Rings/ColdResistance', tierDisplay: 99 }, { modId: 'Rings/ChaosResistance', tierDisplay: 99 },
    ],
  } as const;
  const solve = (maxSweeps: number, solver: 'value' | 'policy') => {
    const got = runSolve(frozen, {
      ...ring, effort: { maxMillis: 120_000, maxNodes: 200, maxSweeps, solver },
    });
    if (got.kind !== 'lab') throw new Error('wrong kind');
    return got.markov;
  };

  it('turns a ceiling into an exact answer at the same budget', () => {
    const vi = solve(5_000, 'value');
    const pi = solve(5_000, 'policy');
    expect(vi.bound).toBe('upper');   // ≤ 8,906 — an honest ceiling, and 11x the truth
    expect(pi.bound).toBe('exact');   // 781.25
    // A from-white solve truncates DOWNWARD, so VI's ceiling must sit above the exact cost. If this
    // ever inverts, the bound is being read the wrong way round somewhere.
    expect(vi.expectedCost).toBeGreaterThan(pi.expectedCost);
  }, 60_000);

  // …and it never refuses where value iteration answers. "No number" comes from phase A running out of sweeps, and policy
  // iteration has skipped phase A for a craft that can start over since 2026-12-25: from smaller crafts' plan for four
  // targets like these, else from a guessed one. So 50 sweeps, too few for value iteration to settle even one of them, give the
  // answer a generous budget gives.
  it.each([50, 2_000])('answers exactly on %i sweeps, where value iteration refuses', (sweeps) => {
    expect(solve(sweeps, 'value').feasible).toBe(false);
    const tight = solve(sweeps, 'policy');
    const generous = solve(100_000, 'policy');
    expect(tight).toMatchObject({ feasible: true, bound: 'exact' });
    expect(generous).toMatchObject({ feasible: true, bound: 'exact' });
    expect(Math.abs(tight.expectedCost - generous.expectedCost) / generous.expectedCost).toBeLessThan(1e-9);
  }, 60_000);
});

/**
 * A tablet's lattice is a few hundred states, so the Tablets tab asks for `smallLattice`: policy
 * iteration from the heuristic seed, each policy costed by solving its chain outright. Its rarest
 * four-modifier crafts never settled otherwise — at Standard the sweeps ran out in ~1.5 s, and even
 * at Exhaustive's 20,000,000 they "settled" short of the answer, so policy iteration flipped between
 * two plans for good (598M ↔ 324M ex, Ritual's four rarest).
 *
 * `tablet` solves on FROZEN prices. Whether the usual solve settles within its budget is a race between
 * sweeps and the spread of the prices: on the 2026-11-18 sheet (Chaos 66 → 42 ex) Ritual's rarest four
 * settled and that day's price update was held, and with today's code they settle on 14 of the 39 sheets
 * `main` shipped since 2026-09-19 too. "The usual solve cannot put a number on it" is a claim about the
 * solver on one sheet, so it is asserted on a sheet that never moves.
 */
describe('smallLattice — a tablet solved the sure way', () => {
  const frozenEng = { data: eng.data, prices: loadFrozenPrices() };
  const tablet = (mods: string[], smallLattice: boolean, excluded: string[] = []) => runSolve(frozenEng, {
    kind: 'lab', from: { baseId: 'Tablets_ritual', level: 100 },
    targets: mods.map((m) => ({ modId: `Tablets/${m}`, tierDisplay: 1 })), baseCost: 100, fillOnFinish: true,
    effort: { maxMillis: 15_000, maxNodes: 200, maxSweeps: 100_000, solver: 'policy' }, excluded: ['annul', ...excluded], smallLattice,
  });
  const cost = (r: ReturnType<typeof runSolve>) => (r.kind === 'lab' ? r.markov : undefined)!;

  it('gives the same cost where the usual solve already settles', () => {
    const mods = ['MapMonsterEffectiveness', 'MapDroppedItemRarityIncrease', 'RitualTributeIncrease', 'RitualRerollCostIncrease'];
    const usual = cost(tablet(mods, false));
    const sure = cost(tablet(mods, true));
    expect(usual.bound).toBe('exact');
    expect(sure.bound).toBe('exact');
    // 1e-4, not 1e-6. The usual solve stops when a sweep moves less than its tolerance (a thousandth of
    // the cheapest action), which leaves an error that moves with the prices: 2.9e-6 on the frozen sheet
    // this now reads, 1.6e-5 on the 2026-11-05 refresh (0.31 ex on 19,062), which held that refresh while
    // it read the live one. An UNsettled solve is 0.2-0.3% off (docs/validation.md, "A tablet's rarest
    // four"), so 1e-4 still tells the two apart.
    expect(Math.abs(sure.expectedCost - usual.expectedCost) / usual.expectedCost).toBeLessThan(1e-4);
  });

  it('draws the route the way the crafts that finish go — the Chaos included', () => {
    // Reported 2026-09-23: "we say fresh tablets + chaos, but there we only have trans and regal". The
    // line followed only outcomes that moved strictly closer, and from a plain tablet the one such
    // outcome is the 0.3% Transmute that lands the reroll outright — never the Chaos.
    //
    // FROZEN prices: which orb finishes the line is a price call — Chaos sits near 70 Exalts, so the
    // last step flipped between Chaos and Exalt as the live sheet moved, and the 2026-10-26 refresh
    // held its PR on exactly that. The claim is about how the line is drawn, not about the market.
    const r = runSolve({ data: eng.data, prices: loadFrozenPrices() }, {
      kind: 'lab', from: { baseId: 'Tablets_ritual', level: 100 },
      targets: [{ modId: 'Tablets/RitualAdditionalReroll', tierDisplay: 1 }], baseCost: 130,
      // Without the Orb of Alchemy, which now finishes this craft before a Chaos is needed.
      spare: { prefixes: 2, suffixes: 1 }, fillOnFinish: true, excluded: ['annul', 'alchemy'], smallLattice: true,
    });
    const steps = mainLine(cost(r)).steps;
    // Since the junk-family correction (TODO 23, 2026-09-24) the Chaos trades the junk suffix for a
    // junk PREFIX — clearing the suffix side, its family out of the pool — and a second Chaos then lands
    // the reroll. The line still shows the Chaos the report asked about.
    expect(steps.map((s) => s.action.split(' ')[0])).toEqual(['Transmute', 'Regal', 'Chaos', 'Chaos']);
    const chaos = steps[2]!;
    expect(chaos.changes.junk).toEqual({ prefixes: 1, suffixes: -1 });
    expect(chaos.repeats).toBeGreaterThan(0.4); // a junk suffix for a junk suffix: play it again
    expect(steps[3]!.changes.gained).toEqual(['Ritual Altars in Map allow rerolling Favours # additional times']);
    // The Regal on the way can land it too, and says so.
    expect(steps[1]!.lands).toBeGreaterThan(0.003);
  });

  /**
   * Magic tablets someone already rolled, priced off the solve. Fishing a Ritual reroll (a suffix), one
   * holding only a prefix is worth MORE than one holding only a suffix: a Transmute lands a prefix half the
   * time anyway, while a junk suffix sits on the one side the craft needs. For a Temple Rare Monsters +
   * Crystal pair (one target a side) the two are worth about the same.
   *
   * LIVE prices, and only what holds at any price. The ratios themselves are the market's: Ritual's
   * prefix:suffix worth was 0.89:0.71 of a plain tablet on the frozen sheet and 0.93:0.64 on the
   * 2026-11-18 one, the Temple pair 0.84 each (2026-09-23) and 0.90 each (2026-11-18) — so a band
   * around any one of them held the price bot on a day nothing was wrong. The ordering, the bracket and
   * the symmetry are the solve's, and `scripts/market-sweep.mts` holds them across every shipped sheet
   * and four synthetic markets.
   */
  it('prices a Magic tablet already rolled against a plain one, from the solve itself', () => {
    const worth = (base: string, mods: string[], spare: { prefixes: number; suffixes: number }, plain: number) => {
      const m = cost(runSolve(eng, {
        kind: 'lab', from: { baseId: base, level: 100 }, targets: mods.map((modId) => ({ modId, tierDisplay: 1 })),
        baseCost: plain, spare, fillOnFinish: true, excluded: ['annul'], smallLattice: true,
      }));
      const at = new Map(m.routes!.keys.map((k, i) => [k as string, i]));
      const list = standIns((k) => { const i = at.get(k); return i === undefined ? undefined : m.routes!.value[i]; }, m.expectedCost, plain);
      expect(list.map((x) => x.side)).toEqual(['prefix', 'suffix']);
      // Worth something — better than binning it for a plain one — and less than a plain tablet plus the
      // whole craft from it, which is all that holding one modifier could ever save.
      for (const x of list) {
        expect(x.worth).toBeGreaterThan(0);
        expect(x.worth).toBeLessThan(plain + m.expectedCost);
      }
      return (side: 'prefix' | 'suffix') => list.find((x) => x.side === side)!.worth / plain;
    };
    const reroll = worth('Tablets_ritual', ['Tablets/RitualAdditionalReroll'], { prefixes: 2, suffixes: 1 }, 130);
    expect(reroll('prefix')).toBeGreaterThan(reroll('suffix'));
    const pair = worth('Tablets_temple', ['Tablets/MapRarePackIncrease', 'Tablets/IncursionTokenChance'], { prefixes: 1, suffixes: 1 }, 442);
    expect(Math.abs(pair('prefix') / pair('suffix') - 1)).toBeLessThan(0.15);
  });

  /**
   * Planning from a Magic tablet off the market, bought again on every start over (`rebuyable`). Priced
   * at exactly what the tip says it is worth against a plain tablet, the craft from it costs exactly what
   * the craft from plain tablets does — the tip's worth and this plan are the same arithmetic, both ways.
   */
  it('plans from a Magic tablet bought again on each start over, agreeing with what it is worth', () => {
    const t = listTablets(eng.data).find((x) => x.id === 'Tablets_ritual')!;
    const chosen = ['Tablets/RitualAdditionalReroll'];
    const base = {
      kind: 'lab' as const, targets: chosen.map((modId) => ({ modId, tierDisplay: 1 })), spare: { prefixes: 2, suffixes: 1 },
      fillOnFinish: true, excluded: ['annul'], smallLattice: true,
    };
    const plain = cost(runSolve(eng, { ...base, from: { baseId: t.id, level: 100 }, baseCost: 130 }));
    const at = new Map(plain.routes!.keys.map((k, i) => [k as string, i]));
    for (const w of standIns((k) => { const i = at.get(k); return i === undefined ? undefined : plain.routes!.value[i]; }, plain.expectedCost, 130)) {
      const junk = standInJunk(t, chosen, ruledOutBy(eng.data, chosen), w.side)!;
      expect(chosen).not.toContain(junk);
      const magic = cost(runSolve(eng, {
        ...base, baseCost: w.worth, rebuyable: true,
        from: { item: { baseId: t.id, level: 100, rarity: 'magic',
          prefixes: w.side === 'prefix' ? [{ modId: junk, tierDisplay: 1 }] : [], suffixes: w.side === 'suffix' ? [{ modId: junk, tierDisplay: 1 }] : [] } },
      }));
      expect(magic.bound).toBe('exact');
      expect(magic.restartCost).toBe(w.worth); // a start over buys another Magic one
      // Equal up to the solver's own accuracy, which is RELATIVE (~1e-3 by contract, `MarkovOptions.tolerance`)
      // and set by the sheet's cheapest orb — so an absolute 0.005 ex on a ~10,000 ex craft (5e-7) passed
      // only while the sheet happened to allow it, and failed the price bot on 2026-09-26 at 1.7e-6 when
      // the Transmute halved. 1e-4 is still ten times inside the contract; a wrong start-over price misses
      // by whole exalts.
      expect(Math.abs((w.worth + magic.expectedCost) / (130 + plain.expectedCost) - 1)).toBeLessThan(1e-4);
    }
  });

  it('solves the rarest four, and so does the usual solve since loops are solved outright', () => {
    const rarest = ['MapAdditionalExile', 'MapAdditionalStoneCircle', 'MapAdditionalModifier', 'MapAdditionalUniqueMonsterModifier'];
    // Basic orbs only, and no Orb of Alchemy: the usual solve had no number for this until 2026-12-25 (markovChain.ts). With
    // them, which land these single-tier modifiers too and are cheaper on this sheet, it always settled.
    const greater = ['alchemy', ...['transmute', 'augment', 'regal', 'exalt', 'chaos'].flatMap((c) => [`${c}_greater`, `${c}_perfect`])];
    const sure = cost(tablet(rarest, true, greater));
    const usual = cost(tablet(rarest, false, greater));
    expect(usual.bound).toBe('exact');
    expect(usual.expectedCost / sure.expectedCost).toBeCloseTo(1, 8);
    const all = cost(tablet(rarest, true));
    expect(Math.abs(cost(tablet(rarest, false)).expectedCost / all.expectedCost - 1)).toBeLessThan(1e-4);
    expect(all.expectedCost).toBeLessThan(sure.expectedCost);
    expect(sure.feasible).toBe(true);
    expect(sure.bound).toBe('exact');
    // Hundreds of millions of exalts: ~1 roll in 150 × 1 in 70 × 1 in 200 × 1 in 150 a side, rerolled.
    expect(sure.expectedCost).toBeGreaterThan(1e8);
  });
});

describe('a craft the item level rules out', () => {
  it('names the modifier in its own words, never by its id', () => {
    const got = runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 1 }, targets: [{ modId: 'Wands/WeaponSpellDamage', tierDisplay: 1 }] });
    if (got.kind !== 'lab') throw new Error('a lab request answers as one');
    expect(got.markov.reason).toMatch(/Spell Damage” can't roll at item level 1/);
    expect(got.markov.reason).not.toContain('Wands/');
  });
});

describe('missSells — a missed tablet that sells', () => {
  const frozenEng = { data: eng.data, prices: loadFrozenPrices() };
  const solve = (over: { baseCost?: number; missSells?: number; watch?: string[][]; sell?: number[] }) => {
    const r = runSolve(frozenEng, {
      kind: 'lab', from: { baseId: 'Tablets_ritual', level: 100 },
      targets: [{ modId: 'Tablets/RitualAdditionalReroll', tierDisplay: 1 }], baseCost: 100,
      spare: { prefixes: 2, suffixes: 1 }, fillOnFinish: true, smallLattice: true, excluded: ['annul'], ...over,
    });
    if (r.kind !== 'lab') throw new Error('not a lab result');
    return r.markov;
  };

  it('starts over at a fresh tablet less what the miss fetches, and changes nothing when absent', () => {
    const bare = solve({});
    expect(solve({ missSells: 0 })).toEqual(bare);
    const sold = solve({ missSells: 40 });
    expect(sold.expectedCost).toBeLessThan(bare.expectedCost);
    expect(sold.expectedCost).toBe(solve({ baseCost: 60 }).expectedCost);
  });

  it('never earns from starting over: a miss above a fresh tablet counts as one', () => {
    expect(solve({ missSells: 500 }).expectedCost).toBe(solve({ baseCost: 0 }).expectedCost);
  });

  it('charges the whole tablet again after a watched set is sold', () => {
    const m = solve({ missSells: 40, watch: [['Tablets/MapAdditionalModifier']], sell: [5_000] });
    const rp = m.replay!;
    const sold = rp.movesPerCraft['sell']!;
    expect(sold).toBeGreaterThan(0);
    const restarts = rp.spendByMove.filter((s) => s.label === START_OVER).reduce((n, s) => n + s.spent, 0);
    expect(restarts).toBeCloseTo((rp.movesPerCraft['restart'] ?? 0) * 60 + sold * 100, 6);
  });
});
