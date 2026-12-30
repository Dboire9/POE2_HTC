// The knobs on a crafting step that change only its ODDS and its PRICE — never what happens next.
//
// A plan step names an outcome ("Exalt, landing Increased Mana"). Around that outcome sit choices the
// player makes at the counter: which strength of orb to buy, whether to spend an omen alongside it.
// They move the probability and the bill, and they move nothing else — `applyStep` (plan.ts) reads
// only `currency` / `remove` / `add` / `adds` / `essenceTier`, so the item that comes out the other
// side is the same item whichever way they are set.
//
// That is the whole reason this module exists as its own thing. Because the levers do not touch the
// state trajectory, a search does NOT have to enumerate their product across a plan: it can price them
// one step at a time against a state it already knows, and combine the results afterwards
// (`leverDp.ts`). A five-add plan has 3^5 orb assignments; it has 5 x 3 lever options.
//
// The property is a fact about today's `applyStep`, not a law, so `levers.test.ts` asserts it directly
// — every option this module returns must leave the same item behind as the step it came from. A
// future lever that changed the outcome (an Omen of Greater Exaltation adds TWO mods) would turn that
// test red instead of quietly corrupting a frontier.

import type { CurrencyTier, ItemState, PatchData } from '../../engine/src/types.ts';
import type { PlanStep } from '../../engine/src/plan.ts';
// Imported from the modules themselves, never from the package index: the index re-exports
// `loadPatch`, which reaches for `node:fs`, and pulling it in here would drag the filesystem into the
// browser bundle. The build catches it, which is why the build is in the verify chain.
import { resolveMod } from '../../engine/src/pool.ts';
import { boneOdds, stepProbability } from '../../engine/src/plan.ts';
import { catalystsFor } from '../../engine/src/catalyst.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { averageStepCost, currencyKey, stepAvailable } from './cost.ts';

/** One way to buy a step: the fully-specified step, what it lands, and what it costs. */
export interface StepLever {
  readonly step: PlanStep;
  /** `stepProbability` against the state this step acts on. Always > 0 — see `leverOptions`. */
  readonly prob: number;
  /** What one play of it costs on average (`averageStepCost`). */
  readonly cost: number;
}

const STRENGTHS: readonly CurrencyTier[] = ['base', 'greater', 'perfect'];

/**
 * The step at an orb strength, or `undefined` for a currency the game doesn't sell at strengths.
 *
 * Exported because the Quick currency check enumerates the same strengths for a single orb. It shows
 * infeasible rows with a reason where the search prunes them, so it cannot call `leverOptions` itself
 * — but which currencies HAVE strengths is one fact, and a second copy of this switch is how a
 * `greater-exalt` would end up offered by one and refused by the other.
 *
 * Written as a switch rather than a currency-set test because that is what narrows `step` to the
 * variants carrying a `tier` field; `chaos` is on the list because `chaos_greater` / `chaos_perfect`
 * are real listings and `chaosProbability` has always honoured the floor.
 */
export function atStrength(step: PlanStep, tier: CurrencyTier): PlanStep | undefined {
  switch (step.currency) {
    // `greater-exalt` is on this list because it IS an Exalted Orb — one with an Omen of Greater
    // Exaltation on it — and the omen works on a Greater or Perfect orb too (user ruling 2026-09-02).
    // Its STRENGTH is a lever: it moves the odds and the price and leaves the same two mods behind.
    // The omen is not, which is why it is baked into the step rather than offered by `withOmen`.
    // A throwaway is a Regal or an Exalt too, and `currencyKey` prices its strength as that orb's.
    // A Forgemark's grade is a strength too: it sets the reveal's floor (`FORGEMARK_FLOOR`) and its
    // listing (`currencyKey`), and leaves the same mods behind.
    case 'transmute': case 'augment': case 'regal': case 'exalt': case 'chaos': case 'greater-exalt': case 'throwaway':
    case 'forgemark':
      return { ...step, tier };
    default:
      return undefined;
  }
}

type Bone = Extract<PlanStep, { currency: 'desecrate' }>;

/** The omen side of the modifier a removal names, read off the ITEM: a throwaway's id names no mod for `resolveMod`. */
const removedSide = (state: ItemState, id: string): 'sinistral' | 'dextral' =>
  (state.prefixes.some((p) => p.modId === id) ? 'sinistral' : 'dextral');

/**
 * The step with its omens spent, once for each choice of omens the game sells for it: none where none applies.
 *
 * EVERY such choice belongs here. One left out is a list that takes worse odds than the player could buy, and nothing
 * else says so: until 2026-12-30 an Annulment was only offered Light, a Chaos Orb only Whittling, and a bone no side
 * without a boss omen. `src/test/stepOmens.test.ts` holds this list against the price sheet's own.
 *
 * An unpriced omen, and one that can't do what the step names, are dropped by `leverOptions` below.
 */
