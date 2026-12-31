import { describe, it, expect } from 'vitest';
import type { EngineMod, TargetInput } from './engineTypes.ts';
import {
  askedTimes, nthState, placesOf, sameChoice, withoutMods, withPicked,
  MAX_PER_SIDE, MIXED_TIER_NOTE, mixedTierAlternatives, nextSlotId, roomOnSide, slotCounts, slotsOf, whyNotAdd,
  fitsOnMagic,
  unnamedSlots,
} from './targetSlots.ts';

const tier = (d: number) => ({ display: d, name: `t${d}`, ilvl: 1, label: `T${d}`, range: '1–2', values: ['1–2'] });
const mod = (
  id: string, type: 'prefix' | 'suffix', family: string, source: EngineMod['source'] = 'normal',
): EngineMod => ({ id, text: id, type, family, source, tiers: [tier(1), tier(2)] });

// Two siblings (one family) and two unrelated mods, mirroring the real split: `increased Fire/Cold`
// share WeaponDamageTypePrefix, while `Gain as Extra Cold/Fire` are separate families.
const FIRE = mod('fire', 'prefix', 'WeaponDamageTypePrefix');
const COLD = mod('cold', 'prefix', 'WeaponDamageTypePrefix');
const XCOLD = mod('xcold', 'prefix', 'ColdDamage');
const XFIRE = mod('xfire', 'prefix', 'FireDamage');
const SPELL = mod('spell', 'prefix', 'SpellDamage');
const MANA = mod('mana', 'prefix', 'Mana');
const CAST = mod('cast', 'suffix', 'CastSpeed');
const CRIT = mod('crit', 'suffix', 'Crit');
const INT = mod('int', 'suffix', 'Int');
const DES = mod('des', 'prefix', 'Desecrated', 'desecrated');
const DES2 = mod('des2', 'suffix', 'Desecrated2', 'desecrated');
const DES3 = mod('des3', 'prefix', 'Desecrated3', 'desecrated'); // carved PREFIX, so it can join DES's slot
// Crafted siblings of FIRE/COLD: a currency forces them on rather than a roll landing them, and they are of
// the same family all the same (`modFamilies`).
const COLD_ALLOY = mod('coldAlloy', 'prefix', 'WeaponDamageTypePrefix', 'alloy');
const COLD_ESSENCE = mod('coldEssence', 'prefix', 'WeaponDamageTypePrefix', 'essence');
const modById = new Map(
  [FIRE, COLD, XCOLD, XFIRE, SPELL, MANA, CAST, CRIT, INT, DES, DES2, DES3, COLD_ALLOY, COLD_ESSENCE]
    .map((m) => [m.id, m]),
);

const t = (modId: string, slot?: number): TargetInput =>
  (slot === undefined ? { modId, tierDisplay: 1 } : { modId, tierDisplay: 1, slot });

describe('slotsOf', () => {
  it('gives every ungrouped target a slot of its own', () => {
    expect(slotsOf([t('fire'), t('cast')], modById).map((s) => s.members)).toEqual([[0], [1]]);
  });

  it('groups members sharing a slot id, in order of first appearance', () => {
    const slots = slotsOf([t('xcold', 0), t('cast'), t('xfire', 0)], modById);
    expect(slots.map((s) => s.members)).toEqual([[0, 2], [1]]);
    expect(slots.map((s) => s.type)).toEqual(['prefix', 'suffix']);
  });

  // `slot ?? 0` would quietly make an ungrouped target an alternative of a mod nobody said it could
  // stand in for. The UI numbers the slots it groups and leaves the rest bare, so this list is normal.
  it('never merges a bare target into slot 0', () => {
    expect(slotsOf([t('fire'), t('xcold', 0), t('xfire', 0)], modById).map((s) => s.members))
      .toEqual([[0], [1, 2]]);
  });
});

describe('slotCounts — the 3-per-side limit counts SLOTS, not candidates', () => {
  it('counts a three-way slot once', () => {
    expect(slotCounts([t('xcold', 0), t('xfire', 0), t('fire', 0)], modById)).toEqual({ prefix: 1, suffix: 0 });
  });

  it('counts ungrouped targets one apiece', () => {
    expect(slotCounts([t('fire'), t('spell'), t('cast')], modById)).toEqual({ prefix: 2, suffix: 1 });
  });
});

