// What the Orb of Alchemy is worth to the average cost: the same crafts solved with and without it
// ("Currency I don't have": Orbs of Alchemy), as the app solves them, on today's price sheet.
//
//   npx tsx scripts/alchemy.mts examples [0-2] | boots | any | magic | tablets | replays | starters | random [seed] [count]
//
// One part a run, so they can go side by side. Each line: the cost without, the cost with, the change, the share of
// the plan's opening it takes, and both solve times.
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../packages/engine/src/loadPatch.ts';
import { whiteItem } from '../packages/engine/src/item.ts';
import { pricesForBase } from '../packages/optimizer/src/cost.ts';
import { markovFromItem } from '../packages/optimizer/src/markovFromItem.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { EXAMPLE_CRAFTS } from '../src/lib/exampleCrafts.ts';
import type { TargetInput } from '../src/lib/engineTypes.ts';
import { limitsFor } from '../src/lib/searchEffort.ts';
import { runSolve, type SolveRequest } from '../src/lib/solve.ts';
import { STARTER_RECIPES, targetsAt } from '../src/lib/starterRecipes.ts';
import { randomCraft } from '../src/test/randomCrafts.ts';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const eng = { data, prices: loadPrices(SHIPPED_PATCH_DIR) };
const effort = limitsFor('standard');
const changes: number[] = [];

function compare(name: string, req: SolveRequest): void {
  const run = (alchemy: boolean) => {
    const t = performance.now();
    const res = runSolve(eng, { ...req, playOut: false, excluded: alchemy ? [] : ['alchemy'] } as SolveRequest) as { markov: { feasible: boolean; bound: string; expectedCost: number; reason?: string; nodes: { action?: { currency?: string } }[] } };
    return { m: res.markov, s: (performance.now() - t) / 1000 };
  };
  const [a, b] = [run(false), run(true)];
  if (!a.m.feasible || !b.m.feasible) { console.log(`${name}: none (${a.m.reason ?? b.m.reason})`); return; }
  const change = 100 * (b.m.expectedCost / a.m.expectedCost - 1);
  if (a.m.bound === 'exact' && b.m.bound === 'exact') changes.push(change);
  console.log(`${change.toFixed(2).padStart(7)}%  ${a.m.expectedCost.toFixed(2)} -> ${b.m.expectedCost.toFixed(2)}`
    + `${a.m.bound === 'exact' && b.m.bound === 'exact' ? '' : ` [${a.m.bound}/${b.m.bound}]`}  ${a.s.toFixed(1)}s/${b.s.toFixed(1)}s  ${name}`);
}
const lab = (baseId: string, targets: readonly TargetInput[], more: object = {}, level = 82): SolveRequest =>
  ({ kind: 'lab', from: { baseId, level }, targets, effort, ...more }) as SolveRequest;

