// Phase-2 core: the plan evaluator. Given a fully-specified crafting sequence, it threads the item
// state through each step and composes the per-step probabilities (from probability.ts, all already
// differential-validated) into a cumulative success probability — the faithful analytic analogue of
// Java's `Crafting_Candidate.calculateTotalProbability` (Π of each step's best probability).
//
// This is the exact, testable core the optimizer/beam search sits on top of: the search proposes
// sequences, this evaluates them. It does NOT search — it scores a given plan.

import type { AffixType, CurrencyTier, ForgemarkMaterial, ItemBase, ItemState, PatchData, PlacedMod, Rarity, Throwaway } from './types.ts';
import { familyAvailable, resolveMod } from './pool.ts';
import { limitsOf, prefixesFull, suffixesFull, whiteItem, withAffix } from './item.ts';
import { boneOffers, type BoneOptions } from './bone.ts';
import type { CatalystTag } from './catalyst.ts';
import type { AnnulOmen, ChaosOmen, CurrencyOptions, DesecrationBossOmen, DrawTarget, EssenceOmen } from './probability.ts';
import {
  ANCIENT_BONE_FLOOR, alchemyProbability, annulProbability, augmentationProbability, chaosProbability,
  essenceForcedProbability, essencePickChance, exaltProbability,
  forgemarkProbability, greaterExaltProbability, isEssenceMod, perfectEssenceProbability, regalProbability, throwawayProbability, transmuteProbability,
} from './probability.ts';

/**
 * Common fields for an add step: `tier` = orb strength (base/greater/perfect, raises the ilvl floor)
 * and `minTierIndex` = the desired mod tier (or better). Both default to base / any-tier.
 */
interface AddFields {
  readonly add: string;
  readonly tier?: CurrencyTier;
  readonly minTierIndex?: number;
}

