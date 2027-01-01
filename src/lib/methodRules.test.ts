import { modWords } from './modWords';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { Method, MoveSpec, TargetInput } from './engineTypes.ts';
import {
  NOT_OWNED, bossOptions, defaultMove, emptyMethod, gradeOptions, isMethod, catalystOptions, markOptions, methodCraftInfo, methodRequest, methodSig,
  moveKindOptions, omenOptions, orbOffered, readMethod, slotStates, subjectOptions, withCatalyst, withOrb, writeMethod, type LabRequest, type MethodCraftInfo,
} from './methodRules.ts';
import { runSolve } from './solve.ts';

// The editor's side of "Check my method": what a rule may say on a craft, the request a check sends, and
// where a method is kept. The checking itself is markovMethod.test.ts and methodCheck.test.ts.

const data = loadPatch('data/patches/0.5.0');
const eng = { data, prices: loadFrozenPrices() };
const any = (id: string, slot?: number): TargetInput => {
  const m = data.mods.get(id)!;
  return { modId: id, tierDisplay: m.tiers.length, ...(slot === undefined ? {} : { slot }) };
};
const textOf = (id: string): string => data.mods.get(id)?.text ?? id;
const targets = [any('Wands/IncreasedMana'), any('Wands/WeaponSpellDamage'), any('Wands/Intelligence')];
const req: LabRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, baseCost: 1 };
const lab = runSolve(eng, req);

const options = (groups: ReturnType<typeof moveKindOptions>): string[] => groups.flatMap((g) => g.options.map((o) => o.value));
const withExcluded = (excluded: string[]): MethodCraftInfo => methodCraftInfo(data, { ...req, excluded }, lab.markov.routes);

beforeEach(() => localStorage.clear());