describe('fitsOnMagic — one prefix and one suffix', () => {
  const mods = new Map(['p1', 'p2', 's1', 's2'].map((id) => [id, { type: id.startsWith('p') ? 'prefix' as const : 'suffix' as const }]));
  const at = (...ids: (string | [string, number])[]) =>
    ids.map((x) => (typeof x === 'string' ? { modId: x, tierDisplay: 1 } : { modId: x[0], tierDisplay: 1, slot: x[1] }));
  it('counts positions, so alternatives count once and two on a side do not fit', () => {
    expect(fitsOnMagic(at('p1', 's1'), mods)).toBe(true);
    expect(fitsOnMagic(at('p1', 'p2'), mods)).toBe(false);
    expect(fitsOnMagic(at(['p1', 0], ['p2', 0], 's1'), mods)).toBe(true);
    expect(fitsOnMagic(at(['p1', 0], ['p2', 1]), mods)).toBe(false);
    expect(fitsOnMagic(at('gone'), mods)).toBe(false);
    // A Dusk Amulet: two prefixes and no suffix while Magic.
    const dusk = { prefixes: 4, suffixes: 2, crafted: 1, change: { prefixes: 1, suffixes: -1 } };
    expect(fitsOnMagic(at('p1', 'p2'), mods, dusk)).toBe(true);
    expect(fitsOnMagic(at('p1', 's1'), mods, dusk)).toBe(false);
  });
});

describe('unnamedSlots — what "Other modifiers are fine" leaves free', () => {
  const at = (...ids: (string | [string, number])[]) =>
    ids.map((x) => (typeof x === 'string' ? { modId: x, tierDisplay: 1 } : { modId: x[0], tierDisplay: 1, slot: x[1] }));
  const mods = new Map([['p1', { type: 'prefix' as const }], ['p2', { type: 'prefix' as const }], ['s1', { type: 'suffix' as const }]]);
  const limits = { prefixes: 3, suffixes: 3 };
  it('is every place no modifier names, alternatives counting once', () => {
    expect(unnamedSlots(at('p1', 's1'), mods, limits)).toEqual({ prefixes: 2, suffixes: 2 });
    expect(unnamedSlots(at(['p1', 0], ['p2', 0]), mods, limits)).toEqual({ prefixes: 2, suffixes: 3 });
  });
  it('follows the item’s own limits, and never goes below none', () => {
    expect(unnamedSlots(at('p1'), mods, { prefixes: 3, suffixes: 4 })).toEqual({ prefixes: 2, suffixes: 4 });
    expect(unnamedSlots(at('p1', 'p2'), mods, { prefixes: 1, suffixes: 1 })).toEqual({ prefixes: 0, suffixes: 1 });
  });
});

describe('whyNotAdd — adding a NEW slot', () => {
  const full = [t('fire'), t('spell'), t('mana')]; // three prefix slots

  it('refuses a fourth slot on a full side', () => {
    expect(whyNotAdd(XCOLD, full, modById)).toMatch(/side is full/i);
  });

  it('still allows the other side', () => {
    expect(whyNotAdd(CAST, full, modById)).toBeNull();
  });

  it('refuses a family another slot already holds', () => {
    expect(whyNotAdd(COLD, [t('fire')], modById)).toMatch(/one item with “(fire|coldAlloy)”/);
  });

  // An Essence's or an Alloy's modifier is of its family like any other (the maintainer's call, 2026-12-25,
  // against 2026-09-16's: docs/copy-audit.md). As alternatives of one slot the pair stays fine.
  it('refuses a crafted modifier beside a rolled one of the same family, whichever is there first', () => {
    expect(whyNotAdd(COLD_ALLOY, [t('fire')], modById)).toMatch(/one item with “fire”/);
    expect(whyNotAdd(FIRE, [t('coldAlloy')], modById)).toMatch(/one item with “coldAlloy”/);
    expect(whyNotAdd(COLD_ESSENCE, [t('fire', 0)], modById, { intoSlot: 0 })).toBeNull();
  });

  it('still refuses a second crafted modifier of that family', () => {
    // Refused for the family, before the one-crafted-modifier cap is even reached.
    expect(whyNotAdd(COLD_ESSENCE, [t('coldAlloy')], modById)).toMatch(/one item with “(fire|coldAlloy)”/);
  });

  // Two carved mods in slots of their own can never both land, so this stays refused…
  it('refuses a second desecrated mod that has no alternative', () => {
    expect(whyNotAdd(DES2, [t('des')], modById)).toMatch(/an item holds one/i);
  });

  it('refuses a mod already in the target', () => {
    expect(whyNotAdd(FIRE, [t('fire')], modById)).toMatch(/already/i);
  });
});

