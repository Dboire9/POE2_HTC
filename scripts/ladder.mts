// The ladder planner against the exact MDP (docs/ladder-design.md; TODO 27, phase 2 machine check).
// Each craft is the build-up list of scripts/build-up.mts — the first prefixes and suffixes of a base, at
// their second and first tier — started from an EMPTY RARE (the ladder starts from a Rare, and the MDP is
// asked the same question: no restart). Both solve on the same sheet, with the same options; the gate is
// ladder >= MDP everywhere, since with today's moves (Exalts, side Annulments, plain Chaos) the ladder is a
// sub-policy-class of the MDP. A violation is a bug, not a result.
//
//   npx tsx scripts/ladder.mts [sheetDir] [targets] [tolerance]
//
// `sheetDir` holds a prices.json (default: the shipped sheet, data/patches/0.5.0); `targets` is how many
// targets per craft (default 4).
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { ladderFromItem } from '../packages/optimizer/src/ladder.ts';
import { markovFromItem } from '../packages/optimizer/src/markovFromItem.ts';
import { buildItemState, toTierTargets } from '../src/lib/engineMap.ts';

const dir = process.argv[2] ?? SHIPPED_PATCH_DIR;
const count = Number(process.argv[3] ?? 4);
const tolerance = Number(process.argv[4] ?? 1e-8);
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const prices = loadPrices(dir);

console.log(`sheet ${dir}, ${count} targets, tolerance ${tolerance}`);
console.log('craft'.padEnd(22), 'ladder E'.padStart(14), 'MDP E'.padStart(14), 'ratio'.padStart(8), 'states'.padStart(7), 'ladder s'.padStart(9), 'MDP s'.padStart(8), 'feasible');
let bad = 0;
for (const baseId of ['Wands', 'Rings', 'Amulets']) {
  const b = data.bases.get(baseId)!;
  for (const tier of [2, 1]) {
    const ids = [...b.pools.normal.prefixes.slice(0, Math.ceil(count / 2)), ...b.pools.normal.suffixes.slice(0, Math.floor(count / 2))];
    const targets = toTierTargets(data, ids.map((id) => ({ modId: id, tierDisplay: Math.min(tier, data.mods.get(id)!.tiers.length) })));
    const start = buildItemState(data, { baseId, level: 82, rarity: 'rare', prefixes: [], suffixes: [] });
    let t = Date.now();
    const l = ladderFromItem(data, prices, start, targets, { tolerance, maxIters: 50_000_000 });
    const ls = (Date.now() - t) / 1000;
    t = Date.now();
    const m = markovFromItem(data, prices, start, targets, { tolerance, maxIters: 50_000_000, solver: 'policy', exactEvaluation: true });
    const ms = (Date.now() - t) / 1000;
    // Ladder >= MDP, to the solvers' own tolerance (relative).
    const violation = l.feasible && m.feasible && l.expectedCost < m.expectedCost * (1 - 1e-6);
    if (violation) bad++;
    const ratio = l.feasible && m.feasible ? (l.expectedCost / m.expectedCost).toFixed(4) : 'n/a';
    console.log(`${baseId} x${count} T${tier}`.padEnd(22), (l.feasible ? l.expectedCost.toFixed(4) : 'none').padStart(14),
      (m.feasible ? m.expectedCost.toFixed(4) : 'none').padStart(14), ratio.padStart(8), String(l.states).padStart(7),
      ls.toFixed(2).padStart(9), ms.toFixed(2).padStart(8),
      `${l.feasible} ${l.bound}${l.reason ? ` (${l.reason.slice(0, 60)})` : ''}${violation ? '  VIOLATION' : ''}`);
  }
}
console.log(bad === 0 ? 'GATE PASSED (ladder >= MDP everywhere)' : `GATE FAILED on ${bad}`);
process.exit(bad === 0 ? 0 : 1);
