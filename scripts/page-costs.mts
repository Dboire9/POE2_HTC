// The numbers and the "open this craft" links on the short pages (docs/pages/*.md), worked out the way the app
// does it: `runSolve`, from white, Standard, item level 82 (64 for Forgemarks, the highest a basic one works on), on the shipped data and today's price sheet. The pages
// name the day their costs were taken; run this again when prices have moved a lot and copy the numbers over.
//
//   npx tsx scripts/page-costs.mts mods | tiers | bases | forgemarks | desecration
//
// One part a run, so they can go side by side. Each line: what it is, the average cost, the spread (1 in 10 under,
// half under, 1 in 10 over), the bases used, the seconds taken, and the link that opens the craft.
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../packages/engine/src/loadPatch.ts';
import { stepProbability } from '../packages/engine/src/plan.ts';
import { boneOffers } from '../packages/engine/src/bone.ts';
import { desecrationBossAnySideProbability, desecrationOffered } from '../packages/engine/src/probability.ts';
import type { ItemState } from '../packages/engine/src/types.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { fitsOnMagic } from '../src/lib/targetSlots.ts';
import { limitsFor } from '../src/lib/searchEffort.ts';
import { runSolve } from '../src/lib/solve.ts';
import { defaultWorkspace, encodeWorkspace } from '../src/lib/workspace.ts';

type Want = readonly (readonly [mod: string, tierDisplay: number])[];
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const eng = { data, prices: loadPrices(SHIPPED_PATCH_DIR) };
const LEVEL = 82;
const FORGEMARKS = ['forgemark', 'forgemark_greater', 'forgemark_perfect'];

function cost(name: string, baseId: string, want: Want, baseCost: number, excluded: readonly string[] = [], level = LEVEL): void {
  const targets = want.map(([mod, tierDisplay]) => ({ modId: `${baseId}/${mod}`, tierDisplay }));
  const started = performance.now();
  const { markov } = runSolve(eng, {
    kind: 'lab', from: { baseId, level }, targets, baseCost, excluded, effort: limitsFor('standard'), playOut: true,
    ...(fitsOnMagic(targets, data.mods) ? { magicCounts: true } : {}),
  });
  const pct = markov.replay?.costPercentiles;
  const spread = [10, 50, 90].map((p) => pct?.[p]?.toFixed(1) ?? '?').join(' / ');
  const ws = defaultWorkspace();
  const link = encodeWorkspace({ ...ws, lab: { ...ws.lab, baseId, level, targets, baseCost: String(baseCost) } });
  console.log(`${name}: ${markov.feasible ? `${markov.bound} ${markov.expectedCost.toFixed(1)} ex` : `none (${markov.reason ?? '?'})`}`
    + ` | ${spread} | ${(1 + (markov.replay?.movesPerCraft.restart ?? 0)).toFixed(1)} bases`
    + ` | ${((performance.now() - started) / 1000).toFixed(1)} s\n  /?s=${link}`);
}

const boots = (move: number, life: number, fire: number): Want =>
  [['MovementVelocity', move], ['IncreasedLife', life], ['FireResistance', fire]];
const FOUR: Want = [...boots(2, 3, 3), ['ColdResistance', 3]];

const parts: Readonly<Record<string, () => void>> = {
  mods() {
    cost('30% speed, Fire T3', 'Boots_int', [['MovementVelocity', 2], ['FireResistance', 3]], 1);
    cost('+ Life T3', 'Boots_int', boots(2, 3, 3), 1);
    cost('+ Cold T3', 'Boots_int', FOUR, 1);
  },
  tiers() {
    cost('30% speed, Life T2, Fire T2', 'Boots_int', boots(2, 2, 2), 1);
    cost('35% speed, Life T1, Fire T1', 'Boots_int', boots(1, 1, 1), 1);
  },
  bases() {
    for (const price of [0, 5]) cost(`+ Life T3, a base at ${price} ex`, 'Boots_int', boots(2, 3, 3), price);
  },
  forgemarks() {
    const low: Want = [...boots(3, 3, 3), ['ColdResistance', 3]];
    cost('item level 64, 25% speed, Life, Fire and Cold T3', 'Boots_int', low, 1, [], 64);
    cost('the same without Forgemarks', 'Boots_int', low, 1, FORGEMARKS, 64);
    cost('item level 82, 30% speed, without Forgemarks', 'Boots_int', FOUR, 1, FORGEMARKS);
    const base = data.bases.get('Boots_int')!;
    const at = (mod: string, tierIndex: number) => ({ modId: `Boots_int/${mod}`, tierName: data.mods.get(`Boots_int/${mod}`)!.tiers[tierIndex]!.name });
    const state = {
      base, level: 64, rarity: 'rare', prefixes: [at('MovementVelocity', 3), at('IncreasedLife', 6)],
      suffixes: [at('FireResistance', 5), at('LifeRegeneration', 0)],
    } as unknown as ItemState;
    const tiers = data.mods.get('Boots_int/ColdResistance')!.tiers.length;
    for (const tier of [undefined, 'greater', 'perfect'] as const) for (const want of [tiers - 1, 2]) {
      const p = stepProbability(data, state, {
        currency: 'forgemark', marks: ['Boots_int/LifeRegeneration'], material: 'hide',
        adds: [{ modId: 'Boots_int/ColdResistance', minTierIndex: tiers - 1 - want }], ...(tier ? { tier } : {}),
      });
      console.log(`Forgemark ${tier ?? 'basic'}: Cold Resistance T${want + 1} or better ${(100 * p).toFixed(2)}%`);
    }
  },
  desecration() {
    const base = data.bases.get('Wands')!;
    const state = { base, level: LEVEL, rarity: 'rare', prefixes: [], suffixes: [] } as unknown as ItemState;
    const id = 'Wands/Desecrated_IncreasedCastSpeed_2';
    for (const side of [undefined, 'suffix'] as const) for (const rerolls of [0, 1]) {
      const only = side ? { constrainTo: side } : {};
      const odds = (p: number): string => `${(100 * p).toFixed(1)}%`;
      console.log(`${side ?? 'either side'}, ${rerolls} reroll: bone alone ${odds(boneOffers(data, state, id, { ...only, reroll: rerolls === 1 }))}, `
        + `Sovereign ${odds(desecrationOffered(desecrationBossAnySideProbability(data, state, id, { omen: 'sovereign', ...only }), rerolls))}`);
    }
    cost('Wand: Cast Speed on Full Mana, Spell Damage T3', 'Wands', [['Desecrated_IncreasedCastSpeed_2', 1], ['WandMoreSpellDamage', 3]], 1);
  },
};
const part = parts[process.argv[2] ?? ''];
if (!part) { console.error(`which part? ${Object.keys(parts).join(' | ')}`); process.exit(2); }
part();
