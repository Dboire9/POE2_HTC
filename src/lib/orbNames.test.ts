import { describe, expect, it } from 'vitest';
import { chanceWords, orbName, orbText } from './orbNames';
import { actionLabel, omenLabel } from './engineMap';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import type { McAction } from '../../packages/optimizer/src/markovFromItem.ts';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const omenIds = Object.keys(loadFrozenPrices().omens);
const label = (a: object): string => actionLabel(data, a as McAction);

describe('orbName — the solver’s labels in the game’s own words', () => {
  it('names every strength of every orb', () => {
    expect(orbText(label({ currency: 'transmute', strength: 'greater' }))).toBe('Greater Orb of Transmutation');
    expect(orbText(label({ currency: 'augment', strength: 'perfect' }))).toBe('Perfect Orb of Augmentation');
    expect(orbText(label({ currency: 'regal', strength: 'base' }))).toBe('Regal Orb');
    expect(orbText(label({ currency: 'alchemy' }))).toBe('Orb of Alchemy');
    expect(orbText(label({ currency: 'exalt', strength: 'perfect', side: 'suffix' }))).toBe('Perfect Exalted Orb with Omen of Dextral Exaltation');
    expect(orbText(label({ currency: 'annul', side: 'prefix' }))).toBe('Orb of Annulment with Omen of Sinistral Annulment');
    expect(orbText(label({ currency: 'annul', light: true }))).toBe('Orb of Annulment with Omen of Light');
    expect(orbText(label({ currency: 'chaos' }))).toBe('Chaos Orb');
    expect(orbText(label({ currency: 'chaos', whittling: true }))).toBe('Chaos Orb with Omen of Whittling');
    expect(orbText(label({ currency: 'chaos', whittling: true, strength: 'perfect' }))).toBe('Perfect Chaos Orb with Omen of Whittling');
  });

  it('names the Essence of the Abyss as the game does, not as a Perfect Essence', () => {
    const mark = { currency: 'perfect-essence', target: 'Rings/PerfectEssence_EssenceAbyss', mark: true };
    expect(orbText(label(mark))).toBe('Essence of the Abyss');
    expect(orbText(label({ ...mark, side: 'prefix' }))).toBe('Essence of the Abyss with Omen of Sinistral Crystallisation');
  });

  it('keeps every part of a Desecration, the bone’s grade in its name', () => {
    expect(orbName(label({ currency: 'desecrate' }))).toEqual({ name: 'Preserved bone', omens: [] });
    expect(orbName(label({ currency: 'desecrate', ancient: true, boss: 'lich', side: 'suffix', echoes: true })))
      .toEqual({ name: 'Ancient bone', omens: [expect.stringMatching(/^Omen of the /), 'Omen of Dextral Necromancy', 'Omen of Abyssal Echoes'] });
  });

  it('keeps what a label adds after a dot, and gives back what it does not know', () => {
    expect(orbText('Desecrate (Dextral) · replaces a suffix')).toBe('Preserved bone with Omen of Dextral Necromancy · replaces a suffix');
    expect(orbText('Greater Essence of Haste')).toBe('Greater Essence of Haste');
    expect(orbText('Exalt (Perfect, Flesh Catalyst, Omen of Catalysing Exaltation)'))
      .toBe('Perfect Exalted Orb with 20% quality from Flesh Catalysts and Omen of Catalysing Exaltation');
    expect(orbText('Exalt (Perfect, Flesh Catalyst, Omen of Catalysing Exaltation, Sinistral)'))
      .toBe('Perfect Exalted Orb with 20% quality from Flesh Catalysts, Omen of Catalysing Exaltation and Omen of Sinistral Exaltation');
    expect(orbText('Start over with a new base')).toBe('Start over with a new base');
  });

  // An omen spelled wrong sends the player to buy something that does not exist: every side omen this file
  // builds must be one the price sheet knows.
  it('builds only omens the price sheet has', () => {
    const known = new Set(omenIds.map(omenLabel));
    for (const verb of ['Exalt', 'Annul', 'Desecrate', 'Perfect Essence']) {
      for (const side of ['Sinistral', 'Dextral']) {
        const [omen] = orbName(`${verb} (${side})`).omens;
        expect(known, `${verb} ${side}`).toContain(omen);
      }
    }
  });
});

describe('chanceWords', () => {
  it('says a chance the way a player pictures it, and never promises one', () => {
    expect(chanceWords(1 / 12)).toBe('about 1 in 12');
    expect(chanceWords(0.7)).toBe('about 7 in 10');
    expect(chanceWords(0.5)).toBe('about 5 in 10');
    expect(chanceWords(0.0004)).toBe('about 1 in 2,500');
    expect(chanceWords(0.97)).toBe('almost always');
    expect(chanceWords(0.9999)).toBe('almost always');
    expect(chanceWords(1)).toBe('always');
    expect(chanceWords(0)).toBe('never');
  });
});