describe('what a rule can name on a craft', () => {
  it('numbers the two rows of a choice asked twice, and offers its Essence once', () => {
    const pair = [any('Wands/WeaponSpellDamage', 0), any('Wands/IncreasedMana', 0), any('Wands/Intelligence'), any('Wands/IncreasedMana', 3), any('Wands/WeaponSpellDamage', 3)];
    const info = methodCraftInfo(data, { ...req, targets: pair }, undefined);
    const name = `${modWords(textOf('Wands/WeaponSpellDamage'))} or ${modWords(textOf('Wands/IncreasedMana'))}`;
    expect(info.slots.map((s) => s.name)).toEqual([`${name} (1 of 2)`, modWords(textOf('Wands/Intelligence')), expect.stringMatching(/ \(2 of 2\)$/) as string]);
    const twin = [any('Wands/WeaponSpellDamage', 0), any('Wands/Essence_WeaponCasterDamagePrefix', 0)];
    const both = methodCraftInfo(data, { ...req, targets: [...twin, ...twin.map((t) => ({ ...t, slot: 1 }))] }, undefined);
    expect(both.slots.map((s) => s.essence)).toEqual(['Wands/Essence_WeaponCasterDamagePrefix', undefined]);
  });

  it('names each slot by its targets, in the order the solve numbers them, and reads the craft off the solve', () => {
    const info = methodCraftInfo(data, req, lab.markov.routes);
    expect(info.slots.map((s) => s.name)).toEqual(targets.map((t) => modWords(textOf(t.modId))));
    expect(info.canRestart).toBe(true);
    expect(info.policy).toBeUndefined();
    // Spell Damage's Essence twin is a position of its slot in the solve, so an Essence is a move for it.
    expect(info.slots.map((s) => s.essence)).toEqual([undefined, 'Wands/Essence_WeaponCasterDamagePrefix', undefined]);
    expect(options(moveKindOptions(info, { currency: 'chaos' }))).toContain('essence:1');
    // Bones are priced on this sheet, so the solve's states carry the Desecration flag.
    expect(info.desecration).toBe(true);
    expect(options(moveKindOptions(info, { currency: 'chaos' }))).toContain('desecrate');
  });

  it('names a slot of alternatives "A or B", once, as the graph names a position', () => {
    const two = [any('Wands/IncreasedMana', 7), any('Wands/WeaponSpellDamage'), any('Wands/WeaponSpellDamageAndMana', 7)];
    const info = methodCraftInfo(data, { ...req, targets: two }, undefined);
    expect(info.slots.map((s) => s.name)).toEqual([
      `${modWords(textOf('Wands/IncreasedMana'))} or ${modWords(textOf('Wands/WeaponSpellDamageAndMana'))}`, modWords(textOf('Wands/WeaponSpellDamage')),
    ]);
  });

  it('a carved craft cannot start over, so neither can a rule', () => {
    const info = methodCraftInfo(data, { ...req, from: { item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [], suffixes: [] } } }, undefined);
    expect(info.canRestart).toBe(false);
    expect(options(moveKindOptions(info, { currency: 'chaos' }))).not.toContain('restart');
    expect(emptyMethod(info).otherwise).toEqual({ currency: 'chaos' });
  });

  it('offers only the currencies the solve ran with', () => {
    const all = withExcluded([]);
    expect(options(moveKindOptions(all, { currency: 'chaos' }))).toEqual(expect.arrayContaining(
      ['chaos', 'exalt', 'annul', 'alchemy', 'regal', 'transmute', 'augment', 'restart']));
    expect(options(moveKindOptions(withExcluded(['alchemy']), { currency: 'chaos' }))).not.toContain('alchemy');
    expect(defaultMove('alchemy', all)).toEqual({ currency: 'alchemy' });
    const noRegal = withExcluded(['regal', 'regal_greater', 'regal_perfect', 'annul']);
    expect(options(moveKindOptions(noRegal, { currency: 'chaos' }))).not.toContain('regal');
    expect(options(moveKindOptions(noRegal, { currency: 'chaos' }))).not.toContain('annul');
    // A strength the player lacks is not offered; the others are.
    const noPerfect = withExcluded(['exalt_perfect']);
    expect(gradeOptions({ currency: 'exalt', strength: 'base' }, noPerfect).map((o) => o.value)).toEqual(['base', 'greater']);
    // Nor an omen.
    const noSinistral = withExcluded(['OmenofSinistralExaltation']);
    expect(omenOptions({ currency: 'exalt', strength: 'base' }, noSinistral).map((o) => o.value)).toEqual(['', 'suffix']);
    expect(omenOptions({ currency: 'annul' }, all).map((o) => o.value)).toEqual(['', 'prefix', 'suffix', 'light']);
    expect(omenOptions({ currency: 'chaos' }, all).map((o) => o.label)).toEqual(['no side omen', 'Omen of Sinistral Erasure', 'Omen of Dextral Erasure']);
  });

  it('keeps a rule’s own choice listed, marked, rather than silently changing it', () => {
    const noRegal = withExcluded(['regal', 'regal_greater', 'regal_perfect']);
    const regal: MoveSpec = { currency: 'regal', strength: 'greater' };
    expect(options(moveKindOptions(noRegal, regal))).toContain('regal');
    expect(gradeOptions(regal, noRegal)).toEqual([{ value: 'greater', label: `Greater${NOT_OWNED}` }]);
  });

  it('offers boss omens only on a base that takes one', () => {
    const info = methodCraftInfo(data, req, lab.markov.routes);
    expect(bossOptions({ currency: 'desecrate' }, info).map((o) => o.value)).toEqual(['', 'blackblooded', 'liege', 'sovereign']);
    expect(bossOptions({ currency: 'desecrate' }, { ...info, boss: false })).toEqual([]);
  });
});

describe('catalysts on an Exalt', () => {
  const ring: LabRequest = { ...req, from: { baseId: 'Rings', level: 82 }, targets: [any('Rings/IncreasedLife'), any('Rings/FireResistance')] };
  const exalt: MoveSpec = { currency: 'exalt', strength: 'base', side: 'prefix' };
  const named = (i: MethodCraftInfo, m: MoveSpec = exalt): string[] => catalystOptions(m, i).map((o) => o.label);

  it('are offered for what is wanted on a Ring or an Amulet, by name, and only those the player has', () => {
    const info = methodCraftInfo(data, ring, undefined);
    expect(named(info)).toEqual(['no catalyst', 'with Flesh Catalysts', 'with Xoph’s Catalysts']);
    expect(named(info, { currency: 'chaos' })).toEqual([]);
    expect(named(withExcluded([]))).toEqual([]); // a Wand
    const less = methodCraftInfo(data, { ...ring, excluded: ['catalyst_fire'] }, undefined);
    expect(named(less)).toEqual(['no catalyst', 'with Flesh Catalysts']);
    // A rule's own choice stays listed, marked.
    expect(named(less, { ...exalt, catalyst: 'fire' })).toContain(`with Xoph’s Catalysts${NOT_OWNED}`);
    expect(named(methodCraftInfo(data, { ...ring, excluded: ['OmenofCatalysingExaltation'] }, undefined))).toEqual([]);
  });

  it('keep the side omen, come off again, and are part of a stored rule', () => {
    const on = withCatalyst(exalt, 'life');
    expect(on).toEqual({ ...exalt, catalyst: 'life' });
    expect(withCatalyst(on, '')).toEqual(exalt);
    expect(isMethod({ rules: [], otherwise: on })).toBe(true);
    expect(isMethod({ rules: [], otherwise: { ...on, catalyst: 'luck' } })).toBe(false);
  });
});

