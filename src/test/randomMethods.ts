// Rule lists nobody wrote, through *Check my method*: the other half of the nightly random crafts (`randomCrafts.ts`).
//
// A cost that matches its play says nothing about the list under it, which says WHERE a method loses. A rule's Exalt with a
// catalyst was costed right and left out of that list, 15% of the gap, until 2027-01-01: no test had asked for the sum. It went by
// the plain Exalt's name (`actionId`). With that put back, 48 altered methods all passed; `sharedName` finds it on a craft in ten.

import { mulberry32 } from '../../packages/optimizer/src/simulate.ts';
import { actionId, type Condition, type Method, type MethodRule, type MoveSpec } from '../../packages/optimizer/src/markovMethod.ts';
import type { McAction } from '../../packages/optimizer/src/markovActions.ts';
import type { Engine } from '../lib/engine.ts';
import type { EngineMarkovResult, EngineMethodResult } from '../lib/engineTypes.ts';
import { defaultMove, methodCraftInfo, methodRequest, moveAllowed, moveKindOptions, type LabRequest, type MethodCraftInfo } from '../lib/methodRules.ts';
import { runSolve } from '../lib/solve.ts';
import { REPORT, TOO_ROUGH, checkCraft, isOff, type RandomCraft, type Verdict } from './randomCrafts.ts';

/**
 * A share of the cost the solver's rounding stays under: it settles a value to a thousandth of its cheapest move, and a craft passes an
 * item many times. A Bow's best plan written as rules came out 8e-7 of its cost dearer (2027-01-01).
 */
const EXACT = 1e-4;

/** What is wrong with a checked method, given what its craft's best plan costs; undefined where nothing is, or it cannot be played. */
export function methodFault(r: EngineMethodResult, best: number, whole: boolean): string | undefined {
  if (!r.ok) {
    // A player's rules may well name an impossible move. The best plan's own never do, and the craft was solved, so it sets up.
    return whole || r.stop.kind === 'unavailable' ? `cannot be played: ${r.stop.message}` : undefined;
  }
  const tiny = EXACT * r.cost;
  if (Math.abs(r.best.cost - best) > tiny) return `compared with a best plan of ${r.best.cost}, not ${best}`;
  if (r.gap === undefined) return 'has no gap, and the best plan is exact';
  if (r.gap < -tiny) return `costs ${r.cost}, less than the best plan's ${best}`;
  if (whole && r.gap > tiny) return `is the best plan, and costs ${r.cost}, not ${best}`;
  const listed = r.where.reduce((sum, row) => sum + row.costsYou, r.elsewhere?.costsYou ?? 0);
  if (Math.abs(listed - r.gap) > tiny) return `costs ${r.gap} more than the best plan, and its rows add up to ${listed}`;
  if (r.replay && r.replay.stdErr <= TOO_ROUGH * r.cost) {
    const played = { runs: r.replay.runs, mean: r.replay.meanCost, stdErr: r.replay.stdErr };
    if (isOff(r.cost, played, REPORT)) return `costs ${r.cost} and plays at ${played.mean} ± ${played.stdErr}`;
  }
  return undefined;
}

/** Two different moves that go by one name, which *Check my method* then takes for each other; undefined where there are none. */
export function sharedName(moves: readonly McAction[]): string | undefined {
  const byName = new Map<string, string>();
  for (const a of moves) {
    const own = JSON.stringify(Object.entries(a).filter(([, v]) => v !== undefined).sort(([x], [y]) => (x < y ? -1 : 1)));
    const other = byName.get(actionId(a));
    if (other !== undefined && other !== own) return `two moves share a name: ${other} and ${own}`;
    byName.set(actionId(a), own);
  }
  return undefined;
}

const ON_MAGIC: readonly string[] = ['augment', 'regal'];
const ELSEWHERE: readonly string[] = ['transmute', 'alchemy', 'restart', ...ON_MAGIC];
/** Moves that want something on the item, where the others want room. */
const TAKES: readonly string[] = ['annul', 'chaos', 'fracture', 'forgemark'];

