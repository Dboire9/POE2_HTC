// Which crafts players looked for: reads the totals `/api/craft` kept, prints the lists and saves a copy.
//
//   npm run craft-counts                 # the last 7 full days, the real site
//   npm run craft-counts -- --days 30
//   npm run craft-counts -- --beta       # today included, beta's own totals
//
// It asks for two values from Vercel (Settings > Environment Variables): KV_REST_API_URL and
// KV_REST_API_READ_ONLY_TOKEN. What you type is not shown and never written down. Use the READ-ONLY token: with it
// this script cannot change or delete a count. Set in the environment under the same names, they are not asked for.
//
// The copy goes to ~/.local/share/poe2htc/, outside the project, whose repository is public. It is the only one
// left once the store drops a day (90 days).
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../packages/engine/src/loadPatch.ts';
import { addDays, reportOf, type DayTotals, type Row } from '../src/lib/craftCountsReport.ts';

const args = process.argv.slice(2);
const beta = args.includes('--beta');
const at = args.indexOf('--days');
const days = at < 0 ? 7 : Number(args[at + 1]);
if (!Number.isInteger(days) || days < 1 || days > 90) { console.error('--days takes a whole number from 1 to 90'); process.exit(1); }

/** Ask without showing what is typed or pasted. */
async function ask(name: string): Promise<string> {
  const set = process.env[name];
  if (set) return set.trim();
  process.stdout.write(`${name} (not shown): `);
  const silent = new Writable({ write(_chunk, _enc, done) { done(); } });
  const rl = createInterface({ input: process.stdin, output: silent, terminal: process.stdin.isTTY });
  const answer = await new Promise<string>((res) => { rl.question('', res); });
  rl.close();
  process.stdout.write('\n');
  return answer.trim().replace(/^["']|["']$/g, '');
}

const url = (await ask('KV_REST_API_URL')).replace(/\/+$/, '');
const token = await ask('KV_REST_API_READ_ONLY_TOKEN');
if (!url.startsWith('https://') || token === '') { console.error('Both values are needed, and the address starts with https://'); process.exit(1); }

// Full days for the site; beta is for trying things out, so today is what one wants to see.
const first = beta ? 0 : 1;
const dates = Array.from({ length: days }, (_, i) => new Date(Date.now() - (i + first) * 86_400_000).toISOString().slice(0, 10)).reverse();
const res = await fetch(`${url}/pipeline`, {
  method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(dates.map((d) => ['HGETALL', `crafts:${beta ? 'beta' : 'site'}:${d}`])),
});
if (!res.ok) { console.error(`The store answered HTTP ${res.status}. Check both values.`); process.exit(1); }
const answers = (await res.json()) as { result?: string[]; error?: string }[];
const failed = answers.find((a) => a.error !== undefined);
if (failed) { console.error(`The store refused: ${failed.error}`); process.exit(1); }
// The store gives a hash as one flat list: field, count, field, count…
const byDay: Record<string, DayTotals> = Object.fromEntries(dates.map((d, i) => {
  const flat = answers[i]?.result ?? [];
  return [d, Object.fromEntries(flat.flatMap((f, j) => (j % 2 === 0 ? [[f, Number(flat[j + 1])] as const] : [])))];
}));

const r = reportOf(loadShippedPatch(SHIPPED_PATCH_DIR), addDays(Object.values(byDay)));
const show = (title: string, rows: readonly Row[], most = 15): void => {
  if (rows.length === 0) return;
  console.log(`\n${title}`);
  for (const x of rows.slice(0, most)) console.log(`${String(x.count).padStart(7)}  ${x.name}`);
  if (rows.length > most) console.log(`         and ${rows.length - most} more`);
};
console.log(`\n${beta ? 'Beta' : 'poe2htc.com'}, ${dates[0]} to ${dates[dates.length - 1]}: ${r.crafts} crafts`
  + ` (${r.ready} ready-made ones apart, ${r.unknown} counts left out as unknown)`);
show('By tab', r.tabs);
show('How they ended', r.outcomes);
show('Time taken', r.times);
show('Average cost, in Exalted Orbs', r.costs);
show('Bases', r.bases);
show('Modifiers', r.mods, 25);
show('Crafts', r.combinations, 25);
show('Without an exact answer', r.trouble, 25);

const dir = join(homedir(), '.local', 'share', 'poe2htc');
mkdirSync(dir, { recursive: true });
const file = join(dir, `crafts-${beta ? 'beta-' : ''}${dates[0]}-to-${dates[dates.length - 1]}.json`);
writeFileSync(file, `${JSON.stringify(byDay, null, 1)}\n`);
console.log(`\nSaved: ${file}`);