describe('the currencies that fracture a modifier', () => {
  const info = withExcluded([]);
  const subjects = (i: MethodCraftInfo): string[] => subjectOptions(i).flatMap((g) => g.options.map((o) => o.value));

  it('are offered on gear, by the names they are sold under, a basic Forgemark up to its item level', () => {
    expect(options(moveKindOptions(info, { currency: 'chaos' }))).toEqual(expect.arrayContaining(['fracture', 'forgemark']));
    expect(subjects(info)).toContain('fractured');
    expect(slotStates(true).map((o) => o.value)).toContain('fractured');
    expect(slotStates(false).map((o) => o.value)).not.toContain('fractured');
    const m = defaultMove('forgemark', info);
    expect(m).toEqual({ currency: 'forgemark', strength: 'greater', marks: ['prefix'] });
    expect(gradeOptions(m, info).map((o) => o.label)).toEqual(['Sanguine Iron', 'Sovereign Iron']);
    const low = methodCraftInfo(data, { ...req, from: { baseId: 'Wands', level: 64 } }, undefined);
    expect(defaultMove('forgemark', low)).toMatchObject({ strength: 'base' });
    expect(markOptions(info).map((o) => o.label)).toEqual(['a prefix you did not ask for', 'a suffix you did not ask for', 'the desecrated modifier',
      ...info.slots.map((s) => `what blocks ${s.name}`)]);
  });

  it('not on a base that takes none, nor an item that comes with a fractured modifier', () => {
    const tablet = [...data.bases.keys()].find((id) => /tablet/i.test(data.bases.get(id)!.category));
    const on = (from: LabRequest['from']): MethodCraftInfo => methodCraftInfo(data, { ...req, from }, undefined);
    const held = { baseId: 'Wands', level: 82, rarity: 'rare' as const, prefixes: [{ ...targets[0]!, fractured: true }], suffixes: [] };
    for (const i of [...(tablet ? [on({ baseId: tablet, level: 82 })] : []), on({ item: held })]) {
      expect(i.locks).toBeUndefined();
      expect(options(moveKindOptions(i, { currency: 'chaos' }))).not.toEqual(expect.arrayContaining(['fracture']));
      expect(subjects(i)).not.toContain('fractured');
    }
  });

  it('follow what the player has; a second mark comes only with the orb', () => {
    const without = withExcluded(['fracture', 'forgemark_greater']);
    expect(options(moveKindOptions(without, { currency: 'chaos' }))).not.toContain('fracture');
    const m = defaultMove('forgemark', without);
    if (m.currency !== 'forgemark') throw new Error('not a Forgemark');
    expect(m.strength).toBe('perfect');
    expect(orbOffered(m, without)).toBe(false);
    expect(orbOffered(m, info)).toBe(true);
    const both = { ...withOrb(m, true), marks: ['prefix', 2] as const };
    expect(isMethod({ rules: [], otherwise: both })).toBe(true);
    expect(withOrb(both, false)).toEqual(m);
    expect(isMethod({ rules: [], otherwise: { ...m, marks: ['prefix', 'suffix'] } })).toBe(false);
    expect(isMethod({ rules: [], otherwise: { ...m, marks: [] } })).toBe(false);
    expect(isMethod({ rules: [{ when: [{ kind: 'fractured', is: 'wanted' }, { kind: 'slot', slot: 0, is: 'fractured' }], move: { currency: 'fracture' } }], otherwise: m })).toBe(true);
  });
});

