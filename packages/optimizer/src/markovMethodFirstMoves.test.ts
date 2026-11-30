import { describe, it, expect } from 'vitest';
import type { ItemState } from '../../engine/src/index.ts';
import { loadPatch } from '../../engine/src/index.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem, type MarkovOptions } from './markovFromItem.ts';
import { bestValues, checkWith, methodCraft, methodPlayer, ruleFor, type Method, type MethodPlayer } from './markovMethod.ts';
import { FIRST_MOVES_MAX, RULE_CAP, firstMoves, prefillFromBest } from './markovMethodFirstMoves.ts';
import { bestPlanOf, methodFromBest } from './markovMethodPrefill.ts';
import type { TierTarget } from './optimize.ts';

// "Start from the best plan" picks the whole plan only when it is short and exact (the maintainer's call,
// 2026-11-30), and otherwise writes its first moves: a few rules, each playing a move as good as the best
// plan's at every item of the plan it applies to. Small frozen-sheet Wand crafts, the cap lowered where a
// craft must be "too long" (the five-mod craft over the real cap is in markovMethodPrefill.test.ts).

const data = loadPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const white: ItemState = { base: data.bases.get('Wands')!, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
const TIGHT: MarkovOptions = { tolerance: 1e-9, solver: 'policy', keepRoutes: true, restartCost: 1 };
const NO_BONES: MarkovOptions = { ...TIGHT, policy: { excluded: new Set(['desecrate', 'desecrate_ancient']) } };
const any = (modId: string, slot?: number): TierTarget => ({ modId, minTierIndex: 0, ...(slot === undefined ? {} : { slot }) });

function player(targets: readonly TierTarget[], opts: MarkovOptions): MethodPlayer {
  const r = markovFromItem(data, prices, white, targets, opts);
  expect(r.bound).toBe('exact');
  const craft = methodCraft(data, prices, white, targets, opts);
  if ('refused' in craft) throw new Error(craft.refused);
  const best = bestValues(craft, { routes: r.routes!, bound: r.bound });
  if ('refused' in best) throw new Error(best.refused);
  return methodPlayer(craft, best.V);
}
const THREE = [any('Wands/IncreasedMana'), any('Wands/WeaponSpellDamage'), any('Wands/Intelligence')];
const withBones = player(THREE, TIGHT);
const boneless = player(THREE, NO_BONES);

/**
 * Read without the module's bitsets: at every item the best plan reaches where a rule of `m` applies, the
 * rule's move is as good as the best plan's — and at the white base a rule applies.
 */
function rightWhereItApplies(pl: MethodPlayer, m: Method): boolean {
  const plan = bestPlanOf(pl);
  let ok = ruleFor(m, pl.state(pl.start), pl.frame).rule !== 'otherwise';
  for (const i of plan.reached) {
    if (pl.craft.lattice.isGoalIdx[i] === 1) continue;
    const { rule, move } = ruleFor(m, pl.state(i), pl.frame);
    if (rule !== 'otherwise' && !plan.goodHere(i, pl.play(i, move))) ok = false;
  }
  return ok;
}

describe('the whole plan, or its first moves', () => {
  it('a short, exact plan is filled in whole — the rules the whole-plan prefill writes', () => {
    const whole = methodFromBest(boneless);
    expect(whole.faithful).toBe(true);
    expect(whole.after.rules).toBeLessThanOrEqual(RULE_CAP);
    const got = prefillFromBest(boneless);
    expect(got.kind).toBe('whole');
    expect(got.method).toEqual(whole.method);
  });

  it('the cap is honoured to the rule: at the plan’s own length it is whole, one under it is first moves', () => {
    const n = methodFromBest(withBones).after.rules;
    expect(n).toBeGreaterThan(1);
    expect(prefillFromBest(withBones, { ruleCap: n }).kind).toBe('whole');
    const over = prefillFromBest(withBones, { ruleCap: n - 1 });
    if (over.kind !== 'first-moves') throw new Error('filled in whole over the cap');
    expect(over.why).toBe('long');
    expect(over.whole.rules).toBe(n);
  });

  it('first moves: a few rules from the white base on, each as good as the best plan wherever it applies', () => {
    for (const pl of [withBones, boneless]) {
      const got = prefillFromBest(pl, { ruleCap: 0 });
      if (got.kind !== 'first-moves') throw new Error('filled in whole over the cap');
      const { rules, otherwise } = got.method;
      expect(rules.length).toBeGreaterThan(0);
      expect(rules.length).toBeLessThanOrEqual(FIRST_MOVES_MAX);
      expect(otherwise).toEqual({ currency: 'restart' });
      // The craft's first move, on the white base.
      expect(rules[0]).toMatchObject({ when: [{ kind: 'rarity', is: 'normal' }], move: { currency: 'transmute' } });
      expect(got.faithful).toBe(true);
      expect(rightWhereItApplies(pl, got.method)).toBe(true);
      expect(got.items.length).toBeGreaterThanOrEqual(rules.length);
      expect(got.items[0]).toBe(pl.start);
    }
  });

  it.each([['with bones', withBones], ['without bones', boneless]])(
    'takes the plan’s items most visited first, and stops at the rule over its limit: %s', (_, pl) => {
      const plan = bestPlanOf(pl);
      const one = firstMoves(pl, plan, 1);
      expect(one.method.rules).toEqual([{ when: [{ kind: 'rarity', is: 'normal' }], move: { currency: 'transmute', strength: 'greater' } }]);
      const two = firstMoves(pl, plan, 2);
      expect(two.method.rules).toHaveLength(2);
      expect(two.method.rules[0]).toEqual(one.method.rules[0]);
      expect(two.items.length).toBeGreaterThan(one.items.length);
      expect(rightWhereItApplies(pl, two.method)).toBe(true);
      // Its second rule is for the item the plan passes most often after the white base (among those it
      // does not start over from) — visits read off the check of the whole plan, which plays the best plan
      // here. Without bones that is not the first such item the plan meets.
      const whole = methodFromBest(pl);
      expect(whole.faithful).toBe(true);
      const c = checkWith(pl, 'exact', whole.method);
      if (!c.ok) throw new Error('the whole plan does not check');
      const next = plan.reached
        .filter((i) => i !== pl.start && pl.craft.lattice.isGoalIdx[i] !== 1 && plan.at(i)?.spec.currency !== 'restart')
        .sort((a, b) => c.visits[b]! - c.visits[a]!)[0]!;
      expect(ruleFor(two.method, pl.state(next), pl.frame).rule).toBe(1);
      // No item it left out is passed more often than one it took (the white base aside, which leads).
      for (const k of [2, 3, 4]) {
        const got = firstMoves(pl, plan, k);
        const took = new Set(got.items);
        const least = Math.min(...got.items.filter((i) => i !== pl.start).map((i) => c.visits[i]!));
        const left = plan.reached.filter((i) => !took.has(i) && pl.craft.lattice.isGoalIdx[i] !== 1
          && plan.at(i)?.spec.currency !== 'restart');
        for (const i of left) expect(c.visits[i]!, `item ${i} with ${k} rules`).toBeLessThanOrEqual(least * (1 + 1e-9));
      }
    },
  );

  it('on a free base, still says what to do on the white base: a start over there ties on cost but goes nowhere', () => {
    const free = player([any('Wands/IncreasedMana'), any('Wands/Intelligence')], { ...TIGHT, restartCost: 0 });
    const got = prefillFromBest(free, { ruleCap: 0 });
    if (got.kind !== 'first-moves') throw new Error('filled in whole over the cap');
    expect(got.method.rules[0]).toMatchObject({ when: [{ kind: 'rarity', is: 'normal' }], move: { currency: 'transmute' } });
  });

  it('a plan no rules can say exactly is never filled in whole, however short', () => {
    // Spell Damage, or its Essence, fills the second slot: two of the plan's items read alike to every rule.
    const twin = player([
      any('Wands/IncreasedMana', 0), any('Wands/WeaponSpellDamage', 1), any('Wands/Intelligence', 2),
      { ...any('Wands/Essence_WeaponCasterDamagePrefix', 1), essenceTwin: true },
    ], TIGHT);
    const whole = methodFromBest(twin);
    expect(whole.faithful).toBe(false);
    expect(whole.after.rules).toBeLessThanOrEqual(RULE_CAP);
    const got = prefillFromBest(twin);
    if (got.kind !== 'first-moves') throw new Error('filled in a plan it cannot say exactly');
    expect(got.why).toBe('in-part');
    expect(got.method.rules.length).toBeLessThanOrEqual(FIRST_MOVES_MAX);
  });
});
