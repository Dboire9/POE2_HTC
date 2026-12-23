// Following a solved plan along with the game: where the item is now, and what getting there has cost.
//
// Nothing here solves anything. The solve already knows the next move for every state the item can be
// in (`RouteTable`); a session is only the player's place in that table, one reported roll at a time,
// with the spend added up as the plan prices each move. Kept per browser, so closing the tab mid-craft
// and solving the same craft again picks up where the player left off.

import { PREFS_PREFIX } from './currencyPrefs';
import { decodeState, slotsFilled, type StateKey } from '../../packages/optimizer/src/markovState.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';

/** One move made: where the item was, and what had been spent, before it — what Undo goes back to. */
export interface CraftStep {
  readonly key: string;
  readonly spent: number;
  /** Left by a pasted item (`jump`), not a move: Undo takes it back, the move count does not include it. */
  readonly pasted?: true;
}

export interface CraftSession {
  /** The craft this session follows. A session for another craft — another base, target or item — is not resumed. */
  readonly sig: string;
  /** The state the item is in now: a key of the solve's route table. */
  readonly key: string;
  /** Spent so far, in exalt-equivalents, each move at the plan's average price for it. */
  readonly spent: number;
  /** Every move made, oldest first. */
  readonly history: readonly CraftStep[];
}

/** Which tab a session belongs to: each follows its own craft, and the two do not overwrite each other. */
export type CraftTab = 'lab' | 'item';

export const startSession = (sig: string, key: string): CraftSession => ({ sig, key, spent: 0, history: [] });

/** The move was made and the item became `next`. `cost`: what the move costs, on average. */
export const advance = (s: CraftSession, next: string, cost: number): CraftSession =>
  ({ ...s, key: next, spent: s.spent + cost, history: [...s.history, { key: s.key, spent: s.spent }] });

/**
 * The item is at `key` now — read from a pasted item, not from a reported roll. Nothing is added to the
 * spend: what happened in between was not reported, so it cannot be priced. Undo returns to where the
 * session was before, as after any move.
 */
export const jump = (s: CraftSession, key: string): CraftSession =>
  (key === s.key ? s : { ...s, key, history: [...s.history, { key: s.key, spent: s.spent, pasted: true }] });

/** How many moves were made — reported rolls, not pasted items. */
export const movesMade = (s: CraftSession): number => s.history.filter((h) => h.pasted !== true).length;

/** Take back the last move — a mis-click is the commonest reason. At the start it changes nothing. */
export const undo = (s: CraftSession): CraftSession => {
  const last = s.history.at(-1);
  return last ? { ...s, key: last.key, spent: last.spent, history: s.history.slice(0, -1) } : s;
};

/**
 * What identifies a craft: its solve request, less what cannot change the plan's states — the Search
 * effort, the budget search's own fields, the player's own prices, and whether the plan was also played
 * out or counted. The same request
 * always builds the same states, so a session saved for it stays valid after the price sheet refreshes;
 * the next move is then simply read from the new plan.
 */
export function craftSig(tab: CraftTab, req: object): string {
  const { effort: _effort, budget: _budget, want: _want, playOut: _playOut, watch: _watch, sell: _sell, uses: _uses, ownPrices: _own, ...kept } = req as Record<string, unknown>;
  return JSON.stringify([tab, kept]);
}

const KEY = `${PREFS_PREFIX}craftAlong.v1`;

const isSession = (v: unknown): v is CraftSession => {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Partial<CraftSession>;
  return typeof s.sig === 'string' && typeof s.key === 'string' && typeof s.spent === 'number'
    && Number.isFinite(s.spent) && Array.isArray(s.history)
    && s.history.every((h: unknown) => typeof h === 'object' && h !== null
      && typeof (h as CraftStep).key === 'string' && typeof (h as CraftStep).spent === 'number');
};

const readAll = (): Partial<Record<CraftTab, CraftSession>> => {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const p = JSON.parse(raw) as Record<string, unknown>;
    const out: Partial<Record<CraftTab, CraftSession>> = {};
    for (const tab of ['lab', 'item'] as const) if (isSession(p[tab])) out[tab] = p[tab];
    return out;
  } catch {
    return {};
  }
};

/** The session saved for this tab, if it follows this craft. Guarded: a private window or a stranger's storage reads as none. */
export function readSession(tab: CraftTab, sig: string): CraftSession | undefined {
  const s = readAll()[tab];
  return s && s.sig === sig ? s : undefined;
}

/** Keep this tab's session, or forget it (`undefined`). Nothing throws: it just does not persist. */
export function writeSession(tab: CraftTab, s: CraftSession | undefined): void {
  try {
    const all = readAll();
    if (s) all[tab] = s;
    else delete all[tab];
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch { /* it just does not persist */ }
}

/**
 * Whether the item at `key` holds every slot of the craft — each at its tier — whatever else is on it, a
 * low roll of an alternative it no longer needs included, and whatever its rarity.
 *
 * A starter recipe's weapon is done then (starterRecipes.ts). Its free slots (`targetsAt`'s `spare`) already
 * make the solve's goal a RARE holding the recipe and anything else; what this adds is the MAGIC weapon
 * holding both modifiers — a better recipe's flat Physical prefix and Attack Speed suffix — which the goal
 * (`isAccepting`, markovState.ts) does not take, and the plan would Regal. Measured 2026-11-15 over every
 * recipe at its first, middle and last level: that Magic case is the only state where the two disagree.
 */
export function holdsEverySlot(t: Pick<RouteTable, 'slotMasks'>, key: string): boolean {
  // A key of the table's own (a session holds no other), branded only in the solver's types.
  const s = decodeState(key as StateKey);
  return slotsFilled(s.present, t.slotMasks) === t.slotMasks.length;
}
