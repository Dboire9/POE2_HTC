import { describe, expect, it } from 'vitest';
import { fieldsOf, type CraftNote } from '../../api/craft';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { addDays, reportOf } from './craftCountsReport';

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
    const [a, b] = [`${life!.text} (T1)`, `${mana!.text} (T1)`];
    expect(r.crafts).toBe(3);
    expect(r.bases).toEqual([{ name: 'Rings, item level 82+', count: 3 }]);
    expect(r.mods.map((m) => m.count)).toEqual([3, 3]);
    expect(r.mods.map((m) => m.name).sort()).toEqual([`Rings: ${a}`, `Rings: ${b}`].sort());
    expect(r.combinations[0]!.count).toBe(2);
    expect(r.combinations[0]!.name).toContain(' + ');
    expect(r.trouble).toHaveLength(1);
    expect(r.trouble[0]!.name).toMatch(/^ranout: Rings: .* or /);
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
    expect(r.mods[0]!.name).toBe(`Wands: ${two.text!.split('\n').join(', ')} (T1)`);
    expect(r.combinations[0]!.name).not.toContain('\n');
  });

  it('tells an Essence modifier from a rolled one of the same words', () => {
    const slots: CraftNote['slots'] = [[['Wands/Essence_IncreasedCastSpeed', 1]], [['Wands/IncreasedCastSpeed', 1]]];
    const names = reportOf(data, day(note({ base: 'Wands', slots }))).mods.map((m) => m.name).sort();
    expect(names).toEqual(['Wands: #% increased Cast Speed (Essence, T1)', 'Wands: #% increased Cast Speed (T1)']);
  });

  it('is not upset by a field it does not know', () => {
    expect(reportOf(data, { '': 1, 'craft:solved': 2, junk: 3, 'mod:': 1, 'end:plan:solved': Number.NaN }).crafts).toBe(0);
  });
});