function withOmen(data: PatchData, state: ItemState, step: PlanStep): PlanStep[] {
  switch (step.currency) {
    // Erasure confines the removal to a side, Whittling to the lowest-level modifier, both to that side's lowest.
    case 'chaos': {
      const side = removedSide(state, step.remove);
      return [{ ...step, omen: side }, { ...step, omen: 'whittling' }, { ...step, omen: `whittling-${side}` }];
    }
    // An Omen of Catalysing Exaltation too, with the catalysts of one of the modifier's tags, beside the side omen or without
    // it (the maintainer, 2026-12-28). Not on a throwaway: any modifier will do there, and the side omen makes it certain.
    case 'exalt': {
      const mod = resolveMod(data, step.add);
      const sided = { ...step, constrainTo: mod.type };
      return [sided, ...catalystsFor(mod.tags).flatMap((catalyst) => [{ ...step, catalyst }, { ...sided, catalyst }])];
    }
    // Forcing the throwaway's side with the Exaltation omen makes it land wherever that side has room.
    case 'throwaway': return step.orb === 'exalt' ? [{ ...step, constrainTo: step.throwaway.side }] : [];
    case 'perfect-essence': return [{ ...step, omen: removedSide(state, step.remove) }];
    // The routes name a desecrated modifier's boss omen; the bone alone can land it too, for less. One whose side is already
    // set (a bone replacing on a full side, loopUnits.ts) keeps it.
    case 'desecrate': {
      const { boss, ...plain } = step;
      const side = resolveMod(data, step.add).type;
      const pools: Bone[] = boss === undefined ? [step] : [step, plain];
      const sided = step.constrainTo === undefined ? [...pools, ...pools.map((w): Bone => ({ ...w, constrainTo: side }))] : pools;
      // An Ancient bone leaves out the low tiers of the ordinary modifiers; a boss omen leaves out the modifiers themselves.
      const graded = sided.flatMap((w): Bone[] => (w.boss === undefined ? [w, { ...w, ancient: true }] : [w]));
      return [...graded.slice(1), ...graded.map((w): Bone => ({ ...w, echoes: true }))];
    }
    // Light needs no legality gate: `annulProbability` is 0 unless the item holds a desecrated mod and it is the one named.
    case 'annul': return [{ ...step, omen: removedSide(state, step.remove) }, { ...step, omen: 'light' }];
    default: return [];
  }
}

/**
 * Every way `step` can be bought against `state`, minus the ways that can never win.
 *
 * Returned in a deliberate order — base strength before greater before perfect, omen off before on —
 * so that when two options tie exactly, the one kept is the cheaper, plainer orb. A route that reads
 * "Perfect Exalt" where a plain one buys the same odds is a route the player would rightly distrust.
 *
 * Three filters, in the order that costs least:
 *
 *  1. A strength the sheet does not list is SKIPPED, never priced at the base key. `stepCost` charges
 *     0 for a missing key, so an unlisted Perfect orb would come back FREE and dominate everything it
 *     touched — the exact trap `cost.test.ts` pins. Mirrors `markovActions.ts`, which gates its own
 *     strengths on `prices.currency[key] !== undefined` for the same reason.
 *  2. `allowsStep` — the same function the frontier filters with, so what the search prunes and what
 *     the player is promised can never drift apart.
 *  3. `prob <= 0` drops. This is the ONLY legality check the module needs, and it is exact: an orb
 *     whose ilvl floor puts the target out of reach, an omen pointing at the wrong side, a
 *     side-constrained add onto a full side all score 0 on their own. It is also why this must not
 *     reuse `legalOrbTiers` (optimize.ts), which answers the same question by arithmetic on the
 *     target's MINIMUM tier and gets it wrong for an any-tier target: `tiers[0].ilvl` is about 1, every
 *     strength floor is above it, and the function concludes `['base']` — while a Greater orb is
 *     perfectly legal there, since a better tier still satisfies "any tier or better". That planner
 *     needs the guess because it builds its cross product before it knows any probability. This one
 *     computes the probability first, so it can simply look.
 * What this deliberately does NOT do is drop options one another dominates. That is the search's
 * business (`leverDp.ts` prunes them before its first pass), and keeping it there has two payoffs: the
 * count of what was offered stays available for the "plans checked" figure, and the brute-force
 * differential enumerates the unpruned set, so it tests the domination rule instead of sharing it.
 */
export function leverOptions(
  data: PatchData, prices: Prices, state: ItemState, step: PlanStep, policy?: CurrencyPolicy,
): StepLever[] {
  const variants: PlanStep[] = [];
  for (const tier of STRENGTHS) {
    let at: PlanStep | undefined;
    if (tier === 'base') {
      at = step;
    } else {
      at = atStrength(step, tier);
      // Priced through `currencyKey`, never by rebuilding the key here: a step's currency name is not
      // always the orb it buys (a `greater-exalt` buys an `exalt`), and a gate that guessed wrong
      // would silently drop every strength above base instead of failing.
      if (at === undefined || prices.currency[currencyKey(at)] === undefined) continue;
    }
    variants.push(at);
    variants.push(...withOmen(data, state, at));
  }

  const kept: StepLever[] = [];
  for (const v of variants) {
    // Priced and allowed — the same test `markovActions` applies, so an unpriced omen is out of both.
    if (!stepAvailable(prices, policy, v)) continue;
    const bone = v.currency === 'desecrate' && v.echoes ? boneOdds(data, state, v) : undefined;
    const prob = bone?.prob ?? stepProbability(data, state, v);
    if (!(prob > 0)) continue;
    kept.push({ step: v, prob, cost: averageStepCost(prices, v, bone?.reroll.spent) });
  }
  return kept;
}
