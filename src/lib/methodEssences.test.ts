import { describe, expect, it } from 'vitest';
import { loadPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { Method, MoveSpec } from './engineTypes.ts';
import {
  NOT_OWNED, WHICH, boneStates, defaultMove, isMethod, methodCraftInfo, methodRequest, moveKindOf, moveKindOptions, omenOf, omenOptions, withOmen,
  type LabRequest,
} from './methodRules.ts';
import { runSolve } from './solve.ts';

// The Essence of the Abyss and the Essence that fills a free place, in a rule on the site: a Bow on the shipped data whose best plan
// plays both (random craft, seed 4, 2027-01-01).

const eng = { data: loadPatch(SHIPPED_PATCH_DIR), prices: loadFrozenPrices() };
const req: LabRequest = {
  kind: 'lab', from: { baseId: 'Bows', level: 75 }, targets: [{ modId: 'Bows/IncreasedWeaponElementalDamagePercent', tierDisplay: 4 }],
  baseCost: 49, spare: { prefixes: 1, suffixes: 0 },
};
const markov = runSolve(eng, req).markov;
const info = methodCraftInfo(eng.data, req, markov.routes);
const abyss: MoveSpec = { currency: 'abyss' };
const filler: MoveSpec = { currency: 'filler', side: 'prefix' };
const essences = (i: typeof info, current: MoveSpec = { currency: 'chaos' }): readonly { value: string; label: string }[] =>
  moveKindOptions(i, current).find((g) => g.label === 'Essences')?.options ?? [];

describe('the two Essences in a rule', () => {
  it('fills the best plan in whole, with both, and it costs the best plan', () => {
    const got = runSolve(eng, methodRequest(req, 'best', markov));
    expect(got.prefilled?.kind).toBe('whole');
    const rules = got.prefilled!.method.rules;
    expect(rules.map((r) => r.move.currency)).toEqual(expect.arrayContaining(['abyss', 'filler', 'desecrate']));
    // Which side the Mark is on does not matter here, so no rule asks.
    const bones = rules.flatMap((r) => r.when.flatMap((c) => (c.kind === 'bone' ? [c.is] : [])));
    expect(bones).toContain('mark');
    expect(bones.filter((is) => is.startsWith('mark-'))).toEqual([]);
    expect(isMethod(got.prefilled!.method)).toBe(true);
    if (!got.method?.ok) throw new Error('not checked');
    // To the solver's own rounding.
    expect(got.method.cost / markov.expectedCost).toBeCloseTo(1, 5);
  });

  it('are offered by name where the plan has them, and nowhere else', () => {
    expect(essences(info).map((o) => o.label)).toEqual(expect.arrayContaining(['Essence of the Abyss', 'Essence to fill a free prefix']));
    expect(essences(info).map((o) => o.value)).not.toContain('filler:suffix');
    const before = methodCraftInfo(eng.data, req, undefined);
    expect(essences(before)).toEqual([]);
    // A rule that has one keeps it in the list, marked.
    expect(essences(before, abyss).map((o) => o.label)).toEqual([`Essence of the Abyss${NOT_OWNED}`]);
    for (const m of [abyss, filler, { ...filler, side: 'suffix' } as MoveSpec]) expect(defaultMove(moveKindOf(m), info)).toEqual(m);
  });

  it('the Abyss takes an Omen of Crystallisation; the filler’s side is no omen', () => {
    expect(omenOptions(abyss, info).map((o) => o.label)).toContain('Omen of Sinistral Crystallisation');
    expect(withOmen(abyss, 'prefix')).toEqual({ currency: 'abyss', side: 'prefix' });
    expect(omenOptions(filler, info)).toEqual([]);
    expect(omenOf(filler)).toBe('');
    expect(withOmen(filler, '')).toEqual(filler);
  });

  it('the Mark is a reading of its own, offered only where the craft has it', () => {
    expect(boneStates(false)).toBe(WHICH);
    expect(boneStates(true).map((o) => o.value)).toEqual(['none', 'junk', 'wanted', 'mark', 'mark-prefix', 'mark-suffix']);
    const stored = (is: string, kind = 'bone'): boolean => isMethod({ rules: [{ when: [{ kind, is }], move: abyss }], otherwise: filler });
    for (const { value } of boneStates(true)) expect(stored(value)).toBe(true);
    expect(stored('mark-left')).toBe(false);
    expect(stored('mark', 'fractured')).toBe(false);
    for (const bad of [{ currency: 'filler' }, { currency: 'filler', side: 'left' }, { currency: 'abyss', side: 1 }]) expect(isMethod({ rules: [], otherwise: bad })).toBe(false);
  });

  it('says in words why a rule stops on the Mark', () => {
    const at = (...rules: [string, MoveSpec][]): Method => ({
      rules: [
        { when: [{ kind: 'rarity', is: 'normal' }], move: { currency: 'transmute', strength: 'base' } },
        { when: [{ kind: 'rarity', is: 'magic' }], move: { currency: 'regal', strength: 'base' } },
        ...rules.map(([is, move]) => ({ when: [{ kind: 'bone', is } as never], move })),
      ],
      otherwise: abyss,
    });
    const r = runSolve(eng, methodRequest(req, at(['mark', { currency: 'annul' }]), markov)).method!;
    expect(!r.ok && r.stop.message).toMatch(/^Rule 3 says Annul, but the item carries the Mark of the Abyssal Lord, and the true cost only plays a Preserved bone there/);
  });
});
