import { describe, expect, it } from 'vitest';
import { fieldsOf, type CraftNote } from '../../api/craft';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { craftLink } from './craftCountsLinks';
import { readTotals } from './craftCountsReport';
import { decodeWorkspace } from './workspace';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
/** What the site opens for a craft noted by the server's own code, through the page's link. */
const opened = (over: Partial<CraftNote>) => {
  const { open } = fieldsOf({
    tab: 'plan', base: 'Wands', level: 82, slots: [[['Wands/IncreasedCastSpeed', 1]]],
    outcome: 'solved', cost: '10 to 100', time: 'under 1 s', ready: false, ...over,
  });
  const [craft] = readTotals(data, { [open[0]!]: 1 }).wanted;
  const read = decodeWorkspace(new URL(craftLink(data, craft!)).searchParams.get('s')!, data)!;
  expect(read.dropped).toEqual([]);
  return read.workspace;
};

describe('a counted craft as a link to the site', () => {
  it('opens the same base, modifiers, tiers and choices, from scratch', () => {
    const { mode, lab } = opened({
      tab: 'item', base: 'Boots_str',
      slots: [[['Boots_str/MovementVelocity', 2]], [['Boots_str/FireResistance', 3], ['Boots_str/ColdResistance', 1]]],
    });
    expect(mode).toBe('plan');
    expect(lab.baseId).toBe('Boots_str');
    const at = (id: string) => lab.targets.find((t) => t.modId === `Boots_str/${id}`)!;
    expect(lab.targets).toHaveLength(3);
    expect([at('MovementVelocity'), at('FireResistance'), at('ColdResistance')].map((t) => t.tierDisplay)).toEqual([2, 3, 1]);
    // Fire OR Cold stays one place on the item.
    expect(at('FireResistance').slot).toBe(at('ColdResistance').slot);
    expect(at('FireResistance').slot).toBeDefined();
    expect(at('MovementVelocity').slot).toBeUndefined();
  });

  it('opens at the top item level of its band', () => {
    expect([100, 82, 80, 70, 20].map((level) => opened({ level }).lab.level)).toEqual([82, 82, 81, 74, 64]);
  });

  it('sockets the rune a modifier needs', () => {
    const rune = [...data.mods.values()].find((m) => m.rune === 'kolrs-hunt')!;
    const base = [...data.bases.values()].find((b) => b.category === 'Gloves' && rune.id.startsWith(`${b.id}/`))!;
    expect(opened({ base: base.id, slots: [[[rune.id, 1]]] }).lab.runes).toEqual(['kolrs-hunt']);
    expect(opened({}).lab.runes).toEqual([]);
  });

  it('opens an item held with what it had on it, its rune too', () => {
    const suffixes = ['FireResistance', 'ColdResistance', 'LightningResistance', 'Strength'].map((m) => [`Boots_str/${m}`, 2, m === 'Strength' ? 'f' : ''] as const);
    const { mode, item } = opened({
      tab: 'item', base: 'Boots_str', level: 70, slots: [[['Boots_str/MovementVelocity', 2]]],
      held: { rarity: 'rare', mods: [['Boots_str/IncreasedLife', 3, 'd'], ...suffixes] },
    });
    expect([mode, item.baseId, item.level, item.rarity, item.subMode]).toEqual(['item', 'Boots_str', 74, 'rare', 'plan']);
    expect(item.prefixes).toEqual([{ modId: 'Boots_str/IncreasedLife', tierDisplay: 3 }]);
    expect(item.suffixes.map((m) => [m.modId.split('/')[1], m.fractured === true]).sort()).toEqual(
      [['ColdResistance', false], ['FireResistance', false], ['LightningResistance', false], ['Strength', true]]);
    expect(item.target.map((t) => [t.modId, t.tierDisplay])).toEqual([['Boots_str/MovementVelocity', 2]]);
    expect(item.runes).toEqual(['serles-triumph']);
  });

  it('opens the Tablets tab for a tablet, whose craft no link can carry', () => {
    const { mode, lab } = opened({ tab: 'tablets' });
    expect([mode, lab.targets.length]).toEqual(['tablets', 0]);
  });
});
