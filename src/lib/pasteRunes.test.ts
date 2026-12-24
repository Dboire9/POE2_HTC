/**
 * A pasted item whose modifiers come from a socketed rune's pool ("Can roll Marksman modifiers"): the line is read,
 * and the item is loaded with the rune, so the planners know the pool.
 *
 * The pastes are written in the game's format (see parseItem.test.ts). None is a copied item with one of these runes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { loadPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { readPastedItem, itemModsFrom, isSettled, NO_CHOICES, type PasteChoices } from './pasteItem';
import { importToItem } from './importItem';
import { getWorkspace, setWorkspace } from './workspace';

const data = loadPatch(SHIPPED_PATCH_DIR);
const read = (text: string, choices: PasteChoices = NO_CHOICES, from: PatchData = data) => readPastedItem(from, text, choices)!;

const paste = (body: string, itemClass = 'Gloves', base = 'Suede Bracers') =>
  `Item Class: ${itemClass}\nRarity: Rare\nGrim Grip\n${base}\n--------\nItem Level: 81\n--------\n${body}`;

const PROJECTILES = 'Gloves_dex/Rune_marksman_IncreaseSocketedGemLevel_MarksmanInfluenceProjectileSkills1';
const RUNE_CRIT = 'Gloves_dex/Rune_marksman_CriticalStrikeChanceIncrease';
const ids = (r: ReturnType<typeof read>) => r.rows.map((x) => x.modId);

describe('a modifier from a rune’s pool', () => {
  it('is read, at the tier its roll says, and ticks its rune', () => {
    const r = read(paste('+2 to Level of all Projectile Skills'));
    expect(r.unresolved).toEqual([]);
    expect(itemModsFrom(r).suffixes).toEqual([{ modId: PROJECTILES, tierDisplay: 1 }]);
    expect(r.rows[0]!.rune).toBe('kolrs-hunt');
    expect(r.runes).toEqual(['kolrs-hunt']);
    expect(read(paste('+1 to Level of all Projectile Skills')).rows[0]!.tierDisplay).toBe(2);
  });

  it('is read from an advanced paste, whose tier name the data numbers', () => {
    const r = read(paste('{ Suffix Modifier "of the Hunt" (Tier: 1) }\n+2(2-2) to Level of all Projectile Skills'));
    expect(r.rows[0]).toMatchObject({ modId: PROJECTILES, tierDisplay: 1 });
    expect(r.runes).toEqual(['kolrs-hunt']);
  });

  it('leaves a line both can roll to the ordinary modifier, with no rune', () => {
    const r = read(paste('20% increased Critical Hit Chance\n+30% to Fire Resistance'));
    expect(ids(r)).toEqual(['Gloves_dex/CriticalStrikeChance', 'Gloves_dex/FireResistance']);
    expect(r.runes).toEqual([]);
  });

  it('…unless the tier name says the rune’s', () => {
    const r = read(paste('{ Suffix Modifier "of the Hunt" (Tier: 3) }\n20(16-21)% increased Critical Hit Chance'));
    expect(ids(r)).toEqual([RUNE_CRIT]);
    expect(r.runes).toEqual(['kolrs-hunt']);
  });

  it('…or only the rune’s can roll that high', () => {
    // The ordinary one (an essence's) stops at 25%, so 28% would have to be Sanctified.
    const r = read(paste('28% increased Duration of Damaging Ailments on Enemies'));
    expect(ids(r)).toEqual(['Gloves_dex/Rune_decay_DamagingAilmentDuration']);
    expect(r.rows[0]!.sanctified).toBe(false);
    expect(r.runes).toEqual(['katlas-gloom']);
  });

  it('…or the side the text states is the rune’s', () => {
    const r = read(paste('{ Prefix Modifier "x" }\n20% increased Magnitude of Ailments you inflict'));
    expect(ids(r)).toEqual(['Gloves_dex/Rune_decay_AilmentEffect']);
  });

  it('stays unresolved on a base that rune does not fit, even where its text names it', () => {
    const r = read(paste('+2 to Level of all Projectile Skills\n--------\nCan roll Marksman modifiers (rune)', 'Helmets', 'Masked Greathelm'));
    expect(r.unresolved).toEqual(['+2 to Level of all Projectile Skills']);
    expect(r.runes).toEqual([]);
  });

  it('ticks a rune the text names, though no modifier read is its own', () => {
    const r = read(paste('Can roll Marksman modifiers (rune)\n--------\n+30% to Fire Resistance'));
    expect(r.runes).toEqual(['kolrs-hunt']);
  });

  it('reads two lines as two ordinary modifiers before one rune hybrid, and as the hybrid where the braces say so', () => {
    const lines = '25% increased Movement Speed\n12% reduced Slowing Potency of Debuffs on You';
    const boots = (body: string) => read(paste(body, 'Boots', 'Rough Greaves'));
    const plain = boots(lines);
    expect(ids(plain)).toEqual(['Boots_str/MovementVelocity', 'Boots_str/Desecrated_SlowPotency']);
    expect(plain.runes).toEqual([]);
    const braced = boots(`{ Prefix Modifier "x" }\n${lines}`);
    expect(ids(braced)).toEqual(['Boots_str/Rune_chronomancy_MovementVelocity']);
    expect(braced.runes).toEqual(['uhtreds-sidereus']);
  });

  it('reads a rune hybrid where its second number is no ordinary modifier’s', () => {
    // Spirit rolls 30 or more by itself, so +20 is the Soul hybrid's; +40 is the ordinary modifier's.
    const vest = (body: string) => read(paste(body, 'Body Armours', 'Fur Plate'));
    expect(ids(vest('30% increased Armour\n+20 to Spirit'))).toEqual(['Body_Armours_str/Rune_soul_BaseLocalDefencesAndLife']);
    expect(ids(vest('30% increased Armour\n+40 to Spirit')))
      .toEqual(['Body_Armours_str/LocalPhysicalDamageReductionRatingPercent', 'Body_Armours_str/BaseSpirit']);
  });

  it('reads a rune hybrid whose second line no ordinary modifier prints', () => {
    const r = read(paste('Leech 10% of Physical Attack Damage as Life\nLeech Life 20% faster'));
    expect(ids(r)).toEqual(['Gloves_dex/Rune_decay_LifeLeech']);
  });
});

/** No two shipped runes print one line on one base, so the second here is made up. */
describe('a line two runes could explain', () => {
  const TWIN = 'Gloves_dex/Rune_decay_Twin';
  const base = data.bases.get('Gloves_dex')!;
  const twin = { ...data.mods.get(PROJECTILES)!, id: TWIN, rune: 'katlas-gloom' };
  const gloom = base.pools.rune!['katlas-gloom']!;
  const both: PatchData = {
    ...data,
    mods: new Map(data.mods).set(TWIN, twin),
    bases: new Map(data.bases).set('Gloves_dex', {
      ...base,
      pools: { ...base.pools, rune: { ...base.pools.rune, 'katlas-gloom': { ...gloom, suffixes: [...gloom.suffixes, TWIN] } } },
    }),
  };
  const text = paste('+2 to Level of all Projectile Skills');

  it('is a question, and ticks nothing until it is answered', () => {
    const r = read(text, NO_CHOICES, both);
    expect(r.rows[0]!.modIds).toEqual([PROJECTILES, TWIN]);
    expect(isSettled(r.rows[0]!)).toBe(false);
    expect(r.runes).toEqual([]);
    const answered = read(text, { ...NO_CHOICES, modId: new Map([[r.rows[0]!.key, TWIN]]) }, both);
    expect(answered.runes).toEqual(['katlas-gloom']);
  });

  it('is settled by the rune the text names', () => {
    const r = read(paste('Can roll Decay modifiers (rune)\n--------\n+2 to Level of all Projectile Skills'), NO_CHOICES, both);
    expect(ids(r)).toEqual([TWIN]);
    expect(r.runes).toEqual(['katlas-gloom']);
  });
});

