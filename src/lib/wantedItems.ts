// The items a player would like to own, kept in this browser: what a drop is compared with.
//
// A player's idea (2026-12-30): have the best items for a build ready, paste what drops, and see whether it is close to one.
// The app has no list of its own, since what is best depends on the build. The player saves theirs, from either gear tab or
// from a pasted item.
//
// Read with the patch data in hand (`wantedIn`), as a share link is: an entry may be from an older patch, or not ours at all.

import { useSyncExternalStore } from 'react';
import { currentBaseId, type PatchData } from '../../packages/engine/src/types.ts';
import type { Spare } from '../../packages/optimizer/src/slots.ts';
import { NO_SPARE } from '../../packages/optimizer/src/slots.ts';
import { PREFS_PREFIX } from './currencyPrefs';
import type { ExistingItem, TargetInput } from './engineTypes.ts';
import { heldTierOf } from './heldTwins.ts';
import { ANY_RESISTANCE, areElementalResistances } from './modGroups.ts';
import { nthState } from './targetSlots.ts';
import { modWords } from './modWords';

export interface WantedItem {
  readonly baseId: string;
  readonly level: number;
  readonly targets: readonly TargetInput[];
  /** Runes the item needs to hold all of that, by id. */
  readonly runes: readonly string[];
  readonly spare: Spare;
  /** "Other modifiers are fine". */
  readonly othersOk: boolean;
}

export const WANTED_STORAGE_KEY = `${PREFS_PREFIX}wanted-items.v1`;
/** More than anyone would read through, and small enough to keep. */
export const MAX_WANTED = 60;

/** What makes two saved items the same one. The item level is not part of it: saving again at another one replaces it. */
export const wantedKey = (w: WantedItem): string => {
  // Slot numbers only group: the same choice can carry another number.
  const slots = new Map<number, string[]>();
  for (const t of w.targets) if (t.slot !== undefined) slots.set(t.slot, [...(slots.get(t.slot) ?? []), `${t.modId}@${t.tierDisplay}`]);
  const alone = w.targets.filter((t) => t.slot === undefined).map((t) => `${t.modId}@${t.tierDisplay}`);
  const places = [...alone, ...[...slots.values()].map((s) => s.sort().join('|'))].sort();
  return JSON.stringify([w.baseId, places, [...w.runes].sort(), w.spare.prefixes, w.spare.suffixes, w.othersOk]);
};

const whole = (v: unknown, from: number, to: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= from && v <= to;

/** One saved entry, or null for anything that is not one. */
function readOne(raw: unknown): WantedItem | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { baseId, level, targets, runes, spare, othersOk } = raw as Record<string, unknown>;
  if (typeof baseId !== 'string' || !baseId || !Array.isArray(targets)) return null;
  const read = (targets as unknown[]).flatMap((t): TargetInput[] => {
    if (typeof t !== 'object' || t === null) return [];
    const { modId, tierDisplay, slot } = t as Record<string, unknown>;
    if (typeof modId !== 'string' || !whole(tierDisplay, 1, 99)) return [];
    return [whole(slot, 0, 63) ? { modId, tierDisplay, slot } : { modId, tierDisplay }];
  });
  if (read.length === 0) return null;
  const free = (typeof spare === 'object' && spare !== null ? spare : {}) as Record<string, unknown>;
  const side = (v: unknown): number => (whole(v, 0, 3) ? v : 0);
  return {
    baseId, level: whole(level, 1, 100) ? level : 82, targets: read,
    runes: Array.isArray(runes) ? (runes as unknown[]).filter((r): r is string => typeof r === 'string') : [],
    spare: { prefixes: side(free.prefixes), suffixes: side(free.suffixes) }, othersOk: othersOk === true,
  };
}

function load(): readonly WantedItem[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(WANTED_STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as unknown[]).flatMap((x) => readOne(x) ?? []).slice(0, MAX_WANTED) : [];
  } catch {
    return [];
  }
}

let current: readonly WantedItem[] = load();
const listeners = new Set<() => void>();
function publish(next: readonly WantedItem[]): void {
  current = next;
  try {
    localStorage.setItem(WANTED_STORAGE_KEY, JSON.stringify(next));
  } catch { /* storage full or blocked: the list still works for this visit */ }
  for (const l of listeners) l();
}

/** Save one, first in the list. One already there is replaced, so saving twice changes nothing. */
export function saveWanted(w: WantedItem): void {
  const key = wantedKey(w);
  publish([w, ...current.filter((x) => wantedKey(x) !== key)].slice(0, MAX_WANTED));
}
export function forgetWanted(key: string): void {
  publish(current.filter((x) => wantedKey(x) !== key));
}

