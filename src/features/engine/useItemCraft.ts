import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { toast } from 'sonner';
import {
  listBases, listMods, listPerfectEssences, listDesecrated, priceBasis, modFamilies, isRollable,
  type EngineBase, type EngineMod, type ExistingItem, type ItemModInput, type TargetInput,
  type EngineResult, type EngineMarkovResult,
} from '../../lib/engine';
import { toExcludedKeys, useExclusions } from '../../lib/currencyPrefs';
import { ownPricesIn, useOwnPrices } from '../../lib/ownPrices';
import { backgroundLimits, limitsFor, setEffort, useEffort } from '../../lib/searchEffort';
import { parsePrice, unreadPrice } from '../../lib/startingItem';
import { shareUrl, useField } from '../../lib/workspace';
import { fitsOnMagic, lockedWithoutPlace, nextSlotId, roomOnSide, slotsOf, unnamedSlots, whyNotAdd } from '../../lib/targetSlots';
import { withSpare } from './FreeSlots';
import type { Spare } from '../../../packages/optimizer/src/slots.ts';
import { NO_SPARE } from '../../../packages/optimizer/src/slots.ts';
import { sideLimit } from '../../../packages/engine/src/item.ts';
import { limitsWithRunes } from '../../../packages/engine/src/runes.ts';
import { useDefaultBase, useEngine } from './useEngine';
import { useSolveRunner } from './useSolveRunner';
import type { SolveRequest } from '../../lib/solve';
import { heldTierOf } from '../../lib/heldTwins';
import { craftSig } from '../../lib/craftAlong';
import { countUse } from '../../lib/craftCounts';
import { craftWantedItem } from '../../lib/importItem';
import type { ImportedItem } from '../../lib/engineTypes';
import type { WantedItem } from '../../lib/wantedItems';
import { spreadsItself, type WhiteCraft } from './useLabCraft';
import { useStartOver } from './useStartOver';
import { clearlyCheaper, type LooserCost } from '../../lib/saving';

/** Rarity → per-side slot cap (magic = 1 prefix + 1 suffix, rare = 3 + 3). */

/**
 * A solve the Item tab ran, and what its answer describes. The item and target can change after it and
 * the result on screen cannot, so what labels the result reads from here — and it is kept whole so
 * "Play it out" runs exactly this craft again.
 */
interface ItemRun {
  readonly req: SolveRequest;
  /**
   * The same modifiers from a white base (`useStartOver`): on a held item full of unwanted modifiers that is often the
   * cheaper craft, and nothing said so (22 of the 38 held crafts of 2026-12-26, six of them by 20 times or more).
   */
  readonly scratchReq: Extract<SolveRequest, { kind: 'lab' }>;
  /** That craft as the Plan tab's fields hold it, to open it there. */
  readonly white: Omit<WhiteCraft, 'baseCost'>;
  /** The same item and target with every unnamed place free: what "Other modifiers are fine" would cost. */
  readonly looserReq?: SolveRequest;
  /** The free slots it ran with — the policy graph's "Junk to clear" is a claim about that solve. */
  readonly spare: Spare;
  /** Its base and targets, for the result's trade searches. */
  readonly solvedFor: { readonly baseId: string; readonly targets: readonly TargetInput[] };
}

/**
 * Everything the Item tab knows and does: the item you hold, the target, the solve and its result.
 *
 * Called by `EngineLab`, which never unmounts, so a solve and its result survive a look at another tab
 * (it was called by the tab itself until 2026-12-22, and a switch killed both).
 */