const args = process.argv.slice(3);
const parts: Readonly<Record<string, () => void>> = {
  examples() {
    for (const c of EXAMPLE_CRAFTS.filter((_, i) => i % 3 === Number(args[0] ?? 0))) for (const baseCost of [5]) compare(`${c.name}, base ${baseCost}`, lab(c.goal.baseId, c.goal.targets, { baseCost }));
  },
  boots() {
    const b = (l: readonly (readonly [string, number])[]) => l.map(([m, tierDisplay]) => ({ modId: `Boots_int/${m}`, tierDisplay }));
    const crafts: Record<string, TargetInput[]> = {
      'speed T2 + fire T3': b([['MovementVelocity', 2], ['FireResistance', 3]]),
      'speed T2, life T3, fire T3': b([['MovementVelocity', 2], ['IncreasedLife', 3], ['FireResistance', 3]]),
      'speed T2, life T3, fire T3, cold T3': b([['MovementVelocity', 2], ['IncreasedLife', 3], ['FireResistance', 3], ['ColdResistance', 3]]),
      'speed T1, life T1, fire T1': b([['MovementVelocity', 1], ['IncreasedLife', 1], ['FireResistance', 1]]),
    };
    for (const [n, t] of Object.entries(crafts)) for (const baseCost of [0, 1, 5, 20]) compare(`${n}, base ${baseCost}`, lab('Boots_int', t, { baseCost }));
  },
  any() {
    // Where it should do best: any tier will do, and the other slots may hold anything.
    const ids = ['Boots_int/IncreasedLife', 'Boots_int/FireResistance', 'Boots_int/ColdResistance', 'Boots_int/MovementVelocity'];
    for (const n of [1, 2, 3, 4]) for (const free of [0, 1, 2]) for (const baseCost of [0, 5]) {
      const targets = ids.slice(0, n).map((modId) => ({ modId, tierDisplay: 99 }));
      compare(`${n} any-tier, ${free} free a side, base ${baseCost}`, lab('Boots_int', targets, { baseCost, spare: { prefixes: free, suffixes: free } }));
    }
  },
  tablets() {
    for (const base of [...data.bases.values()].filter((x) => x.category === 'Tablets')) {
      const { prefixes: P, suffixes: Q } = base.pools.normal;
      const own = (l: readonly string[]) => [...l].sort((x, y) => data.mods.get(x)!.tiers[0]!.weight - data.mods.get(y)!.tiers[0]!.weight);
      const [p, q] = [own(P), own(Q)];
      const mid = <T,>(l: readonly T[]): T => l[Math.floor(l.length / 2)]!;
      for (const [n, ids] of [['rarest suffix', [q[0]!]], ['middle suffix', [mid(q)]], ['middle pair', [mid(p), mid(q)]], ['rare pair', [p[1]!, q[1]!]]] as const) {
        for (const baseCost of [1, 20, 100]) {
          const n1 = ids.filter((i) => P.includes(i)).length;
          compare(`${base.id} ${n}, plain ${baseCost}`, lab(base.id, ids.map((modId) => ({ modId, tierDisplay: 1 })), {
            baseCost, smallLattice: true, fillOnFinish: true, spare: { prefixes: 2 - n1, suffixes: 2 - (ids.length - n1) },
          }, 100));
        }
      }
    }
  },
  replays() {
    // Each plan played out on real tablets, three seeds, against the cost it shows.
    for (const base of ['Tablets_ritual', 'Tablets_temple', 'Tablets_overseer'].filter((b) => data.bases.has(b))) {
      const q = [...data.bases.get(base)!.pools.normal.suffixes].sort((x, y) => data.mods.get(x)!.tiers[0]!.weight - data.mods.get(y)!.tiers[0]!.weight);
      for (const baseCost of [1, 20]) {
        const got = [1, 2, 3].map((seed) => markovFromItem(data, pricesForBase(eng.prices, data.bases.get(base)!), whiteItem(data.bases.get(base)!, 100), [{ modId: q[0]! }],
          { restartCost: baseCost, fillOnFinish: true, solver: 'policy', spare: { prefixes: 2, suffixes: 1 }, replay: { runs: 20_000, seed } }));
        const off = got.map((r) => (r.replay?.ok ? `${(100 * (r.replay.meanCost / r.expectedCost - 1)).toFixed(1)}%` : r.replay?.reason));
        const uses = got[0]!.replay?.ok ? (got[0]!.replay.movesPerCraft['alchemy'] ?? 0).toFixed(1) : '-';
        console.log(`${base} rarest suffix, plain ${baseCost}: ${got[0]!.expectedCost.toFixed(2)} ${got[0]!.bound}, played out ${off.join(' ')}, Alchemy a craft ${uses}`);
      }
    }
  },
  starters() {
    for (const r of STARTER_RECIPES) for (const level of [r.levels.from, 12, 40, r.levels.to]) {
      const at = targetsAt(data, r, level);
      if (at) compare(`${r.name} at ${level}`, lab(r.baseId, at.targets, { priceBasis: 'found', spare: at.spare }, level));
    }
  },
  magic() {
    // A Magic item already held: it cannot be bought again, so a wrong modifier has to come off or be written over.
    const held = [['Boots_int', 'LifeRegeneration', 'ItemFoundRarityIncrease'], ['Rings', 'LifeRegeneration', 'IncreasedAccuracy']] as const;
    for (const [baseId, s1, p1] of held) for (const want of [['IncreasedLife'], ['IncreasedLife', 'FireResistance'], ['IncreasedLife', 'FireResistance', 'ColdResistance']]) for (const tierDisplay of [3, 99]) {
      const has = (m: string) => data.mods.has(`${baseId}/${m}`);
      const at = (m: string) => (has(m) ? [{ modId: `${baseId}/${m}`, tierDisplay: 5 }] : []);
      compare(`${baseId}, Magic with junk, wants ${want.join(', ')} T${tierDisplay}`, {
        kind: 'item', item: { baseId, level: 82, rarity: 'magic', prefixes: at(p1), suffixes: at(s1) },
        targets: want.map((m) => ({ modId: `${baseId}/${m}`, tierDisplay })), effort,
      } as SolveRequest);
    }
  },
  random() {
    const [seed = 7, count = 24] = args.map(Number);
    for (let i = 0; i < count; i++) compare(`random #${i}`, { ...randomCraft(data, seed, i), effort: { ...effort, maxMillis: 8000 } } as SolveRequest);
  },
};
const part = parts[process.argv[2] ?? ''];
if (!part) throw new Error(`a part: ${Object.keys(parts).join(' | ')}`);
part();
const sorted = [...changes].sort((x, y) => x - y);
console.log(`== ${process.argv[2]}: ${changes.length} exact; cheaper by over 1%: ${changes.filter((c) => c < -1).length}; over 5%: ${changes.filter((c) => c < -5).length}; median ${sorted[Math.floor(sorted.length / 2)]?.toFixed(2)}%; best ${sorted[0]?.toFixed(2)}%`);
