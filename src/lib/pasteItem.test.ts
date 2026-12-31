import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../packages/engine/src/index.ts';
import { isOtherLanguage, readPastedItem, itemModsFrom, isSettled, NO_CHOICES, type PasteChoices } from './pasteItem';
import { SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';

const data = loadPatch(SHIPPED_PATCH_DIR);
const read = (text: string, choices: PasteChoices = NO_CHOICES) => readPastedItem(data, text, choices);

const item = (body: string, header = 'Item Class: Helmets\nRarity: Rare\nKraken Crest\nMasked Greathelm') =>
  `${header}\n--------\nItem Level: 81\n--------\n${body}`;

describe('reading a pasted item', () => {
  it('reads the base, level and rarity', () => {
    const r = read(item('+219 to Armour'))!;
    expect(r.baseId).toBe('Helmets_str');
    expect(r.level).toBe(81);
    expect(r.rarity).toBe('rare');
    expect(r.problems).toEqual([]);
  });

  it('returns null for text that is not an item', () => {
    expect(read('hello')).toBeNull();
  });

  it('carries the fractured flag from the annotation onto the mod', () => {
    const r = read(item('+42% of Armour also applies to Elemental Damage (fractured)'))!;
    expect(itemModsFrom(r).suffixes).toEqual([
      { modId: 'Helmets_str/ArmourAppliesToElementalDamage', tierDisplay: 1, fractured: true },
    ]);
  });

  /** Tier numbers run best-first in every picker in the app; the engine's own run worst-first. */
  it('turns the tier name into the display number the pickers use', () => {
    const r = read(item('Adds 8 to 14 Physical Damage'), NO_CHOICES);
    const row = read(item('+219 to Armour'))!.rows[0]!;
    expect(row.tierDisplay).toBe(1);
    expect(r).not.toBeNull();
  });
});

describe('a pasted Precursor Tablet', () => {
  // The Item tab's picker lists gear only, so a tablet loaded there would sit under a blank base.
  it('is not loaded here, and the reader is told where tablets are crafted', () => {
    const r = read(item('12% increased Rarity of Items found in Map', 'Item Class: Tablet\nRarity: Rare\nHavoc Hope\nRitual Tablet'))!;
    expect(r.baseId).toBeUndefined();
    expect(r.problems).toContain('Ritual Tablet is a Precursor Tablet — craft it on the Tablets tab.');
  });
});

describe('what it refuses to decide', () => {
  /** Three mods on this base carry this text. Leaving it off the item is the point: a guess here puts
   *  a mod on the item that the player does not hold. */
  it('leaves an undecidable mod unsettled, and off the item', () => {
    const r = read(item('16% increased Rarity of Items found'))!;
    expect(r.rows[0]!.modIds).toHaveLength(3);
    expect(r.rows[0]!.modId).toBeUndefined();
    expect(isSettled(r.rows[0]!)).toBe(false);
    expect(itemModsFrom(r)).toMatchObject({ prefixes: [], suffixes: [] });
  });

  it('settles it once the player answers, tier and all', () => {
    const text = item('16% increased Rarity of Items found');
    const key = read(text)!.rows[0]!.key;
    const r = read(text, { ...NO_CHOICES, modId: new Map([[key, 'Helmets_str/ItemFoundRarityIncreasePrefix']]) })!;
    expect(r.rows[0]!.tierDisplay).toBe(1);
    expect(itemModsFrom(r).prefixes).toEqual([
      { modId: 'Helmets_str/ItemFoundRarityIncreasePrefix', tierDisplay: 1 },
    ]);
  });

  /**
   * An answer left over from a previous paste must never put a mod on the item this text does not
   * mention. The choices outlive the text they were given for, so this is reachable by editing the
   * box rather than by anything exotic.
   */
  it('ignores an answer that is not one of this line’s candidates', () => {
    const text = item('16% increased Rarity of Items found');
    const key = read(text)!.rows[0]!.key;
    const r = read(text, { ...NO_CHOICES, modId: new Map([[key, 'Rings/ChaosResistance']]) })!;
    expect(r.rows[0]!.modId).toBeUndefined();
  });

  /** Two adjacent lines on a Bow are either one hybrid or two ordinary mods — see resolveMods. */
  it('offers the split reading, and takes it when asked', () => {
    const bow = item('188% increased Physical Damage\n+113 to Accuracy Rating',
      'Item Class: Bows\nRarity: Rare\nX Y\nHeavy Bow');
    const merged = read(bow)!;
    expect(merged.rows).toHaveLength(1);
    expect(merged.rows[0]!.canSplit).toBe(true);
    const split = read(bow, { ...NO_CHOICES, split: new Set([merged.rows[0]!.key]) })!;
    expect(split.rows.map((x) => x.modId)).toEqual([
      'Bows/LocalPhysicalDamagePercent', 'Bows/LocalAccuracyRating',
    ]);
  });
});

describe('what it will not let you craft', () => {
  it('refuses a unique', () => {
    const r = read(item('+219 to Armour', 'Item Class: Helmets\nRarity: Unique\nX\nMasked Greathelm'))!;
    expect(r.problems.join(' ')).toMatch(/Unique/);
  });

  it('refuses a corrupted item, which no currency can touch', () => {
    const r = read(`${item('+219 to Armour')}\n--------\nCorrupted`)!;
    expect(r.problems.join(' ')).toMatch(/Corrupted/);
  });

  it.each(['Mirrored', 'Sanctified', 'Unmodifiable', 'Unidentified'])('refuses an item that is %s', (flag) => {
    expect(read(`${item('+219 to Armour')}\n--------\n${flag}`)!.problems.join(' ')).toMatch(new RegExp(flag));
  });

  /** A base the shipped data has no row for. Saying so beats planning against whichever row happened
   *  to match. (This used to be a real Obliterator Bow — a Karui bow the data had all along, unread until
   *  the pipeline named base-type twins — so the base is invented now.) */
  it('says so when the base is not in the shipped patch', () => {
    const r = read(item('+219 to Armour', 'Item Class: Bows\nRarity: Rare\nX\nNot A Real Bow'))!;
    expect(r.baseId).toBeUndefined();
    expect(r.problems.join(' ')).toMatch(/not a base in the 1\.0\.0 data/);
  });
});

// Items players reported as read wrong (2026-12-30).
describe('what players reported', () => {
  it('reads an item the character cannot use: the game says so above its name', () => {
    const r = read([
      'Item Class: Daggers', 'Rarity: Rare', 'You cannot use this item. Its stats will be ignored', '--------', 'Empyrean Scalpel', 'Storm Dagger',
      '--------', 'Item Level: 81', '--------', '{ Suffix Modifier "of Celebration" (Tier: 1) — Attack, Speed }', '28(26-28)% increased Attack Speed',
    ].join('\n'))!;
    expect(r).toMatchObject({ baseId: 'Daggers', baseName: 'Storm Dagger', level: 81, problems: [], unresolved: [] });
    expect(r.rows).toHaveLength(1);
  });

  // Every Talisman belongs to one of the game's cultures since 1.0.0, so there is no plain one to read the class off.
  it('reads a Talisman, of whichever culture', () => {
    for (const name of ['Changeling Talisman', 'Fury Talisman', 'Thunder Talisman', 'Condemned Talisman', 'Runeforged Vicious Talisman']) {
      const r = read(item('17(10-19)% increased bonuses gained from Shapeshifting forms', `Item Class: Talismans\nRarity: Rare\nX\n${name}`))!;
      expect(r, name).toMatchObject({ baseId: 'Talismans', problems: [], unresolved: [] });
      expect(r.rows.map((row) => row.modId), name).toEqual(['Talismans/DruidShapeshiftEffect']);
    }
    expect(read(item('+27 to Strength', 'Item Class: Talismans\nRarity: Rare\nX\nNot A Real Talisman'))!.unknownBase).toBe(true);
  });

  it('reads a base whose name the patch dropped, also inside a Magic name', () => {
    expect(read(item('+27 to Intelligence', 'Item Class: Sceptres\nRarity: Rare\nStorm Chant\nRattling Sceptre'))).toMatchObject({ baseId: 'Sceptres', problems: [] });
    expect(read(item('+27 to Intelligence', 'Item Class: Sceptres\nRarity: Magic\nRattling Sceptre of the Sage'))).toMatchObject({ baseId: 'Sceptres', problems: [] });
  });

  it('says a class is not here, instead of guessing at a newer patch', () => {
    const jewel = read(item('2% increased Movement Speed', 'Item Class: Jewels\nRarity: Rare\nApocalypse Curio\nEmerald'))!;
    expect(jewel.problems).toEqual(['Jewels can’t be planned here yet.']);
    expect(jewel.unknownBase).toBe(false);
    expect(read(item('+219 to Armour', 'Item Class: Bows\nRarity: Rare\nX\nNot A Real Bow'))!.unknownBase).toBe(true);
  });

  it('knows an item in another language from text that is no item', () => {
    for (const head of ['Classe do Item: Varinhas\nRaridade: Raro', 'Класс предмета: Сапоги\nРедкость: Волшебный', 'アイテムクラス: 両手剣\nレアリティ: レア']) {
      expect(isOtherLanguage(`${head}\nX\n--------\n80`)).toBe(true);
    }
    expect(isOtherLanguage('Item Class: Bows\nRarity: Rare\nX\n--------\nItem Level: 80')).toBe(false);
    expect(isOtherLanguage('some notes: on two lines\nand more')).toBe(false);
  });
});

describe('modifiers that are not craftable', () => {
  it('lists runes and implicits rather than putting them on the item', () => {
    const r = read(`${item('+219 to Armour')}\n--------\n+13% to Chaos Resistance (rune)\n--------\n+5 to Strength (implicit)`)!;
    expect(r.rows).toHaveLength(1);
    expect(r.skipped.map((s) => s.kind).sort()).toEqual(['implicit', 'rune']);
  });
});

describe('an advanced Ctrl+Alt+C paste', () => {
  const ADV = `Item Class: Crossbows
Rarity: Rare
Storm Core
Gemini Crossbow
--------
Item Level: 80
--------
{ Prefix Modifier "Razor-sharp" (Tier: 3) — Damage, Physical, Attack }
Adds 24(23-35) to 51(39-59) Physical Damage
{ Suffix Modifier "of Acclaim" (Tier: 1) — Attack, Speed }
18(17-19)% increased Attack Speed`;

  it('uses the stated tier, so nothing is left to answer', () => {
    const r = read(ADV)!;
    expect(r.advanced).toBe(true);
    expect(r.rows.every(isSettled)).toBe(true);
    expect(itemModsFrom(r)).toEqual({
      prefixes: [{ modId: 'Crossbows/LocalPhysicalDamage', tierDisplay: 3 }],
      suffixes: [{ modId: 'Crossbows/LocalIncreasedAttackSpeed', tierDisplay: 1 }],
      dropped: 0,
    });
  });

  /** The game's own "(Tier: 3)" and the display number derived from the tier NAME are two independent
   *  routes to the same answer. They agree, which is the licence for using the name. */
  it('agrees with the tier number the game printed', () => {
    expect(read(ADV)!.rows[0]!.tierDisplay).toBe(3);
  });
});

describe('more mods than a side can hold', () => {
  /**
   * Truncated rather than refused. An over-full side is almost always a grouping the player has yet
   * to answer, and throwing the whole paste away over it would hide the mods they could have kept.
   */
  it('truncates and says how many were left off', () => {
    const two = read(item('+219 to Armour\n97% increased Armour'))!;
    expect(two.rows.filter((r) => r.side === 'prefix' && isSettled(r))).toHaveLength(2);
    const out = itemModsFrom(two, 1);
    expect(out.prefixes).toHaveLength(1);
    expect(out.dropped).toBe(1);
  });

  /** `+30 to Spirit` is not a helmet modifier in 0.5.0, and saying nothing about it would be worse
   *  than leaving it off — the player needs to know we read a line and could not place it. */
  it('reports a line the base has no modifier for', () => {
    const r = read(item('+219 to Armour\n+30 to Spirit'))!;
    expect(r.unresolved).toEqual(['+30 to Spirit']);
  });
});

/**
 * Sanctification raises a modifier above what its tiers can roll (user ruling, 2026-09-09). Before
 * this, seven of the fifty-two modifier lines on a real endgame character read as "no tier fits" —
 * which is how a player's finest item looks to the app like an item it cannot read.
 */
describe('a Sanctified modifier', () => {
  it('is settled at the best tier and marked, rather than left needing an answer', () => {
    const r = read(item('+18% to all Elemental Resistances',
      'Item Class: Rings\nRarity: Rare\nX Y\nGold Ring'))!;
    const row = r.rows[0]!;
    expect(row.sanctified).toBe(true);
    expect(row.modId).toBe('Rings/AllResistances');
    expect(row.tierDisplay).toBe(1);
    expect(isSettled(row)).toBe(true);
    expect(itemModsFrom(r).suffixes).toEqual([{ modId: 'Rings/AllResistances', tierDisplay: 1 }]);
  });

  it('leaves an ordinary roll unmarked', () => {
    const r = read(item('+15% to all Elemental Resistances',
      'Item Class: Rings\nRarity: Rare\nX Y\nGold Ring'))!;
    expect(r.rows[0]!.sanctified).toBe(false);
    expect(r.rows[0]!.tierDisplay).toBe(1);
  });
});

describe('what the text says outright', () => {
  const ring = 'Item Class: Rings\nRarity: Rare\nX\nGold Ring';

  it('reads a (crafted) line as the Essence’s modifier, not its rolled twin', () => {
    expect(read(item('+33% to Fire Resistance', ring))!.rows[0]!.modId).toBe('Rings/FireResistance');
    expect(read(item('+33% to Fire Resistance (crafted)', ring))!.rows[0]!.modId).toBe('Rings/Essence_FireResistance');
  });

  it('takes the side an advanced header states, and asks nothing it already answers', () => {
    const rarity = (side: string) =>
      read(item(`{ ${side} Modifier "x" (Tier: 1) }\n16% increased Rarity of Items found`))!.rows[0]!;
    expect(rarity('Prefix').modIds).toEqual(['Helmets_str/ItemFoundRarityIncreasePrefix']);
    expect(rarity('Suffix').modIds.every((id) => data.mods.get(id)!.type === 'suffix')).toBe(true);
  });

  it('keeps a desecrated modifier apart from the one above it', () => {
    const r = read(item([
      '{ Prefix Modifier "x" (Tier: 3) }', '+40 to maximum Mana',
      '{ Desecrated Suffix Modifier "y" (Tier: 3) }', '+33% to Fire Resistance (desecrated)',
    ].join('\n'), ring))!;
    expect(r.rows.map((x) => [x.modId, x.desecrated])).toEqual([['Rings/IncreasedMana', false], ['Rings/FireResistance', true]]);
  });
});

describe('a pasted item whose base holds another number of modifiers', () => {
  const amulet = (base: string, mods: string): string => `Item Class: Amulets\nRarity: Rare\nDoom Locket\n${base}\n--------\nItem Level: 81\n--------\n${mods}`;
  const FOUR = '+110 to maximum Life\n+150 to maximum Mana\n+45 to Spirit\n30% increased maximum Energy Shield\n+30% to Fire Resistance';

  /** It was read as a plain Amulet, three and three, and its fourth prefix left out (2026-12-31). */
  it('keeps the four prefixes of a Dusk Amulet, and a Gold one still holds three', () => {
    const dusk = read(amulet('Dusk Amulet', `+1 Prefix Modifier allowed (implicit)\n-1 Suffix Modifier allowed (implicit)\n--------\n${FOUR}`))!;
    expect(dusk.baseId).toBe('Amulets_p4s2');
    expect(dusk.unresolved).toEqual([]);
    const mods = itemModsFrom(dusk);
    expect([mods.prefixes.length, mods.suffixes.length, mods.dropped]).toEqual([4, 1, 0]);
    expect(itemModsFrom(read(amulet('Gold Amulet', FOUR))!)).toMatchObject({ dropped: 1 });
  });
});
