// THE SAME MODIFIER, FROM AN ESSENCE OR ROLLED — a held one counts for the other.
//
// The data keeps the two apart (`Helmets_int/Essence_ItemFoundRarityIncrease` beside `Helmets_int/ItemFoundRarityIncrease`):
// same words, same side, same family, and every one of an Essence's tiers has a rolled tier's exact ranges (all 928 of them on
// 1.0.0). Seven Perfect Essence modifiers are rolled ones too (`rolledTierOf`). The planners compare ids, so a player holding "15–18% increased Rarity" fractured, from an Essence, and asking for
// "15–18% increased Rarity" was told it can't be made (asked three times on one Helmet, 2026-12-30): the finished item is the
// same one. It is read here once, for the planners, the item tab's marks and the wanted items alike.

import type { ItemState, Mod, PatchData } from '../../packages/engine/src/types.ts';
import { rolledTierOf } from '../../packages/optimizer/src/essenceTwins.ts';
import type { TierTarget } from '../../packages/optimizer/src/optimize.ts';
import { minTierIndexOf } from './engineMap.ts';
import type { ItemModInput, TargetInput } from './engineTypes.ts';

type Kind = Pick<Mod, 'id' | 'type' | 'family' | 'text'> & { readonly source: string };

/** Both the engine's name for a Perfect Essence and the page's. */
const FORCED: readonly string[] = ['essence', 'perfect_essence', 'perfect', 'alloy'];

/** Whether one is the other from an Essence, regular or Perfect. The words count: a family can hold modifiers that say something else. */
export const isTwin = (a: Kind, b: Kind): boolean =>
  a.id !== b.id && ((a.source === 'normal' && FORCED.includes(b.source)) || (b.source === 'normal' && FORCED.includes(a.source)))
  && a.type === b.type && a.family === b.family && a.text !== null && a.text === b.text
  && a.id.split('/')[0] === b.id.split('/')[0];

const lineOf = (mod: Mod, index: number): string => JSON.stringify(mod.tiers[index]?.ranges);

/** The best tier of `to` a roll at `index` of its twin `from` is worth, as an index — or undefined when it is under all of them. */
function worth(from: Mod, index: number, to: Mod): number | undefined {
  // Both are measured on the rolled one's tiers: an Essence has a few of them, never one of its own.
  const rolled = from.source === 'normal' ? from : to;
  const at = (mod: Mod, i: number): number => (mod === rolled ? i : mod.source === 'perfect_essence' ? rolledTierOf(rolled, mod) : rolled.tiers.findIndex((_, r) => lineOf(rolled, r) === lineOf(mod, i)));
  const have = at(from, index);
  let best: number | undefined;
  to.tiers.forEach((_, i) => { const r = at(to, i); if (r >= 0 && r <= have) best = i; });
  return best;
}

const indexOf = (mod: Mod, display: number): number => Math.max(0, Math.min(mod.tiers.length - 1, mod.tiers.length - display));

/** The tier, as the page counts them, the item has a wanted modifier at — its own, or its twin's — or undefined when it has neither. */
export function heldTierOf(data: PatchData, held: readonly ItemModInput[], modId: string): number | undefined {
  const own = held.find((m) => m.modId === modId);
  if (own) return own.tierDisplay;
  const want = data.mods.get(modId);
  if (!want) return undefined;
  for (const m of held) {
    const mod = data.mods.get(m.modId);
    if (!mod || !isTwin(mod, want)) continue;
    const i = worth(mod, indexOf(mod, m.tierDisplay), want);
    return i === undefined ? undefined : want.tiers.length - i;
  }
  return undefined;
}

interface HeldItem { readonly prefixes: readonly ItemModInput[]; readonly suffixes: readonly ItemModInput[] }

/**
 * `targets` as this item can meet them: a wanted modifier whose twin is on it, good enough, is asked for under the held one's id.
 *
 * Not for an Essence's modifier that is still loose: a Rare can't take a regular Essence again, so a plan that loses it has to be
 * free to roll the plain one. `looseTwins` offers it beside the plain one instead.
 */
export function asHeld<T extends TargetInput>(data: PatchData, item: HeldItem, targets: readonly T[]): T[] {
  const held = [...item.prefixes, ...item.suffixes];
  const named = new Set(targets.map((t) => t.modId));
  return targets.map((t) => {
    const want = data.mods.get(t.modId);
    if (!want || held.some((m) => m.modId === t.modId)) return t;
    const has = held.find((m) => { const mod = data.mods.get(m.modId); return mod !== undefined && !named.has(m.modId) && isTwin(mod, want); });
    if (!has) return t;
    const mod = data.mods.get(has.modId)!;
    if (mod.source !== 'normal' && has.fractured !== true) return t;
    const tier = heldTierOf(data, [has], t.modId);
    if (tier === undefined || tier > t.tierDisplay) return t;
    // The lowest tier of the held one that is still as good as the one asked for.
    const least = mod.tiers.findIndex((_, i) => (worth(mod, i, want) ?? -1) >= minTierIndexOf(data, t));
    return { ...t, modId: mod.id, tierDisplay: mod.tiers.length - least };
  });
}

/** `tiers` with an Essence's modifier the item holds loose offered beside the plain one wanted, where it is good enough. */
export function looseTwins(data: PatchData, state: ItemState, tiers: readonly TierTarget[]): TierTarget[] {
  const loose = [...state.prefixes, ...state.suffixes].filter((p) => p.fractured !== true && ['essence', 'perfect_essence'].includes(data.mods.get(p.modId)?.source ?? ''));
  if (state.rarity !== 'rare' || loose.length === 0) return [...tiers];
  let next = Math.max(-1, ...tiers.map((t) => t.slot ?? -1)) + 1;
  const twins: TierTarget[] = [];
  const out = tiers.map((t) => {
    const want = data.mods.get(t.modId);
    const p = want && loose.find((x) => isTwin(data.mods.get(x.modId)!, want) && !tiers.some((o) => o.modId === x.modId));
    if (!p) return t;
    const mod = data.mods.get(p.modId)!;
    const good = (i: number): boolean => (worth(mod, i, want) ?? -1) >= (t.minTierIndex ?? 0);
    if (!good(mod.tiers.findIndex((x) => x.name === p.tierName))) return t;
    const slot = t.slot ?? next++;
    twins.push({ modId: mod.id, minTierIndex: mod.tiers.findIndex((_, i) => good(i)), slot, essenceTwin: true });
    return { ...t, slot };
  });
  return [...out, ...twins];
}
