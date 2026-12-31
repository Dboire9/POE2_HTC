import { describe, expect, it } from 'vitest';
import { fieldsOf, type CraftNote } from '../../api/craft';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { addDays, baseWords, keepDays, readKept, readTotals } from './craftCountsReport';
import { modWords } from './modWords';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const [life, mana] = [...data.mods.values()].filter((m) => m.id.startsWith('Rings/')).slice(0, 2);
const note = (over: Partial<CraftNote> = {}): CraftNote => ({
  tab: 'plan', base: 'Rings', level: 82, slots: [[[life!.id, 1]], [[mana!.id, 1]]],
  outcome: 'solved', cost: '10 to 100', time: 'under 1 s', ready: false, ...over,
});
const day = (...notes: CraftNote[]): Record<string, number> => addDays(notes.map((n) => {
  const { fixed, open } = fieldsOf(n);
  return Object.fromEntries([...fixed, ...open].map((f) => [f, 1]));
}));

const labels = (d: Record<string, number>): string[] => readTotals(data, d).wanted.flatMap((c) => c.slots.flat().map((m) => m.label)).sort();

describe('the crafts read back from the totals', () => {
  it('adds the days up and names what players looked for', () => {
    const t = readTotals(data, addDays([day(note(), note()), day(note({ tab: 'item', outcome: 'ranout', cost: 'none', slots: [[[life!.id, 1], [mana!.id, 1]]] }))]));
    const [a, b] = [`${modWords(life!.text!)} (T1)`, `${modWords(mana!.text!)} (T1)`];
    expect(t).toMatchObject({ crafts: 3, unknown: 0, uses: [] });
    expect(t.bases.map((b) => [b.base, b.band, b.count])).toEqual([['Rings', '82+', 2], ['Rings', '82+', 1]]);
    const [solved, ranout] = ['solved', 'ranout'].map((o) => t.wanted.find((c) => c.outcome === o)!);
    expect(solved).toMatchObject({ base: 'Rings', count: 2 });
    expect(solved!.slots.map((s) => s.map((m) => m.label)).sort()).toEqual([[a], [b]].sort());
    expect(ranout!.count).toBe(1);
    expect(ranout!.slots).toHaveLength(1);
    expect(ranout!.slots[0]!.map((m) => m.label).sort()).toEqual([a, b].sort());
    expect(solved).toMatchObject({ tab: 'plan', band: '82+', cost: '10 to 100', time: 'under 1 s' });
    expect(ranout).toMatchObject({ tab: 'item', cost: 'none' });
    expect(t.runs).toEqual(t.wanted);
    expect(new Map(solved!.slots.flat().map((m) => [m.id, m.side]))).toEqual(new Map([[life!.id, life!.type], [mana!.id, mana!.type]]));
    expect(t.ends.reduce((n, e) => n + e.count, 0)).toBe(3);
    expect(t.sizes.reduce((n, e) => n + e.count, 0)).toBe(3);
  });

  it('reads the first day’s totals too, which kept a craft’s cost and time apart from it', () => {
    const t = readTotals(data, { 'end:plan:solved': 2, 'size:none:under 1 s': 2, 'base:Rings:82+': 2, [`mod:${life!.id}@1`]: 2, [`craft:solved:Rings:${life!.id.slice(6)}@1`]: 2, 'use:along': 3 });
    expect(t).toMatchObject({ crafts: 2, unknown: 0, runs: [], bases: [{ base: 'Rings', band: '82+', count: 2 }], uses: [{ use: 'along', count: 3 }] });
    expect(t.wanted).toHaveLength(1);
    expect(t.wanted[0]).toMatchObject({ base: 'Rings', outcome: 'solved', count: 2 });
    expect(t.wanted[0]!.cost).toBeUndefined();
  });

  it('reads ready-made crafts apart, by themselves', () => {
    const both = day(note(), note({ ready: true }), note({ ready: true, base: 'Wands', slots: [[['Wands/IncreasedCastSpeed', 1]]] }));
    expect(readTotals(data, both)).toEqual(readTotals(data, day(note())));
    const ready = readTotals(data, both, true);
    expect(ready.crafts).toBe(2);
    expect(ready.wanted.map((c) => c.base).sort()).toEqual(['Rings', 'Wands']);
  });

  it('leaves out what is not in the data, and says how many crafts', () => {
    const t = readTotals(data, day(
      note({ base: 'FakeBase', slots: [[['FakeBase/BuyGold', 1]]] }), note({ slots: [[[life!.id, 29]]] }),
    ));
    expect(t).toMatchObject({ crafts: 2, unknown: 2, wanted: [] });
    expect(t.bases.map((b) => b.base)).toEqual(['Rings']);
    expect(t.runs).toEqual([]);
  });

  it('reads the item a craft started from, and leaves out one with a modifier that is not in the data', () => {
    const held = (id: string): CraftNote['held'] => ({ rarity: 'magic', mods: [[id, 2, 'fd'], ['Wands/IncreasedMana', 1, '']] });
    const good = readTotals(data, day(note({ tab: 'item', base: 'Wands', slots: [[['Wands/IncreasedCastSpeed', 1]]], held: held('Wands/WandMoreSpellDamage') })));
    const [c] = good.wanted;
    expect(c!.slots[0]![0]!.id).toBe('Wands/IncreasedCastSpeed');
    expect(c!.held!.rarity).toBe('magic');
    expect(c!.held!.mods.map((m) => [m.id, m.tier, m.fractured, m.desecrated])).toEqual([['Wands/IncreasedMana', 1, false, false], ['Wands/WandMoreSpellDamage', 2, true, true]]);
    const bad = readTotals(data, day(note({ tab: 'item', base: 'Wands', slots: [[['Wands/IncreasedCastSpeed', 1]]], held: held('Wands/Invented') })));
    expect([bad.wanted.length, bad.unknown]).toEqual([0, 1]);
  });

  it('keeps a modifier of two lines in one name', () => {
    const two = [...data.mods.values()].find((m) => m.id.startsWith('Wands/') && m.source === 'normal' && m.text?.includes('\n'))!;
    expect(labels(day(note({ base: 'Wands', slots: [[[two.id, 1]]] })))).toEqual([`${two.text!.split('\n').map(modWords).join(' and ')} (T1)`]);
  });

  it('tells an Essence modifier from a rolled one of the same words', () => {
    const slots: CraftNote['slots'] = [[['Wands/Essence_IncreasedCastSpeed', 1]], [['Wands/IncreasedCastSpeed', 1]]];
    expect(labels(day(note({ base: 'Wands', slots })))).toEqual(['increased Cast Speed (Essence, T1)', 'increased Cast Speed (T1)']);
  });

  it('is not upset by a field it does not know', () => {
    const t = readTotals(data, { '': 1, 'craft:solved': 2, junk: 3, 'mod:': 1, 'ask:': 1, 'ask:plan:Rings:82+:solved': 1, 'end:plan:solved': Number.NaN });
    expect(t).toMatchObject({ crafts: 0, wanted: [], runs: [] });
  });
});