/** One step of a crafting plan. `add`/`remove` name the mod the step targets. */
export type PlanStep =
  | ({ currency: 'transmute' } & AddFields)
  | ({ currency: 'augment' } & AddFields)
  | ({ currency: 'regal' } & AddFields)
  // `catalyst`: played under an Omen of Catalysing Exaltation, on 20% quality from that tag's catalysts (catalyst.ts).
  | ({ currency: 'exalt'; constrainTo?: AffixType; catalyst?: CatalystTag } & AddFields)
  // An Exalted Orb spent under an Omen of Greater Exaltation: it adds TWO random modifiers instead of
  // one, and `adds` names both (each with its own tier requirement — they are different targets).
  //
  // This cannot be an omen FIELD on the exalt step above, the way Whittling is one on chaos. An omen
  // that changes only a step's odds and price is a LEVER, priced per step by levers.ts without the
  // search enumerating it; this one leaves a different item behind, so it has to be enumerated where
  // the orderings are. `levers.test.ts` asserts that distinction rather than trusting this comment.
  //
  // `tier` is the strength of the orb the omen is spent on — the omen works on a Greater or Perfect
  // Exalted Orb as well as a plain one (user ruling 2026-09-02; the item text does not settle it).
  | { currency: 'greater-exalt'; adds: readonly [DrawTarget, DrawTarget]; tier?: CurrencyTier }
  // An Orb of Alchemy OPENER: turns a white item Rare with 4 random mods at once. `adds` are the (≤4)
  // target mods we need to be among those 4 — the whole point is that the item ends as EXACTLY those
  // mods, so `adds` is normally 4 (a 4-mod target) or the 4 of a 5–6-mod target that alchemy supplies,
  // the rest exalted on top. Rolls any tier (no tier control), so only "any-tier" mods belong here.
  | { currency: 'alchemy'; adds: readonly string[] }
  // A Chaos Orb on a Rare item: remove the existing `remove` mod (uniformly at random) and add the new
  // `add` mod to any open side (weighted). `constrainTo`/`tier`/`minTierIndex` tune the add. The natural
  // home for this is the craft-from-existing-item flow (rerolling an item you already hold).
  // `omen` (ChaosOmen) shapes the REMOVAL: 'whittling' = the Omen of Whittling, it makes it deterministic (the
  // lowest-level modifier) instead of uniform. `constrainTo` is a different axis and tunes the ADD.
  | ({ currency: 'chaos'; remove: string; constrainTo?: AffixType; omen?: ChaosOmen } & AddFields)
  | { currency: 'annul'; remove: string; omen?: AnnulOmen }
  // `remove`: the bone REPLACES (ruling 2026-12-21). On a full side — the omen's side under a Necromancy
  // omen, the whole item without one — the bone first removes a random non-fractured mod there, then adds.
  // A step names which mod it counts on losing; legal only where the removal is forced.
  // `minTierIndex` ("this tier or better") shapes the plain draw and the tier the walk places. A boss draw
  // is count-uniform and knows no tiers, so it scores 0 if asked for better than any tier (every
  // desecrated mod in the shipped data has one tier, so no route asks).
  // `ancient`: an Ancient bone, which leaves out the tiers below modifier level 40. `echoes`: an Omen of
  // Abyssal Echoes, which throws the three back once when the wanted modifier is not among them, and is spent only then.
  | {
    currency: 'desecrate'; add: string; boss?: DesecrationBossOmen; constrainTo?: AffixType; remove?: string;
    minTierIndex?: number; ancient?: true; echoes?: true;
  }
  // A non-perfect essence forcing its guaranteed mod onto an open slot (deterministic, P=1).
  // `essenceTier` selects the essence level (index into the mod's level-tiers; default lowest);
  // `essenceLevel` is that level's label (lesser/normal/greater) for pricing.
  | { currency: 'essence'; add: string; essenceTier?: number; essenceLevel?: string }
  // A perfect essence: adds its guaranteed `add` mod while removing the existing `remove` mod.
  | { currency: 'perfect-essence'; add: string; remove: string; omen?: EssenceOmen }
  // Forgemarks (Conquerors of Wraeclast): mark `marks` — mods on the item — then reveal them all at once
  // into FRACTURED mods (`forgemarkProbability`). `tier` is the grade (Greater/Perfect raise the floor).
  // A step route names every revealed mod: `adds` has exactly one entry per mark, so the walked item is
  // known exactly — a reveal that may land "anything" would leave a fractured mod nobody can name, and
  // every later step's odds would rest on a guess. The MDP, which counts junk, has no such limit.
  // The field is `marks`, not `remove`: a mark is not a removal, and code reading `remove` as one mod id
  // must never see this step.
  // `material` only NAMES the item to buy (Sanguine Iron, …); the odds and the price never read it.
  | { currency: 'forgemark'; marks: readonly string[]; adds: readonly DrawTarget[]; tier?: CurrencyTier; material?: ForgemarkMaterial }
  | ThrowawayStep;

/**
 * A Regal or an Exalt spent on landing ANYTHING on one side, so the Perfect Essence or Alloy right
 * after it has a modifier you don't want to remove (`Throwaway`, types.ts, and why it lives one step).
 *
 * Its own `currency`, with the orb beside it in `orb`, rather than reusing 'regal' / 'exalt'. Two
 * members sharing a discriminant make TypeScript demand that a `{ currency: AddCurrency, add }` literal
 * fit BOTH of them, so every planner that builds its adds that way stopped compiling. The price of the
 * separate discriminant is that code reading `currency` must map it to `orb` itself — `currencyKey`
 * (cost.ts) above all, where an unmapped 'throwaway' would price at 0 and make the step free.
 */
