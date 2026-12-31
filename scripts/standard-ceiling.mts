// How often does Search effort "standard" (15 s clock) answer a ceiling where "exhaustive" (900 s clock)
// settles exactly? The "build-up" craft set (the first prefixes and suffixes of four bases, 4 to 6 of them)
// plus the five-T1 Wand of scripts/method-check.mts, each through `runSolve` (`kind: 'lab'`). TODO 34.
//
//   npx tsx scripts/standard-ceiling.mts [--effort standard|exhaustive|both] [--only <substring>]
//                                        [--out <file.jsonl>] [--list]
//
// One line per craft: the Standard answer | the Exhaustive answer | ratio | verdict. `--out` appends one
// JSON line per (craft, effort) so runs can be split over processes and merged. Standard is a wall clock:
// run it alone, one process, nothing else heavy running. `--only` matches the craft name (case-insensitive).
import { appendFileSync, readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { runSolve } from '../src/lib/solve.ts';
import { limitsFor } from '../src/lib/searchEffort.ts';
import { readGear, type StreamerFile } from '../src/lib/gearReading.ts';
import type { TargetInput } from '../src/lib/engineTypes.ts';

const arg = (k: string): string | undefined => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? undefined : process.argv[i + 1]; };
const effortArg = arg('effort') ?? 'both';
const only = arg('only')?.toLowerCase();
const out = arg('out');
const efforts = effortArg === 'both' ? ['standard', 'exhaustive'] : [effortArg];
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const eng = { data, prices: loadPrices(SHIPPED_PATCH_DIR) };
const sheet = (JSON.parse(readFileSync(`${SHIPPED_PATCH_DIR}/prices.json`, 'utf8')) as { updated?: string }).updated ?? '?';

const crafts: { name: string; baseId: string; level: number; targets: TargetInput[] }[] = [];
for (const baseId of ['Wands', 'Rings', 'Amulets', 'Body_Armours_str']) {
  const b = data.bases.get(baseId)!;
  for (const tier of [2, 1]) {
    for (const n of [4, 5, 6]) {
      const ids = [...b.pools.normal.prefixes.slice(0, Math.ceil(n / 2)), ...b.pools.normal.suffixes.slice(0, Math.floor(n / 2))];
      const targets = ids.map((id) => ({ modId: id, tierDisplay: Math.min(tier, data.mods.get(id)!.tiers.length) }));
      crafts.push({ name: `${baseId} x${n} T${tier}`, baseId, level: 82, targets });
    }
  }
}
const file = JSON.parse(readFileSync('scripts/fixtures/gear-2026-09-16.json', 'utf8')) as StreamerFile;
const z = file.characters.find((c) => c.profile === 'gear-b')!;
for (const i of [1, 9]) {
  const goal = readGear(data, z.items[i]!).goal;
  crafts.push({ name: `streamer item ${i} (${z.items[i]!.name})`, baseId: goal.baseId, level: goal.level, targets: [...goal.targets] });
}
crafts.push({
  name: 'Wand 5 T1 (method-check)', baseId: 'Wands', level: 82,
  targets: ['Wands/GlobalIncreaseChaosSpellSkillGemLevelWeapon', 'Wands/WandMoreSpellDamageManaHybrid', 'Wands/WandMoreSpellDamage', 'Wands/IncreasedCastSpeed', 'Wands/SpellCriticalStrikeChance']
    .map((modId) => ({ modId, tierDisplay: 1 })),
});

if (process.argv.includes('--list')) { crafts.forEach((c) => console.log(c.name)); process.exit(0); }

interface Row { name: string; effort: string; feasible: boolean; bound: string | null; cost: number | null; withoutBones: boolean; states: number | null; seconds: number }
const exact = (r: Row | undefined): boolean => !!r && r.feasible && r.bound === 'exact';
const show = (r: Row | undefined): string => !r ? '-'
  : !r.feasible || r.cost === null ? `none in ${r.seconds.toFixed(1)} s`
    : `${r.bound === 'upper' ? '≤' : r.bound === 'lower' ? '≥' : r.bound ?? '?'} ${r.cost}${r.withoutBones ? ' (no bones)' : ''}, ${r.states ?? '?'} states, ${r.seconds.toFixed(1)} s`;

console.log(`sheet ${sheet}, nproc ${cpus().length}, efforts ${efforts.join('+')}${only ? `, only "${only}"` : ''}`);
for (const c of crafts) {
  if (only && !c.name.toLowerCase().includes(only)) continue;
  const rows: Record<string, Row> = {};
  for (const effort of efforts) {
    const t0 = Date.now();
    const r = runSolve(eng, { kind: 'lab', from: { baseId: c.baseId, level: c.level }, targets: c.targets, effort: limitsFor(effort) });
    const seconds = (Date.now() - t0) / 1000;
    const m = (r.kind === 'lab' ? r.markov : null) as { feasible: boolean; bound?: string; expectedCost?: number; withoutBones?: boolean; routes?: { keys: unknown[] } } | null;
    const row: Row = {
      name: c.name, effort, feasible: !!m?.feasible, bound: m?.feasible ? m.bound ?? null : null,
      cost: m?.feasible ? m.expectedCost ?? null : null, withoutBones: !!m?.withoutBones, states: m?.routes?.keys.length ?? null, seconds,
    };
    rows[effort] = row;
    if (out) appendFileSync(out, `${JSON.stringify(row)}\n`);
  }
  const s = rows['standard'];
  const x = rows['exhaustive'];
  const ratio = s && x && s.bound === 'upper' && exact(x) ? s.cost! / x.cost! : NaN;
  let verdict = '';
  if (s && x) {
    verdict = exact(s) && exact(x) ? (Math.abs(s.cost! - x.cost!) / x.cost! <= 1e-5 ? 'same' : 'DIFF')
      : exact(x) ? (s.bound === 'upper' ? `CEILING x${ratio.toFixed(2)}` : 'LOWER/none')
        : exact(s) ? 'STANDARD-EXACT-ONLY' : (s.feasible || x.feasible) ? 'both-bound' : 'none';
  }
  console.log(`${c.name.padEnd(40)} S ${show(s)} | X ${show(x)}${Number.isNaN(ratio) ? '' : ` | ratio ${ratio}`}${verdict ? ` | ${verdict}` : ''}`);
}
