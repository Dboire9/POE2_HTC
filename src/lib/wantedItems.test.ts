import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { NO_SPARE } from '../../packages/optimizer/src/slots.ts';
import { craftWantedItem } from './importItem';
import {
  closestWanted, forgetWanted, getWanted, MAX_WANTED, reloadWanted, saveWanted, standingOf, WANTED_STORAGE_KEY, wantedFrom, wantedIn, wantedKey,
  type WantedItem,
} from './wantedItems';
import { defaultWorkspace, getWorkspace, setWorkspace } from './workspace';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const LIFE = 'Rings/IncreasedLife';
const MANA = 'Rings/IncreasedMana';
const [FIRE, COLD, LIGHTNING] = ['Rings/FireResistance', 'Rings/ColdResistance', 'Rings/LightningResistance'] as const;
const at = (modId: string, tierDisplay = 1) => ({ modId, tierDisplay });
const want = (over: Partial<WantedItem> = {}): WantedItem => ({
  baseId: 'Rings', level: 82, targets: [at(LIFE, 3), at(MANA, 3), at(FIRE, 3)], runes: [], spare: NO_SPARE, othersOk: false, ...over,
});
const drop = (prefixes: ReturnType<typeof at>[], suffixes: ReturnType<typeof at>[] = [], level = 82) =>
  ({ baseId: 'Rings', level, rarity: 'rare' as const, prefixes, suffixes });

beforeEach(() => { localStorage.clear(); reloadWanted(); setWorkspace(defaultWorkspace()); });

describe('the saved list', () => {
  it('keeps what is saved for the next visit, newest first, and once', () => {
    saveWanted(want());
    saveWanted(want({ targets: [at(LIFE)] }));
    // The same item, its modifiers in another order and at another item level: replaced, not added.
    saveWanted(want({ level: 80, targets: [at(FIRE, 3), at(LIFE, 3), at(MANA, 3)] }));
    reloadWanted();
    expect(getWanted().map((w) => [w.level, w.targets.length])).toEqual([[80, 3], [82, 1]]);
    forgetWanted(wantedKey(want()));
    reloadWanted();
    expect(getWanted()).toEqual([want({ targets: [at(LIFE)] })]);
  });

  it('tells apart one tier, one choice, one free place', () => {
    const slot = (n: number) => [at(LIFE, 3), { ...at(FIRE, 3), slot: n }, { ...at(COLD, 3), slot: n }];
    expect(wantedKey(want({ targets: slot(0) }))).toBe(wantedKey(want({ targets: slot(5) })));
    const others = [want(), want({ targets: [at(LIFE, 2), at(MANA, 3), at(FIRE, 3)] }), want({ targets: slot(0) }),
      want({ targets: [at(LIFE, 3), at(FIRE, 3), at(COLD, 3)] }), want({ othersOk: true }), want({ spare: { prefixes: 1, suffixes: 0 } }), want({ runes: ['x'] })];
    expect(new Set(others.map(wantedKey)).size).toBe(others.length);
  });

  it('reads past anything that is not one, and never throws', () => {
    for (const bad of ['', '{', 'null', '7', '{"a":1}', '[null,1,"x",{},{"baseId":"Rings"},{"baseId":3,"targets":[]},{"baseId":"Rings","targets":[{"modId":4,"tierDisplay":1}]}]']) {
      localStorage.setItem(WANTED_STORAGE_KEY, bad);
      reloadWanted();
      expect(getWanted()).toEqual([]);
    }
    localStorage.setItem(WANTED_STORAGE_KEY, JSON.stringify([
      { baseId: 'Rings', level: 1e9, targets: [at(LIFE), { modId: MANA, tierDisplay: 'x' }, { ...at(FIRE), slot: -1 }], runes: 'no', spare: { prefixes: 99 }, othersOk: 'yes' },
    ]));
    reloadWanted();
    expect(getWanted()).toEqual([want({ targets: [at(LIFE), at(FIRE)] })]);
  });

  it('holds so many and no more, and works where the browser refuses to keep it', () => {
    for (let i = 0; i < MAX_WANTED + 5; i++) saveWanted(want({ runes: [`r${i}`] }));
    expect(getWanted()).toHaveLength(MAX_WANTED);
    expect(getWanted()[0]!.runes).toEqual([`r${MAX_WANTED + 4}`]);
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    try { saveWanted(want()); } finally { refuse.mockRestore(); }
    expect(getWanted()[0]).toEqual(want());
  });

  it('leaves out what this patch does not have, and carries a renamed base over', () => {
    const list = [want({ targets: [at(LIFE), at('Rings/Gone')] }), want({ targets: [at('Rings/Gone')] }), want({ baseId: 'Nothing' })];
    expect(wantedIn(list, data).map((w) => w.wanted.targets)).toEqual([[at(LIFE)]]);
    const was = [...data.renamedBases!.keys()][0]!;
    expect(data.bases.has(was)).toBe(false);
    const kept = wantedIn([want({ baseId: was })], data);
    expect(kept).toHaveLength(1);
    expect(data.bases.has(kept[0]!.wanted.baseId)).toBe(true);
    // Under the key it was saved with, so it can still be taken off the list.
    expect(kept[0]!.key).toBe(wantedKey(want({ baseId: was })));
  });
});

