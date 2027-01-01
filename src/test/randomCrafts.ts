// Random crafts, solved as the site solves them and then played out: does the cost shown match what playing
// the plan really costs? The nightly check (`scripts/random-crafts.mts`, `.github/workflows/random-crafts.yml`).
//
// Every other test asks about a craft somebody chose. The bone bug (2026-12-22) sat in a craft nobody had: a
// Staff shown at 104,600 ex that costs about 113,000 to play, with the whole suite green.
//
// A craft is a function of (seed, index) and the shipped data alone, so one flagged at night is the same craft
// the next morning on the same commit.

import { limitsOf } from '../../packages/engine/src/item.ts';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { mulberry32 } from '../../packages/optimizer/src/simulate.ts';
import { listBases, listDesecrated, listMods, listPerfectEssences, optimizeItemMarkov, type Engine } from '../lib/engine.ts';
import type { EngineMarkovResult, EngineMod, ExistingItem, ItemModInput, TargetInput } from '../lib/engineTypes.ts';
import { limitsFor } from '../lib/searchEffort.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { fitsOnMagic } from '../lib/targetSlots.ts';

/** A craft as a player could type it: from a white base, or from an item they hold. */
export type RandomCraft = Extract<SolveRequest, { kind: 'lab' | 'item' }>;

type Rng = () => number;
const below = (rng: Rng, n: number): number => Math.floor(rng() * n);
const pickOne = <T>(rng: Rng, from: readonly T[]): T => from[below(rng, from.length)]!;
const familiesOf = (m: EngineMod): readonly string[] => m.families ?? [m.family];

/** How a modifier gets on an item: an item holds any number of rolled ones, one crafted and one a bone placed. */
type Kind = 'normal' | 'crafted' | 'desecrated';
const HELD_SOURCES: Record<Kind, readonly EngineMod['source'][]> = { normal: ['normal'], crafted: ['perfect', 'alloy'], desecrated: ['desecrated'] };
const SOURCES: typeof HELD_SOURCES = { ...HELD_SOURCES, crafted: ['essence', 'perfect', 'alloy'] };
const kindOf = (m: EngineMod): Kind => (m.source === 'desecrated' ? 'desecrated' : SOURCES.crafted.includes(m.source) ? 'crafted' : 'normal');
const oneIn = (rng: Rng): Kind => { const r = rng(); return r < 0.1 ? 'crafted' : r < 0.2 ? 'desecrated' : 'normal'; };

/** The tiers of a modifier an item of this level can roll, best first. */
const rollable = (m: EngineMod, level: number): readonly EngineMod['tiers'][number][] =>
  m.tiers.filter((t) => t.ilvl <= level).sort((a, b) => a.display - b.display);

/** How many modifiers a craft from white asks for: mostly two or three, which settle in seconds and still use every orb. */
const WHITE_COUNTS = [1, 2, 2, 2, 3, 3, 3, 4] as const;
/**
 * More on a held item, which cannot be thrown away for a fresh base: a wrong odd is paid on every loop there, and hardly
 * shows from white, where a miss restarts. The bone bug moved held crafts and next to none from white (2026-12-23).
 */
const HELD_COUNTS = [1, 2, 3, 3, 4, 4] as const;
/** Standard's clock runs out on most four-target crafts, and those are the ones worth reaching. */
const HELD_EFFORT = { ...limitsFor('standard'), maxMillis: 60_000 };

