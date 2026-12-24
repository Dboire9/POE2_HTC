import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPatch, loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { withRunes, usesAssumedPool } from '../../packages/engine/src/runes.ts';
import { listMods, isRollable, optimize, optimizeItemMarkov } from './engine.ts';
import runeWeights from '../../tools/refresh/rune_weights.json';
import { uniqueTierNames } from '../../tools/refresh/modText.mjs';

/**
 * THE SIX "Can roll <X> modifiers" RUNES, and the pool each one adds.
 *
 * Every one of these 128 game modifiers is tagged for its pool and `default: 0`, so it can never roll
 * normally and does roll once the rune puts its tag on the item. That is the whole mechanic, and the
 * design follows from it: a rune-pool mod's engine `source` is `'normal'` — it is an ordinary rollable
 * modifier once the rune is in — and a `rune` marker carries the half the UI needs. Nothing in the
 * engine has a rune branch; `withRunes` folds the chosen pool into `pools.normal` and every planner
 * reads that one base.
 *
 * Read against the SHIPPED snapshot as well as the file, because these mods have to reach the browser:
 * the picker offers them and the solver rolls them, so a projection that dropped `rune` would leave
 * the app unable to tell a rune modifier from an ordinary one.
 */
const data = loadPatch(SHIPPED_PATCH_DIR);
const shipped = loadShippedPatch(SHIPPED_PATCH_DIR);
const runeMods = [...data.mods.values()].filter((m) => m.rune !== undefined);
const poolOf = (baseId: string, runeId: string) => data.bases.get(baseId)!.pools.rune?.[runeId];

describe('rune pools — the data', () => {
  it('builds a pool for each of the six runes', () => {
    expect(new Set(runeMods.map((m) => m.rune))).toEqual(new Set([
      'thruds-might', 'uhtreds-sidereus', 'kolrs-hunt', 'katlas-gloom', 'voranas-carnage', 'medveds-tending',
    ]));
    expect(runeMods.length).toBeGreaterThan(400);
  });

  /**
   * RePoE reports 1 for every one of these, a placeholder; taken literally it would make a rune's own modifiers the
   * rarest thing on the item. Theirs are players' weights (tools/refresh/rune_weights.json, 2026-12-24; a flat 1000
   * until then), so a refresh that fell back to the placeholder or to the flat number fails here.
   */
  it('gives each tier the weight players found for it', () => {
    const at = (id: string) => data.mods.get(id)!.tiers.map((t) => t.weight);
    expect(at('Gloves_dex/Rune_marksman_IncreaseSocketedGemLevel_MarksmanInfluenceProjectileSkills1')).toEqual([500, 500]);
    expect(at('Gloves_dex/Rune_marksman_CriticalStrikeChanceIncrease')).toEqual([1000, 1000, 500]);
    expect(at('Bows/Rune_destruction_ElementalModifierEffect_DestructionInfluenceElementalModifierEffect')).toEqual([250]);
    expect(new Set(runeMods.flatMap((m) => m.tiers.map((t) => t.weight)))).toEqual(new Set([250, 500, 1000]));
  });

  it('names real tiers in the players’ list: a weight for each of the six pools, none a stranger', () => {
    const ids = Object.keys(runeWeights.weights);
    expect(ids).toHaveLength(128);
    const pools = ids.map((id) => /^(Time|Marksman|Destruction|Soul|Berserk|Decay)Influence/.exec(id)?.[1]);
    expect(new Set(pools)).toEqual(new Set(['Time', 'Marksman', 'Destruction', 'Soul', 'Berserk', 'Decay']));
  });

  /** An ordinary ROLLABLE modifier to the engine — which is why no planner needed changing. */
  it('keeps the engine source normal, and splits only the UI one', () => {
    for (const m of runeMods) expect(m.source, m.id).toBe('normal');
    expect(isRollable('rune')).toBe(true);
    expect(isRollable('normal')).toBe(true);
    expect(isRollable('desecrated')).toBe(false);
  });

  it('ships the rune marker to the browser', () => {
    const one = shipped.mods.get(runeMods[0]!.id);
    expect(one?.rune).toBe(runeMods[0]!.rune);
  });
});

