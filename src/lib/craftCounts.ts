// Which crafts players look for: one short note to `/api/craft` when a craft the player asked for ends.
//
// COUNTED, never followed. No name, no id, no cookie, no price they typed, no pasted text: the tab, the base, the item
// level, the modifiers wanted, the ones an item already held has (by id and tier, never its name or its rolls, which would
// find it on trade, and its owner), how it ended, and the range its cost and time fell in. The server adds 1 to that day's
// totals and keeps nothing else (`api/craft.ts`). Leaving the page also says which parts of the site the visit used
// (`countUse`): names from a short list, each once a visit, in one note.
//
// OFF unless `VITE_CRAFT_COUNTS` is "on" at BUILD time, like Sentry's DSN; and off for a player who switches it off
// (`CraftCounts.tsx`, at the foot of every page) or whose browser asks sites not to share (Global Privacy Control).
//
// It can never get in a craft's way: the note leaves after the answer, nobody waits for it, and every failure is silent.

import { useSyncExternalStore } from 'react';
import { PREFS_PREFIX } from './currencyPrefs.ts';
import type { SolveRequest, SolveResult } from './solve.ts';

export const CRAFT_PATH = '/api/craft';
/** Whether this build counts at all. */
export const countsOn = (): boolean => import.meta.env.VITE_CRAFT_COUNTS === 'on';

/** Which tab asked, and whether the site offered the craft ready-made. */
export interface CountAs {
  readonly tab: 'plan' | 'item' | 'tablets';
  readonly ready?: boolean;
}

export type CraftOutcome = 'solved' | 'bound' | 'ranout' | 'toomany' | 'impossible' | 'failed' | 'cancelled';

/** The ranges, lowest first: `[below, name]`. The server takes these names only; a test pins the two together. */
export const COST_RANGES = [
  [1, 'under 1'], [10, '1 to 10'], [100, '10 to 100'], [1000, '100 to 1k'], [10_000, '1k to 10k'],
  [100_000, '10k to 100k'], [Infinity, 'over 100k'],
] as const;
export const TIME_RANGES = [
  [1000, 'under 1 s'], [5000, '1 to 5 s'], [30_000, '5 to 30 s'], [120_000, '30 s to 2 min'], [Infinity, 'over 2 min'],
] as const;
const rangeOf = (ranges: readonly (readonly [number, string])[], v: number): string =>
  (ranges.find(([below]) => v < below) ?? ranges[ranges.length - 1]!)[1];

/** How a finished solve ended, in the terms a list of "what goes wrong" needs. */
export function outcomeOf(res: SolveResult): { readonly outcome: CraftOutcome; readonly cost: number | null } {
  if (res.kind === 'method') return { outcome: 'solved', cost: null };
  const m = res.markov;
  if (m.stoppedEarly) return { outcome: 'ranout', cost: null };
  if (m.tooMany) return { outcome: 'toomany', cost: null };
  if (!m.applicable || !m.feasible || !Number.isFinite(m.expectedCost)) return { outcome: 'impossible', cost: null };
  // On the found sheet a cost is a scarcity weight, not exalts.
  const found = res.kind === 'lab' && res.basis?.found === true;
  return { outcome: m.bound === 'exact' ? 'solved' : 'bound', cost: found ? null : m.expectedCost };
}

/** The part of a note that says WHICH craft — what one visit counts once. Null for a request that is not a craft. */
export function craftOfRequest(req: SolveRequest, as: CountAs): Record<string, unknown> | null {
  if (req.kind === 'method' || req.targets.length === 0) return null;
  const at = req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : req.from;
  const slots = new Map<string, [string, number][]>();
  req.targets.forEach((t, i) => {
    const key = t.slot === undefined ? `alone-${i}` : `slot-${t.slot}`;
    slots.set(key, [...(slots.get(key) ?? []), [t.modId, t.tierDisplay]]);
  });
  return { tab: as.tab, base: at.baseId, level: at.level, slots: [...slots.values()], ready: as.ready === true };
}

/** What the item a player already holds has on it: enough to solve that craft again, too little to find the item. */
export function heldOf(req: SolveRequest): { readonly rarity: string; readonly mods: readonly (readonly [id: string, tier: number, marks: string])[] } | null {
  if (req.kind !== 'item') return null;
  return {
    rarity: req.item.rarity,
    mods: [...req.item.prefixes, ...req.item.suffixes].map((m) => [m.modId, m.tierDisplay, `${m.fractured ? 'f' : ''}${m.desecrated ? 'd' : ''}`]),
  };
}