export function randomCraft(data: PatchData, seed: number, index: number): RandomCraft {
  // Two crafts of one night must not share a stream: neighbouring seeds of this generator start alike.
  const rng = mulberry32(Math.imul(seed ^ (index + 1), 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b));
  for (let i = 0; i < 4; i++) rng();
  const holds = rng() < 0.5;
  const base = pickOne(rng, listBases(data));
  const level = rng() < 0.5 ? 82 : 60 + below(rng, 25);
  const mods = listMods(data, base.id);
  // What each tab lists beside those: `listMods` holds none of it, so drawn from alone it never asked for one (until 2026-12-31).
  const listed = [...mods.prefixes, ...mods.suffixes, ...listPerfectEssences(data, base.id), ...listDesecrated(data, base.id)];
  const taken = new Set<string>();
  const limits = limitsOf(data.bases.get(base.id));
  const room = { prefix: limits.prefixes, suffix: limits.suffixes };
  /** A modifier the item still has room for, at a tier its level can roll. */
  const draw = (sources: readonly EngineMod['source'][]): { mod: EngineMod; tiers: ReturnType<typeof rollable> } | undefined => {
    const open = listed.filter((m) => sources.includes(m.source) && room[m.type] > 0
      && !familiesOf(m).some((f) => taken.has(f)) && rollable(m, level).length > 0);
    if (open.length === 0) return undefined;
    const mod = pickOne(rng, open);
    room[mod.type]--;
    for (const f of familiesOf(mod)) taken.add(f);
    return { mod, tiers: rollable(mod, level) };
  };

  const wanted: { mod: EngineMod; tiers: ReturnType<typeof rollable>; tierDisplay: number }[] = [];
  for (let k = pickOne(rng, holds ? HELD_COUNTS : WHITE_COUNTS); k > 0; k--) {
    // One in ten is a modifier only an Essence or an Alloy gives, and one in ten a desecrated one. At most one of each: an item
    // holds one crafted modifier and one a bone placed. A held item is Rare, where a regular Essence does not work.
    const kind = oneIn(rng);
    const got = (kind !== 'normal' && wanted.every((w) => kindOf(w.mod) !== kind) ? draw(holds ? HELD_SOURCES[kind] : SOURCES[kind]) : undefined) ?? draw(['normal']);
    if (got) wanted.push({ ...got, tierDisplay: pickOne(rng, got.tiers).display });
  }
  const targets: TargetInput[] = wanted.map((w) => ({ modId: w.mod.id, tierDisplay: w.tierDisplay }));
  const spare = rng() < 0.2 ? (rng() < 0.5 ? { prefixes: 1, suffixes: 0 } : { prefixes: 0, suffixes: 1 }) : undefined;
  const common = {
    targets, effort: holds ? HELD_EFFORT : limitsFor('standard'), playOut: true, ...(spare ? { spare } : {}),
  };
  if (!holds) {
    return {
      kind: 'lab', from: { baseId: base.id, level }, ...common,
      ...(rng() < 0.3 ? { baseCost: 1 + below(rng, 60) } : {}),
      ...(rng() < 0.5 && fitsOnMagic(targets, data.mods) ? { magicCounts: true } : {}),
    };
  }
  // A held item: some of what is wanted is on it already, at the tier asked or better, among modifiers nobody asked for.
  const held: { mod: EngineMod; input: ItemModInput }[] = [];
  for (const w of wanted.slice(0, below(rng, wanted.length))) {
    const good = w.tiers.filter((t) => t.display <= w.tierDisplay);
    held.push({ mod: w.mod, input: { modId: w.mod.id, tierDisplay: pickOne(rng, good).display } });
  }
  for (let k = below(rng, 4); k > 0; k--) {
    // One in ten was placed by a bone, which no other can then join: an unwanted one is what an Omen of Light is for. Never a
    // crafted one: beside a wanted one the solver refuses the item by name (`markovFromItem`).
    const carved = rng() < 0.1 && [...wanted, ...held].every((m) => kindOf(m.mod) !== 'desecrated');
    const got = (carved ? draw(['desecrated']) : undefined) ?? draw(['normal']);
    if (got) held.push({ mod: got.mod, input: { modId: got.mod.id, tierDisplay: pickOne(rng, got.tiers).display } });
  }
  // A fractured modifier stays for good, so it is one that is wanted or one a free slot can take.
  const keeps = held.filter((h) => wanted.some((w) => w.mod === h.mod) || (h.mod.type === 'prefix' ? spare?.prefixes : spare?.suffixes));
  const locked = rng() < 0.4 && keeps.length > 0 ? pickOne(rng, keeps) : undefined;
  const side = (type: 'prefix' | 'suffix'): ItemModInput[] =>
    held.flatMap((h) => (h.mod.type === type ? [h === locked ? { ...h.input, fractured: true } : h.input] : []));
  const item: ExistingItem = { baseId: base.id, level, rarity: 'rare', prefixes: side('prefix'), suffixes: side('suffix') };
  return { kind: 'item', item, ...common };
}

/** One set of plays against the cost the site shows. */
export interface Played { readonly runs: number; readonly mean: number; readonly stdErr: number }

/** Further off than the dice explain, and further than the model's own averaging does. */
export interface Limits {
  /** Share of the cost: under it a gap is the solver's averages, 1 to 4% on the crafts measured by hand. */
  readonly share: number;
  /** Standard errors. A craft's cost has a long tail, so its standard error reads small: ask for more than 3. */
  readonly errors: number;
}
/** What earns a craft a second, longer play, and what is reported after it. */
export const LOOK_AGAIN: Limits = { share: 0.03, errors: 3 };
export const REPORT: Limits = { share: 0.045, errors: 4 };
/** The standard error, as a share of the cost, past which a play says nothing either way: a gap of 6% would hide in it. */
export const TOO_ROUGH = 0.015;

export const gapOf = (cost: number, p: Played): number => (p.mean - cost) / cost;
export const isOff = (cost: number, p: Played, by: Limits): boolean =>
  Math.abs(gapOf(cost, p)) > by.share && Math.abs(p.mean - cost) > by.errors * p.stdErr;

export type Verdict =
  | { readonly kind: 'agrees' | 'off'; readonly cost: number; readonly played: Played; readonly gap: number }
  /** The plan met an item it has no move for, or the solve itself broke: never the dice. */
  | { readonly kind: 'broken'; readonly why: string }
  /** Nothing to compare: the target cannot be reached, the solve hit its clock, or too few crafts could be played. */
  | { readonly kind: 'skipped'; readonly why: string; readonly detail?: string };

/** Replay refusals that are no fault of the plan (`markovReplay.ts`); any other says the plan and the item disagree. */
const NO_FAULT = [/^too long a craft/, /move the replay does not model/];
const unplayed = (why: string): Verdict => (NO_FAULT.some((r) => r.test(why))
  ? { kind: 'skipped', why: why.startsWith('too long') ? 'too long to play' : why }
  : { kind: 'broken', why });