export function useItemCraft() {
  const { engine, loadErr, retry } = useEngine(useDefaultBase('item'));

  // In the shared workspace store, not local state, so the item is saved and travels in a share link.
  const [baseId, setBaseId] = useField('item', 'baseId');
  const [level, setLevel] = useField('item', 'level');
  const [rarity, setRarity] = useField('item', 'rarity');
  const [prefixes, setPrefixes] = useField('item', 'prefixes');
  const [suffixes, setSuffixes] = useField('item', 'suffixes');
  // "Odds of one orb": the modifier asked to be added, and the one to take off.
  const [addPick, setAddPick] = useState<string | null>(null);
  const [removePick, setRemovePick] = useState<string | null>(null);

  const [subMode, setSubMode] = useField('item', 'subMode');
  // Runes socketed in the item you hold: they change what it may HOLD, so the builder's per-side caps
  // and the target picker's rules both read them, and they travel with the item to every planner.
  const [runes, setRunes] = useField('item', 'runes');

  // Option 2 (full plan) target + result.
  const [target, setTarget] = useField('item', 'target');
  // Positions on the finished item the player doesn't care about — the same target-side setting the
  // Lab tab has, read by the same guard and sent to the same solve.
  const [spare, setSpare] = useField('item', 'spare');
  const [rareOnly, setRareOnly] = useField('item', 'rareOnly');
  const [othersOk, setOthersOk] = useField('item', 'othersOk');
  // What another item like this one costs: typed, the plan may give this one up and buy the next.
  const [another, setAnother] = useField('item', 'another');
  const anotherCost = parsePrice(another);
  const [solved, setSolved] = useState<ItemRun | null>(null);
  const markovSpare = solved?.spare ?? NO_SPARE;
  const solvedFor = solved?.solvedFor ?? null;
  /** How many of the player's own prices the answer on screen was solved on. */
  const ownCount = Object.keys(solved?.req.ownPrices ?? {}).length;
  // Which craft the result on screen is, for Craft along to pick up a saved place in (`craftSig`).
  const alongSig = solved ? craftSig('item', solved.req) : null;
  const [plan, setPlan] = useState<EngineResult | null>(null);
  const [markov, setMarkov] = useState<EngineMarkovResult | null>(null);
  // What this item costs to finish when other modifiers may stay, and the solve it stands beside.
  const [looser, setLooser] = useState<{ readonly job: ItemRun; readonly cost: LooserCost } | null>(null);
  const [planErr, setPlanErr] = useState<string | null>(null);
  // Set when a solve failed because the site was redeployed under this tab — see AppUpdatedNotice.
  const [stale, setStale] = useState(false);
  const runner = useSolveRunner();
  // What the same modifiers cost from a white base, worked out after the answer.
  const startOver = useStartOver(runner, solved);
  const { comparing, setComparing } = startOver;
  // How long the last solve took. The progress bar carries a live timer, but it unmounts on completion,
  // so the one moment you want the number — after it finishes — was the one moment it wasn't there.
  const [tookMs, setTookMs] = useState<number | null>(null);
  const excludedKeys = toExcludedKeys(useExclusions());
  const ownPrices = ownPricesIn(useOwnPrices());
  const effort = useEffort();
  // Exalts-per-chaos / per-divine, so a huge cost reads as a quantity rather than a wall of digits.
  const rates = engine ? priceBasis(engine).rates : undefined;

  const bases: EngineBase[] = useMemo(() => (engine ? listBases(engine.data) : []), [engine]);
  // The item builder offers ROLLABLE mods AND desecrated mods — a real item can carry a desecrated
  // mod, and modelling it matters (it eats a slot + family, and it's the sole Omen-of-Light target).
  // Desecrated mods are NOT in `addable` below: no modelled currency can ADD one to the item.
  // "Rollable" includes a rune pool's modifiers once that rune is ticked — see `isRollable`.
  const pool = useMemo(() => {
    if (!engine || !baseId) return { prefixes: [] as EngineMod[], suffixes: [] as EngineMod[] };
    // With the ticked runes, so the builder offers what the item can actually hold — untick the rune
    // and its modifiers leave the list, exactly as they leave the pool the planners roll from.
    const m = listMods(engine.data, baseId, runes);
    const normal = (l: readonly EngineMod[]) => l.filter((x) => isRollable(x.source));
    const des = listDesecrated(engine.data, baseId);
    const desOf = (type: 'prefix' | 'suffix') => des.filter((x) => x.type === type);
    return {
      prefixes: [...normal(m.prefixes), ...desOf('prefix')],
      suffixes: [...normal(m.suffixes), ...desOf('suffix')],
    };
  }, [engine, baseId, runes]);
  // Perfect essences + desecrated mods: offered as TARGETS in the from-item flow (a Perfect Essence
  // adds its mod while removing one random mod; a Desecration adds a desecrated mod via its boss omen).
  // Not shown in the current-item builder's add columns.
  const perfect = useMemo(
    () => (engine && baseId ? listPerfectEssences(engine.data, baseId) : []),
    [engine, baseId],
  );
  const desecratedTargets = useMemo(
    () => (engine && baseId ? listDesecrated(engine.data, baseId) : []),
    [engine, baseId],
  );
  // Mods only an ESSENCE can place. Not in `pool` (which is the item builder's list, and no essence is
  // put on an item by way of the builder) but a real answer to "what adds this" — and a pasted item holds them.
  const essenceMods = useMemo(() => {
    if (!engine || !baseId) return [] as EngineMod[];
    const m = listMods(engine.data, baseId);
    return [...m.prefixes, ...m.suffixes].filter((x) => x.source === 'essence');
  }, [engine, baseId]);
  const modById = useMemo(() => {
    const m = new Map<string, EngineMod>();
    // An Essence's too: without them one on a pasted item had no row, so it could be neither seen nor kept (until 2026-12-30).
    for (const x of [...pool.prefixes, ...pool.suffixes, ...essenceMods, ...perfect, ...desecratedTargets]) m.set(x.id, x);
    return m;
  }, [pool, essenceMods, perfect, desecratedTargets]);

  /**
   * Empty the craft, keeping the base and item level — the same contract as the Lab tab's Reset.
   *
   * `markov` and `tookMs` are cleared too. Neither is rendered without `plan`, so leaving them was not
   * visible, but "Last solve took 3.2s" beside an empty item is a claim about work that no longer
   * relates to anything on screen.
   */
  const emptyCraft = () => {
    setPrefixes([]); setSuffixes([]);
    setTarget([]); setPlan(null); setMarkov(null); setPlanErr(null); setTookMs(null);
    setAddPick(null); setRemovePick(null);
    // Free slots are part of the TARGET, so they go with it — a base change that left "any suffix"
    // behind would carry a position from a craft the player has finished with.
    setSpare(NO_SPARE);
    setRareOnly(false);
    setAnother('');
  };
  /** Reset: "Other modifiers are fine" goes too. A base change keeps it, since it names nothing of the old base. */
  const clearItem = () => { emptyCraft(); setOthersOk(false); };

  /**
   * Picking a different base clears the item, because the modifiers on it belong to the base they
   * came from.
   *
   * A HANDLER, not an effect watching `baseId`. An import changes the base too, and it brings the
   * modifiers that go with it — a value watcher cannot tell those two intents apart, and silently
   * emptied every imported item whose base was not the one already on screen, which is nearly all of
   * them. The base picker is the only place the user changes a base, so that is where the clear goes.
   */
  const changeBase = (id: string) => { setBaseId(id); emptyCraft(); };

  // What the base and its runes let it hold; a Magic item less (`sideLimit`), and the two sides can differ.
  const base = bases.find((b) => b.id === baseId);
  const category = base?.category ?? '';
  const limits = useMemo(() => limitsWithRunes(category, runes, base?.limits), [category, runes, base]);
  // Dropping to Magic can overflow a side; trim to keep the item legal. A Rare is never trimmed: this also runs when the
  // tab opens, and cutting a Rare to three a side then took the fourth suffix a Serle's Triumph allows.
  //
  // This is a synchronous setState in an effect, which `react-hooks/set-state-in-effect` flags, and
  // the flag is right about the mechanism: it costs a second render pass. It is still correct here,
  // and the alternatives are worse. Deriving the trimmed lists during render would only hide the
  // overflow rather than fix it — the STORE would keep the illegal item, and a share link encoded
  // from it would hand someone a two-suffix Magic wand. Trimming inside the rarity setter would put
  // the invariant in one call site instead of on the state it constrains. So the item is repaired
  // where it lives, once, on the transition that can break it.
  const ready = base !== undefined;
  useEffect(() => {
    if (rarity !== 'magic' || !ready) return;
    setPrefixes((p) => p.slice(0, sideLimit('magic', 'prefix', limits)));
    setSuffixes((s) => s.slice(0, sideLimit('magic', 'suffix', limits)));
  }, [rarity, ready, limits, setPrefixes, setSuffixes]);

  const onItem = useMemo(() => new Set([...prefixes, ...suffixes].map((m) => m.modId)), [prefixes, suffixes]);
  const fracturedIds = useMemo(
    () => new Set([...prefixes, ...suffixes].filter((m) => m.fractured).map((m) => m.modId)),
    [prefixes, suffixes],
  );
  /**
   * Toggle a mod's fractured lock. **As many as the item really has.** A Fracturing Orb locks one and
   * refuses an item that already has one, but a Forgemark reveal fractures every mark at once, so an item
   * can hold several — two on a side is what the essence cycle is played on. Until 2026-12-22 a second
   * mark cleared the first, and such an item could only be pasted, never entered.
   *
   * NOT gated on "at least 4 modifiers", which is a rule about APPLYING the orb, not about the item
   * afterwards — annul a fractured 4-mod Rare down to two and the fracture stays. Enforcing it here
   * would refuse a real item, which is the copy-audit failure in a new place.
   */
  const toggleFractured = (modId: string) => {
    const on = !fracturedIds.has(modId);
    const set = (l: readonly ItemModInput[]) => l.map((x) => (x.modId === modId ? { ...x, fractured: on } : x));
    setPrefixes(set);
    setSuffixes(set);
  };
  const desecratedIds = useMemo(
    () => new Set([...prefixes, ...suffixes].filter((m) => m.desecrated).map((m) => m.modId)),
    [prefixes, suffixes],
  );
  /**
   * Mark which mod a Desecration placed. **At most one**, so marking a second clears the first.
   *
   * The app cannot work this out for itself. A bone flags whatever it applied — an ordinary mod just
   * as much as one from the desecrated pool — and a flagged ordinary mod is indistinguishable from an
   * exalted one by inspection. But it is what stops the item being desecrated again, so a plan that
   * assumes it away offers a move the game refuses.
   */
  const toggleDesecrated = (modId: string) => {
    const on = !desecratedIds.has(modId);
    const set = (l: readonly ItemModInput[]) => l.map((x) => (
      x.modId === modId ? { ...x, desecrated: on } : { ...x, desecrated: false }));
    setPrefixes(set);
    setSuffixes(set);
  };
  const occupiedFamilies = useMemo(() => {
    const s = new Set<string>();
    for (const id of onItem) for (const fam of modFamilies(modById.get(id))) s.add(fam);
    return s;
  }, [onItem, modById]);

  const capOf = (type: 'prefix' | 'suffix'): number => sideLimit(rarity, type, limits);
  /** Why a modifier can't be put on the item, in words, or null. */
  const itemBlock = (mod: EngineMod): string | null => {
    if (onItem.has(mod.id)) return 'Already on your item';
    const clash = modFamilies(mod).find((f) => occupiedFamilies.has(f));
    if (clash !== undefined) {
      const holder = [...onItem].map((id) => modById.get(id)).find((m) => modFamilies(m).includes(clash));
      return `Can’t be on one item with “${holder?.text ?? 'one already on it'}”`;
    }
    const held = mod.type === 'prefix' ? prefixes : suffixes;
    return held.length >= capOf(mod.type) ? `This side is full (max ${capOf(mod.type)})` : null;
  };
  const addItemMod = (mod: EngineMod, tierDisplay = 1) => {
    if (itemBlock(mod) !== null) return;
    (mod.type === 'prefix' ? setPrefixes : setSuffixes)((l) => [...l, { modId: mod.id, tierDisplay }]);
  };
  const dropItemMod = (modId: string) => {
    setPrefixes((l) => l.filter((x) => x.modId !== modId));
    setSuffixes((l) => l.filter((x) => x.modId !== modId));
    // No pick to clear: the two picks of "Odds of one orb" are clamped against the live lists below, so a
    // mod that leaves the item stops being picked by construction rather than by remembering to say so
    // here — which the rarity trim above never did.
  };

  /**
   * What tier each mod on the item is actually rolled at, 1 = best.
   *
   * Every held mod used to be recorded at `tierDisplay: 1` with no control to change it, so the app
   * assumed your item carried the BEST roll of everything on it. The engine has always graded a held
   * mod against the tier you asked for — `classifyStart` marks it `present` at or above that floor and
   * `blocked` below, and blocked means it has to come OFF before the slot can be re-rolled — so the
   * whole `blocked` branch was unreachable from the UI, and a T8 you would have to annul away was
   * reported as a mod you already had. Measured on a Wand wanting T1 `#% increased Chaos Damage`:
   * 439,140 ex holding it at T1 against 501,850 ex holding it at T8, a 14% difference the app could
   * not be told about.
   */
  const heldTier = useMemo(
    () => {
      const held = [...prefixes, ...suffixes];
      const tiers = new Map(held.map((m) => [m.modId, m.tierDisplay]));
      // …and a wanted modifier the item has from an Essence, or the other way round (heldTwins.ts).
      if (engine) for (const t of target) { const tier = heldTierOf(engine.data, held, t.modId); if (tier !== undefined) tiers.set(t.modId, tier); }
      return tiers;
    },
    [prefixes, suffixes, target, engine],
  );
  const patchItemMod = (modId: string, tierDisplay: number): void => {
    const set = (l: readonly ItemModInput[]) => l.map((x) => (x.modId === modId ? { ...x, tierDisplay } : x));
    setPrefixes(set);
    setSuffixes(set);
  };

  // "Mod to add" (quick-check) — currency can only add ROLLABLE mods, so desecrated ones are excluded
  // here, and so is anything already on the item: no orb can add a mod you have. A rune pool's
  // modifiers ARE rollable once the rune is socketed, which is the whole point of socketing it.
  const addable = useMemo(
    () => [...pool.prefixes, ...pool.suffixes].filter((m) => !onItem.has(m.id) && isRollable(m.source)),
    [pool, onItem],
  );
  /**
   * What the TARGET picker offers, which is a different question and had the wrong answer.
   *
   * It reused `addable`, so a mod already on the item could not be named as a target at all — and
   * "I have this wand, I want the mana roll better" is the commonest from-item craft there is. The
   * only way to express it was `Copy my current mods`, which copies everything at its worst tier.
   * Nothing here needs the exclusion: `whyNotAdd` reasons about the TARGET list (duplicates, side
   * caps, families, the essence rules) and never about what the item happens to hold.
   */
  const targetable = useMemo(
    () => [...pool.prefixes, ...pool.suffixes].filter((m) => isRollable(m.source)),
    [pool],
  );
  const itemMods = useMemo(
    () => [...prefixes, ...suffixes].map((m) => modById.get(m.modId)).filter((m): m is EngineMod => !!m),
    [prefixes, suffixes, modById],
  );
  // The Quick check's own add list: every mod SOME currency can place, which is the question the panel
  // answers. Carved mods came first, because a Desecration is the only thing that places one and
  // leaving them out left the panel silent on exactly what a player holding a bone was asking. The
  // essence sources are the same argument — the panel now has rows that can place them, so offering
  // them is what stops "how do I get this mod" being answerable everywhere but here.
  const checkAddable = useMemo(
    () => [...addable, ...essenceMods, ...perfect, ...desecratedTargets].filter((m) => !onItem.has(m.id)),
    [addable, essenceMods, perfect, desecratedTargets, onItem],
  );
  // Clamped against the live lists, not cleared by whoever changes them: the rarity trim drops mods
  // without telling anyone, and a pick left on one of them asked the engine about a mod no longer there.
  const addModId = addPick !== null && checkAddable.some((m) => m.id === addPick) ? addPick : null;
  const removeModId = removePick !== null && onItem.has(removePick) ? removePick : null;

  const item: ExistingItem = { baseId, level, rarity, prefixes, suffixes, ...(runes.length ? { runes } : {}) };
  /**
   * Why "Find the cheapest craft" is unavailable, or null when it isn't. Two conditions disabled the button and
   * only one of them said anything — with a Rare item and no targets picked it simply greyed out and
   * offered no reason at all. A disabled control that doesn't say what it wants is indistinguishable
   * from a broken one.
   */
  const blockedBy: string | null = target.length === 0
    ? 'Keep or add a modifier first.'
    : unreadPrice(another) ? '“Another like it costs” is not a price.' : null;
  /**
   * Did the true-cost model actually answer? ONE predicate, because two things hang off it and they
   * must never disagree: the "No average cost" card renders when this is false, and the step
   * routes collapse behind a disclosure when it is true.
   *
   * When it answered, the step routes are a strictly worse model of the same craft — measured on the
   * reported craft they read ~5,000,000x higher, and even handing them Perfect orbs (worth 1,116x)
   * leaves them ~68,000x out, because a step plan is one fixed sequence in which every slam must hit a
   * NAMED mod while the policy takes whatever lands. So they stop competing for attention. When it did
   * NOT answer — a Magic item, an essence target — they are the only view there is, and stay open.
   */
  const trueCostAnswered = markov !== null && markov.applicable && markov.feasible;

  // ── Option 2: full plan target ──────────────────────────────────────────────
  const targetSlots = useMemo(() => slotsOf(target, modById), [target, modById]);
  // Which slot the next pick joins, or null for a new one. See EngineLab for the same state: the
  // picker's rules change with it, so it cannot be a mode a button remembers privately.
  const [addingTo, setAddingTo] = useState<number | null>(null);
  // The family / one-essence / one-desecrated bookkeeping this tab used to keep for itself now lives
  // in `whyNotAdd`, which both tabs share — so the two can no longer disagree about what is legal or
  // about how to say why.
  // The same guard EngineLab uses. This tab had its own copy, worded differently and — in the picker
  // below — not enforced at all: a fourth prefix was a dead choice that silently did nothing.
  const blockFor = (mod: EngineMod): string | null =>
    whyNotAdd(mod, target, modById,
      addingTo === null ? { limits, spare } : { intoSlot: addingTo, limits, spare });
  const spareBlock = (side: 'prefix' | 'suffix'): string | null =>
    (roomOnSide(side, target, modById, { limits, spare }) > 0
      ? null
      : `this side is full (max ${side === 'prefix' ? limits.prefixes : limits.suffixes})`);
  const addSpare = (side: 'prefix' | 'suffix') => {
    if (spareBlock(side) !== null) return;
    setSpare(withSpare(spare, side, 1));
    setAddingTo(null);
  };
  const addTarget = (mod: EngineMod, tierDisplay = 1) => {
    if (blockFor(mod) !== null) return;
    const slot = addingTo;
    setTarget((t) => [...t, slot === null ? { modId: mod.id, tierDisplay } : { modId: mod.id, tierDisplay, slot }]);
    setAddingTo(null);
  };
  /** Several modifiers as one place, any of which will do (`modGroups`): a new place, or the one being picked for. */
  const addAnyOf = (mods: readonly EngineMod[], tierDisplay: number) => {
    if (mods.some((m) => blockFor(m) !== null)) return;
    setTarget((t) => {
      const slot = addingTo ?? nextSlotId(t);
      return [...t, ...mods.map((m) => ({ modId: m.id, tierDisplay, slot }))];
    });
    setAddingTo(null);
  };
  /** Stamp a slot id on a lone target so a second candidate has something to join. */
  const startAlternative = (index: number) => {
    const existing = target[index]?.slot;
    if (existing !== undefined) { setAddingTo(existing); return; }
    const id = nextSlotId(target);
    setTarget((t) => t.map((x, i) => (i === index ? { ...x, slot: id } : x)));
    setAddingTo(id);
  };
  const removeTargetMod = (...modIds: readonly string[]) => {
    setTarget((t) => {
      const next = t.filter((x) => !modIds.includes(x.modId));
      // A slot down to one candidate is no longer a choice — drop the id so it reads as a plain row.
      const alone = new Map<number, number>();
      for (const x of next) if (x.slot !== undefined) alone.set(x.slot, (alone.get(x.slot) ?? 0) + 1);
      return next.map((x) => (x.slot !== undefined && alone.get(x.slot) === 1
        ? { modId: x.modId, tierDisplay: x.tierDisplay } : x));
    });
  };
  /**
   * "Copy my current mods" — the target becomes what the item already is.
   *
   * It used to copy every mod at `tiers.length`, the WORST tier, which meant "any tier or better".
   * That was the only honest option while a held mod had no tier of its own: claiming T1 would have
   * asserted a roll the player never told us about. Now that the item builder carries the real tier,
   * copying it is both more accurate and what the button's name promises — and the target still comes
   * out satisfied, since `held <= wanted` holds when the two are equal.
   */
  const copyItemToTarget = () => {
    setTarget([...prefixes, ...suffixes].map((m) => ({ modId: m.modId, tierDisplay: m.tierDisplay })));
  };
  /**
   * Which of three things a target is, relative to the item you hold.
   *
   * One function because three things read it — the row's stripe, its badge, and the tally above the
   * list — and a reader comparing a green stripe against a "must re-roll" badge would trust neither.
   * Lower display = better roll, so "good enough" is `held <= wanted`: exactly the "this tier or
   * better" the target selector already means.
   */
  const targetState = (t: TargetInput): 'have' | 'reroll' | 'add' => {
    const held = heldTier.get(t.modId);
    if (held === undefined) return 'add';
    return held <= t.tierDisplay ? 'have' : 'reroll';
  };

  const patchTarget = (modId: string, tierDisplay: number) =>
    setTarget((t) => t.map((x) => (x.modId === modId ? { ...x, tierDisplay } : x)));
  // Runs in a Web Worker: this is the multi-second solve (a 3-target craft takes ~3.9s), and running it
  // here would lock the page for its whole duration. The old `setTimeout(…, 0)` tried to let a spinner
  // paint first, but that is a race against the frame deadline and lost about half the time.
  /**
   * This item with every unnamed place free, in the background, then the from-scratch comparison. Players name the one or two
   * modifiers they want to ADD, and unticked the plan pays to strip the rest: 13 of the 22 such crafts of 2026-12-26 cost
   * over 1,000 ex, and nothing said why.
   */
  const compare = (job: ItemRun) => {
    if (job.looserReq === undefined) { startOver.compare(job); return; }
    setComparing(true);
    runner.runQuietly(job.looserReq, (res) => {
      if (res.kind !== 'item' || !res.markov?.applicable || !res.markov.feasible || res.markov.bound === 'lower') return;
      setLooser({ job, cost: { exalts: res.markov.expectedCost, bound: res.markov.bound } });
    }, () => { setComparing(false); startOver.compare(job); });
  };
  const run = (job: ItemRun, playOut = false) => {
    setPlanErr(null); setStale(false); setTookMs(null); setComparing(false);
    let answer: EngineMarkovResult | null = null;
    runner.run(
      playOut ? { ...job.req, playOut: true } : job.req,
      {
        onResult: (res) => {
          if (res.kind !== 'item') return;
          setPlan(res.plan);
          // The honest expected cost + optimal-policy graph (push-forward MDP). Falls back silently to the
          // frontier alone when the target isn't MDP-modellable (perfect-essence / desecrate).
          setMarkov(res.markov);
          answer = res.markov;
          setSolved(job);
          startOver.answered(job);
        },
        onError: (e, appUpdated) => {
          setPlan(null); setMarkov(null);
          // A redeploy under this tab, not a planner failure — see AppUpdatedNotice.
          if (appUpdated) { setStale(true); return; }
          setPlanErr(e instanceof Error ? e.message : String(e));
        },
        onSettled: (ms) => {
          setTookMs(ms);
          // The spread by itself, in the background — see `useLabCraft`, which does the same.
          if (answer === null || !answer.applicable || !answer.feasible) return;
          // Played out at a press, which may have cut the comparison short: it is asked for again.
          if (playOut) { if (answer.expectedCost > 0) startOver.compare(job); return; }
          const andCompare = () => { if (answer!.expectedCost > 0) compare(job); };
          if (!spreadsItself(answer, ms)) { andCompare(); return; }
          runner.runQuietly({ ...job.req, playOut: true }, (res) => {
            if (res.kind !== 'item' || !res.markov) return;
            const { replay, replayReason } = res.markov;
            setMarkov((m) => (m === answer && m ? { ...m, ...(replay ? { replay } : {}), ...(replayReason ? { replayReason } : {}) } : m));
          }, andCompare);
        },
      },
      { tab: 'item' },
    );
  };

  /** Whether the finished item can still be Magic: it is now, and every modifier fits on one. */
  const endsMagic = (wanted: readonly TargetInput[]): boolean =>
    rarity === 'magic' && wanted.length > 0 && engine !== null && fitsOnMagic(wanted, engine.data.mods, limits);
  const canEndMagic = endsMagic(target);
  /** Places the target leaves unnamed: what "Other modifiers are fine" is about, and nothing without any. */
  const unnamedIn = (wanted: readonly TargetInput[]): Spare =>
    (engine === null || wanted.length === 0 ? NO_SPARE : unnamedSlots(wanted, engine.data.mods, limits));
  const unnamed = unnamedIn(target);
  const canAllowOthers = unnamed.prefixes + unnamed.suffixes > 0;
  /** The free places a solve is asked with: the ones picked one by one, or all of them. */
  const asked = othersOk ? unnamed : spare;
  const freeSlots = asked.prefixes + asked.suffixes;
  // The tick covers every place picked one by one, so those go: two settings for one thing would disagree.
  const allowOthers = (on: boolean) => { setOthersOk(on); setSpare(NO_SPARE); };
  const requestNow = (free: Spare = asked, wanted: readonly TargetInput[] = target): SolveRequest => ({
    kind: 'item', item, targets: wanted, effort: limitsFor(effort), uses: true, ...ownPrices,
    ...(excludedKeys.length > 0 ? { excluded: excludedKeys } : {}),
    ...(free.prefixes + free.suffixes > 0 ? { spare: free } : {}),
    ...(endsMagic(wanted) && !rareOnly ? { magicCounts: true } : {}),
    ...(anotherCost !== undefined ? { another: anotherCost } : {}),
  });
  /** The same modifiers from a white base, as the Plan tab would ask for them, on a clock short enough for a solve nobody waits for. */
  const scratchRequest = (free: Spare, wanted: readonly TargetInput[]): ItemRun['scratchReq'] => ({
    kind: 'lab', from: { baseId, level }, targets: wanted, ...ownPrices, effort: backgroundLimits(effort),
    ...(runes.length > 0 ? { runes } : {}),
    ...(excludedKeys.length > 0 ? { excluded: excludedKeys } : {}),
    ...(free.prefixes + free.suffixes > 0 ? { spare: free } : {}),
    ...(!rareOnly && engine !== null && fitsOnMagic(wanted, engine.data.mods, limits) ? { magicCounts: true } : {}),
  });
  const jobWith = (free: Spare, all: boolean, wanted: readonly TargetInput[] = target): ItemRun => {
    const open = unnamedIn(wanted);
    return {
      req: requestNow(free, wanted), scratchReq: scratchRequest(free, wanted), spare: free, solvedFor: { baseId, targets: wanted },
      white: { baseId, level, targets: wanted, runes, spare: free, rareOnly, othersOk: all },
      ...(free.prefixes + free.suffixes < open.prefixes + open.suffixes
        ? { looserReq: { ...requestNow(open, wanted), effort: backgroundLimits(effort) } } : {}),
    };
  };
  const compute = () => {
    if (!engine || blockedBy !== null) return;
    run(jobWith(asked, othersOk));
  };
  const latest = useRef(compute);
  useLayoutEffect(() => { latest.current = compute; });
  /**
   * Put a wanted item on the tab, with the item that dropped, and solve it: one press from a pasted drop to its plan. The fields
   * land first (`flushSync`), so the solve asks for exactly what they then show, like any other press of the main button.
   */
  const craftWanted = (wanted: WantedItem, held?: ImportedItem, solve = true) => {
    flushSync(() => { craftWantedItem(wanted, held); setAddingTo(null); });
    if (solve) latest.current();
  };
  /** Tick "Other modifiers are fine" and solve, from the cheaper cost shown beside the answer. */
  const solveLooser = () => {
    allowOthers(true);
    if (engine && blockedBy === null) run(jobWith(unnamed, true));
  };
  /** Fractured modifiers no place was left for: nothing takes one off, so the target can only be made with them in it. */
  const stuck = lockedWithoutPlace(itemMods.filter((m) => fracturedIds.has(m.id)), target, asked, modById, limits);
  /** Put them in the target and solve, from the card that says why there is no cost. */
  const keepStuck = () => {
    const wanted = [...target, ...stuck.map((m) => ({ modId: m.id, tierDisplay: heldTier.get(m.id) ?? 1 }))];
    setTarget(wanted);
    if (engine && !unreadPrice(another)) run(jobWith(othersOk ? unnamedIn(wanted) : spare, othersOk, wanted));
  };
  /**
   * The answer on screen is for another item or target than the fields now hold — see `useLabCraft`. Until
   * 2026-12-22 most edits dropped the answer and the rest (item level, a target's tier) left it unmarked.
   */
  const craftOf = (req: SolveRequest): string => JSON.stringify({ ...req, effort: undefined });
  const outdated = solved !== null && plan !== null && craftOf(requestNow()) !== craftOf(solved.req);

  /** "Play it out": the craft on screen solved again and played out on real items — see `useLabCraft`. */
  const playOut = () => { if (solved) run(solved, true); };

  /** A link to this item and what it should become. */
  const share = async () => {
    const url = shareUrl();
    countUse('share');
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied', { description: 'It reproduces your item and what it should become.' });
    } catch {
      // Clipboard is permission-gated and unavailable over plain http on some browsers.
      toast.message('Copy this link', { description: url });
    }
  };

  return {
    engine, loadErr, retry, rates, bases, baseId, changeBase, level, setLevel, rarity, setRarity, runes, setRunes,
    category, prefixes, suffixes, capOf, itemBlock, addItemMod, pool,
    itemMods, clearItem, fracturedIds, desecratedIds, heldTier, patchItemMod, toggleFractured,
    toggleDesecrated, dropItemMod, subMode, setSubMode, item, checkAddable, addModId, removeModId, setAddPick,
    setRemovePick, share,
    target, spare, setSpare, rareOnly, setRareOnly, canEndMagic, othersOk, allowOthers, canAllowOthers, another, setAnother, freeSlots, modById, targetable, perfect, desecratedTargets, onItem,
    addingTo, setAddingTo, blockFor, spareBlock, addSpare, addTarget, addAnyOf, startAlternative, removeTargetMod,
    copyItemToTarget, targetState, patchTarget, targetSlots, excludedKeys, blockedBy,
    plan, markov, markovSpare, solvedFor, ownCount, alongSig, planErr, stale, trueCostAnswered,
    tookMs, computing: runner.computing, progress: runner.progress, startedAt: runner.startedAt, cancel: runner.cancel,
    /** The player cancelled the last solve: how to wait less, and the same craft again that way (`CancelledNote`). */
    cancelled: runner.cancelled && target.length > 0 ? {
      onLower: (id: string) => { flushSync(() => setEffort(id)); latest.current(); }, onClose: runner.closeCancelled,
    } : undefined,
    compute, playOut, outdated, spreading: runner.quiet && !comparing,
    startOver,
    stuck, keepStuck, craftWanted,
    /** What the tab asks for now, as a wanted item. */
    wanted: { baseId, level, targets: target, runes, spare, othersOk } satisfies WantedItem,
    /** The craft on screen from a white base instead, for the Plan tab to open. */
    white: solved ? { ...solved.white, baseCost: startOver.baseCost } : undefined,
    looser: looser !== null && looser.job === solved && markov !== null && clearlyCheaper(looser.cost.exalts, markov.expectedCost)
      ? { ...looser.cost, onPick: solveLooser, busy: runner.computing || blockedBy !== null } : undefined,
  };
}

/** The Item tab, as its pieces read it. */
export type ItemCraft = ReturnType<typeof useItemCraft>;