describe('whyNotAdd — joining an existing slot', () => {
  /**
   * The rule the whole feature turns on. Three prefix SLOTS is a full side, but a fourth prefix
   * CANDIDATE joining one of them is legal — only one member of a slot ever lands on the item, so it
   * costs no slot. Enforcing the side cap here would make alternatives impossible on exactly the
   * six-mod targets people build.
   */
  it('lets a fourth prefix candidate join a slot on a full side', () => {
    const full = [t('fire', 0), t('spell'), t('mana')];
    expect(slotCounts(full, modById).prefix).toBe(MAX_PER_SIDE);
    expect(whyNotAdd(XCOLD, full, modById, { intoSlot: 0 })).toBeNull();
  });

  // Siblings are the ordinary alternative and collide by definition — refusing them would rule out
  // the commonest group there is.
  it('allows an alternative that shares a family with the slot it joins', () => {
    expect(whyNotAdd(COLD, [t('fire', 0)], modById, { intoSlot: 0 })).toBeNull();
  });

  // …but a family held by a DIFFERENT slot still blocks: both could never be filled.
  it('still refuses a family another slot holds', () => {
    const targets = [t('fire'), t('xcold', 0)];
    expect(whyNotAdd(COLD, targets, modById, { intoSlot: 0 })).toMatch(/one item with “(fire|coldAlloy)”/);
  });

  it('refuses an alternative from the other side', () => {
    expect(whyNotAdd(CAST, [t('fire', 0)], modById, { intoSlot: 0 })).toMatch(/same side/i);
  });
});

describe('nextSlotId', () => {
  it('starts at zero and never reuses an id', () => {
    expect(nextSlotId([])).toBe(0);
    expect(nextSlotId([t('fire'), t('cast')])).toBe(0);
    expect(nextSlotId([t('fire', 0), t('cast', 3)])).toBe(4);
  });
});

/**
 * ONE desecrated mod on the finished ITEM — not one in the target.
 *
 * The rule used to count carved CANDIDATES, which refused a perfectly ordinary ask: "carved Cast
 * Speed, or failing that a normal one" in two different slots. Only one carved mod ever ends up on
 * the item there, whichever way each slot resolves. What is genuinely unsatisfiable is two slots
 * offering nothing but carved mods — every way of filling those lands two.
 */
describe('whyNotAdd — desecrated alternatives', () => {
  it('allows a carved mod as an alternative to a normal one', () => {
    expect(whyNotAdd(DES, [t('fire', 0)], modById, { intoSlot: 0 })).toBeNull();
  });

  // Slot 0 = {fire, des} can be filled without a carved mod, so it is not forced — which leaves the
  // new carved slot as the only forced one, and that is satisfiable.
  it('allows a second carved candidate once the first slot has a way out', () => {
    expect(whyNotAdd(DES2, [t('fire', 0), t('des', 0)], modById)).toBeNull();
  });

  // Slot 0 holds only `des`, so it is already forced; a bare second carved mod would force another.
  it('refuses a carved mod that would make a SECOND slot carved-only', () => {
    expect(whyNotAdd(DES2, [t('des', 0)], modById)).toMatch(/an item holds one/i);
  });

  // …but JOINING that slot adds no slot: still one forced position, and either carved mod may fill it.
  it('lets a carved mod join a slot that is already carved-only', () => {
    expect(whyNotAdd(DES3, [t('des', 0)], modById, { intoSlot: 0 })).toBeNull();
  });
});

