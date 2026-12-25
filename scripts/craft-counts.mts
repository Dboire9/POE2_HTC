// Which crafts players looked for: reads the totals `/api/craft` kept, and opens them as a page in the browser.
//
//   npm run craft-counts                 # poe2htc.com
//   npm run craft-counts -- --beta       # beta's own totals
//   npm run craft-counts -- --no-open    # write the page, open nothing
//   npm run craft-counts -- --forget     # take the two values out of the keyring
//
// It asks for two values from Vercel (Settings > Environment Variables): KV_REST_API_URL and
// KV_REST_API_READ_ONLY_TOKEN. Use the READ-ONLY token: with it this script cannot change or delete a count. What you
// type is not shown. Once the store has accepted both, they are kept in the desktop's keyring, which is encrypted, and
// not asked for again; never in a file. Without `secret-tool` (Debian: libsecret-tools) they are asked for every time.
// Set in the environment under the same names, they come from there and are not kept.
//
// Both files go to ~/.local/share/poe2htc/, outside the project, whose repository is public: the page, and the totals
// of every full day read so far. The store drops a day after 90; that file keeps it, and the page reads from both.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { countsPage, datesBetween } from '../src/lib/craftCountsPage.ts';
import { keepDays, readKept, readTotals, type DayTotals } from '../src/lib/craftCountsReport.ts';

const args = process.argv.slice(2);
const beta = args.includes('--beta');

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
const today = new Date().toISOString().slice(0, 10);
const dates = datesBetween(new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10), today);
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

const dir = join(homedir(), '.local', 'share', 'poe2htc');
mkdirSync(dir, { recursive: true });
/** Written beside and moved over, so that a run cut short leaves the last good file. */
const write = (name: string, text: string): string => {
  const file = join(dir, name);
  writeFileSync(`${file}.new`, text);
  renameSync(`${file}.new`, file);
  return file;
};
const site = beta ? 'beta' : 'site';
const keptFile = join(dir, `craft-totals-${site}.json`);
const kept = existsSync(keptFile) ? readKept(readFileSync(keptFile, 'utf8')) : {};
if (kept === null) { console.error(`Cannot read ${keptFile}. Nothing was changed: move it away to start a new one.`); process.exit(1); }
const full = keepDays(kept, byDay, today);
write(`craft-totals-${site}.json`, `${JSON.stringify(full, null, 1)}\n`);

const patch = loadShippedPatch(SHIPPED_PATCH_DIR);
const page = write(`craft-counts-${site}.html`, countsPage(patch, {
  days: { ...full, [today]: byDay[today] ?? {} }, today, beta, rates: loadPrices(SHIPPED_PATCH_DIR).currency,
  readAt: new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }),
}));
console.log(`${beta ? 'Beta' : 'poe2htc.com'}, today so far: ${readTotals(patch, byDay[today] ?? {}).crafts} crafts. The page: ${page}`);
if (!args.includes('--no-open')) {
  spawn('xdg-open', [page], { detached: true, stdio: 'ignore' }).on('error', () => { console.log('Open it in your browser.'); }).unref();
}