describe('rune pools — which bases get what', () => {
  /**
   * The exclusions are encoded NEGATIVELY: a restricted mod lists the bases it must NOT roll on at
   * weight 0 BEFORE its pool tag at weight 1, so the first match wins and blocks it. Read backwards,
   * every one of these assertions inverts.
   */
  it('keeps the caster-only Destruction modifier off a Quarterstaff', () => {
    const bow = poolOf('Bows', 'thruds-might')!;
    const qs = poolOf('Quarterstaves', 'thruds-might')!;
    const fams = (p: { prefixes: readonly string[]; suffixes: readonly string[] }) =>
      new Set([...p.prefixes, ...p.suffixes].map((id) => data.mods.get(id)!.family));
    const onlyOnBows = [...fams(bow)].filter((f) => !fams(qs).has(f));
    // `DestructionInfluenceManaModifierEffect` names sword, axe, mace, spear, claw, dagger, flail,
    // crossbow, warstaff and talisman at weight 0 — a Quarterstaff matches `warstaff` first.
    expect(onlyOnBows).toHaveLength(1);
  });

  /**
   * Soul's 12 restricted modifiers each land on exactly ONE body-armour variant, and on the one their
   * own name describes. That self-check is what proved the negative encoding was read the right way
   * round: backwards, `…HybridArmour` would appear on the five variants it actually excludes.
   */
  it('limits a Soul defence modifier to the attribute variant it names', () => {
    // All six variants share ONE exclusion family, so they share a mod id too — what differs is the
    // defence each one grants, which is the only thing that can tell them apart and the only thing
    // worth asserting. Each variant gets the defence its own attributes provide.
    const defence = (baseId: string): string => data.mods.get(`${baseId}/Rune_soul_BaseLocalDefencesAndLife`)!.text!;
    expect(defence('Body_Armours_str')).toContain('increased Armour');
    expect(defence('Body_Armours_dex')).toContain('increased Evasion Rating');
    expect(defence('Body_Armours_int')).toContain('increased Energy Shield');
    expect(defence('Body_Armours_str_dex')).toContain('increased Armour and Evasion');
    // The half that fails if the negative encoding is read backwards: a strength armour would then
    // carry the five defences it actually excludes instead of the one it allows.
    expect(defence('Body_Armours_str')).not.toContain('Evasion');
    expect(defence('Body_Armours_int')).not.toContain('Armour');
    // Every body armour still takes the same COUNT — the unrestricted mods plus its own two.
    const size = (baseId: string) => {
      const p = poolOf(baseId, 'medveds-tending')!;
      return p.prefixes.length + p.suffixes.length;
    };
    expect(size('Body_Armours_str')).toBe(size('Body_Armours_dex'));
  });

  /**
   * One exclusion group can hold several modifiers. Grouped by it alone, Destruction's Fire, Lightning, Cold and
   * Elemental magnitudes were four "tiers" of one named Fire, whose odds were all four's (until 2026-12-22).
   */
  it('keeps modifiers with different stats apart, under the family that lets the item hold one', () => {
    const raw = JSON.parse(readFileSync(join(SHIPPED_PATCH_DIR, 'mods.json'), 'utf8')) as {
      mods: { id: string; tiers: { stats?: string[] }[] }[];
    };
    const mixed = raw.mods.filter((m) => new Set(m.tiers.map((t) => (t.stats ?? []).join('+'))).size > 1);
    expect(mixed.map((m) => m.id)).toEqual([]);

    const pool = poolOf('Bows', 'thruds-might')!;
    const magnitudes = [...pool.prefixes, ...pool.suffixes].map((id) => data.mods.get(id)!)
      .filter((m) => m.family === 'ElementalModifierEffect');
    expect(magnitudes.map((m) => /Explicit (\w+)/.exec(m.text!)![1]).sort()).toEqual(['Cold', 'Elemental', 'Fire', 'Lightning']);
    // A saved craft or share link that named the old modifier still finds Fire.
    expect(data.mods.get('Bows/Rune_destruction_ElementalModifierEffect')!.text).toContain('Fire');
  });

  /**
   * Gloves take TWO pool runes, and that is where the id scheme earned its keep. Kolr's Hunt's
   * Mark-effect PREFIX and Katla's Gloom's curse-magnitude SUFFIX are different modifiers sharing
   * RePoE's `CurseEffectiveness` group — correctly, since a Mark is a curse. Named `Rune_<family>`
   * alone they collided and the second was dropped with only a warning: six real modifiers, gone.
   */
  it('keeps both runes’ modifiers when two pools share an exclusion family', () => {
    const ids = [...data.mods.keys()].filter((id) => id.startsWith('Gloves_dex/Rune_') && id.endsWith('CurseEffectiveness'));
    expect(ids.sort()).toEqual([
      'Gloves_dex/Rune_decay_CurseEffectiveness',
      'Gloves_dex/Rune_marksman_CurseEffectiveness',
    ]);
    // …and they still exclude each other, which is what makes the item legal rather than the ids tidy.
    const [a, b] = ids.map((id) => data.mods.get(id)!);
    expect(a!.family).toBe(b!.family);
  });
});

