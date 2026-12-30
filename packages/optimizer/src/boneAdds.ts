// A bone in place of an Exalted Orb, for a modifier any orb can roll.
//
// A bone shows THREE modifiers and the player keeps one, where an Exalt gives one: on the frozen sheet it is the surer way
// to one named modifier, and with an Ancient bone, a Necromancy omen or Abyssal Echoes (levers, levers.ts) surer still. Until
// 2026-12-30 a list aimed a bone only at a desecrated modifier, while the true cost had always played it for any.
//
// Not a lever: it leaves the modifier desecrated, and an item takes no second bone while it holds one. So it is chosen
// where the orders are, once per route, and never in a craft that needs the bone for a desecrated modifier.

import type { PlanStep } from '../../engine/src/plan.ts';
import { stepAvailable, type CurrencyPolicy, type Prices } from './cost.ts';

type Exalt = Extract<PlanStep, { currency: 'exalt' }>;
type Bone = Extract<PlanStep, { currency: 'desecrate' }>;

/** Whether either grade of this base's bone can be had. `prices` are the base's own (`pricesForBase`). */
export const bonesOffered = (prices: Prices, policy?: CurrencyPolicy): boolean =>
  stepAvailable(prices, policy, { currency: 'desecrate' }) || stepAvailable(prices, policy, { currency: 'desecrate', ancient: true });

/** The bone that aims for what `step` does. */
export const boneFor = ({ add, minTierIndex }: Exalt): Bone =>
  ({ currency: 'desecrate', add, ...(minTierIndex === undefined ? {} : { minTierIndex }) });

/** `skeletons`, plus one for each Exalt of each that a bone could stand in for. */
export function withBones(prices: Prices, skeletons: readonly (readonly PlanStep[])[], policy?: CurrencyPolicy): PlanStep[][] {
  const out: PlanStep[][] = skeletons.map((s) => [...s]);
  if (!bonesOffered(prices, policy)) return out;
  for (const steps of skeletons) {
    if (steps.some((s) => s.currency === 'desecrate')) continue;
    steps.forEach((s, i) => { if (s.currency === 'exalt') out.push([...steps.slice(0, i), boneFor(s), ...steps.slice(i + 1)]); });
  }
  return out;
}
