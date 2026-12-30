// How long the big crafts on a held Ring take, and what they answer (TODO 60): the seven a player waits longest for, through
// the app's own path at Standard, on one price sheet.
//
//   npx tsx scripts/ring-speed.mts [--only 1,4] [--sheet <prices.json>] [--effort standard] [--json <file>]
//
// Run it ALONE, and compare two versions by interleaving their runs and taking medians: one run differs from the next by up to 40%.
// The unwanted modifiers of rows 5 and 6 were not recorded with the first measurements; the ones here give TODO 60's costs. What was
// fractured in row 7 was not either, and its cost here differs.
import { appendFileSync, readFileSync } from 'node:fs';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../packages/engine/src/loadPatch.ts';
import { indexPrices } from '../packages/optimizer/src/cost.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import type { ExistingItem, ItemModInput, TargetInput } from '../src/lib/engineTypes.ts';
import { limitsFor } from '../src/lib/searchEffort.ts';
import { runSolve } from '../src/lib/solve.ts';

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const only = arg('only')?.split(',').map(Number);
const sheet = arg('sheet');
const prices = sheet === undefined ? loadPrices(SHIPPED_PATCH_DIR) : indexPrices(JSON.parse(readFileSync(sheet, 'utf8')));
const eng = { data: loadShippedPatch(SHIPPED_PATCH_DIR), prices };

const m = (name: string, tierDisplay: number, extra: Partial<ItemModInput> = {}): ItemModInput => ({ modId: `Rings/${name}`, tierDisplay, ...extra });
/** Each argument is a place on the finished item; more than one modifier in it is an "or". */
const want = (...places: (readonly ItemModInput[])[]): TargetInput[] =>
  places.flatMap((p, slot) => p.map(({ modId, tierDisplay }) => ({ modId, tierDisplay, slot })));

const PHYS = m('PhysicalDamage', 1), FIRE_RES = m('FireResistance', 2), RARITY = m('ItemFoundRarityIncrease', 1);
const ALLOY = m('PerfectEssence_IncreasedCastSpeed', 1);
const adds = (tier: number): ItemModInput[] => [m('ColdDamage', tier), m('FireDamage', tier), m('LightningDamage', tier)];
const magic: ExistingItem = { baseId: 'Rings', level: 82, rarity: 'magic', prefixes: [PHYS], suffixes: [FIRE_RES] };
const rare: ExistingItem = {
  baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [m('PhysicalDamage', 2), m('EvasionRating', 4)], suffixes: [m('Strength', 4), m('ManaRegeneration', 3)],
};
const fractured: ExistingItem = {
  baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [m('PhysicalDamage', 2), m('IncreasedMana', 6, { fractured: true }), m('IncreasedAccuracy', 4)],
  suffixes: [m('ColdResistance', 2), m('AllResistances', 2)],
};
const fireOr = [m('FireDamage', 5), m('FireDamagePercentage', 3)];
const crafts: { readonly item: ExistingItem; readonly targets: TargetInput[] }[] = [
  { item: magic, targets: want([PHYS], [FIRE_RES], [m('IncreasedLife', 3)], [RARITY], fireOr, [m('ColdResistance', 5), m('LightningResistance', 5)]) },
  { item: magic, targets: want([PHYS], [FIRE_RES], [m('IncreasedLife', 3)], [RARITY], fireOr, [m('AllResistances', 5), m('ColdResistance', 8), m('LightningResistance', 8)]) },
  { item: magic, targets: want([PHYS], [FIRE_RES], [m('IncreasedLife', 2)], [RARITY], [m('AllResistances', 2), m('ColdResistance', 2), m('LightningResistance', 2)]) },
  { item: magic, targets: want([PHYS], [FIRE_RES], [m('IncreasedLife', 3)], [RARITY], fireOr) },
  { item: rare, targets: want([m('PhysicalDamage', 2)], [m('ChaosResistance', 2)], [ALLOY], adds(2)) },
  { item: rare, targets: want([m('PhysicalDamage', 2)], [m('ChaosResistance', 2)], [ALLOY], [m('LightningDamage', 2)]) },
  { item: fractured, targets: want([m('PhysicalDamage', 2)], [m('IncreasedMana', 6)], [m('ColdResistance', 2)], [m('AllResistances', 2)], adds(1), [ALLOY]) },
];

for (const [i, { item, targets }] of crafts.entries()) {
  if (only && !only.includes(i + 1)) continue;
  const began = performance.now();
  const { markov } = runSolve(eng, { kind: 'item', item, targets, effort: limitsFor(arg('effort') ?? 'standard'), uses: true });
  const row = {
    row: i + 1, seconds: Math.round((performance.now() - began) / 100) / 10, cost: markov.expectedCost, bound: markov.bound,
    ...(markov.reason === undefined ? {} : { reason: markov.reason }), ...(markov.whittled ? { whittled: markov.whittled } : {}),
    ...(markov.omenUntried ? { omenUntried: true } : {}),
  };
  console.log(JSON.stringify(row));
  const out = arg('json');
  if (out !== undefined) appendFileSync(out, `${JSON.stringify(row)}\n`);
}