describe('rune pools — reaching the craft', () => {
  /** `withRunes` is the ONLY place a rune changes anything: the pool it folds in is the pool every
   *  planner rolls from, so the picker and the solve cannot disagree about what is available. */
  it('folds the chosen pool into the rollable one, and nothing otherwise', () => {
    const base = data.bases.get('Gloves_dex')!;
    const bare = withRunes(base, []);
    expect(bare).toBe(base); // identity: no rune, no new object
    const withKolr = withRunes(base, ['kolrs-hunt']);
    const added = withKolr.pools.normal.prefixes.length + withKolr.pools.normal.suffixes.length
      - base.pools.normal.prefixes.length - base.pools.normal.suffixes.length;
    const pool = poolOf('Gloves_dex', 'kolrs-hunt')!;
    expect(added).toBe(pool.prefixes.length + pool.suffixes.length);
  });

  it('adds both pools when both runes are socketed', () => {
    const base = data.bases.get('Gloves_dex')!;
    const both = withRunes(base, ['kolrs-hunt', 'katlas-gloom']);
    const k = poolOf('Gloves_dex', 'kolrs-hunt')!;
    const g = poolOf('Gloves_dex', 'katlas-gloom')!;
    const added = both.pools.normal.prefixes.length + both.pools.normal.suffixes.length
      - base.pools.normal.prefixes.length - base.pools.normal.suffixes.length;
    expect(added).toBe(k.prefixes.length + k.suffixes.length + g.prefixes.length + g.suffixes.length);
  });

  /** A rune that does not fit the base has no pool on it, so ticking it changes nothing rather than
   *  throwing — a share link from another base carries exactly that case. */
  it('ignores a rune that does not fit the base', () => {
    const base = data.bases.get('Gloves_dex')!;
    expect(withRunes(base, ['medveds-tending'])).toBe(base);
  });

  /**
   * The honesty half. A pool rune's weights are assumed, and weight sits in the DENOMINATOR of every
   * weighted draw — so socketing one qualifies the WHOLE solve, not merely the steps that land one of
   * its modifiers. That is why the signal is the socketed runes rather than anything in the plan, and
   * why `assumedFrom` exists: before it, a craft with a pool rune and no Desecration anywhere in it
   * was still told "This plan uses a Desecration without a boss omen".
   */
  it('counts a pool rune as an assumption, and a limit rune as none', () => {
    expect(usesAssumedPool(['kolrs-hunt'])).toBe(true);
    // Astrid's and Serle's add no modifiers, so they add no assumed weight either.
    expect(usesAssumedPool(['astrids-creativity'])).toBe(false);
    expect(usesAssumedPool(['serles-triumph'])).toBe(false);
    expect(usesAssumedPool([])).toBe(false);
  });

  it('carries that caveat onto a craft planned with one socketed', () => {
    const eng = { data, prices: loadPrices(SHIPPED_PATCH_DIR) };
    const modId = poolOf('Gloves_dex', 'kolrs-hunt')!.prefixes[0]!;
    const res = optimize(eng, 'Gloves_dex', 82,
      [{ modId, tierDisplay: data.mods.get(modId)!.tiers.length }], { runes: ['kolrs-hunt'] });
    expect(res.assumedOdds).toBe(true);
    // `both` is legitimate here rather than a failure: a Desecration draws from the combined pool, so
    // the planner may offer one, and then two assumptions really are in play.
    expect(['rune-pool', 'both']).toContain(res.assumedFrom);
  });

  it('offers a rune’s modifiers to the picker only while its rune is ticked', () => {
    const without = listMods(data, 'Gloves_dex');
    const with_ = listMods(data, 'Gloves_dex', ['kolrs-hunt']);
    expect(without.prefixes.some((m) => m.source === 'rune')).toBe(false);
    expect(without.suffixes.some((m) => m.source === 'rune')).toBe(false);
    const offered = [...with_.prefixes, ...with_.suffixes].filter((m) => m.source === 'rune');
    expect(offered.length).toBeGreaterThan(0);
    for (const m of offered) expect(m.rune).toBe('kolrs-hunt');
  });
});

