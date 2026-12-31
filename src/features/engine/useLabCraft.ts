import { parsePrice, unreadPrice } from '../../lib/startingItem';
import React, { useMemo, useState } from 'react';
import {
  listBases, listMods, listDesecrated, listPerfectEssences, bossOmenAllowed, isRollable,
  type Engine, type EngineBase, type EngineMod, type EngineResult, type TargetInput, type ExistingItem,
  type EngineAlternatives, type AltTargetInput, type EngineMarkovResult, type EnginePriceBasis,
} from '../../lib/engine';
import type { CraftGoal } from '../../lib/engineTypes';
import { craftFromScratch } from '../../lib/importItem';
import { toExcludedKeys, useExclusions } from '../../lib/currencyPrefs';
import { ownPricesIn, useOwnPrices } from '../../lib/ownPrices';
import { backgroundLimits, limitsFor, setEffort, useEffort } from '../../lib/searchEffort';
import { withSpare } from './FreeSlots';
import type { Spare } from '../../../packages/optimizer/src/slots.ts';
import { NO_SPARE } from '../../../packages/optimizer/src/slots.ts';
import type { ItemLimits } from '../../../packages/engine/src/types.ts';
import { limitsWithRunes } from '../../../packages/engine/src/runes.ts';
import { getWorkspace, setWorkspace, shareUrl, useField } from '../../lib/workspace';
import { toast } from 'sonner';
import { fitsOnMagic, nextSlotId, roomOnSide, slotCounts, slotsOf, unnamedSlots, whyNotAdd } from '../../lib/targetSlots';
import { formatChance } from '../../lib/currency';
import { clearlyCheaper, type LooserCost } from '../../lib/saving';
import { useSolveRunner } from './useSolveRunner';
import type { SolveRequest } from '../../lib/solve';
import { craftSig } from '../../lib/craftAlong';
import { gearPriceKey, gearPrices, type PriceEntry, type TypedPrice } from '../../lib/typedPrices';
import { slotsOfTargets } from '../../lib/gearTrade';
import { countUse } from '../../lib/craftCounts';
import { targetsAt, type StarterRecipe } from '../../lib/starterRecipes';

/** What a craft is, as the fields hold it: what `jobFor` builds a solve from. */
interface CraftFields {
  readonly baseId: string;
  readonly level: number;
  readonly targets: readonly TargetInput[];
  readonly fractured: ReadonlySet<string>;
  readonly pinned: ReadonlySet<string>;
  readonly runes: readonly string[];
  readonly spare: Spare;
  readonly rareOnly: boolean;
}

/** A craft another tab hands over, to be planned from a white base (`openFromWhite`). */
export interface WhiteCraft {
  readonly baseId: string;
  readonly level: number;
  readonly targets: readonly TargetInput[];
  readonly runes: readonly string[];
  /** Every free place, whether picked one by one or by the tick. */
  readonly spare: Spare;
  readonly rareOnly: boolean;
  /** "Other modifiers are fine" is what freed them. */
  readonly othersOk: boolean;
  /** What a white base costs, as typed; blank is free. */
  readonly baseCost: string;
}

/**
 * Which sheet a craft is planned on, and whether it came from a starter recipe.
 *
 * `found`: the found sheet (`SolveRequest.priceBasis: 'found'`) — counted in what drops, never priced.
 * `starter`: loaded from a starter recipe, which is what offers the switch between the two sheets (a
 * craft from scratch or an example has only ever been priced on the trade market).
 */
export interface LabBasis { readonly found: boolean; readonly starter: boolean }
/** Past this, a second solve for the spread would keep the worker busy too long to start unasked. */
export const AUTO_SPREAD_MS = 5_000;

/** Whether an answer should play itself out unasked: an exact cost, quickly found, not played out yet. */
export const spreadsItself = (m: EngineMarkovResult | null, tookMs: number): boolean =>
  m !== null && m.applicable && m.feasible && m.bound === 'exact' && m.routes !== undefined
  && m.replay === undefined && tookMs <= AUTO_SPREAD_MS;

const TRADE: LabBasis = { found: false, starter: false };

/**
 * A solve the Plan tab ran, and what its answer describes: the request, and the fields it was built
 * from. The fields can change after it and the result on screen cannot, so everything that labels the
 * result reads from here — and it is kept whole so "Play it out" runs exactly this craft again.
 */
interface LabRun {
  readonly req: SolveRequest;
  /** The Search effort it ran at: the start panel's "compute again" steps up from THIS, not the dropdown. */
  readonly effortId: string;
  /**
   * The free slots it ran with. The graph says how much junk really has to go, which is a claim about
   * the SOLVE — reading the live setting would let it change under a result computed with another one.
   */
  readonly spare: Spare;
  /** Its base and targets — a trade search for "this item" has to name the item the numbers describe. */
  readonly solvedFor: { readonly baseId: string; readonly targets: readonly TargetInput[] };
  /** The budget the alternatives were searched under. */
  readonly budget: number;
  /** The craft as the fields held it, and its sheet: flipping the sheet solves exactly this craft again. */
  readonly craft: CraftFields;
  readonly basis: LabBasis;
}

