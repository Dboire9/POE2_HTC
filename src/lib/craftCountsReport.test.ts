import { describe, expect, it } from 'vitest';
import { fieldsOf, type CraftNote } from '../../api/craft';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { addDays, baseWords, keepDays, readKept, reportOf } from './craftCountsReport';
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

describe('the list read back from the totals', () => {
  it('adds the days up and names what players looked for', () => {
    const r = reportOf(data, addDays([day(note(), note()), day(note({ outcome: 'ranout', cost: 'none', slots: [[[life!.id, 1], [mana!.id, 1]]] }))]));
    const [a, b] = [`${modWords(life!.text!)} (T1)`, `${modWords(mana!.text!)} (T1)`];
    expect(r.crafts).toBe(3);
    expect(r.bases).toEqual([{ name: 'Rings', count: 3, on: 'item level 82+' }]);
    expect(r.mods.map((m) => m.count)).toEqual([3, 3]);
    expect(r.mods.map((m) => m.name).sort()).toEqual([a, b].sort());
    expect(r.mods.every((m) => m.on === 'Rings')).toBe(true);
    expect(r.combinations[0]!.count).toBe(2);
    expect(r.combinations[0]!.name).toContain(' + ');
    expect(r.trouble).toHaveLength(1);
    expect(r.trouble[0]!.name).toMatch(/^ranout: .* or /);
    expect(r.unknown).toBe(0);
  });

  it('keeps ready-made crafts out of every list', () => {
    const r = reportOf(data, day(note({ ready: true })));
    expect(r).toMatchObject({ crafts: 0, ready: 1, bases: [], mods: [], combinations: [], tabs: [] });
  });

  it('leaves out what is not in the data, and says how much', () => {
    const r = reportOf(data, day(
      note({ base: 'FakeBase', slots: [[['FakeBase/BuyGold', 1]]] }), note({ slots: [[[life!.id, 29]]] }),
    ));
    expect(r.mods).toEqual([]);
    expect(r.combinations).toEqual([]);
    expect(r.unknown).toBe(5); // the base, two modifiers, two crafts
  });

  it('keeps a modifier of two lines on one row', () => {
    const two = [...data.mods.values()].find((m) => m.id.startsWith('Wands/') && m.source === 'normal' && m.text?.includes('\n'))!;
    const r = reportOf(data, day(note({ base: 'Wands', slots: [[[two.id, 1]]] })));
    expect(r.mods[0]!.name).toBe(`${two.text!.split('\n').map(modWords).join(' and ')} (T1)`);
    expect(r.combinations[0]).toMatchObject({ on: 'Wands', count: 1 });
  });

  it('tells an Essence modifier from a rolled one of the same words', () => {
    const slots: CraftNote['slots'] = [[['Wands/Essence_IncreasedCastSpeed', 1]], [['Wands/IncreasedCastSpeed', 1]]];
    const names = reportOf(data, day(note({ base: 'Wands', slots }))).mods.map((m) => m.name).sort();
    expect(names).toEqual(['increased Cast Speed (Essence, T1)', 'increased Cast Speed (T1)']);
  });

  it('is not upset by a field it does not know', () => {
    expect(reportOf(data, { '': 1, 'craft:solved': 2, junk: 3, 'mod:': 1, 'end:plan:solved': Number.NaN }).crafts).toBe(0);
  });
});

describe('a base in words', () => {
  it('says what a split base is split by, and leaves no code in any', () => {
    expect(baseWords('Boots_dex_int')).toBe('Boots, Evasion and Energy Shield');
    expect(baseWords('OneHand_Maces')).toBe('One Hand Maces');
    expect(baseWords('Tablets_abyss')).toBe('Tablets, Abyss');
    for (const id of data.bases.keys()) expect(baseWords(id), id).toMatch(/^[A-Z][A-Za-z ,]+$/);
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