export interface ThrowawayStep {
  readonly currency: 'throwaway';
  /** The orb that lands it — a Regal on a Magic item, an Exalt on a Rare. Its price, strengths and
   *  omens are that orb's. */
  readonly orb: 'regal' | 'exalt';
  readonly throwaway: Throwaway;
  readonly tier?: CurrencyTier;
  /** A side omen: only an Exalted Orb takes one here (Sinistral/Dextral Exaltation). */
  readonly constrainTo?: AffixType;
}

export function isThrowaway(step: PlanStep): step is ThrowawayStep {
  return step.currency === 'throwaway';
}

/** The placeholder id of the throwaway on `state`, if it holds one. */
export function heldThrowaway(state: ItemState): string | undefined {
  return [...state.prefixes, ...state.suffixes].find((p) => p.throwaway)?.modId;
}

export interface PlanStepResult {
  readonly currency: PlanStep['currency'];
  /** The mod this step added or removed. */
  readonly target: string;
  /** Probability this step produced the intended outcome, given the state before it. */
  readonly prob: number;
  /** A bone under an Omen of Abyssal Echoes: how often its offer is thrown back. */
  readonly reroll?: BoneReroll;
}

export interface PlanResult {
  readonly steps: readonly PlanStepResult[];
  /** Cumulative success probability = Π of the per-step probabilities. */
  readonly total: number;
}

/** Item rarity after a currency that adds a mod (adds that transition rarity; others keep it). */
function rarityAfterAdd(currency: PlanStep['currency'], prev: Rarity): Rarity {
  if (currency === 'transmute') return 'magic';
  if (currency === 'regal') return 'rare';
  if (currency === 'essence') return 'rare'; // essences upgrade the item to rare
  if (currency === 'alchemy') return 'rare'; // alchemy turns a white item straight to rare (4 mods)
  return prev; // augment keeps magic, exalt/desecrate/perfect-essence keep rare
}

/** Build CurrencyOptions from an add step's optional tier / target-tier fields (strict-optional safe). */
function addOpts(step: AddFields & { constrainTo?: AffixType; catalyst?: CatalystTag }): CurrencyOptions {
  const o: CurrencyOptions = {};
  if (step.tier !== undefined) o.currencyTier = step.tier;
  if (step.minTierIndex !== undefined) o.minTierIndex = step.minTierIndex;
  if (step.constrainTo !== undefined) o.constrainTo = step.constrainTo;
  if (step.catalyst !== undefined) o.catalyst = step.catalyst;
  return o;
}

/** What an Omen of Abyssal Echoes does on one bone. */
export interface BoneReroll {
  /** The chance the three offered are thrown back, which is when the omen is spent. */
  readonly spent: number;
  /** The part of that where the fresh three hold the wanted modifier. */
  readonly lands: number;
}

type BoneStep = Extract<PlanStep, { currency: 'desecrate' }>;
const NO_BONE: { readonly prob: number; readonly reroll: BoneReroll } = { prob: 0, reroll: { spent: 0, lands: 0 } };

