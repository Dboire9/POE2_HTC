// The gate for the Omen of Whittling in the average cost (TODO 12b, packages/optimizer/src/markovWhittled.ts). The app
// plays it only while this script ends GATE PASSED.
//
//   npx tsx scripts/whittling.mts [--only <text>[,<text>…]] [--runs 200000] [--replay-seconds 25] [--bands 3]
//
// Each craft is solved from white, item level 82, without bones but in the last list, WITHOUT the omen and WITH it, and the plan with it is then
// played out on real items with real tiers (markovReplay.ts, seed 7). The model remembers the level BAND of what is unwanted,
// not the level, and reads what a band leaves open as badly as it can go, so a play-out may come in under the cost, never over.
//
//   - frozen sheet, which quotes no omen: priced here at 1 and 100 ex, a base at 30 ex. Small crafts, so the omen plays often
//     and the play-out is long enough to see a small error;
//   - today's sheet: five and six modifiers at their best tier, where the omen pays at real prices. Solved and ordered; most
//     are too long to play out, and say so;
//   - held items, only one of each, where a wrong guess at what the omen takes costs the most;
//   - held items with bones allowed: a bone leaves a modifier whose level nobody chose, and the omen reads that level.
//
// The checks:
//   1. without ≥ with ≥ the best case of any omen (`MarkovResult.whittled`), to a relative 1e-9;
//   2. a craft whose plan never plays the omen costs what it cost without, to the last digit;
//   3. the play-out never costs more than was promised: not both over 2% and over 3 standard errors above it. A plan that
//      costs LESS to play than promised passes down to -10%, and further only where it was too short to tell: costs have a long
//      tail, so a few dozen crafts often miss the dear ones (Wands x5 today: -23% in 15 s, -6% ± 6% in 80).
// GATE PASSED needs every check to hold, and at least six play-outs that could have seen a 3% error (3 SE ≤ 3% of the cost).
//
// Two of these side by side is what an 11 GB machine takes; `--only Wands,Rings` runs part of the list.
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../packages/engine/src/loadPatch.ts';
import { familiesOf, whiteItem } from '../packages/engine/src/index.ts';
import type { ItemState } from '../packages/engine/src/index.ts';
import type { Prices } from '../packages/optimizer/src/cost.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { loadFrozenPrices } from '../packages/optimizer/src/frozenPrices.ts';
import type { MarkovOptions } from '../packages/optimizer/src/markovFromItem.ts';
import { BONE_KEYS, markovBoneFreeFirst } from '../packages/optimizer/src/markovBoneFree.ts';
import type { WhittledOptions } from '../packages/optimizer/src/markovWhittled.ts';
import type { TierTarget } from '../packages/optimizer/src/optimize.ts';

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const only = arg('only')?.split(',').filter((s) => s.length > 0);
const runs = Number(arg('runs') ?? 200_000);
const replayMs = Number(arg('replay-seconds') ?? 25) * 1000;
const bands = arg('bands') === undefined ? {} : { bands: Number(arg('bands')) };

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const today = loadPrices(SHIPPED_PATCH_DIR);
const frozen = loadFrozenPrices();

interface Craft { readonly name: string; readonly sheet: Prices; readonly baseId: string; readonly targets: readonly TierTarget[]; /** Absent: an item held, and only one of it. */ readonly restartCost?: number; readonly start?: ItemState; /** Bones allowed. */ readonly bones?: true; readonly spare?: MarkovOptions['spare'] }

/** The first `np` prefixes and `ns` suffixes of a base's normal pool, each at display tier `tier` (1 = best). */
const firstMods = (baseId: string, np: number, ns: number, tier: number): TierTarget[] => {
  const { normal } = data.bases.get(baseId)!.pools;
  return [...normal.prefixes.slice(0, np), ...normal.suffixes.slice(0, ns)]
    .map((id) => ({ modId: id, minTierIndex: Math.max(0, data.mods.get(id)!.tiers.length - tier) }));
};
const BASES = ['Wands', 'Rings', 'Amulets', 'Body_Armours_str'];
const crafts: Craft[] = [];
for (const baseId of BASES) {
  for (const [omen, np, ns, tier] of [[1, 1, 1, 1], [1, 2, 1, 2], [100, 2, 1, 2], [100, 1, 2, 2], [100, 2, 1, 3]] as const) {
    crafts.push({ name: `frozen, omen ${omen} ex: ${baseId} ${np}P+${ns}S T${tier}`, sheet: { ...frozen, omens: { ...frozen.omens, OmenofWhittling: omen } },
      baseId, targets: firstMods(baseId, np, ns, tier), restartCost: 30 });
  }
  for (const n of [5, 6]) {
    crafts.push({ name: `today: ${baseId} x${n} T1`, sheet: today, baseId, targets: firstMods(baseId, Math.ceil(n / 2), Math.floor(n / 2), 1), restartCost: 0 });
  }
}

