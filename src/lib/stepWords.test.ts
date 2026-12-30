import { describe, expect, it } from 'vitest';
import { stepOrbName } from './orbNames';
import { stepAim } from './stepWords';

/** The labels `mapFrontier` (engineMap.ts) writes for a fixed list, in the words a player reads. */
describe('stepOrbName', () => {
  const read = (label: string): string => {
    const { name, omens } = stepOrbName(label);
    return [name, ...omens].join(' | ');
  };

  it('writes the orb as the game spells it, its grade first', () => {
    expect(read('Transmutation (Greater)')).toBe('Greater Orb of Transmutation');
    expect(read('Augmentation (Perfect)')).toBe('Perfect Orb of Augmentation');
    expect(read('Exalted')).toBe('Exalted Orb');
    expect(read('Essence (greater)')).toBe('Greater Essence');
    expect(read('Perfect Essence')).toBe('Perfect Essence');
  });

  it('names the omen a bare side stands for, by the move it is used on', () => {
    expect(read('Exalted (Perfect) + Sinistral')).toBe('Perfect Exalted Orb | Omen of Sinistral Exaltation');
    expect(read('Perfect Essence + Dextral')).toBe('Perfect Essence | Omen of Dextral Crystallisation');
    expect(read('Chaos + Omen of Whittling')).toBe('Chaos Orb | Omen of Whittling');
  });

  it('names the bone, its omens and the catalysts', () => {
    expect(read('Desecration')).toBe('Preserved bone');
    expect(read('Desecration (Ancient) + Omen of Sinistral Necromancy + Omen of Abyssal Echoes'))
      .toBe('Ancient bone | Omen of Sinistral Necromancy | Omen of Abyssal Echoes');
    expect(read('Exalted + 20% quality from Flesh Catalysts + Omen of Catalysing Exaltation + Dextral'))
      .toBe('Exalted Orb | 20% quality from Flesh Catalysts | Omen of Catalysing Exaltation | Omen of Dextral Exaltation');
  });

  it('gives back a label it does not know', () => {
    expect(read('Sanguine Iron')).toBe('Sanguine Iron');
  });
});

describe('stepAim', () => {
  it('says "aims for", never adds', () => {
    expect(stepAim('+# to Intelligence')).toBe('aims for Intelligence');
    expect(stepAim('−+# to Intelligence  ++# to maximum Mana')).toBe('removes Intelligence · aims for maximum Mana');
    expect(stepAim('++# to Intelligence  ++# to maximum Mana')).toBe('aims for Intelligence and maximum Mana');
    expect(stepAim('++# to maximum Mana  −+# to Intelligence (random)')).toBe('aims for maximum Mana · removes Intelligence (random)');
    expect(stepAim('aims for +# to maximum Mana · replaces +# to Intelligence')).toBe('aims for maximum Mana · replaces Intelligence');
    expect(stepAim('removes +# to Intelligence')).toBe('removes Intelligence');
    expect(stepAim('aims for +# to Intelligence · replaces +# to maximum Mana · reroll the three if it isn’t there'))
      .toBe('aims for Intelligence · replaces maximum Mana · reroll the three if it isn’t there');
  });
});