/** The chance a bone delivers `step.add`, and how often its Omen of Abyssal Echoes is spent on the way (never, without one). */
export function boneOdds(data: PatchData, state: ItemState, step: BoneStep): { readonly prob: number; readonly reroll: BoneReroll } {
  // An item holds at most one desecrated mod: while it does, no bone, with room or without (that is
  // why the loop needs an Alloy to take it off first).
  const carved = (m: PlacedMod) => m.desecrated === true || data.mods.get(m.modId)?.source === 'desecrated';
  if ([...state.prefixes, ...state.suffixes].some(carved)) return NO_BONE;
  if (step.remove !== undefined) {
    // The replace (ruling 2026-12-21): only where the bone has no room to add — the omen's side full,
    // or every side full without an omen. It removes uniformly among the non-fractured mods there,
    // then the draw runs on what is left, which then has room only where the removal freed it.
    if (state.rarity !== 'rare') return NO_BONE;
    const full = step.constrainTo === 'prefix' ? prefixesFull(state)
      : step.constrainTo === 'suffix' ? suffixesFull(state)
        : prefixesFull(state) && suffixesFull(state);
    if (!full) return NO_BONE;
    const from = step.constrainTo === 'prefix' ? state.prefixes
      : step.constrainTo === 'suffix' ? state.suffixes : [...state.prefixes, ...state.suffixes];
    const removable = from.filter((m) => m.fractured !== true);
    if (!removable.some((m) => m.modId === step.remove)) return NO_BONE;
    const { remove, ...draw } = step;
    const { prob, reroll } = boneOdds(data, removeMod(state, remove), draw);
    // Only a run that lost the right modifier is worth an omen.
    const right = 1 / removable.length;
    return { prob: right * prob, reroll: { spent: right * reroll.spent, lands: right * reroll.lands } };
  }
  // A desecration acts on a RARE item and adds a mod to an OPEN slot of its side (family free). The
  // plan layer enforces legality here — mirroring the perfect-essence case.
  if (state.rarity !== 'rare') return NO_BONE;
  if (step.ancient && state.level < ANCIENT_BONE_FLOOR) return NO_BONE;
  const mod = resolveMod(data, step.add);
  const sideFull = mod.type === 'prefix' ? prefixesFull(state) : suffixesFull(state);
  if (sideFull || !familyAvailable(data, state, mod)) return NO_BONE;
  // A bone offers three modifiers and you take one, so the chance this step delivers `step.add` is the
  // chance it is offered at all.
  const opts: BoneOptions = {
    ...(step.boss ? { boss: step.boss } : {}),
    ...(step.constrainTo ? { constrainTo: step.constrainTo } : {}),
    ...(step.minTierIndex === undefined ? {} : { minTierIndex: step.minTierIndex }),
    ...(step.ancient ? { floor: ANCIENT_BONE_FLOOR } : {}),
  };
  const once = boneOffers(data, state, step.add, opts);
  if (!step.echoes || once === 0) return { prob: once, reroll: NO_BONE.reroll };
  const prob = boneOffers(data, state, step.add, { ...opts, reroll: true });
  // The side is settled before the reveal, so an offer from the other side is not worth the omen: the fresh three are its too.
  const onItsSide = boneOffers(data, state, step.add, { ...opts, constrainTo: mod.type });
  return { prob, reroll: { spent: once / onItsSide - once, lands: prob - once } };
}