/**
 * MIXED TIERS — a planner note, never a rule.
 *
 * The craft is legal and the answer identical either way; what changes is how long the solve takes.
 * The distinction the predicate has to get right is that the two kinds of group are optimised by
 * different means: same-family alternatives merge into one bit regardless of the tiers asked of them,
 * while different-family ones can only be folded together while they are indistinguishable — and a
 * different tier is exactly the distinguishing difference the player controls.
 */
describe('mixedTierAlternatives', () => {
  const at = (modId: string, slot: number, tierDisplay: number): TargetInput => ({ modId, tierDisplay, slot });
  const slot0 = (targets: readonly TargetInput[]) => slotsOf(targets, modById)[0]!;

  it('is false for a lone target, which has no alternatives to differ from', () => {
    expect(mixedTierAlternatives(slot0([t('xcold')]), [t('xcold')], modById)).toBe(false);
  });

  it('is false when the alternatives ask the same tier', () => {
    const targets = [at('xcold', 0, 1), at('xfire', 0, 1)];
    expect(mixedTierAlternatives(slot0(targets), targets, modById)).toBe(false);
  });

  it('is true when cross-family alternatives ask different tiers', () => {
    const targets = [at('xcold', 0, 1), at('xfire', 0, 2)];
    expect(mixedTierAlternatives(slot0(targets), targets, modById)).toBe(true);
  });

  /**
   * The assertion that stops this becoming noise. Siblings merge into a single bit whatever tiers they
   * are asked at — the family is occupied either way, so the individual floors stop mattering the
   * moment one lands. Telling the player to match their tiers here would be advice that buys nothing.
   */
  it('is false for SAME-family alternatives at different tiers, which merge anyway', () => {
    const targets = [at('fire', 0, 1), at('cold', 0, 2)];
    expect(mixedTierAlternatives(slot0(targets), targets, modById)).toBe(false);
  });

  // Three members where only one pair differs is still a reason to say something.
  it('is true when any one cross-family pair differs', () => {
    const targets = [at('xcold', 0, 1), at('xfire', 0, 1), at('spell', 0, 2)];
    expect(mixedTierAlternatives(slot0(targets), targets, modById)).toBe(true);
  });

  // The copy is shared so the two tabs cannot drift, and it must not promise a speed-up: matching the
  // tiers is necessary for the fold, not sufficient (the weights have to match too, which is data).
  it('says what stands in the way without promising a number', () => {
    expect(MIXED_TIER_NOTE).toMatch(/same answer/i);
    expect(MIXED_TIER_NOTE).not.toMatch(/\d+(\.\d+)?\s*(x|×|%|faster)/i);
  });
});

/**
 * FREE SLOTS occupy positions on the finished item without naming a mod, so the side cap has to count
 * them — and the picker has to say so rather than leave the solver to make the slot quietly inert.
 */
describe('free slots and the side cap', () => {
  const three = [t('fire'), t('spell'), t('mana')]; // prefix side full at 3
  const two = [t('fire'), t('spell')];

  it('counts a free slot as a position, so it fills the side', () => {
    expect(roomOnSide('prefix', two, modById)).toBe(1);
    expect(roomOnSide('prefix', two, modById, { spare: { prefixes: 1, suffixes: 0 } })).toBe(0);
    // …and only on its own side.
    expect(roomOnSide('suffix', two, modById, { spare: { prefixes: 1, suffixes: 0 } })).toBe(MAX_PER_SIDE);
  });

  it('refuses a mod on a side whose last position is already spoken for', () => {
    expect(whyNotAdd(MANA, two, modById)).toBeNull();
    expect(whyNotAdd(MANA, two, modById, { spare: { prefixes: 1, suffixes: 0 } }))
      .toMatch(/side is full/i);
  });

  it('leaves a side with no free slots exactly as it was', () => {
    expect(roomOnSide('prefix', three, modById)).toBe(0);
    expect(whyNotAdd(MANA, two, modById, { spare: { prefixes: 0, suffixes: 0 } })).toBeNull();
  });

  /** Joining a slot adds a CANDIDATE, not a position, so free slots are none of its business. */
  it('does not apply to an alternative joining an existing slot', () => {
    const grouped = [t('fire', 0), t('spell'), t('mana')];
    expect(whyNotAdd(COLD, grouped, modById, { intoSlot: 0, spare: { prefixes: 3, suffixes: 3 } }))
      .toBeNull();
  });

  /** The cap it reports is the base's own, which a socketed Serle's Triumph raises to four suffixes. */
  it('reads the raised cap a rune gives, not a constant', () => {
    const suffixes = [t('cast'), t('crit'), t('int')];
    const limits = { prefixes: 3, suffixes: 4 };
    expect(roomOnSide('suffix', suffixes, modById, { limits })).toBe(1);
    expect(roomOnSide('suffix', suffixes, modById, { limits, spare: { prefixes: 0, suffixes: 1 } })).toBe(0);
  });
});