/**
 * Everything the Plan tab knows and does: the craft being built, the rules the picker enforces, the
 * solve, and its result.
 *
 * A hook called by `EngineLab`, not state inside the tab's own component, and that is load-bearing:
 * `EngineLab` never unmounts, so the Lab keeps its result while the player looks at another tab. A
 * component that rendered only on the Plan tab would drop it on every switch. The Item tab has always
 * lost its result that way, and says so in its own comments.
 */
export function useLabCraft(engine: Engine | null) {
  const data = engine?.data ?? null;

  // The user's WORK lives in the shared workspace store, not here: this component's sibling
  // (ItemActions) is unmounted whenever you switch tabs, and local state died with it. `useField`
  // keeps useState's exact signature so every call site below is untouched.
  const [baseId, setBaseId] = useField('lab', 'baseId');
  const [level, setLevel] = useField('lab', 'level');
  const [targets, setTargets] = useField('lab', 'targets');
  // Targets the user marks as already FRACTURED ("carved") on the base — the craft starts from a Rare
  // holding these (locked, never removed) and rolls the rest around them (routes via the from-item planner).
  const [fractured, setFractured] = useField('lab', 'fractured');
  // Targets pinned as non-negotiable: the budget search never relaxes, swaps or drops them.
  const [pinned, setPinned] = useField('lab', 'pinned');
  // Optional spend cap (exalt-equivalents). Empty ⇒ no alternatives panel; the frontier alone is shown.
  const [budget, setBudget] = useField('lab', 'budget');
  // What a pin will actually do, which depends on whether there is a budget for it to constrain.
  const pinEffect = budget.trim() !== ''
    ? 'the budget search will never relax, swap or drop it'
    : 'saved for when you set a budget; that search will never relax, swap or drop it';
  const [baseCost, setBaseCost] = useField('lab', 'baseCost');
  // Runes socketed in the item being crafted. They change what it may HOLD, so they reach the picker's
  // rules (`limits` below) and every planner in the solve, not just the words on the page.
  const [runes, setRunes] = useField('lab', 'runes');
  // Positions on the finished item the player doesn't care about. Part of the TARGET, not of the item,
  // so it clears with the rest of the craft when the base changes.
  const [spare, setSpare] = useField('lab', 'spare');
  const [rareOnly, setRareOnly] = useField('lab', 'rareOnly');
  const [othersOk, setOthersOk] = useField('lab', 'othersOk');

  const [result, setResult] = useState<EngineResult | null>(null);
  const [alts, setAlts] = useState<EngineAlternatives | null>(null);
  const [markov, setMarkov] = useState<EngineMarkovResult | null>(null);
  // Bumped per solve result, so a panel keyed on it starts fresh — typed prices belong to ONE craft's rows.
  // Not by a play-out, which is the same craft again.
  const [markovRun, setMarkovRun] = useState(0);
  const [solved, setSolved] = useState<LabRun | null>(null);
  // What the craft on screen costs when other modifiers may stay, worked out after the answer, and the solve it stands beside.
  const [looser, setLooser] = useState<{ readonly job: LabRun; readonly cost: LooserCost } | null>(null);
  const [comparing, setComparing] = useState(false);
  // The sheet the result on screen was planned on, as the solve reports it (`SolveResult.basis`):
  // present exactly on the found sheet, whose numbers are no amount of any currency.
  const [shownBasis, setShownBasis] = useState<EnginePriceBasis | undefined>(undefined);
  /*
   * The sheet the NEXT solve of this craft runs on. Here, not in the workspace store, on purpose: the
   * store is what is saved and what a share link carries, and neither should carry it — a link or a
   * reload is a craft from scratch, priced on the trade market as it always was. Set by a starter recipe;
   * kept while the same craft is solved again (Search effort, a tier); back to trade wherever a craft is
   * replaced or cleared (`clearCraft`, `reset`, `tryExample`, the last target removed, and — from
   * EngineLab — a share link, through `forgetStarter`).
   */
  const [basis, setBasis] = useState<LabBasis>(TRADE);
  const forgetStarter = React.useCallback(() => setBasis(TRADE), []);
  const markovEffort = solved?.effortId ?? '';
  const markovSpare = solved?.spare ?? NO_SPARE;
  const solvedFor = solved?.solvedFor ?? null;
  const altBudget = solved?.budget ?? 0;
  // Which craft the result on screen is, for Craft along to pick up a saved place in (`craftSig`).
  const alongSig = solved ? craftSig('lab', solved.req) : null;
  // What the finished item sells for, as the player typed it — kept per item (`gearPriceKey`), so the
  // same craft solved again, today or next week, finds it.
  const [salePrices, setSalePrices] = useState<Record<string, TypedPrice>>(gearPrices.read);
  const saleKey = solvedFor ? gearPriceKey(solvedFor.baseId, slotsOfTargets(solvedFor.targets)) : null;
  const sale = saleKey === null ? undefined : salePrices[saleKey];
  const setSale = (price: PriceEntry | undefined): void => {
    if (saleKey !== null) setSalePrices(gearPrices.write(saleKey, price));
  };
  const [runErr, setRunErr] = useState<string | null>(null);
  // The site was redeployed under this tab, so the solve could not load what it needed. Not an error
  // the player can act on except by reloading, so it gets its own notice rather than `runErr`'s card.
  const [stale, setStale] = useState(false);
  const runner = useSolveRunner();
  const excludedKeys = toExcludedKeys(useExclusions());
  const ownPrices = ownPricesIn(useOwnPrices());
  const effort = useEffort();

  const bases: EngineBase[] = useMemo(() => (data ? listBases(data) : []), [data]);
  // The target pool = rollable + regular-essence mods (listMods) PLUS desecrated mods (Desecration on
  // a Rare) PLUS perfect-essence mods (a Perfect Essence on a Rare, which adds its mod while eating
  // one at random). All three need the item Rare first, so all three depend on the add-chain reaching
  // Regal — the planner reports it when a target can't get there.
  const mods = useMemo(() => {
    if (!(data && baseId)) return { prefixes: [] as EngineMod[], suffixes: [] as EngineMod[] };
    // The ticked runes go IN, so the picker offers exactly what the solve will roll: a "Can roll …"
    // rune's modifiers are in the pool only while its rune is socketed, and untick it and they leave.
    const m = listMods(data, baseId, runes);
    const extra = [...listDesecrated(data, baseId), ...listPerfectEssences(data, baseId)];
    return {
      prefixes: [...m.prefixes, ...extra.filter((x) => x.type === 'prefix')],
      suffixes: [...m.suffixes, ...extra.filter((x) => x.type === 'suffix')],
    };
  }, [data, baseId, runes]);
  const modById = useMemo(() => {
    const m = new Map<string, EngineMod>();
    for (const x of [...mods.prefixes, ...mods.suffixes]) m.set(x.id, x);
    return m;
  }, [mods]);

  /**
   * Picking a different base clears the craft, because the targets name modifiers of the base they
   * were chosen on.
   *
   * A HANDLER on the picker, not an effect watching `baseId`. Watching the value cannot tell a base
   * PICK from the other two things that move it — a share link being applied, and an item being sent
   * here to be crafted from scratch — and it wiped both. Measured: a link naming any base other than
   * the one already on screen arrived with every target stripped. Test 4 in the e2e suite missed it
   * twice over, by sharing the default base AND by reopening the link in a page that still had the
   * original `localStorage`.
   */
  const clearCraft = () => {
    setTargets([]);
    setResult(null);
    setMarkov(null);
    setAlts(null);
    setRunErr(null);
    setAddingTo(null);
    setFractured(new Set());
    setPinned(new Set());
    setSpare(NO_SPARE);
    setRareOnly(false);
    setBasis(TRADE);
  };
  const changeBase = (id: string) => { setBaseId(id); clearCraft(); };

  const selectedIds = useMemo(() => new Set(targets.map((t) => t.modId)), [targets]);
  // A regular essence needs a Magic item and turns it Rare, so at most one essence-only mod per craft.
  // One ESSENCE modifier per item, regular and perfect counted TOGETHER — a Perfect Essence can't go
  // on an item already holding an essence mod. (UI source names: 'essence' and 'perfect'; the engine
  // calls the latter 'perfect_essence' — `isEssenceMod` is the canonical rule.)
  // The one-essence-per-item CAP now lives in `whyNotAdd`, shared with the other tab. What stays here
  // is the narrower question the fracture rules key off: a REGULAR essence needs a Magic start, which
  // a fractured mod (forcing a Rare) makes impossible — while a Perfect Essence wants a Rare, so a
  // fracture is no obstacle to it at all. Conflating the two would block a legal combination.
  const regularEssenceUsed = targets.some((t) => modById.get(t.modId)?.source === 'essence');
  const desecratedUsed = targets.some((t) => modById.get(t.modId)?.source === 'desecrated');
  const normalTargets = targets.filter((t) => isRollable(modById.get(t.modId)?.source)).length;
  // Via the facade's UI-shaped base list rather than the raw PatchData — same source the rest of
  // this component uses, so it can't disagree with what the picker is showing.
  const base = bases.find((b) => b.id === baseId);
  const category = base?.category ?? '';
  const bossTargetable = bossOmenAllowed(category);
  // What the item can hold once its runes are in — the same rule the planners read off the base.
  const limits = useMemo(() => limitsWithRunes(category, runes, base?.limits), [category, runes, base]);
  // From white the item is Normal, and a Desecration needs a RARE — reached via transmute → augment →
  // regal, three adds the from-white planner can only spend on mods you asked for (every PlanStep it
  // builds names a target mod; there is no filler concept). With fewer than three rollable targets
  // every ordering scores 0, which the generic "impossible on this base/level" message explains
  // wrongly. Note the CRAFT is not impossible — roll junk, annul it off (rarity survives), Desecrate —
  // it is outside the search space, and the hint has to say which.
  const desecrationNeedsRare = desecratedUsed && normalTargets < 3 && fractured.size === 0;
  // A regular essence needs a MAGIC start; a fractured mod makes the craft start from a RARE. They can't
  // coexist in one plan — flag it so the UI blocks the combination instead of erroring at compute time.
  const essenceFractureConflict = regularEssenceUsed && fractured.size > 0;

  // The finished item's positions. A slot holding three alternatives still fills ONE of them, which is
  // why the 3-per-side limit counts these and not `targets`.
  const slots = useMemo(() => slotsOf(targets, modById), [targets, modById]);
  const counts = useMemo(() => slotCounts(targets, modById), [targets, modById]);
  // Which slot the next pick joins, or null to start a new one. The picker's rules change with it —
  // joining a slot exempts the side cap and the slot's own families — so it has to be state the guard
  // can see, not a mode the button remembers privately.
  const [addingTo, setAddingTo] = useState<number | null>(null);
  const blockFor = React.useCallback(
    (mod: EngineMod): string | null => whyNotAdd(mod, targets, modById, {
      ...(addingTo === null ? {} : { intoSlot: addingTo }),
      hasFractured: fractured.size > 0,
      limits,
      spare,
    }),
    [targets, modById, addingTo, fractured, limits, spare],
  );
  /**
   * The "Any …" row's own guard, which is the side cap and nothing else.
   *
   * None of the other rules in `whyNotAdd` can apply: a free slot has no id to duplicate, no family to
   * clash, no source to count against the one-essence or one-desecrated caps. So this asks the one
   * question that IS shared — is there room on the side — through the same `roomOnSide` the mod rows
   * ask it through, rather than restating a cap that could then drift from theirs.
   */
  const spareBlock = (side: 'prefix' | 'suffix'): string | null =>
    (roomOnSide(side, targets, modById, { limits, spare }) > 0
      ? null
      : `This side is full (max ${side === 'prefix' ? limits.prefixes : limits.suffixes})`);
  const addSpare = (side: 'prefix' | 'suffix') => { setSpare(withSpare(spare, side, 1)); setAddingTo(null); };

  const limitsIn = (c: Pick<CraftFields, 'baseId' | 'runes'>): ItemLimits => {
    const on = bases.find((b) => b.id === c.baseId);
    return limitsWithRunes(on?.category ?? '', c.runes, on?.limits);
  };
  /** Places a craft leaves unnamed, on its own base: what "Other modifiers are fine" is about. */
  const unnamedIn = (c: Pick<CraftFields, 'baseId' | 'targets' | 'runes'>): Spare =>
    (data === null || c.targets.length === 0 ? NO_SPARE
      : unnamedSlots(c.targets, data.mods, limitsIn(c)));
  const unnamed = unnamedIn({ baseId, targets, runes });
  // A starter recipe comes with its own free places, and its card says what they are.
  const canAllowOthers = !basis.starter && unnamed.prefixes + unnamed.suffixes > 0;
  /** The free places a solve is asked with: the ones picked one by one, or all of them. */
  const asked = othersOk ? unnamed : spare;
  // The tick covers every place picked one by one, so those go: two settings for one thing would disagree.
  const allowOthers = (on: boolean) => { setOthersOk(on); setSpare(NO_SPARE); };
  /** Free slots across both sides — positions on the item, so counted with `slots` and not with mods. */
  const freeSlots = asked.prefixes + asked.suffixes;

  /** What the picker offers: everything on the base that is not on the target yet. */
  const offered = useMemo(() => {
    const pick = (list: readonly EngineMod[]) => list.filter((m) => !selectedIds.has(m.id));
    return { prefixes: pick(mods.prefixes), suffixes: pick(mods.suffixes) };
  }, [mods, selectedIds]);

  // One guard, shared with the picker's disabled state and with the other tab — so a mod can never be
  // rejected here for a reason the picker did not show, which is how a dead "+" used to happen.
  const addTarget = (mod: EngineMod, tierDisplay = 1) => {
    if (blockFor(mod) !== null) return;
    const slot = addingTo;
    setTargets((t) => [...t, slot === null ? { modId: mod.id, tierDisplay } : { modId: mod.id, tierDisplay, slot }]);
    setAddingTo(null); // one pick per invitation; grouping three means asking three times, visibly
  };
  /** Several modifiers as one place, any of which will do (`modGroups`): a new place, or the one being picked for. */
  const addAnyOf = (mods: readonly EngineMod[], tierDisplay: number) => {
    if (mods.some((m) => blockFor(m) !== null)) return;
    setTargets((t) => {
      const slot = addingTo ?? nextSlotId(t);
      return [...t, ...mods.map((m) => ({ modId: m.id, tierDisplay, slot }))];
    });
    setAddingTo(null);
  };
  /**
   * Give a lone target a slot id so the next pick can join it, and open the picker on that slot.
   *
   * A target with no `slot` is its own slot already — the id is only needed so a second candidate has
   * something to point at. Stamping it here rather than at add time keeps every craft that never uses
   * alternatives free of slot ids entirely, which is what lets a share link stay on the old format.
   */
  const startAlternative = (index: number) => {
    const existing = targets[index]?.slot;
    if (existing !== undefined) { setAddingTo(existing); return; }
    const id = nextSlotId(targets);
    setTargets((t) => t.map((x, i) => (i === index ? { ...x, slot: id } : x)));
    setAddingTo(id);
  };
  const removeTarget = (...modIds: readonly string[]) => {
    // A slot being picked for may be the one going.
    setAddingTo(null);
    // The last one gone, what the player builds next is their own craft, not the recipe.
    if (targets.every((x) => modIds.includes(x.modId))) setBasis(TRADE);
    setTargets((t) => {
      const next = t.filter((x) => !modIds.includes(x.modId));
      // A slot down to its last candidate is no longer a choice, so drop the id and let it render as
      // an ordinary row. Leaving it would show a one-item "any one of" box, which reads as a bug.
      const alone = new Map<number, number>();
      for (const x of next) if (x.slot !== undefined) alone.set(x.slot, (alone.get(x.slot) ?? 0) + 1);
      return next.map((x) => (x.slot !== undefined && alone.get(x.slot) === 1
        ? { modId: x.modId, tierDisplay: x.tierDisplay } : x));
    });
    setFractured((f) => { const n = new Set(f); for (const id of modIds) n.delete(id); return n; });
    setPinned((p) => { const n = new Set(p); for (const id of modIds) n.delete(id); return n; });
  };
  const patchTarget = (modId: string, patch: Partial<TargetInput>) =>
    setTargets((t) => t.map((x) => (x.modId === modId ? { ...x, ...patch } : x)));
  // Mark a target as already fractured on the base (locked) — or clear it. Locking a NEW one is blocked
  // while an essence is in the craft (essence needs Magic, a fracture forces a Rare start); unlocking is
  // always allowed so the user can resolve the conflict.
  //
  // As many as the base really has: a Forgemark reveal fractures every mark at once (a Fracturing Orb, one).
  const toggleFractured = (modId: string) => {
    if (!fractured.has(modId) && regularEssenceUsed) return;
    setFractured((f) => { const n = new Set(f); if (n.has(modId)) n.delete(modId); else n.add(modId); return n; });
  };
  // Pin a target as non-negotiable so the budget search never relaxes/swaps/drops it.
  const togglePinned = (modId: string) =>
    setPinned((p) => { const n = new Set(p); if (n.has(modId)) n.delete(modId); else n.add(modId); return n; });

  // Encode the whole workspace into a link. The state already lives in one store, so this is a
  // serialisation, not a second source of truth.
  const share = async () => {
    const url = shareUrl();
    countUse('share');
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied', { description: 'It reproduces this base, targets, tiers and budget.' });
    } catch {
      // Clipboard is permission-gated and unavailable over plain http on some browsers — still give
      // them the link rather than failing silently.
      toast.message('Copy this link', { description: url });
    }
  };

  // What a screen reader should hear when a solve lands. Derived, not stored: it must never describe
  // a result that is no longer on screen.
  // A planner that declined scored nothing, so it must not be announced as one whose every route scored
  // zero — the same distinction FrontierView draws on screen, heard the same way.
  const outcome = !result ? '' : result.frontier.length === 0
    ? (result.reason ? 'No fixed step list for this craft.' : 'No step list reaches this craft.')
    : `${result.frontier.length} plan${result.frontier.length === 1 ? '' : 's'} found.`
      + (() => {
        // Whatever the top card says, said the same way. This is the one channel a screen-reader user
        // cannot check against the cards, so it must not make a claim the cards have stopped making —
        // it announced "Best value: …" long after that badge was withdrawn from the dearest plan.
        const best = result.frontier.at(-1); // the frontier ends surest; the cards lead with it
        if (!best) return '';
        return ` Likeliest: ${formatChance(best.probability)} per attempt.`;
      })()
      + (alts ? ` ${alts.rows.length} budget alternative${alts.rows.length === 1 ? '' : 's'} listed.` : '');

  // Clear the whole craft (targets, tier picks, fractured marks, free slots, results) — keeps the base +
  // item level. Free slots are part of the target (`clearCraft`): a starter recipe's, left behind, kept
  // the card of crafts to try hidden behind a target of nothing but "Any prefix".
  const reset = () => {
    setTargets([]);
    setAddingTo(null);
    setFractured(new Set());
    setPinned(new Set());
    setSpare(NO_SPARE);
    setRareOnly(false);
    setOthersOk(false);
    setResult(null);
    setMarkov(null);
    setAlts(null);
    setRunErr(null);
    setBasis(TRADE);
  };

  // A carved base IS a Rare holding those mods, so a fractured craft is the from-item planner with them locked.
  const carvedItem = (c: CraftFields): ExistingItem => {
    const carved = (type: 'prefix' | 'suffix') =>
      c.targets.filter((t) => c.fractured.has(t.modId) && modById.get(t.modId)?.type === type)
        .map((t) => ({ modId: t.modId, tierDisplay: t.tierDisplay, fractured: true }));
    return { baseId: c.baseId, level: c.level, rarity: 'rare', prefixes: carved('prefix'), suffixes: carved('suffix') };
  };

  // Runs in the same Web Worker as the from-item planner. These calls are fast (a few ms), so this is
  // about having ONE compute path rather than a fast one here and a slow one there — and about the main
  // thread never running the optimizer at all.
  /**
   * The same craft with every unnamed place free, in the background. Unticked, a short target pays to take every
   * other modifier off, and nothing said so: of the crafts players asked for on 2026-12-26 with a place left,
   * most were clearly cheaper this way.
   */
  const compareWithLooser = (job: LabRun) => {
    const free = unnamedIn(job.craft);
    if (job.basis.starter || free.prefixes + free.suffixes <= job.spare.prefixes + job.spare.suffixes) return;
    if (job.req.kind !== 'lab') return;
    const { budget: _budget, want: _want, ...req } = job.req;
    setComparing(true);
    runner.runQuietly({ ...req, spare: free, effort: backgroundLimits(job.effortId) }, (res) => {
      if (res.kind !== 'lab' || !res.markov.applicable || !res.markov.feasible || res.markov.bound === 'lower') return;
      setLooser({ job, cost: { exalts: res.markov.expectedCost, bound: res.markov.bound } });
    }, () => setComparing(false));
  };
  const run = (job: LabRun, playOut = false, ready = false) => {
    setComparing(false);
    setRunErr(null);
    setStale(false);
    let answer: EngineMarkovResult | null = null;
    runner.run(playOut ? { ...job.req, playOut: true } : job.req, {
      onResult: (res) => {
        if (res.kind !== 'lab') return;
        setResult(res.result);
        setAlts(res.alts);
        setMarkov(res.markov);
        answer = res.markov;
        setShownBasis(res.basis);
        if (!playOut) setMarkovRun((n) => n + 1);
        setSolved(job);
      },
      onError: (e, appUpdated) => {
        setResult(null);
        setAlts(null);
        if (appUpdated) { setMarkov(null); setStale(true); return; }
        setRunErr(e instanceof Error ? e.message : String(e));
      },
      // What one craft costs, not only the average: the same craft again with its plan played out, in the
      // background. Not on the found sheet, whose costs are weights and whose spread is never drawn.
      onSettled: (ms) => {
        if (playOut || job.basis.found || answer === null || !answer.applicable || !answer.feasible) return;
        const compare = () => compareWithLooser(job);
        if (!spreadsItself(answer, ms)) { compare(); return; }
        runner.runQuietly({ ...job.req, playOut: true }, (res) => {
          if (res.kind !== 'lab' || !res.markov) return;
          const { replay, replayReason } = res.markov;
          // Only the play-out is taken: the plan on screen stays the object the panels already read.
          setMarkov((m) => (m === answer && m ? { ...m, ...(replay ? { replay } : {}), ...(replayReason ? { replayReason } : {}) } : m));
        }, compare);
      },
    }, { tab: 'plan', ready: ready || job.basis.starter });
  };

  /**
   * The solve for a craft: the one in the fields (`compute`), or an example loaded into them at the same
   * moment (`tryExample`) — whose fields this render does not hold yet. Budget, base cost and exclusions
   * are the player's standing choices and come from the fields either way.
   */
  const jobFor = (c: CraftFields, effortId: string, on: LabBasis = basis, firstBase: string = baseCost): LabRun => {
    const fromItem = c.fractured.size > 0;
    const b = parsePrice(budget) ?? 0;
    // Budget and Base cost are typed in exalts, which mean nothing on the found sheet: neither reaches
    // a found solve (which would ignore a budget anyway, and read a base cost as a weight).
    const hasBudget = !on.found && b > 0;
    const want: AltTargetInput[] = c.targets.map((t) => (c.pinned.has(t.modId) ? { ...t, pinned: true } : t));
    // A blank field means "no opinion", which is NOT the same as zero — it defers to the app's default.
    // 0 typed explicitly is a real answer (bases are free) and must reach the solver as one, so the
    // test is on what was read, not on the number being truthy.
    const bc = parsePrice(firstBase);
    const req: SolveRequest = {
      kind: 'lab',
      from: fromItem ? { item: carvedItem(c) } : { baseId: c.baseId, level: c.level },
      targets: c.targets,
      ...(hasBudget ? { budget: b, want } : {}),
      ...(!on.found && bc !== undefined ? { baseCost: bc } : {}),
      effort: limitsFor(effortId),
      ...(excludedKeys.length > 0 ? { excluded: excludedKeys } : {}),
      ...(c.runes.length > 0 ? { runes: c.runes } : {}),
      ...(c.spare.prefixes + c.spare.suffixes > 0 ? { spare: c.spare } : {}),
      // A finished Magic item counts, unless the player asked for a Rare. Not for a starter recipe: its cards
      // were cut, and their base counts worked out, on a weapon that ends Rare.
      ...(!c.rareOnly && !fromItem && !on.starter && data !== null && fitsOnMagic(c.targets, data.mods, limitsIn(c)) ? { magicCounts: true } : {}),
      // The found sheet counts what drops: no price of the market, or of the player's, means anything there.
      ...(on.found ? { priceBasis: 'found' as const } : { uses: true, ...ownPrices }),
    };
    return {
      req, effortId, spare: c.spare, solvedFor: { baseId: c.baseId, targets: c.targets }, budget: b, craft: c, basis: on,
    };
  };

  const fields: CraftFields = { baseId, level, targets, fractured, pinned, runes, spare: asked, rareOnly };
  const compute = (effortId: string = effort) => {
    if (!engine || targets.length === 0) return;
    run(jobFor(fields, effortId));
  };
  /** Tick "Other modifiers are fine" and solve, from the cheaper cost shown beside the answer. */
  const solveLooser = () => {
    allowOthers(true);
    if (engine) run(jobFor({ ...fields, spare: unnamed }, effort));
  };
  /**
   * The answer on screen is for other choices than the fields now hold. Compared as the request the fields
   * would send, so whatever changes an answer counts and nothing else does; Search effort is left out (the
   * same craft searched longer is not another craft).
   */
  const outdated = solved !== null && (result !== null || markov !== null)
    && JSON.stringify(jobFor(fields, solved.effortId).req) !== JSON.stringify(solved.req);

  /**
   * "Play it out": the craft on screen solved again, and its plan played out on real items — the spread
   * of what one craft costs. The request that produced the result, not the fields as they stand now,
   * so the spread describes the numbers it sits beside.
   */
  const playOut = () => { if (solved) run(solved, true); };

  /**
   * Load an example craft (exampleCrafts.ts) into the fields, and solve it — from the example itself.
   * `free`: the free slots the craft comes with (a starter recipe's); `craftFromScratch` clears any others.
   */
  const tryExample = (goal: CraftGoal, on: LabBasis = TRADE, free: Spare = NO_SPARE) => {
    craftFromScratch(goal);
    if (free.prefixes + free.suffixes > 0) setSpare(free);
    setResult(null);
    setMarkov(null);
    setAlts(null);
    setBasis(on);
    if (engine) {
      run(jobFor({
        baseId: goal.baseId, level: goal.level, targets: goal.targets, fractured: new Set(), pinned: new Set(),
        runes: goal.runes ?? [], spare: free, rareOnly: false,
      }, effort, on), false, true);
    }
  };

  /**
   * Plan from a white base what the player asked of an item they hold ("Plan it from white" on the Item tab), and go there.
   * Base cost becomes the one typed there, blank included: with this tab's own, typed for another base, the answer would not
   * be the cost the button stood beside.
   * What the tab held is not lost in silence: it can be put back.
   */
  const openFromWhite = (c: WhiteCraft) => {
    const before = getWorkspace().lab;
    const basisBefore = basis;
    const same = JSON.stringify([before.baseId, before.level, before.targets, before.runes, before.baseCost])
      === JSON.stringify([c.baseId, c.level, c.targets, c.runes, c.baseCost]);
    craftFromScratch(c, { spare: c.othersOk ? NO_SPARE : c.spare, rareOnly: c.rareOnly, othersOk: c.othersOk, baseCost: c.baseCost });
    setAddingTo(null);
    setResult(null);
    setMarkov(null);
    setAlts(null);
    setBasis(TRADE);
    if (engine) {
      run(jobFor({ ...c, fractured: new Set(), pinned: new Set() }, effort, TRADE, c.baseCost), false, true);
    }
    if ((before.targets.length > 0 || before.baseCost !== '') && !same) {
      toast.message('This replaced the craft you had here', {
        action: { label: 'Undo', onClick: () => { setWorkspace({ ...getWorkspace(), lab: before }); setBasis(basisBefore); } },
      });
    }
  };

  /**
   * Load a starter recipe at an item level, and solve it on the found sheet — the recipe's targets as
   * `targetsAt` gives them (each modifier at the best tier the level rolls or up to two below; a slot of
   * alternatives sharing one `slot` id), and the rest of the item left free (its `spare`) — the card's
   * "the others can be anything", which the solve then plans for. Nothing when the recipe is not offered
   * at that level.
   */
  const tryStarter = (recipe: StarterRecipe, at: number) => {
    const got = data ? targetsAt(data, recipe, at) : null;
    if (!got) return;
    tryExample({ baseId: recipe.baseId, level: at, targets: got.targets }, { found: true, starter: true }, got.spare);
  };

  /** The craft on screen solved again on the other sheet — the switch beside a starter recipe's result. */
  const solveOn = (found: boolean) => {
    if (!solved || solved.basis.found === found) return;
    const on: LabBasis = { ...solved.basis, found };
    setBasis(on);
    run(jobFor(solved.craft, solved.effortId, on));
  };

  // A Budget or Base cost that does not read as a price would be dropped in silence, so it holds the button.
  const canCompute = targets.length > 0 && !runner.computing && !essenceFractureConflict
    && (basis.found || (!unreadPrice(budget) && !(fractured.size === 0 && unreadPrice(baseCost))));
  // The same test as the Item tab's: a true cost on screen to read instead of the routes.
  const trueCostAnswered = markov !== null && markov.applicable && markov.feasible;

  return {
    engine, data, bases, baseId, level, setLevel, changeBase, category, limits, runes, setRunes,
    budget, setBudget, baseCost, setBaseCost, targets, fractured, pinned, pinEffect, spare, setSpare, rareOnly, setRareOnly,
    /** Whether "Must end as a Rare" is a choice here: every modifier fits on a Magic item. */
    canEndMagic: fractured.size === 0 && !basis.starter && targets.length > 0 && data !== null && fitsOnMagic(targets, data.mods, limits),
    freeSlots, offered, counts, slots, modById,
    addingTo, setAddingTo, blockFor, spareBlock, addSpare,
    addTarget, addAnyOf, startAlternative, removeTarget, patchTarget, toggleFractured, togglePinned,
    regularEssenceUsed, desecratedUsed, normalTargets, bossTargetable, desecrationNeedsRare,
    essenceFractureConflict, excludedKeys,
    result, alts, altBudget, markov, markovRun, markovEffort, markovSpare, solvedFor, alongSig, runErr, stale,
    // The request behind the result on screen — what Check my method checks a method on, exactly.
    solvedReq: solved?.req ?? null,
    trueCostAnswered,
    sale, setSale, saleKey,
    computing: runner.computing, progress: runner.progress, startedAt: runner.startedAt, cancel: runner.cancel,
    /** The player cancelled the last solve: how to wait less, and the same craft again that way (`CancelledNote`). */
    cancelled: runner.cancelled && targets.length > 0 ? {
      onLower: (id: string) => { setEffort(id); compute(id); }, onClose: runner.closeCancelled,
    } : undefined,
    compute, playOut, canCompute, outdated,
    // The spread is being worked out by itself, in the background (`spreadsItself`).
    spreading: runner.quiet && !comparing,
    othersOk, allowOthers, canAllowOthers,
    /** What the craft on screen costs when other modifiers may stay: only where that is clearly cheaper. */
    looser: looser !== null && looser.job === solved && markov !== null && clearlyCheaper(looser.cost.exalts, markov.expectedCost)
      ? { ...looser.cost, onPick: solveLooser, busy: !canCompute } : undefined,
    share, reset, outcome, tryExample,
    tryStarter, solveOn, forgetStarter, shownBasis,
    // The craft in the fields is a starter recipe counted in what drops (what its next solve runs on).
    craftFound: basis.found,
    // The result on screen: counted on the found sheet, and whether it came from a starter recipe.
    foundResult: shownBasis?.found === true, starterResult: solved?.basis.starter === true,
    openFromWhite,
  };
}

/** The Plan tab, as its pieces read it. */
export type LabCraft = ReturnType<typeof useLabCraft>;