/** Probability of `step` given the state immediately before it. Dispatches to the per-step fns. */
export function stepProbability(data: PatchData, state: ItemState, step: PlanStep): number {
  // A throwaway lives exactly ONE step: on an item holding one, the only step that can happen is the
  // Perfect Essence that removes it. Enforced here rather than trusted to the planners that build the
  // routes, because it is what keeps a route's odds exact — any other step would be priced against a
  // modifier nobody knows (see `Throwaway`). A second throwaway before the first is gone is one such.
  const held = heldThrowaway(state);
  if (held !== undefined && !(step.currency === 'perfect-essence' && step.remove === held)) return 0;
  switch (step.currency) {
    case 'throwaway':
      return throwawayProbability(data, state, step.orb, step.throwaway.side, step.throwaway.for, {
        ...(step.tier === undefined ? {} : { currencyTier: step.tier }),
        // Only an Exalt takes a side omen here, so only an Exalt's side constraint counts — see stepOmenIds.
        ...(step.orb === 'exalt' && step.constrainTo !== undefined ? { constrainTo: step.constrainTo } : {}),
      });
    case 'transmute':
      // A Transmute needs a Normal item, which carries nothing.
      if (state.rarity !== 'normal' || state.prefixes.length + state.suffixes.length > 0) return 0;
      return transmuteProbability(data, state.base, step.add, { ...addOpts(step), level: state.level });
    case 'augment': return augmentationProbability(data, state, step.add, addOpts(step));
    case 'regal': return regalProbability(data, state, step.add, addOpts(step));
    case 'exalt': return exaltProbability(data, state, step.add, addOpts(step));
    case 'greater-exalt':
      return greaterExaltProbability(data, state, step.adds, step.tier === undefined ? {} : { currencyTier: step.tier });
    case 'alchemy':
      // Alchemy is a from-white opener: only legal on a fresh normal item (0 mods). P = all `adds`
      // land among the 4 rolled mods (computed from the base's normal pool).
      if (state.rarity !== 'normal' || state.prefixes.length + state.suffixes.length > 0) return 0;
      return alchemyProbability(data, state.base, step.adds, { level: state.level });
    case 'chaos':
      return chaosProbability(data, state, step.remove, step.add,
        step.omen ? { ...addOpts(step), omen: step.omen } : addOpts(step));
    case 'annul': return annulProbability(data, state, step.remove, step.omen ? { omen: step.omen } : {});
    case 'desecrate': return boneOdds(data, state, step).prob;
    case 'essence': return essenceForcedProbability(data, state, step.add, step.essenceTier);
    case 'forgemark':
      if (step.adds.length !== step.marks.length) return 0;
      return forgemarkProbability(data, state, step.marks, step.adds, step.tier === undefined ? {} : { currencyTier: step.tier });
    case 'perfect-essence': {
      // A perfect essence acts on a RARE item, can't re-add a mod whose family is already present,
      // and on a 0-mod item simply adds its guaranteed mod (no removal, deterministic). Otherwise it
      // removes one uniformly-random mod (side-constrained by omen) — the differential-matched math.
      if (state.rarity !== 'rare') return 0;
      const added = resolveMod(data, step.add);
      if (!familyAvailable(data, state, added)) return 0;
      // Item-level gate, mirroring essenceForcedProbability's `tier.ilvl > item.level`. It was missing
      // here: every perfect-essence mod is ilvl 72, so below that the planner costed a step the game
      // refuses. A perfect essence has exactly one tier (its "perfect" level), so index 0 is it.
      const perfTier = added.tiers[0];
      if (perfTier === undefined || perfTier.ilvl > state.level) return 0;
      if (state.prefixes.length + state.suffixes.length === 0) return essencePickChance(data, state, added);
      // The essence removes BEFORE it adds, so the add needs a free slot on its own side once
      // `step.remove` is gone — the removal only helps if it came off that same side. (Mirrors the
      // `sideFull` guard on 'desecrate' above; without it a 3-prefix item could take a 4th prefix by
      // sacrificing a suffix.)
      const addSide = added.type === 'prefix' ? state.prefixes : state.suffixes;
      const freesAddSide = addSide.some((p) => p.modId === step.remove);
      const sideLimit = added.type === 'prefix' ? limitsOf(state.base).prefixes : limitsOf(state.base).suffixes;
      if (addSide.length - (freesAddSide ? 1 : 0) >= sideLimit) return 0;
      // It lands a crafted mod, and an item holds `limits.crafted` of them. The one it would take off counts too: the game
      // looks at the item as it stands (engineering-notes, "essences").
      const crafted = [...state.prefixes, ...state.suffixes].filter((p) =>
        p.throwaway !== true && isEssenceMod(resolveMod(data, p.modId))).length;
      if (crafted >= limitsOf(state.base).crafted) return 0;
      // An Essence that picks an attribute picks it on the item the removal leaves.
      return perfectEssenceProbability(data, state, added.type, step.remove, step.omen ? { omen: step.omen } : {})
        * essencePickChance(data, removeMod(state, step.remove), added);
    }
  }
}