describe('a craft the panel cannot fully read', () => {
  it('offers less, and never throws — the panel has no error boundary of its own', () => {
    const stub = { mods: new Map() } as unknown as typeof data;
    const info = methodCraftInfo(stub, req, {} as never);
    expect(info.slots.map((s) => s.name)).toEqual(targets.map((t) => t.modId));
    expect(info.boss).toBe(false);
    expect(info.canRestart).toBe(true);
  });
});

describe('the request a check sends', () => {
  it('is the solve’s own craft, with its table and bound — and nothing only the solve reads', () => {
    const full: LabRequest = {
      ...req, budget: 50, want: targets, excluded: ['regal'], runes: ['r'], spare: { prefixes: 1, suffixes: 0 },
      magicCounts: true, effort: { maxMillis: 1000, maxNodes: 10 },
    };
    const method: Method = { rules: [], otherwise: { currency: 'restart' } };
    const got = methodRequest(full, method, lab.markov);
    expect(got).toEqual({
      kind: 'method', from: req.from, targets, method, baseCost: 1, excluded: ['regal'], runes: ['r'],
      spare: { prefixes: 1, suffixes: 0 }, magicCounts: true, effort: { maxMillis: 1000, maxNodes: 10 },
      best: { routes: lab.markov.routes, bound: lab.markov.bound },
    });
  });

  it('a ceiling without bones says so, so the check rebuilds the craft its table is of', () => {
    const got = methodRequest(req, emptyMethod(methodCraftInfo(data, req, lab.markov.routes)), { ...lab.markov, withoutBones: true });
    expect(got.best).toEqual({ routes: lab.markov.routes, bound: lab.markov.bound, withoutBones: true });
  });

  it('without a table, asks the check to solve the best plan itself', () => {
    const { routes: _r, ...bare } = lab.markov;
    expect(methodRequest(req, emptyMethod(methodCraftInfo(data, req, undefined)), bare)).not.toHaveProperty('best');
  });
});

describe('a method is kept per craft', () => {
  const method: Method = {
    rules: [{ when: [{ kind: 'junk', side: 'total', op: '>=', n: 2 }], move: { currency: 'restart' } }],
    otherwise: { currency: 'exalt', strength: 'greater', side: 'suffix' },
  };

  it('comes back for the same craft, whatever the exclusions, base cost or effort; another craft starts empty', () => {
    writeMethod(methodSig(req), method);
    expect(readMethod(methodSig({ ...req, excluded: ['regal'], baseCost: 3, effort: { maxMillis: 1, maxNodes: 1 } }))).toEqual(method);
    expect(readMethod(methodSig({ ...req, targets: targets.slice(1) }))).toBeUndefined();
  });

  it('keeps the twenty most recent crafts', () => {
    for (let i = 0; i < 21; i++) writeMethod(`craft ${i}`, method);
    expect(readMethod('craft 0')).toBeUndefined();
    expect(readMethod('craft 1')).toEqual(method);
    expect(readMethod('craft 20')).toEqual(method);
  });

  it('reads anything else as none, and never throws', () => {
    localStorage.setItem('poe2htc.method.v1', '{not json');
    expect(readMethod('x')).toBeUndefined();
    localStorage.setItem('poe2htc.method.v1', JSON.stringify([{ sig: 'x', method: { rules: [{ when: [{ kind: 'mood' }], move: { currency: 'chaos' } }], otherwise: { currency: 'chaos' } } }]));
    expect(readMethod('x')).toBeUndefined();
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => writeMethod('x', method)).not.toThrow();
    expect(readMethod('x')).toBeUndefined();
    get.mockRestore();
    set.mockRestore();
  });

  it('knows a method’s shape', () => {
    expect(isMethod(method)).toBe(true);
    expect(isMethod({ rules: [], otherwise: { currency: 'alchemy' } })).toBe(true);
    expect(isMethod({ rules: [], otherwise: { currency: 'whittling' } })).toBe(false);
    expect(isMethod({ rules: [{ when: [], move: { currency: 'exalt' } }], otherwise: { currency: 'chaos' } })).toBe(false);
    expect(isMethod({ rules: [{ when: [{ kind: 'junk', side: 'total', op: '>', n: 1 }], move: { currency: 'chaos' } }], otherwise: { currency: 'chaos' } })).toBe(false);
  });
});
