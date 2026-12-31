// Is a cost marked `exact` really the cheapest? Random crafts (src/test/randomCrafts.ts) solved several ways that share nothing
// but the craft: from the guessed plan as the app does, from phase A's values instead, and by value iteration run to 1e-12.
// The two passes that come after (whittling, own modifiers) are left out, so all of them answer the same question.
//
//   npx tsx scripts/exact-check.mts [seed] [count] [shard i/n] [viSeconds]
//
// The gate: no two that settle part by more than 1e-6 relative. Value iteration counts only where it reaches its tolerance
// within `viSeconds` (default 10); it creeps where a loop hardly ever ends, so "vi -" is common on dear crafts.
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { markovFromItem, type MarkovOptions } from '../packages/optimizer/src/markovFromItem.ts';
import { buildItemState, toTierTargets } from '../src/lib/engineMap.ts';
import type { ExistingItem } from '../src/lib/engineTypes.ts';
import { describeCraft, randomCraft } from '../src/test/randomCrafts.ts';

const seed = Number(process.argv[2] ?? 20261231);
const count = Number(process.argv[3] ?? 60);
const [shard = 1, shards = 1] = (process.argv[4] ?? '1/1').split('/').map(Number);
const viMillis = Number(process.argv[5] ?? 10) * 1000;
const GATE = 1e-6;
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const prices = loadPrices(SHIPPED_PATCH_DIR);

let bad = 0;
let compared = 0;
let refereed = 0;
for (let i = shard - 1; i < count; i += shards) {
  const craft = randomCraft(data, seed, i);
  const item: ExistingItem = craft.kind === 'item' ? craft.item
    : { baseId: craft.from.baseId, level: craft.from.level, rarity: 'normal', prefixes: [], suffixes: [] };
  const start = buildItemState(data, item);
  const targets = toTierTargets(data, craft.targets);
  const base: MarkovOptions = {
    solver: 'policy', maxIters: 20_000_000, maxMillis: 20_000, abyssalMark: true,
    ...(craft.kind === 'lab' ? { restartCost: craft.baseCost ?? 0 } : {}),
  };
  const ways: Record<string, MarkovOptions> = {
    app: base,
    phaseA: { ...base, heuristicSeed: false },
    vi: { ...base, solver: 'value', tolerance: 1e-12, maxMillis: viMillis },
  };
  const costs: Record<string, number> = {};
  for (const [name, opts] of Object.entries(ways)) {
    const m = markovFromItem(data, prices, start, targets, opts);
    if (m.feasible && m.bound === 'exact') costs[name] = m.expectedCost;
    if (name === 'app' && !(name in costs)) break;
  }
  const app = costs.app;
  if (app === undefined) { console.log(`#${i} - no exact cost · ${describeCraft(data, craft)}`); continue; }
  const rel = (x: number | undefined): string => (x === undefined ? '-' : ((app - x) / x).toExponential(1));
  const off = Object.values(costs).some((x) => Math.abs(app - x) > GATE * x);
  if (Object.keys(costs).length > 1) compared++;
  if (costs.vi !== undefined) refereed++;
  if (off) bad++;
  console.log(`#${i} ${off ? 'OFF' : 'ok'} ${app} ex, against phase A ${rel(costs.phaseA)}, vi ${rel(costs.vi)} · ${describeCraft(data, craft)}`);
}
console.log(`compared ${compared}, by value iteration ${refereed}, off ${bad}`);
process.exitCode = bad > 0 || compared === 0 ? 1 : 0;