describe('an item holding more than it could without a rune', () => {
  const four = '+30% to Fire Resistance\n+25% to Cold Resistance\n+20% to Lightning Resistance\n+20 to Dexterity';

  it('keeps its fourth suffix, and says it takes Serle’s Triumph', () => {
    const r = read(paste(four));
    const mods = itemModsFrom(r);
    expect([mods.suffixes.length, mods.dropped]).toEqual([4, 0]);
    expect(r.runes).toEqual(['serles-triumph']);
  });

  it('takes no rune for three suffixes, unless the text names it', () => {
    const three = '+30% to Fire Resistance\n+25% to Cold Resistance\n+20 to Dexterity';
    expect(read(paste(three)).runes).toEqual([]);
    expect(read(paste(`+1 Suffix Modifier allowed (rune)\n--------\n${three}`)).runes).toEqual(['serles-triumph']);
  });

  it('takes Astrid’s Creativity for two crafted modifiers', () => {
    const r = read(paste('+25% to Cold Resistance (crafted)\n+25% to Lightning Resistance (crafted)'));
    expect(r.runes).toEqual(['astrids-creativity']);
  });
});

describe('the runes of the item already there', () => {
  beforeEach(() => {
    const ws = getWorkspace();
    setWorkspace({ ...ws, item: { ...ws.item, baseId: 'Gloves_dex', runes: ['katlas-gloom'] } });
  });

  it('are replaced by the pasted item’s, on the same base too', () => {
    for (const [body, runes] of [['+2 to Level of all Projectile Skills', ['kolrs-hunt']], ['+30% to Fire Resistance', []]] as const) {
      const r = read(paste(body));
      importToItem({ baseId: r.baseId!, level: 81, rarity: 'rare', ...itemModsFrom(r), runes: r.runes });
      expect(getWorkspace().item.runes).toEqual(runes);
    }
  });
});