/** Remove the first placed mod matching `modId` from `state` (searches prefixes then suffixes). */
function removeMod(state: ItemState, modId: string): ItemState {
  const drop = (arr: readonly PlacedMod[]): { hit: boolean; out: PlacedMod[] } => {
    const idx = arr.findIndex((p) => p.modId === modId);
    if (idx < 0) return { hit: false, out: [...arr] };
    return { hit: true, out: [...arr.slice(0, idx), ...arr.slice(idx + 1)] };
  };
  const pre = drop(state.prefixes);
  const suf = pre.hit ? { hit: false, out: [...state.suffixes] } : drop(state.suffixes);
  const next: ItemState = { base: state.base, level: state.level, rarity: state.rarity, prefixes: pre.out, suffixes: suf.out };
  return state.desecrated === undefined ? next : { ...next, desecrated: state.desecrated };
}

/** Add `modId` to `state` on its own side at `tierIndex`, transitioning rarity per `currency`. */
function addMod(
  data: PatchData, state: ItemState, currency: PlanStep['currency'], modId: string, tierIndex = 0,
): ItemState {
  const mod = resolveMod(data, modId);
  const tierName = (mod.tiers[tierIndex] ?? mod.tiers[0])?.name ?? '';
  // What a Forgemark reveals is fractured, and so is what Essence of the Breach gives. What a bone places carries the
  // desecrated flag even when it is an ordinary mod — it is the item's one, and blocks a second bone.
  const placed: PlacedMod = currency === 'forgemark' || mod.fractures ? { modId, tierName, fractured: true }
    : currency === 'desecrate' ? { modId, tierName, desecrated: true } : { modId, tierName };
  const next = withAffix(state, mod.type, placed, rarityAfterAdd(currency, state.rarity));
  return currency === 'desecrate' ? { ...next, desecrated: true } : next;
}

/** Apply `step`'s outcome to `state`, returning the next state. */
export function applyStep(data: PatchData, state: ItemState, step: PlanStep): ItemState {
  switch (step.currency) {
    // Placed under its placeholder id, which the removing step's `remove` names. No tier: whatever
    // landed is gone one step later, so nothing ever reads one.
    case 'throwaway': {
      const placed: PlacedMod = { modId: step.throwaway.id, tierName: '', throwaway: true };
      return withAffix(state, step.throwaway.side, placed, rarityAfterAdd(step.orb, state.rarity));
    }
    case 'annul': return removeMod(state, step.remove);
    // The marks come off and every revealed mod lands, fractured, at the tier its target asked for (the
    // `minTierIndex` reasoning below). Rarity is unchanged.
    case 'forgemark':
      return step.adds.reduce(
        (s, t) => addMod(data, s, 'forgemark', t.modId, t.minTierIndex ?? 0),
        step.marks.reduce((s, id) => removeMod(s, id), state),
      );
    // Alchemy lands all `adds` at once (each on its own side, tier 0), turning the item Rare.
    case 'alchemy': return step.adds.reduce((s, id) => addMod(data, s, 'alchemy', id), state);
    // Both modifiers land on the one orb, each at the tier its target asked for — same reasoning as
    // the `minTierIndex` note below, applied to two mods instead of one. Rarity is unchanged (Rare).
    case 'greater-exalt':
      return step.adds.reduce((s, t) => addMod(data, s, 'greater-exalt', t.modId, t.minTierIndex ?? 0), state);
    // Chaos removes the target mod then adds the new one (item stays Rare).
    case 'chaos': return addMod(data, removeMod(state, step.remove), 'chaos', step.add, step.minTierIndex ?? 0);
    case 'perfect-essence': return addMod(data, removeMod(state, step.remove), step.currency, step.add);
    case 'essence': return addMod(data, state, step.currency, step.add, step.essenceTier ?? 0);
    // `minTierIndex` — "this tier or better" — is what the step ASKED for, and until 2026-09-02 every
    // add landed at tier 0 regardless, so a walked item's tiers were fiction after the first add.
    // That was harmless only while nothing read them; the Omen of Whittling removes the LOWEST LEVEL
    // modifier, which makes the placed tier an input to a probability. Placing at exactly
    // `minTierIndex` is the worst tier that still satisfies the target, so the walk never flatters a
    // plan: a lower placed level makes the mod MORE likely to be the one Whittling takes.
    // A Desecration places at its tier target like any other add (absent ⇒ tier 0).
    case 'desecrate':
      return addMod(data, step.remove === undefined ? state : removeMod(state, step.remove), step.currency, step.add,
        step.minTierIndex ?? 0);
    default: return addMod(data, state, step.currency, step.add, step.minTierIndex ?? 0);
  }
}