describe('a choice asked twice — "any two of"', () => {
  const two = askedTimes([t('spell'), t('fire', 4), t('xcold', 4), t('mana', 4)], 4, 2);

  it('is the same choice in a slot of its own, and goes back', () => {
    expect(two.map((x) => `${x.modId}@${x.slot}`)).toEqual(['spell@undefined', 'fire@4', 'xcold@4', 'mana@4', 'fire@5', 'xcold@5', 'mana@5']);
    expect(slotCounts(two, modById)).toEqual({ prefix: 3, suffix: 0 });
    expect(askedTimes(two, 4, 2)).toEqual(two);
    expect(askedTimes(two, 4, 1)).toEqual(two.slice(0, 4));
  });

  it('is one row of the target list that needs two; at another tier it is two rows', () => {
    const places = (list: TargetInput[]) => placesOf(slotsOf(list, modById), list).map((p) => [p.members.length, p.need]);
    expect(places(two)).toEqual([[1, 1], [3, 2]]);
    expect(places(two.map((x, i) => (i === 6 ? { ...x, tierDisplay: 2 } : x)))).toEqual([[1, 1], [3, 1], [3, 1]]);
    // Two modifiers of their own are never one choice, whatever is asked of them.
    expect(places([t('spell'), t('spell')])).toEqual([[1, 1], [1, 1]]);
  });

  it('takes an alternative in both its slots, and clashes with neither', () => {
    expect(sameChoice(two, 5)).toEqual([5, 4]);
    // COLD is of FIRE's family, which both slots hold.
    expect(whyNotAdd(COLD, two, modById, { intoSlot: 4 })).toBeNull();
    expect(whyNotAdd(COLD, two, modById)).not.toBeNull();
    expect(withPicked(two, ['cold'], 1, 4).slice(-2)).toEqual([t('cold', 4), t('cold', 5)]);
    expect(withPicked(two, ['cast'], 1, null).at(-1)).toEqual(t('cast'));
    expect(withPicked(two, ['cast', 'crit'], 1, null).slice(-2)).toEqual([t('cast', 6), t('crit', 6)]);
  });

  it('counts a crafted modifier in it once', () => {
    const crafted = withPicked(two, ['coldAlloy'], 1, 4);
    expect(whyNotAdd({ ...COLD_ESSENCE, family: 'Other' }, crafted, modById, { intoSlot: 4, limits: { prefixes: 3, suffixes: 3, crafted: 2 } })).toBeNull();
  });

  it('becomes both modifiers, each its own, when only two are left', () => {
    expect(withoutMods(two, ['mana'])).toEqual([t('spell'), t('fire'), t('xcold')]);
    expect(withoutMods(two, ['spell'])).toEqual(two.slice(1));
    expect(withoutMods(two, ['fire', 'xcold', 'mana'])).toEqual([t('spell')]);
    // One asked for once: as it always was.
    expect(withoutMods(two.slice(0, 4), ['mana'])).toEqual([t('spell'), t('fire', 4), t('xcold', 4)]);
    expect(withoutMods(two.slice(0, 4), ['mana', 'fire'])).toEqual([t('spell'), t('xcold')]);
  });

  it('stands against an item place by place', () => {
    const both = (...s: ('have' | 'reroll' | 'add')[]) => [nthState(s, 0), nthState(s, 1)];
    expect(both('have', 'add', 'add')).toEqual(['have', 'add']);
    expect(both('reroll', 'have', 'add')).toEqual(['have', 'reroll']);
    expect(both('have', 'reroll', 'have')).toEqual(['have', 'have']);
    expect(both('add', 'add', 'reroll')).toEqual(['reroll', 'add']);
  });
});