/**
 * A Rare with its first wanted prefix and suffix at their best tier, and the other places filled with what is not wanted, at tiers
 * from the lowest to the highest. There is only one of it, so nothing hides a wrong guess at what the omen takes: averaging the
 * levels inside a band passed every craft above, and ran up to 304% over its cost here (2026-12-26).
 */
const heldItem = (baseId: string, targets: readonly TierTarget[]): ItemState => {
  const base = data.bases.get(baseId)!;
  const taken = new Set(targets.flatMap((t) => familiesOf(data.mods.get(t.modId)!)));
  const at = (modId: string, share: number): ItemState['prefixes'][number] => {
    const tiers = data.mods.get(modId)!.tiers.filter((t) => t.ilvl <= 82);
    return { modId, tierName: tiers[Math.round(share * (tiers.length - 1))]!.name };
  };
  const side = (ids: readonly string[]): ItemState['prefixes'] => {
    const out = [at(targets.find((t) => ids.includes(t.modId))!.modId, 1)];
    for (const id of ids) {
      if (out.length === 3) break;
      const fams = familiesOf(data.mods.get(id)!);
      if (fams.some((f) => taken.has(f)) || !data.mods.get(id)!.tiers.some((t) => t.ilvl <= 82)) continue;
      for (const f of fams) taken.add(f);
      out.push(at(id, out.length === 1 ? 0.3 : 1));
    }
    return out;
  };
  return { base, level: 82, rarity: 'rare', prefixes: side(base.pools.normal.prefixes), suffixes: side(base.pools.normal.suffixes) };
};
for (const baseId of BASES) {
  for (const [omen, np, ns] of [[100, 2, 1], [100, 1, 2]] as const) {
    const targets = firstMods(baseId, np, ns, 1);
    crafts.push({ name: `held, omen ${omen} ex: ${baseId} ${np}P+${ns}S T1`, sheet: { ...frozen, omens: { ...frozen.omens, OmenofWhittling: omen } }, baseId, targets, start: heldItem(baseId, targets) });
  }
}

/**
 * The two random crafts that went over their cost on 2026-12-27 (seed 20261227, 91 and 232), at the day's omen price and cheaper: the
 * wanted modifier a bone gave was read as too high to be taken, and the one in the way as sure to go.
 */
const tier = (modId: string, display: number): TierTarget => ({ modId, minTierIndex: data.mods.get(modId)!.tiers.length - display });
const placed = (modId: string, display: number, fractured?: true): ItemState['prefixes'][number] =>
  ({ modId, tierName: data.mods.get(modId)!.tiers.at(-display)!.name, ...(fractured ? { fractured } : {}) });
for (const omen of [today.omens.OmenofWhittling ?? 1269, 300, 50]) {
  const sheet = { ...today, omens: { ...today.omens, OmenofWhittling: omen } };
  crafts.push({
    name: `boned, omen ${omen} ex: Helmets_dex, one low suffix`, sheet, baseId: 'Helmets_dex', bones: true,
    targets: [tier('Helmets_dex/CriticalStrikeChance', 4), tier('Helmets_dex/ChaosResistance', 3)],
    start: { base: data.bases.get('Helmets_dex')!, level: 66, rarity: 'rare', prefixes: [], suffixes: [placed('Helmets_dex/FireResistance', 7)] },
  }, {
    name: `boned, omen ${omen} ex: Wands_physical, a fractured suffix`, sheet, baseId: 'Wands_physical', bones: true, spare: { prefixes: 1, suffixes: 0 },
    targets: [tier('Wands/SpellCriticalStrikeMultiplier', 6), tier('Wands/CurseEffectiveness', 2), tier('Wands/SpellChanceToFireTwoAdditionalProjectiles', 2), tier('Wands/WandMoreSpellDamage', 8)],
    start: {
      base: data.bases.get('Wands_physical')!, level: 82, rarity: 'rare', prefixes: [placed('Wands/DamageGainedAsLightning', 6), placed('Wands/DamageGainedAsCold', 4)],
      suffixes: [placed('Wands/SpellCriticalStrikeMultiplier', 2, true), placed('Wands/CurseEffectiveness', 1)],
    },
  });
}

/**
 * A player's Amulet (2026-12-29) and a Dagger like it: what the item should lose sits right under what it should keep, so the levels are
 * cut between them (`cutsOf`), and the plan counts on the omen taking the one and never the other.
 */