export const getWanted = (): readonly WantedItem[] => current;
export function useWanted(): readonly WantedItem[] {
  return useSyncExternalStore(
    (onChange) => { listeners.add(onChange); return () => listeners.delete(onChange); }, getWanted, getWanted,
  );
}
/** Read the browser's list again: a test's way to start clean. */
export function reloadWanted(): void { current = load(); for (const l of listeners) l(); }

/** A saved item as this patch knows it, and the key it is saved under. */
export interface LiveWanted { readonly key: string; readonly wanted: WantedItem }

/**
 * The saved items this patch can still plan: a base it renamed is carried over, a modifier it lost is left out, and an item with
 * nothing left is not listed. Nothing is deleted from the browser for it.
 */
export function wantedIn(list: readonly WantedItem[], data: PatchData): LiveWanted[] {
  return list.flatMap((w) => {
    const baseId = data.bases.has(w.baseId) ? w.baseId : currentBaseId(data, w.baseId);
    if (baseId === undefined) return [];
    const targets = w.targets.filter((t) => data.mods.has(t.modId));
    return targets.length === 0 ? [] : [{ key: wantedKey(w), wanted: { ...w, baseId, targets } }];
  });
}

/** One place of a wanted item, and how the item at hand stands on it: there, there at too low a tier, or not. */
export interface WantedPlace { readonly words: string; readonly state: 'have' | 'reroll' | 'add' }
export interface Standing {
  readonly places: readonly WantedPlace[];
  readonly have: number;
  /** The item level a modifier still to come needs, where the item at hand is below it. */
  readonly needsLevel?: number;
}

type Held = Pick<ExistingItem, 'level' | 'prefixes' | 'suffixes'>;

/** How close an item is to a wanted one of the same base. Lower tiers are better, and "at least as good" counts as there. */
export function standingOf(w: WantedItem, item: Held | null, data: PatchData): Standing {
  const onIt = [...(item?.prefixes ?? []), ...(item?.suffixes ?? [])];
  const held = new Map(w.targets.flatMap((t) => { const tier = heldTierOf(data, onIt, t.modId); return tier === undefined ? [] : [[t.modId, tier] as const]; }));
  const groups = new Map<string, TargetInput[]>();
  for (const t of w.targets) {
    const k = t.slot === undefined ? t.modId : `slot ${t.slot}`;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  let needsLevel = 0;
  const seen = new Map<string, number>();
  const places = [...groups.values()].map((any): WantedPlace => {
    const mods = any.flatMap((t) => data.mods.get(t.modId) ?? []);
    const words = mods.length === 3 && areElementalResistances(mods) ? ANY_RESISTANCE : mods.map((m) => modWords(m.text ?? m.id)).join(' or ');
    // The same choice a second time ("any two of") is filled by another of its modifiers.
    const key = any.map((t) => `${t.modId}@${t.tierDisplay}`).sort().join('|');
    const nth = any.length > 1 ? seen.get(key) ?? 0 : 0;
    seen.set(key, nth + 1);
    const state = nthState(any.map((t) => { const tier = held.get(t.modId); return tier === undefined ? 'add' : tier <= t.tierDisplay ? 'have' : 'reroll'; }), nth);
    if (state !== 'have') {
      // Any one of them will do, so the lowest level asked by one of them.
      const asks = any.map((t) => { const tiers = data.mods.get(t.modId)?.tiers ?? []; return tiers[tiers.length - t.tierDisplay]?.ilvl ?? 0; });
      needsLevel = Math.max(needsLevel, Math.min(...asks));
    }
    return { words, state };
  });
  return {
    places, have: places.filter((p) => p.state === 'have').length,
    ...(item !== null && needsLevel > item.level ? { needsLevel } : {}),
  };
}

/** The wanted items of this item's base, the closest first: most places there, then fewest to roll again, then fewest in all. */
export function closestWanted(list: readonly LiveWanted[], item: Held & { readonly baseId: string }, data: PatchData): (LiveWanted & { readonly standing: Standing })[] {
  const reroll = (s: Standing): number => s.places.filter((p) => p.state === 'reroll').length;
  return list.filter((w) => w.wanted.baseId === item.baseId)
    .map((w) => ({ ...w, standing: standingOf(w.wanted, item, data) }))
    .sort((a, b) => b.standing.have - a.standing.have || reroll(a.standing) - reroll(b.standing) || a.standing.places.length - b.standing.places.length);
}

/** An item as something to want: every modifier on it, at the tier it is rolled. */
export const wantedFrom = (item: ExistingItem): WantedItem => ({
  baseId: item.baseId, level: item.level, runes: [...(item.runes ?? [])], spare: NO_SPARE, othersOk: false,
  targets: [...item.prefixes, ...item.suffixes].map((m) => ({ modId: m.modId, tierDisplay: m.tierDisplay })),
});