interface Dice { readonly runs: number; readonly seed: number; readonly maxMillis?: number }
/** A second play on other dice, with a clock long enough to settle most crafts. */
const SECOND: Dice = { runs: 400_000, seed: 2, maxMillis: 25_000 };

/** Solve one craft as the site does and play it; play it again, longer and on other dice, before calling it off. `solved` is handed the solve. */
export function checkCraft(
  eng: Engine, craft: RandomCraft, { again = SECOND, solved }: { readonly again?: Dice; readonly solved?: (m: EngineMarkovResult) => void } = {},
): Verdict {
  const m = runSolve(eng, craft).markov;
  solved?.(m);
  if (m.reason?.startsWith('the true-cost model couldn’t handle')) return { kind: 'broken', why: m.reason };
  if (!m.applicable || !m.feasible) return { kind: 'skipped', why: 'no plan', ...(m.reason ? { detail: m.reason } : {}) };
  if (m.bound !== 'exact') return { kind: 'skipped', why: 'ran out of time' };
  if (!(m.expectedCost > 0)) return { kind: 'skipped', why: 'already finished' };
  if (!m.replay) return unplayed(m.replayReason ?? 'not played');
  const cost = m.expectedCost;
  const first: Played = { runs: m.replay.runs, mean: m.replay.meanCost, stdErr: m.replay.stdErr };
  const rough = (p: Played): boolean => p.stdErr > TOO_ROUGH * cost;
  if (!rough(first) && !isOff(cost, first, LOOK_AGAIN)) return { kind: 'agrees', cost, played: first, gap: gapOf(cost, first) };
  const second = playAgain(eng, craft, again);
  if (typeof second === 'string') return unplayed(second);
  if (rough(second.played)) return { kind: 'skipped', why: 'too long to play' };
  // Judged on the second play alone: the first is what drew attention to it, so counting it would lean its way.
  return {
    kind: isOff(second.cost, second.played, REPORT) ? 'off' : 'agrees',
    cost: second.cost, played: second.played, gap: gapOf(second.cost, second.played),
  };
}

function playAgain(eng: Engine, craft: RandomCraft, dice: Dice): { cost: number; played: Played } | string {
  const limits = craft.effort!;
  const white = craft.kind === 'lab' && 'baseId' in craft.from ? craft.from : undefined;
  const item: ExistingItem = craft.kind === 'item' ? craft.item
    : { ...white!, rarity: 'normal', prefixes: [], suffixes: [] };
  const m = optimizeItemMarkov(eng, item, craft.targets, {
    replay: { ...dice, watch: [] },
    maxMillis: limits.maxMillis,
    ...(limits.maxSweeps === undefined ? {} : { maxIters: limits.maxSweeps }),
    ...(limits.solver === undefined ? {} : { solver: limits.solver }),
    ...(craft.spare ? { spare: craft.spare } : {}),
    ...(craft.magicCounts ? { magicCounts: true } : {}),
    // Left out until 2026-12-31, the second play was of another craft: 5.6 ex for one that costs 120.9 without Greater Essences.
    ...(craft.excluded?.length ? { policy: { excluded: new Set(craft.excluded) } } : {}),
    ...(craft.kind === 'lab' ? { restartCost: craft.baseCost ?? 0 } : {}),
  }, craft.kind === 'lab' ? { maxMillis: limits.maxMillis, ...(limits.withBonesMillis === undefined ? {} : { withBonesMillis: limits.withBonesMillis }) } : undefined);
  if (m.bound !== 'exact' || !m.replay) return m.replayReason ?? `solved once, then not again: ${m.reason ?? m.bound}`;
  return { cost: m.expectedCost, played: { runs: m.replay.runs, mean: m.replay.meanCost, stdErr: m.replay.stdErr } };
}

/** The craft in one line, for a report. */
export function describeCraft(data: PatchData, craft: RandomCraft): string {
  const words = (m: { modId: string; tierDisplay: number; fractured?: boolean }): string =>
    `${data.mods.get(m.modId)?.text?.replace(/\n/g, ' and ') ?? m.modId} T${m.tierDisplay}${m.fractured ? ' (fractured)' : ''}`;
  const from = craft.kind === 'item' ? craft.item : craft.from as { baseId: string; level: number };
  const extra = [
    craft.kind === 'lab' && craft.baseCost !== undefined ? `base ${craft.baseCost} ex` : '',
    craft.spare?.prefixes ? 'any prefix' : '', craft.spare?.suffixes ? 'any suffix' : '', craft.magicCounts ? 'may end Magic' : '',
  ].filter(Boolean);
  return `${from.baseId} ilvl ${from.level}${craft.kind === 'item' ? ` holding ${[...craft.item.prefixes, ...craft.item.suffixes].map(words).join(', ')}` : ', white'}`
    + ` → ${craft.targets.map(words).join(' + ')}${extra.length > 0 ? ` (${extra.join(', ')})` : ''}`;
}