describe('a base in words', () => {
  it('says what a split base is split by, and leaves no code in any', () => {
    expect(baseWords('Boots_dex_int')).toBe('Boots, Evasion and Energy Shield');
    expect(baseWords('OneHand_Maces')).toBe('One Hand Maces');
    expect(baseWords('Tablets_abyss')).toBe('Tablets, Abyss');
    expect(baseWords('Amulets_p5s1')).toBe('Amulets, 5 prefixes and 1 suffix');
    for (const id of data.bases.keys()) expect(baseWords(id), id).toMatch(/^[A-Z][A-Za-z ,]+( and \d suffix(es)?)?$|^[A-Z][a-z]+, \d prefix(es)? and \d suffix(es)?$/);
    expect(new Set([...data.bases.keys()].map(baseWords)).size).toBe(data.bases.size);
  });
});

describe('the days kept on disk', () => {
  const [a, b] = [day(note()), day(note(), note())];

  it('takes full days with a count, and keeps one the store has dropped', () => {
    const kept = keepDays({ '2026-09-01': a }, { '2026-12-23': {}, '2026-12-24': b, '2026-12-25': a }, '2026-12-25');
    expect(kept).toEqual({ '2026-09-01': a, '2026-12-24': b });
    // Nor does an empty answer wipe a day already read.
    expect(keepDays(kept, { '2026-09-01': {}, '2026-12-24': {} }, '2026-12-25')).toEqual(kept);
  });

  it('reads back what it wrote, and refuses a file that is not one', () => {
    expect(readKept(JSON.stringify({ '2026-12-24': a }))).toEqual({ '2026-12-24': a });
    for (const bad of ['', '[]', 'null', '{"x":{}}', '{"2026-12-24":{"end":"3"}}', '{"2026-12-24":null}']) expect(readKept(bad), bad).toBeNull();
  });
});
