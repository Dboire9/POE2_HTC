import { describe, expect, it } from 'vitest';
import { foldRepeats, goalMasksOf } from './repeats.ts';
import { expandSlots } from './slots.ts';
import type { TierTarget } from './optimize.ts';

const t = (modId: string, slot?: number, minTierIndex = 0): TierTarget => ({ modId, minTierIndex, ...(slot === undefined ? {} : { slot }) });
const three = (slot: number): TierTarget[] => ['f', 'c', 'l'].map((m) => t(m, slot));

describe('foldRepeats', () => {
  it('keeps one of two slots asking the same choice, and says it needs two', () => {
    const r = foldRepeats([t('life'), ...three(1), t('mana'), ...three(4)]);
    expect(r.targets.map((x) => x.modId)).toEqual(['life', 'f', 'c', 'l', 'mana']);
    expect(r.needs).toEqual([1, 2, 1]);
    expect(r.slotOf).toEqual([0, 1, 2, 1]);
  });

  it('reads the same choice in another order, and not one at another tier or with another modifier', () => {
    expect(foldRepeats([...three(1), ...three(2).reverse()]).needs).toEqual([2]);
    expect(foldRepeats([...three(1), t('f', 2, 1), t('c', 2), t('l', 2)]).needs).toEqual([1, 1]);
    expect(foldRepeats([...three(1), t('f', 2), t('c', 2)]).needs).toEqual([1, 1]);
  });

  it('gives the list back as it is where nothing repeats, one modifier asked twice included', () => {
    const list = [t('a'), t('a'), ...three(1)];
    expect(foldRepeats(list).targets).toBe(list);
  });
});

describe('goalMasksOf', () => {
  it('is touched everywhere exactly when enough of the choices are', () => {
    for (const [m, need] of [[3, 1], [3, 2], [3, 3], [4, 2], [4, 3], [1, 1]] as const) {
      const choices = Array.from({ length: m }, (_, i) => 1 << i);
      const masks = goalMasksOf(choices, need);
      for (let held = 0; held < 1 << m; held++) {
        const count = choices.filter((c) => (held & c) !== 0).length;
        expect(masks.every((x) => (x & held) !== 0), `${count} of ${m}, needing ${need}`).toBe(count >= need);
      }
    }
  });

  it('counts a modifier and its Essence once', () => {
    const masks = goalMasksOf([0b001_001, 0b010_010, 0b100_100], 2);
    expect(masks.every((x) => (x & 0b001_001) !== 0)).toBe(false);
    expect(masks.every((x) => (x & 0b010_001) !== 0)).toBe(true);
  });
});

describe('expandSlots of a choice asked twice', () => {
  const ids = (list: TierTarget[]): string[] => expandSlots(list).map((c) => c.map((x) => x.modId).sort().join('+')).sort();
  it('gives every pair once, and no modifier twice', () => {
    expect(ids([...three(1), ...three(2)])).toEqual(['c+f', 'c+l', 'f+l']);
    expect(ids([...three(1), t('life'), ...three(2).reverse()])).toEqual(['c+f+life', 'c+l+life', 'f+l+life']);
    expect(ids([...three(1), ...three(2), ...three(3)])).toEqual(['c+f+l']);
  });

  it('refuses more than there are', () => {
    expect(() => expandSlots([1, 2, 3, 4].flatMap(three))).toThrow(/more often than it has modifiers/);
  });
});