/** Crafts this visit has counted, and whether the server has said it is not counting. */
const counted = new Set<string>();
let refused = false;
/** Parts of the site this visit used, and those already told. */
const used = new Set<Use>();
const told = new Set<Use>();
/** For tests: a new visit. */
export function newVisit(): void { counted.clear(); used.clear(); told.clear(); refused = false; }

/**
 * Count one craft, the first time this visit it ends. A craft solved again (harder, or played out) is the same craft.
 * Never throws and returns nothing to wait for.
 */
export function countCraft(req: SolveRequest, as: CountAs, end: { readonly outcome: CraftOutcome; readonly cost: number | null }, ms: number): void {
  try {
    if (!countsOn() || refused || !getCounting()) return;
    const craft = craftOfRequest(req, as);
    if (craft === null) return;
    // Without the item: one pasted again after every orb is still the one craft, and one call.
    const sig = JSON.stringify(craft);
    if (counted.has(sig)) return;
    counted.add(sig);
    const held = heldOf(req);
    const note = {
      ...craft, ...(held ? { held } : {}), outcome: end.outcome, time: rangeOf(TIME_RANGES, ms),
      cost: end.cost === null ? 'none' : rangeOf(COST_RANGES, end.cost),
    };
    send(note);
  } catch { /* a count is never worth an error */ }
}

function send(note: object): void {
  void fetch(CRAFT_PATH, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(note),
    keepalive: true, // it may outlive the page: a player who leaves on reading the answer still counts
  })
    // Not counting (switched off, not set up, or no such route in dev): stop asking until the next visit.
    .then((res) => { if (!res.ok && res.status !== 429) refused = true; })
    .catch(() => { refused = true; });
}

// ---- Which parts of the site are used --------------------------------------------------------------------------------

/** Must match `USES` in `api/craft.ts`; `craftFunction.test.ts` pins the two together. */
export const USES = ['along', 'lists', 'situations', 'headstart', 'sell', 'method', 'trade', 'share', 'prices', 'paste'] as const;
export type Use = typeof USES[number];

let listening = false;
/**
 * This visit used a part of the site. Nothing is sent now: one note goes when the page is hidden or left, so a visit
 * costs one call however much it does. Hiding is the last thing a phone is sure to say.
 */
export function countUse(use: Use): void {
  if (!countsOn()) return;
  used.add(use);
  if (listening) return;
  listening = true;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') tellUses(); });
}
function tellUses(): void {
  try {
    const fresh = USES.filter((u) => used.has(u) && !told.has(u));
    if (fresh.length === 0 || !countsOn() || refused || !getCounting()) return;
    for (const u of fresh) told.add(u);
    send({ used: fresh });
  } catch { /* nor is this */ }
}

// ---- The player's own switch -----------------------------------------------------------------------------------------

export const COUNTING_STORAGE_KEY = `${PREFS_PREFIX}crafts-counted.v1`;

/** The player's choice, else on — unless their browser asks every site not to share (Global Privacy Control). */
function read(): boolean {
  try {
    const raw = localStorage.getItem(COUNTING_STORAGE_KEY);
    if (raw === 'on' || raw === 'off') return raw === 'on';
  } catch {
    return false; // a choice that cannot be read may have been "off"
  }
  return (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl !== true;
}

let choice: boolean | null = null;
const listeners = new Set<() => void>();

export function getCounting(): boolean {
  choice ??= read();
  return choice;
}

export function setCounting(on: boolean): void {
  choice = on;
  try {
    localStorage.setItem(COUNTING_STORAGE_KEY, on ? 'on' : 'off');
  } catch { /* storage full or blocked: the choice still holds for this visit */ }
  for (const l of listeners) l();
}

/** For tests: read the stored choice again, as a new page would. */
export function forgetCounting(): void { choice = null; for (const l of listeners) l(); }

export function useCounting(): boolean {
  return useSyncExternalStore(
    (onChange) => { listeners.add(onChange); return () => listeners.delete(onChange); },
    getCounting,
    getCounting,
  );
}