for (const omen of [today.omens.OmenofWhittling ?? 1269, 100]) {
  const sheet = { ...today, omens: { ...today.omens, OmenofWhittling: omen } };
  crafts.push({
    name: `held close, omen ${omen} ex: Amulets, a fractured prefix`, sheet, baseId: 'Amulets',
    targets: ['ItemFoundRarityIncreasePrefix', 'GlobalIncreaseMeleeSkillGemLevel', 'CriticalStrikeChance', 'BaseSpirit', 'ItemFoundRarityIncrease'].map((m) => tier(`Amulets/${m}`, 1)),
    start: {
      base: data.bases.get('Amulets')!, level: 79, rarity: 'rare',
      prefixes: [placed('Amulets/GlobalEnergyShieldPercent', 3), placed('Amulets/GlobalPhysicalDamageReductionRatingPercent', 2), placed('Amulets/ItemFoundRarityIncreasePrefix', 1, true)],
      suffixes: [placed('Amulets/GlobalIncreaseMeleeSkillGemLevel', 1), placed('Amulets/CriticalStrikeChance', 1), placed('Amulets/ColdResistance', 4)],
    },
  }, {
    name: `held close, omen ${omen} ex: Daggers, one free prefix`, sheet, baseId: 'Daggers', spare: { prefixes: 1, suffixes: 0 },
    targets: ['LocalPhysicalDamagePercent', 'LocalPhysicalDamage', 'GlobalIncreaseMeleeSkillGemLevel', 'LocalCriticalStrikeChance'].map((m) => tier(`Daggers/${m}`, 2)),
    start: {
      base: data.bases.get('Daggers')!, level: 82, rarity: 'rare',
      prefixes: [placed('Daggers/LocalPhysicalDamagePercent', 1), placed('Daggers/LocalFireDamage', 4)],
      suffixes: [placed('Daggers/GlobalIncreaseMeleeSkillGemLevel', 1), placed('Daggers/Dexterity', 3)],
    },
  });
}

const fmt = (x: number): string => x.toLocaleString('en', { maximumFractionDigits: x < 1000 ? 2 : 0 });
const pct = (x: number): string => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(2)}%`;
let failures = 0;
let seen = 0;
console.log(`Omen of Whittling gate. Today: omen ${today.omens.OmenofWhittling ?? 'unpriced'} ex, Chaos ${today.currency.chaos} ex. Play-outs: ${fmt(runs)} runs or ${replayMs / 1000} s, seed 7.\n`);
console.log('| craft | without | with | best case | Chaos with the omen, a craft | played out | verdict |\n|---|---|---|---|---|---|---|');
for (const c of crafts.filter((x) => !only || only.some((s) => x.name.includes(s)))) {
  const solve = (whittling: boolean) => {
    const opts: MarkovOptions & WhittledOptions = {
      ...(c.restartCost === undefined ? {} : { restartCost: c.restartCost }), solver: 'policy', maxIters: 20_000_000, tolerance: 1e-9, ...(c.spare ? { spare: c.spare } : {}), ...(c.bones ? {} : { policy: { excluded: new Set<string>(BONE_KEYS) } }), whittling, ...bands,
      ...(whittling ? { replay: { runs, seed: 7, maxMillis: replayMs } } : {}),
    };
    return markovBoneFreeFirst(data, c.sheet, c.start ?? whiteItem(data.bases.get(c.baseId)!, 82), c.targets, opts);
  };
  const [off, on] = [solve(false), solve(true)];
  const wrong: string[] = [];
  if (off.bound !== 'exact' || on.bound !== 'exact') wrong.push(`not exact (${off.bound}, ${on.bound})`);
  if (on.expectedCost > off.expectedCost * (1 + 1e-9)) wrong.push('dearer with the omen');
  if (on.whittled && on.whittled.atBest > on.expectedCost * (1 + 1e-9)) wrong.push('under its best case');
  if (!on.whittled && on.expectedCost !== off.expectedCost) wrong.push('changed, though it never plays');
  let played = '';
  if (on.whittled) {
    const r = on.replay;
    if (!r?.ok) played = 'too long';
    else {
      const rel = r.meanCost / on.expectedCost - 1;
      const z = (r.meanCost - on.expectedCost) / r.stdErr;
      played = `${pct(rel)}, ${z.toFixed(1)} SE`;
      if ((rel > 0.02 && z > 3) || (rel < -0.1 && z < -3 && 3 * r.stdErr <= 0.1 * on.expectedCost)) wrong.push('the play-out disagrees');
      if (3 * r.stdErr <= 0.03 * on.expectedCost) seen++; else played += ' (few runs)';
    }
  }
  const uses = on.replay?.ok ? on.replay.spendByMove.filter((m) => m.action.currency === 'chaos' && m.action.whittling).reduce((a, m) => a + m.count, 0) : undefined;
  if (wrong.length > 0) failures++;
  console.log(`| ${c.name} | ${fmt(off.expectedCost)} | ${fmt(on.expectedCost)} (${pct(on.expectedCost / off.expectedCost - 1)}) | ${on.whittled ? fmt(on.whittled.atBest) : ''} | `
    + `${uses === undefined || !on.whittled ? '' : uses.toFixed(1)} | ${played} | ${wrong.length > 0 ? `**${wrong.join('; ')}**` : on.whittled ? 'plays' : 'never plays, unchanged'} |`);
}
console.log('');
if (!only && seen < 6) { failures++; console.log(`Only ${seen} play-outs could have seen a 3% error.`); }
console.log(failures === 0 ? 'GATE PASSED' : `GATE FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
