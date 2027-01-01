// Solve random crafts, play each plan out, and report any whose shown cost does not match (src/test/randomCrafts.ts) or whose
// *Check my method* does not add up (src/test/randomMethods.ts).
//
//   npm run random-crafts -- --seed 20261224 --count 60            a quarter of a night, or any slice of one
//   npm run random-crafts -- --seed 20261224 --only 17              one craft again, as a report names it
//
// `--shard 2/4` plays every fourth craft from the second. Exits 1 when a craft is off or a plan broke.
import { appendFileSync } from 'node:fs';
import { loadPatch, SHIPPED_PATCH_DIR } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { describeCraft, randomCraft, type Verdict } from '../src/test/randomCrafts.ts';
import { checkNight } from '../src/test/randomMethods.ts';

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
};
const whole = (name: string, fallback: number): number => {
  const v = Number(arg(name) ?? fallback);
  if (!Number.isInteger(v) || v < 0) throw new Error(`--${name} must be a whole number`);
  return v;
};
const seed = whole('seed', Number(new Date().toISOString().slice(0, 10).replaceAll('-', '')));
const count = whole('count', 60);
const only = arg('only') === undefined ? undefined : whole('only', 0);
const [shard = 1, shards = 1] = (arg('shard') ?? '1/1').split('/').map(Number);
if (!(shard >= 1 && shard <= shards)) throw new Error('--shard is i/n, counted from 1');

const eng = { data: loadPatch(SHIPPED_PATCH_DIR), prices: loadPrices(SHIPPED_PATCH_DIR) };
const picked = only !== undefined ? [only] : Array.from({ length: count }, (_, i) => i).filter((i) => i % shards === shard - 1);
const ex = (x: number): string => x.toLocaleString('en', { maximumFractionDigits: x < 100 ? 2 : 0 });
const say = (v: Verdict): string => (v.kind === 'agrees' || v.kind === 'off'
  ? `shown ${ex(v.cost)} ex, played ${ex(v.played.mean)} ± ${ex(v.played.stdErr)} over ${v.played.runs.toLocaleString('en')} crafts: ${v.gap > 0 ? '+' : ''}${(100 * v.gap).toFixed(1)}%`
  : v.why + (v.kind === 'skipped' && v.detail ? `: ${v.detail}` : ''));

const bad: string[] = [];
const tally = new Map<string, number>();
const gaps: number[] = [];
let methods = 0;
for (const i of picked) {
  const craft = randomCraft(eng.data, seed, i);
  const t0 = Date.now();
  let v: Verdict;
  try { v = checkNight(eng, craft, i, () => { methods++; }); } catch (e) { v = { kind: 'broken', why: `threw: ${e instanceof Error ? e.message : String(e)}` }; }
  const kind = v.kind === 'skipped' ? `skipped, ${v.why}` : v.kind;
  tally.set(kind, (tally.get(kind) ?? 0) + 1);
  if (v.kind === 'agrees' || v.kind === 'off') gaps.push(v.gap);
  const line = `#${i} ${v.kind.toUpperCase()} ${say(v)} · ${describeCraft(eng.data, craft)}`;
  console.log(`${line} · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (v.kind === 'off' || v.kind === 'broken') bad.push(line);
}

const compared = gaps.length;
const mean = gaps.reduce((a, b) => a + b, 0) / Math.max(1, compared);
const report = [
  `### Random crafts, seed ${seed}${shards > 1 ? `, part ${shard} of ${shards}` : ''}`,
  '', ...[...tally].map(([k, n]) => `- ${k}: ${n}`),
  `- average gap over the ${compared} compared: ${(100 * mean).toFixed(2)}% (above 0: playing costs more than shown)`,
  `- methods checked against the best plan: ${methods}`,
  ...(bad.length === 0 ? [] : [
    '', '**To look at** (gap = what playing costs against the cost shown):', '', ...bad.map((b) => `- ${b}`),
    '', `On this commit: \`npm run random-crafts -- --seed ${seed} --only N\``,
  ]),
].join('\n');
console.log(`\n${report}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
// A night that compared next to nothing proves nothing, and must not pass for one that found nothing.
if (only === undefined && compared < picked.length / 3) {
  console.error(`only ${compared} of ${picked.length} crafts could be compared`);
  process.exitCode = 1;
}
if (bad.length > 0) process.exitCode = 1;