describe('how close a drop is', () => {
  it('counts a modifier at the tier asked or better, and says which need a better one', () => {
    const s = standingOf(want(), drop([at(LIFE, 3), at(MANA, 4)]), data);
    expect(s).toEqual({ have: 1, places: [
      { words: 'maximum Life', state: 'have' }, { words: 'maximum Mana', state: 'reroll' }, { words: 'Fire Resistance', state: 'add' }] });
    expect(standingOf(want(), drop([at(LIFE, 1), at(MANA, 3)], [at(FIRE, 2)]), data).have).toBe(3);
  });

  it('counts a place any of several fills as one', () => {
    const any = want({ targets: [at(LIFE, 3), ...[FIRE, COLD, LIGHTNING].map((m) => ({ ...at(m, 3), slot: 0 }))] });
    expect(standingOf(any, drop([], [at(COLD, 2)]), data)).toEqual({ have: 1, places: [
      { words: 'maximum Life', state: 'add' }, { words: 'Any elemental resistance', state: 'have' }] });
    const two = want({ targets: [{ ...at(FIRE, 3), slot: 1 }, { ...at(COLD, 3), slot: 1 }] });
    expect(standingOf(two, drop([], [at(FIRE, 8)]), data).places).toEqual([{ words: 'Fire Resistance or Cold Resistance', state: 'reroll' }]);
  });

  it('fills the two places of a choice asked twice with two modifiers', () => {
    const two = want({ targets: [0, 1].flatMap((slot) => [FIRE, COLD, LIGHTNING].map((m) => ({ ...at(m, 3), slot }))) });
    const states = (...suffixes: ReturnType<typeof at>[]) => standingOf(two, drop([], suffixes), data).places.map((p) => p.state);
    expect(states(at(COLD, 2))).toEqual(['have', 'add']);
    expect(states(at(COLD, 6), at(FIRE, 1))).toEqual(['have', 'reroll']);
    expect(states(at(COLD, 2), at(LIGHTNING, 3))).toEqual(['have', 'have']);
    expect(wantedKey(two)).not.toBe(wantedKey({ ...two, targets: two.targets.slice(0, 3) }));
  });

  it('says the item level it is short of, for what is still to come only', () => {
    const best = data.mods.get(LIFE)!.tiers.at(-1)!.ilvl;
    const top = want({ targets: [at(LIFE)] });
    expect(best).toBeGreaterThan(40);
    expect(standingOf(top, drop([], [], best - 1), data).needsLevel).toBe(best);
    expect(standingOf(top, drop([], [], best), data).needsLevel).toBeUndefined();
    expect(standingOf(top, drop([at(LIFE)], [], best - 1), data).needsLevel).toBeUndefined();
    // Where either of two would do, the lower of their two levels is enough.
    const low = data.mods.get(MANA)!.tiers[0]!.ilvl;
    const either = want({ targets: [{ ...at(LIFE), slot: 0 }, { ...at(MANA, data.mods.get(MANA)!.tiers.length), slot: 0 }] });
    expect(low).toBeLessThan(best);
    expect(standingOf(either, drop([], [], best - 1), data).needsLevel).toBeUndefined();
  });

  it('lists the wanted items of its base, the closest first', () => {
    const list = wantedIn([
      want({ targets: [at(FIRE), at(COLD)] }), want({ targets: [at(LIFE, 9), at(COLD), at(FIRE)] }), want({ targets: [at(LIFE, 9), at(MANA, 9), at(FIRE)] }),
      want({ targets: [at(LIFE, 9), at(COLD)] }), want({ targets: [at(LIFE, 9), at(MANA)] }), want({ baseId: 'Amulets', targets: [at('Amulets/IncreasedLife')] }),
    ], data);
    const close = closestWanted(list, drop([at(LIFE, 5), at(MANA, 5)]), data);
    expect(close.map((c) => [c.standing.have, c.standing.places.length, c.standing.places.filter((p) => p.state === 'reroll').length]))
      .toEqual([[2, 3, 0], [1, 2, 0], [1, 3, 0], [1, 2, 1], [0, 2, 0]]);
  });
});

describe('planning one', () => {
  it('puts the drop and the wanted item on the tab together, and nothing of the craft before', () => {
    const w = defaultWorkspace();
    setWorkspace({ ...w, mode: 'plan', item: { ...w.item, baseId: 'Rings', target: [at(COLD)], another: '50', rareOnly: true, spare: { prefixes: 1, suffixes: 0 }, subMode: 'check' } });
    craftWantedItem(want({ runes: ['a', 'b'], othersOk: true }), { ...drop([at(LIFE, 5)], [], 79), runes: ['b'] });
    const { mode, item } = getWorkspace();
    expect(mode).toBe('item');
    expect(item).toMatchObject({ baseId: 'Rings', level: 79, prefixes: [at(LIFE, 5)], suffixes: [], target: want().targets, runes: ['b', 'a'],
      othersOk: true, spare: NO_SPARE, rareOnly: false, another: '', subMode: 'plan' });
  });

  it('keeps the item on the tab where none is given, unless it is of another base', () => {
    craftWantedItem(want(), drop([at(LIFE, 5)]));
    craftWantedItem(want({ targets: [at(MANA)] }));
    expect(getWorkspace().item).toMatchObject({ prefixes: [at(LIFE, 5)], target: [at(MANA)] });
    craftWantedItem(want({ baseId: 'Amulets', level: 75, targets: [at('Amulets/IncreasedLife')] }));
    expect(getWorkspace().item).toMatchObject({ baseId: 'Amulets', level: 75, prefixes: [], suffixes: [] });
  });

  it('reads an item as something to want, at the tiers it is rolled', () => {
    expect(wantedFrom(drop([at(LIFE, 2)], [at(FIRE, 4)]))).toEqual(want({ targets: [at(LIFE, 2), at(FIRE, 4)] }));
  });
});