/**
 * Evaluate a full crafting plan on `base`: per-step probabilities (each given the state before it)
 * and their cumulative product. `level` is the item level (tier ilvl cap), default 100 to match the
 * differential fixtures. The plan is assumed legal (a real sequence); an illegal step contributes 0
 * and collapses the total, which is the correct signal that the plan can't be executed as written.
 */
export function evaluatePlan(data: PatchData, base: ItemBase, steps: readonly PlanStep[], level = 100): PlanResult {
  return evaluatePlanFrom(data, whiteItem(base, level), steps);
}

/**
 * Evaluate a plan starting from an ARBITRARY item state rather than a fresh white base — the entry
 * point for crafting from an item you already hold (Chaos rerolls, perfect essences, finishing a
 * partly-rolled rare). Same composition as evaluatePlan: each step's probability is taken given the
 * state immediately before it, and the total is their product. `start` carries its own item level.
 */
export function evaluatePlanFrom(data: PatchData, start: ItemState, steps: readonly PlanStep[]): PlanResult {
  let state = start;
  const results: PlanStepResult[] = [];
  let total = 1;
  for (const step of steps) {
    const bone = step.currency === 'desecrate' && step.echoes ? boneOdds(data, state, step) : undefined;
    const prob = bone?.prob ?? stepProbability(data, state, step);
    total *= prob;
    const target = step.currency === 'throwaway' ? step.throwaway.id
      : step.currency === 'annul' ? step.remove
      : step.currency === 'alchemy' ? step.adds.join('+')
      : step.currency === 'greater-exalt' || step.currency === 'forgemark' ? step.adds.map((t) => t.modId).join('+')
      : step.add;
    results.push({ currency: step.currency, target, prob, ...(bone ? { reroll: bone.reroll } : {}) });
    state = applyStep(data, state, step);
  }
  return { steps: results, total };
}

/**
 * The item state as it stands BEFORE each step of `steps` — `out[k]` is what step `k` acts on.
 *
 * Exists so a caller can score one step against its own state without re-deriving the walk.
 * `evaluatePlanFrom` above threads exactly this sequence and is the only other place that knows it;
 * a second copy is the shape of failure this project already paid for once (one planner learned
 * about an omen surcharge, the other did not), so both read the same `applyStep`.
 *
 * The walk is well-defined for a plan that cannot actually be run: `applyStep` describes the intended
 * outcome, and an impossible step scores 0 in `evaluatePlanFrom` rather than throwing. So a caller
 * gets a state to score against either way, and the 0 is what prunes it.
 *
 * WHY A CALLER WOULD WANT THIS. `applyStep` reads only `currency` / `remove` / `marks` / `add` / `adds` /
 * `essenceTier` / `throwaway` — never `tier`, `constrainTo` or `omen`. So the states this returns are the same for
 * every choice of orb strength or omen over the same skeleton, which is what lets a search price those
 * choices one step at a time instead of enumerating their product. That property is load-bearing for
 * `packages/optimizer/src/levers.ts`; a new field read by `applyStep` would silently break it, which
 * is why `levers.test.ts` asserts it rather than trusting this comment.
 */
export function planStates(data: PatchData, start: ItemState, steps: readonly PlanStep[]): ItemState[] {
  const out: ItemState[] = [];
  let state = start;
  for (const step of steps) {
    out.push(state);
    state = applyStep(data, state, step);
  }
  return out;
}
