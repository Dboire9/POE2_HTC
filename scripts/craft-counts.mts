// Which crafts players looked for: reads the totals `/api/craft` kept, prints the lists and saves a copy.
//
//   npm run craft-counts                 # the last 7 days and today so far, the real site
//   npm run craft-counts -- --days 30
//   npm run craft-counts -- --beta       # beta's own totals
//   npm run craft-counts -- --forget     # take the two values out of the keyring
//
// It asks for two values from Vercel (Settings > Environment Variables): KV_REST_API_URL and
// KV_REST_API_READ_ONLY_TOKEN. Use the READ-ONLY token: with it this script cannot change or delete a count. What you
// type is not shown. Once the store has accepted both, they are kept in the desktop's keyring, which is encrypted, and
// not asked for again; never in a file. Without `secret-tool` (Debian: libsecret-tools) they are asked for every time.
// Set in the environment under the same names, they come from there and are not kept.
//
// The copy, of full days only, goes to ~/.local/share/poe2htc/, outside the project, whose repository is public. It is the only one
// left once the store drops a day (90 days).
import { spawnSync } from 'node:child_process';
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

const NAMES = ['KV_REST_API_URL', 'KV_REST_API_READ_ONLY_TOKEN'] as const;
/** The desktop's keyring, through `secret-tool`. The value goes in by its input, never as an argument others can list. */
const keyring = (verb: 'lookup' | 'store' | 'clear', name: string, value?: string): string | undefined => {
  const r = spawnSync('secret-tool', [
    verb, ...(verb === 'store' ? [`--label=poe2htc craft counts: ${name}`] : []), 'service', 'poe2htc-craft-counts', 'name', name,
  ], { encoding: 'utf8', ...(value === undefined ? {} : { input: value }) });
  return r.status === 0 ? r.stdout.trim() : undefined;
};
if (args.includes('--forget')) {
  for (const n of NAMES) keyring('clear', n);
  const left = NAMES.filter((n) => keyring('lookup', n));
  console.log(left.length === 0 ? 'Nothing is kept in the keyring any more.' : `Still in the keyring: ${left.join(', ')}`);
  process.exit(left.length === 0 ? 0 : 1);
}

/** What was typed this time, to keep once the store has accepted it. */
const typed = new Map<string, string>();
/** From the environment, then the keyring; else ask, without showing what is typed or pasted. */
async function ask(name: string): Promise<string> {
  const set = process.env[name] || keyring('lookup', name);
  if (set) return set.trim();
  process.stdout.write(`${name} (not shown): `);
  const silent = new Writable({ write(_chunk, _enc, done) { done(); } });
  const rl = createInterface({ input: process.stdin, output: silent, terminal: process.stdin.isTTY });
  const answer = await new Promise<string>((res) => { rl.question('', res); });
  rl.close();
  process.stdout.write('\n');
  const value = answer.trim().replace(/^["']|["']$/g, '');
  typed.set(name, value);
  return value;
}

const url = (await ask(NAMES[0])).replace(/\/+$/, '');
const token = await ask(NAMES[1]);
if (!url.startsWith('https://') || token === '') { console.error('Both values are needed, and the address starts with https://'); process.exit(1); }

// Days are UTC, as the store keeps them. Today is counted up to now.
const dates = Array.from({ length: days + 1 }, (_, i) => new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10)).reverse();
const today = dates[days]!;
const res = await fetch(`${url}/pipeline`, {
  method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(dates.map((d) => ['HGETALL', `crafts:${beta ? 'beta' : 'site'}:${d}`])),
});
if (!res.ok) { console.error(`The store answered HTTP ${res.status}. Check both values; "npm run craft-counts -- --forget" has them asked for again.`); process.exit(1); }
const answers = (await res.json()) as { result?: string[]; error?: string }[];
const failed = answers.find((a) => a.error !== undefined);
if (failed) { console.error(`The store refused: ${failed.error}`); process.exit(1); }
if (typed.size > 0) {
  const kept = [...typed].every(([n, v]) => keyring('store', n, v) !== undefined);
  console.log(kept ? 'Kept in the keyring: not asked for next time.' : 'Not kept: no keyring here (secret-tool), so they will be asked for again.');
}
// The store gives a hash as one flat list: field, count, field, count…
const byDay: Record<string, DayTotals> = Object.fromEntries(dates.map((d, i) => {
  const flat = answers[i]?.result ?? [];
  return [d, Object.fromEntries(flat.flatMap((f, j) => (j % 2 === 0 ? [[f, Number(flat[j + 1])] as const] : [])))];
}));

const patch = loadShippedPatch(SHIPPED_PATCH_DIR);
const r = reportOf(patch, addDays(Object.values(byDay)));
const show = (title: string, rows: readonly Row[], most = 15): void => {
  if (rows.length === 0) return;
  console.log(`\n${title}`);
  for (const x of rows.slice(0, most)) console.log(`${String(x.count).padStart(7)}  ${x.name}`);
  if (rows.length > most) console.log(`         and ${rows.length - most} more`);
};
console.log(`\n${beta ? 'Beta' : 'poe2htc.com'}, ${dates[0]} to ${today}, today so far: ${r.crafts} crafts`
  + ` (${r.ready} ready-made ones apart, ${r.unknown} counts left out as unknown)`);
console.log(`Today: ${reportOf(patch, byDay[today] ?? {}).crafts} crafts`);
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
const file = join(dir, `crafts-${beta ? 'beta-' : ''}${dates[0]}-to-${dates[days - 1]}.json`);
writeFileSync(file, `${JSON.stringify(Object.fromEntries(Object.entries(byDay).filter(([d]) => d !== today)), null, 1)}\n`);
console.log(`\nSaved: ${file}`);