/** One more rule for a method, mostly one that can be played: on the rarity its move works on, with the room or the modifier it needs. */
export function randomRule(rng: () => number, info: MethodCraftInfo): MethodRule {
  const pick = <T>(from: readonly T[]): T => from[Math.floor(rng() * from.length)]!;
  const kinds = moveKindOptions(info, { currency: 'chaos' }).flatMap((g) => g.options.map((o) => defaultMove(o.value, info)));
  const magic = kinds.filter((m) => ON_MAGIC.includes(m.currency));
  const isMagic = magic.length > 0 && rng() < 0.15;
  let move: MoveSpec = pick(isMagic ? magic : kinds.filter((m) => !ELSEWHERE.includes(m.currency)));
  if (move.currency === 'exalt' && info.catalysts && rng() < 0.7) move = { ...move, catalyst: pick(info.catalysts) };
  const when: Condition[] = [
    { kind: 'rarity', is: isMagic ? 'magic' : 'rare' },
    TAKES.includes(move.currency) ? { kind: 'junk', side: 'total', op: '>=', n: pick([1, 2, 3]) } : { kind: 'open', side: pick(['prefix', 'suffix'] as const), op: '>=', n: 1 },
  ];
  if (move.currency === 'desecrate') when.push({ kind: 'bone', is: 'none' });
  if (move.currency === 'fracture') when.push({ kind: 'fractured', is: 'none' });
  return { when, move };
}

/** What a player leaves out of a move: a catalyst or an omen, or the better orb. */
const DETAILS = ['catalyst', 'side', 'echoes', 'light', 'boss', 'ancient', 'strength'] as const;

/** A method with one detail left out of one of its moves; undefined where no move has one to leave out. */
export function loosened(rng: () => number, method: Method, info: MethodCraftInfo): Method | undefined {
  const ways = method.rules.flatMap((rule, at) => DETAILS.flatMap((detail) => {
    const { [detail]: had, ...rest } = rule.move as MoveSpec & Partial<Record<(typeof DETAILS)[number], unknown>>;
    if (had === undefined || had === false || had === 'base') return [];
    const move = (detail === 'strength' ? { ...rest, strength: 'base' } : rest) as MoveSpec;
    return moveAllowed(move, info) ? [{ at, move }] : [];
  }));
  const way = ways[Math.floor(rng() * ways.length)];
  return way && { ...method, rules: method.rules.map((r, i) => (i === way.at ? { ...r, move: way.move } : r)) };
}

/** How many altered methods a craft is checked with, and when it stops starting another. */
const METHODS = 6;
const MILLIS = 20_000;

/**
 * Check a solved craft's best plan written as rules, then that plan with one detail left out or one random rule put in, by turns: the first thing wrong, or undefined.
 * `checked` hears each method that was costed to the end.
 */
export function checkMethods(
  eng: Engine, craft: LabRequest, markov: EngineMarkovResult, seed: number, checked?: (method: Method) => void,
): string | undefined {
  if (!markov.routes || markov.bound !== 'exact') return undefined;
  // No rule can name the Omen of Whittling, so a method is compared with the best plan without it (`bestValues`).
  const best = markov.routes.without?.[markov.routes.restartIdx] ?? markov.expectedCost;
  const until = Date.now() + MILLIS;
  const look = (method: Method | 'best'): { fault?: string; written?: Method } => {
    const { method: r, prefilled } = runSolve(eng, methodRequest(craft, method, markov));
    const written = method === 'best' ? prefilled?.method : method;
    const fault = r && methodFault(r, best, method === 'best');
    if (r?.ok && written) checked?.(written);
    return { ...(written ? { written } : {}), ...(fault ? { fault: `${method === 'best' ? 'the best plan as rules' : 'a method'} ${fault}: ${JSON.stringify(written)}` } : {}) };
  };
  const { fault, written } = look('best');
  if (fault || !written) return fault;
  const info = methodCraftInfo(eng.data, craft, markov.routes);
  const rng = mulberry32(seed);
  for (let k = 0; k < METHODS && Date.now() < until; k++) {
    const at = Math.floor(rng() * (written.rules.length + 1));
    const found = look((k % 2 === 0 ? loosened(rng, written, info) : undefined)
      ?? { ...written, rules: [...written.rules.slice(0, at), randomRule(rng, info), ...written.rules.slice(at)] });
    if (found.fault) return found.fault;
  }
  return undefined;
}

/** One craft of the night: its cost against its play, the names of its moves, and, from a white base (the only crafts with *Check my method*), its methods. */
export function checkNight(eng: Engine, craft: RandomCraft, seed: number, checked?: (method: Method) => void): Verdict {
  const solved: EngineMarkovResult[] = [];
  const v = checkCraft(eng, craft, { solved: (m) => { solved.push(m); } });
  if (v.kind === 'off' || v.kind === 'broken') return v;
  const why = sharedName(solved[0]?.routes?.actions ?? []) ?? (craft.kind === 'lab' ? checkMethods(eng, craft, solved[0]!, seed, checked) : undefined);
  return why ? { kind: 'broken', why } : v;
}