/**
 * TODO 33, met by a player's video on 2026-12-24: every tier of a rune modifier is "of the Hunt" in the game, and a
 * held modifier's tier is found by its name, so the best tier read as the worst. Gloves one modifier from done were
 * planned as if a finished one had to be rolled again: 181 div shown for a finish that costs about 6.
 */
describe('a rune modifier’s tier is told from its others', () => {
  it('gives every tier of every modifier its own name, in what the browser runs too', () => {
    for (const d of [data, shipped]) {
      for (const m of d.mods.values()) expect(new Set(m.tiers.map((t) => t.name)).size, m.id).toBe(m.tiers.length);
    }
  });

  it('numbers only a repeated name, 1 for the best', () => {
    const names = (...n: string[]) => uniqueTierNames(n.map((name) => ({ name }))).map((t) => t.name);
    expect(names('of the Hunt', 'of the Hunt')).toEqual(['of the Hunt, tier 2', 'of the Hunt, tier 1']);
    expect(names('Humming', 'Buzzing')).toEqual(['Humming', 'Buzzing']);
  });

  const levels = 'Gloves_dex/Rune_marksman_IncreaseSocketedGemLevel_MarksmanInfluenceProjectileSkills1';
  const damage = 'Gloves_dex/PhysicalDamage';
  const holding = (tierDisplay: number) => optimizeItemMarkov({ data: shipped, prices: loadPrices(SHIPPED_PATCH_DIR) }, {
    baseId: 'Gloves_dex', level: 82, rarity: 'rare', runes: ['kolrs-hunt'],
    prefixes: [{ modId: damage, tierDisplay: 1 }], suffixes: [{ modId: levels, tierDisplay }],
  }, [{ modId: damage, tierDisplay: 1 }, { modId: levels, tierDisplay: 1 }], { maxMillis: 5_000 });

  it('counts +2 to Projectile Skills on the item as the +2 asked for, and +1 as not', () => {
    expect(holding(1)).toMatchObject({ feasible: true, expectedCost: 0 });
    expect(holding(2).expectedCost).toBeGreaterThan(0);
  });

  it('shows the game’s own name', () => {
    const mod = listMods(shipped, 'Gloves_dex', ['kolrs-hunt']).suffixes.find((m) => m.id === levels)!;
    expect(mod.tiers.map((t) => t.label).join()).toContain('of the Hunt · ilvl 65');
    expect(mod.tiers.map((t) => t.label).join()).not.toContain(', tier');
  });
});
