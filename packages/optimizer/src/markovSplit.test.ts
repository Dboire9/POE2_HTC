import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPatch } from '../../engine/src/loadPatch.ts';
import { whiteItem } from '../../engine/src/item.ts';
import type { ItemState } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import type { MarkovOptions, MarkovProgress, MarkovResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { TierTarget } from './optimize.ts';
import { markovIdentityCrafts, markovSiblingCrafts } from './__fixtures__/siblingCrafts.ts';

// `markovFromItem.ts` was split into phases (problem → lattice → solve → read-out) by MOVING code, not
// rewriting it. This holds the move to that: every craft below was recorded before the split, and must
// come back byte-identical — the whole result (route table and its `locate`, policy, holdings, replay)
// AND the progress events, so a phase that stops reporting, or reports in another order, fails here too.
//
// Re-recorded once, 2026-12-22: the junk correction now averages the odds (TODO 41), which moves
// every craft here that uses it. The crafts on `junkFamilies: false` kept their recordings to the byte.
//
// The identity and sibling crafts run without the Essence that fills a free position (`essenceFillers`, TODO 40),
// which moves the one craft with a free suffix on purpose.
//
// Re-recorded 2026-12-23: a minimum modifier level no longer removes a mod entirely (`floorFor`, pool.ts), which moves
// the crafts on purpose; up to that change every craft matched.
//
// Re-recorded 2026-12-24, the two held Rares only: the junk on an item that can't be replaced is what a clean-up leaves
// (`looped`, markovJunk.ts). Every other craft came back byte-identical.
//
// Re-recorded 2026-12-25, "wands, white, regular essence" only: an Essence's modifier and a rolled one of its family
// no longer share an item (`familiesOf`, pool.ts), which moves it on purpose. Every other craft came back byte-identical.
//
// Re-recorded 2026-12-25, the four policy-iteration casters only: each plan's chain is solved loop by loop instead of swept
// (markovChain.ts). No move changed; the numbers did by up to 8 in 10,000 (validation.md, "Loops solved outright"). The craft
// on `exactEvaluation` left with the option: every solve is that now, and it agreed with the new numbers to 12 digits.
//
// Re-recorded 2026-12-25, the progress events alone: the bar's phases changed ("Building the biggest crafts"). The answer and the
// events have a hash each since, and the answers recorded on the code before that change are these, to the byte.
//
// Re-recorded 2026-12-26: a bone deals its three offers by the game's rule (bone.ts), which moves every craft that may use one,
// and a move's reroll line is one per side. With Desecration ruled out, 13 crafts of this list came back byte-identical.
//
// Re-recorded 2026-12-27, the four casters and the two held Rares: which junk a bone or a Chaos Orb left on the item (markovJunk.ts,
// `landed` and `refill`). With those two switched off every craft came back byte-identical. The casters' exact cost did not move, only
// states off the plan; the held Rare's rose by 1.2%.
//
// Re-recorded 2026-12-30, "wands, held rare, desecrated target" only: a boss omen shows three different modifiers of one side (bone.ts).
//
// Re-record (only for a deliberate change of answer, never to make a refactor pass):
//   RECORD_SPLIT=1 npx vitest run packages/optimizer/src/markovSplit.test.ts

const data = loadPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const FIXTURE = join(import.meta.dirname, '__fixtures__', 'pre-split-markov.json');

/** Everything in the result, as JSON: Maps and Sets as entry lists, typed arrays as plain arrays. */
function fingerprint(r: MarkovResult, events: MarkovProgress[]): unknown {
  const hashOf = (what: unknown): string => createHash('sha256').update(JSON.stringify(what, (k, v: unknown) => {
    // Added to `ObstacleMasks` on 2026-12-22, after the recording: with it left out, every craft below is
    // still byte-identical, so no answer moved.
    if (k === 'onPrefix') return undefined;
    if (v instanceof Map) return { map: [...v.entries()] };
    if (v instanceof Set) return { set: [...v] };
    if (ArrayBuffer.isView(v)) return { typed: Array.from(v as unknown as ArrayLike<number>) };
    if (typeof v === 'number' && !Number.isFinite(v)) return { num: String(v) };
    return v;
  })).digest('hex');
  return {
    feasible: r.feasible, reason: r.reason ?? null, bound: r.bound,
    expectedCost: Number.isFinite(r.expectedCost) ? r.expectedCost : String(r.expectedCost),
    routes: r.routes !== undefined, answer: hashOf(r), progress: hashOf(events),
  };
}

const wands = data.bases.get('Wands')!;
const top = (id: string): number => data.mods.get(id)!.tiers.length - 1;
const CASTER: TierTarget[] = [
  { modId: 'Wands/WeaponSpellDamage', minTierIndex: top('Wands/WeaponSpellDamage') - 2 },
  { modId: 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon', minTierIndex: top('Wands/GlobalIncreaseSpellSkillGemLevelWeapon') - 1 },
  { modId: 'Wands/IncreasedCastSpeed', minTierIndex: top('Wands/IncreasedCastSpeed') - 2 },
];
const white = whiteItem(wands, 82);
const heldRare: ItemState = {
  base: wands, level: 82, rarity: 'rare',
  prefixes: [{ modId: 'Wands/IncreasedMana', tierName: data.mods.get('Wands/IncreasedMana')!.tiers[0]!.name }], suffixes: [],
};
const finished: ItemState = {
  base: wands, level: 82, rarity: 'rare',
  prefixes: [{ modId: 'Wands/WeaponSpellDamage', tierName: data.mods.get('Wands/WeaponSpellDamage')!.tiers.at(-1)!.name }],
  suffixes: [{ modId: 'Wands/IncreasedCastSpeed', tierName: data.mods.get('Wands/IncreasedCastSpeed')!.tiers.at(-1)!.name }],
};
const TWO: TierTarget[] = [{ modId: 'Wands/WeaponSpellDamage' }, { modId: 'Wands/IncreasedCastSpeed' }];

type Run = (extra?: MarkovOptions) => MarkovResult;
const solve = (start: ItemState, targets: TierTarget[], opts: MarkovOptions): Run =>
  // On the model before the full-side rules of 2026-12-21 (`fullSideRules`), which move crafts on purpose.
  (extra = {}) => markovFromItem(data, prices, start, targets, { fullSideRules: false, ...opts, ...extra });

function crafts(): { name: string; run: Run }[] {
  const seed = markovFromItem(data, prices, white, CASTER, { restartCost: 0, solver: 'policy', keepRoutes: true, fullSideRules: false }).routes!;
  return [
    ...markovIdentityCrafts(data, prices).map((c) => ({ name: `identity: ${c.name}`, run: (e: MarkovOptions = {}) => c.run({ keepRoutes: true, ...e }) })),
    ...markovSiblingCrafts(data, prices).map((c) => ({ name: `sibling: ${c.name}`, run: (e: MarkovOptions = {}) => c.run({ keepRoutes: true, ...e }) })),
    { name: 'caster, policy, routes', run: solve(white, CASTER, { restartCost: 0, solver: 'policy', keepRoutes: true, heuristicSeed: false }) },
    { name: 'two mods, value iteration, paid base', run: solve(white, TWO, { restartCost: 3, solver: 'value', keepRoutes: true }) },
    { name: 'caster, ceiling (one round)', run: solve(white, CASTER, { restartCost: 0, solver: 'policy', keepRoutes: true, maxRounds: 1 }) },
    { name: 'held rare, floor (two sweeps)', run: solve(heldRare, CASTER, { keepRoutes: true, maxIters: 2 }) },
    { name: 'held rare, exact', run: solve(heldRare, CASTER, { keepRoutes: true }) },
    { name: 'caster, seeded from its own plan', run: solve(white, CASTER, { restartCost: 0, solver: 'policy', keepRoutes: true, seedFrom: seed }) },
    { name: 'caster, heuristic seed', run: solve(white, CASTER, { restartCost: 0, solver: 'policy', heuristicSeed: true }) },
    { name: 'two mods, iterative evaluation', run: solve(white, TWO, { restartCost: 0, solver: 'policy', iterativeEval: true }) },
    { name: 'two mods, fill on finish', run: solve(white, TWO, { restartCost: 0, fillOnFinish: true, keepRoutes: true }) },
    { name: 'two mods, replayed', run: solve(white, TWO, { restartCost: 0, keepRoutes: true, replay: { runs: 2000, seed: 7 } }) },
    { name: 'already finished', run: solve(finished, TWO, { keepRoutes: true }) },
    { name: 'refused: no targets', run: solve(white, [], {}) },
    { name: 'refused: cannot roll at this level', run: solve(whiteItem(wands, 1), CASTER, {}) },
  ];
}

describe('the split moved code, not answers', () => {
  const list = crafts();
  const got: Record<string, unknown> = {};
  for (const c of list) {
    const events: MarkovProgress[] = [];
    got[c.name] = fingerprint(c.run({ onProgress: (p) => events.push(p) }), events);
  }
  if (process.env['RECORD_SPLIT'] === '1') writeFileSync(FIXTURE, `${JSON.stringify(got, null, 1)}\n`);
  const recorded = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<string, unknown>;

  for (const c of list) {
    it(`${c.name}: byte-identical to the recording`, () => {
      expect(got[c.name]).toEqual(recorded[c.name]);
    });
  }

  // The last round has to check the costs, not only the moves: re-ranking what a Desecration offers changes the first and
  // not the second, and the guessed start stopped at 3,717.85, "exact".
  it('ends on one cost whatever plan it started from', () => {
    const cost = (name: string): number => (got[name] as { expectedCost: number }).expectedCost;
    const from = ['caster, policy, routes', 'caster, seeded from its own plan', 'caster, heuristic seed'].map(cost);
    for (const c of from) expect(c / from[0]!).toBeCloseTo(1, 11);
  });

  it('the recording covers every craft here, and nothing else', () => {
    expect(Object.keys(recorded).sort()).toEqual(list.map((c) => c.name).sort());
  });
});
