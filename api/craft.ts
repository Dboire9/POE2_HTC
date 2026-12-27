/**
 * POST /api/craft — counts which crafts players look for, never who looks for them.
 *
 * The page sends one short note when a craft it was asked for ends (`src/lib/craftCounts.ts`): the tab, the base, the
 * item level, the modifiers wanted, those on an item already held, how it ended, and the RANGE its cost and time fell in. A second note, when the
 * page is left, names the parts of the site that visit used. This function adds 1 to that day's totals and keeps
 * nothing else: no address, no browser string, no time of day, and nothing that ties one total to another.
 *
 * OFF unless `VITE_CRAFT_COUNTS` is "on". The page reads the same variable at build time, so one switch in Vercel
 * stops both ends (it needs a redeploy, as every variable there does).
 *
 * THE STORE IS UPSTASH REDIS, over its REST address: one hash a day, one field a total, deleted after `KEEP_DAYS`.
 * Its two keys are server-only (Vercel's Upstash integration sets them); the page never sees them. Beta's counts go
 * under their own name, so trying things there never reaches the real totals.
 *
 * WHAT STOPS NONSENSE, given that anybody can post here: a strict shape (known words, ids of a fixed alphabet), a
 * limit per address and a ceiling on how many different totals one day may hold. It cannot tell an id that exists
 * from one that does not: the game data would have to be bundled with it. `scripts/craft-counts.mts` reads the
 * totals against the data and drops what is not in it. No BotID here, unlike `api/feedback.ts`: its script would
 * have to load on every visit, for a count.
 *
 * Self-contained on purpose: a relative import between Vercel Functions depends on how each file is compiled.
 */

export const TABS = ['plan', 'item', 'tablets'] as const;
export const OUTCOMES = ['solved', 'bound', 'ranout', 'toomany', 'impossible', 'failed', 'cancelled'] as const;
export const COSTS = ['none', 'under 1', '1 to 10', '10 to 100', '100 to 1k', '1k to 10k', '10k to 100k', 'over 100k'] as const;
export const TIMES = ['under 1 s', '1 to 5 s', '5 to 30 s', '30 s to 2 min', 'over 2 min'] as const;

/** The parts of the site worth knowing the use of. Few on purpose: each is one more command at the store. */
export const USES = ['along', 'lists', 'situations', 'headstart', 'sell', 'method', 'trade', 'share', 'prices', 'paste'] as const;
export type Use = typeof USES[number];

/** A modifier wanted: its id in our data, and the tier asked for as the page shows it (1 is the best). */
export type NotedMod = readonly [id: string, tier: number];
export const RARITIES = ['normal', 'magic', 'rare'] as const;
/** What can be said of a modifier on an item: fractured, put there by a bone, or both. */
export const MARKS = ['', 'f', 'd', 'fd'] as const;
/** A modifier on the item held, and its marks. */
export type HeldMod = readonly [id: string, tier: number, marks: typeof MARKS[number]];
export interface CraftNote {
  readonly tab: typeof TABS[number];
  readonly base: string;
  readonly level: number;
  /** One entry per position on the item; several modifiers in one entry are "any one of these". */
  readonly slots: readonly (readonly NotedMod[])[];
  /** The item the player already holds, on that tab: its modifiers and tiers, never its name, its rolls or its text. */
  readonly held?: { readonly rarity: typeof RARITIES[number]; readonly mods: readonly HeldMod[] };
  readonly outcome: typeof OUTCOMES[number];
  readonly cost: typeof COSTS[number];
  readonly time: typeof TIMES[number];
  /** A craft the site offered ready-made: what we suggest, not what players come for. */
  readonly ready: boolean;
}

const MAX_BODY = 4096;
const MAX_SLOTS = 8;
const MAX_MODS = 24;
/** Per address, per running instance of this function. */
export const LIMIT = { count: 40, windowMs: 10 * 60_000 } as const;
/** Different totals one day may hold. Past it, only the few fixed ones are still added to. */
export const MAX_FIELDS = 5000;
export const KEEP_DAYS = 90;

/** The alphabet of the ids in our data. None of the separators `fieldsOf` writes is in it. */
const ID = /^[A-Za-z0-9_/.%-]{1,120}$/;
const oneOf = <T extends string>(all: readonly T[], v: unknown): T | null => all.find((x) => x === v) ?? null;

const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const isTier = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 30;

/** The item held, or null for anything that is not one. */
function parseHeld(raw: unknown): NonNullable<CraftNote['held']> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const rarity = oneOf(RARITIES, r.rarity);
  if (rarity === null || !Array.isArray(r.mods) || r.mods.length > MAX_SLOTS) return null;
  const mods: HeldMod[] = [];
  for (const m of r.mods as unknown[]) {
    if (!Array.isArray(m) || m.length !== 3) return null;
    const [id, tier, said] = m as unknown[];
    const marks = oneOf(MARKS, said);
    if (!isId(id) || !isTier(tier) || marks === null) return null;
    mods.push([id, tier, marks]);
  }
  return { rarity, mods };
}

/** The note as the page sends it, or null for anything else. */
export function parseNote(raw: unknown): CraftNote | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const tab = oneOf(TABS, r.tab);
  const outcome = oneOf(OUTCOMES, r.outcome);
  const cost = oneOf(COSTS, r.cost);
  const time = oneOf(TIMES, r.time);
  const { base, level } = r;
  if (tab === null || outcome === null || cost === null || time === null) return null;
  if (!isId(base)) return null;
  if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 100) return null;
  if (!Array.isArray(r.slots) || r.slots.length === 0 || r.slots.length > MAX_SLOTS) return null;
  const slots: NotedMod[][] = [];
  let mods = 0;
  for (const s of r.slots as unknown[]) {
    if (!Array.isArray(s) || s.length === 0) return null;
    const slot: NotedMod[] = [];
    for (const m of s as unknown[]) {
      if (!Array.isArray(m) || m.length !== 2 || ++mods > MAX_MODS) return null;
      const [id, tier] = m as unknown[];
      if (!isId(id) || !isTier(tier)) return null;
      slot.push([id, tier]);
    }
    slots.push(slot);
  }
  const held = r.held === undefined ? undefined : parseHeld(r.held);
  if (held === null || (held && tab !== 'item')) return null;
  return { tab, base, level, slots, ...(held ? { held } : {}), outcome, cost, time, ready: r.ready === true };
}

/** The parts one visit used, each once, or null for anything else. */
export function parseUses(raw: unknown): Use[] | null {
  const used = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>).used : undefined;
  if (!Array.isArray(used) || used.length === 0 || used.length > USES.length) return null;
  const known = USES.filter((u) => used.includes(u));
  return known.length === used.length ? known : null;
}

/** Item levels in the bands that change what an item can roll, not one total for each of a hundred. */
export function levelBand(level: number): string {
  return level >= 82 ? '82+' : level >= 75 ? '75-81' : level >= 65 ? '65-74' : 'under 65';
}

/**
 * The totals a note adds 1 to. `fixed` ones are few whatever is sent; the `open` one names modifiers, so a day's are capped.
 * That one holds the whole craft, so that which combinations are dear, slow or fail can be read back, and so that a
 * craft costs the store few commands: its free plan counts them.
 * A ready-made craft counts under its own names (`ready-…`), so what the site suggests never reads as demand.
 */
export function fieldsOf(n: CraftNote): { readonly fixed: string[]; readonly open: string[] } {
  const p = n.ready ? 'ready-' : '';
  const short = (id: string): string => (id.startsWith(`${n.base}/`) ? id.slice(n.base.length + 1) : id);
  // Sorted, so the same craft picked in another order is the same total.
  const craft = n.slots.map((s) => s.map(([id, t]) => `${short(id)}@${t}`).sort().join('|')).sort().join('+');
  // After a "~", which no id holds: the item's rarity, then each of its modifiers with its marks.
  const held = n.held ? `~${n.held.rarity[0]}~${n.held.mods.map(([id, t, marks]) => `${short(id)}@${t}${marks}`).sort().join('+')}` : '';
  return {
    fixed: [`${p}end:${n.tab}:${n.outcome}`, `${p}size:${n.cost}:${n.time}`],
    open: [`${p}ask:${n.tab}:${n.base}:${levelBand(n.level)}:${n.outcome}:${n.cost}:${n.time}:${craft}${held}`],
  };
}

/** One hash a day, in UTC, beta's apart from the real site's. */
export function dayKey(now: Date, env: string | undefined): string {
  return `crafts:${env === 'production' ? 'site' : 'beta'}:${now.toISOString().slice(0, 10)}`;
}

const recent = new Map<string, number[]>();

/** Whether `address` may send one more now. Remembered per running instance only, and never kept beyond the window. */
export function allow(address: string, now: number, store: Map<string, number[]> = recent): boolean {
  const times = (store.get(address) ?? []).filter((t) => now - t < LIMIT.windowMs);
  if (times.length >= LIMIT.count) {
    store.set(address, times);
    return false;
  }
  if (store.size > 10_000) store.clear(); // it can never grow without bound
  store.set(address, [...times, now]);
  return true;
}

/** The day whose hash this instance has seen full. Only the fixed totals are added to it from then on. */
let fullDay = '';

/** The store's address and key. Vercel's integration names them `KV_…`; Upstash's own name is accepted too. */
function storeOf(env: Readonly<Record<string, string | undefined>>): { url: string; token: string } | null {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL ?? '';
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN ?? '';
  return url.startsWith('https://') && token !== '' ? { url: url.replace(/\/+$/, ''), token } : null;
}

const reply = (status: number, error?: string): Response =>
  new Response(JSON.stringify(error === undefined ? { ok: true } : { error }), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

export async function POST(request: Request): Promise<Response> {
  if (process.env.VITE_CRAFT_COUNTS !== 'on') return reply(503, 'off');
  const store = storeOf(process.env);
  if (store === null) return reply(503, 'not-configured');

  // A browser says where a request comes from; one another site's page makes is not ours to count.
  const from = request.headers.get('sec-fetch-site');
  if (from !== null && from !== 'same-origin') return reply(403, 'elsewhere');

  if (Number(request.headers.get('content-length') ?? '0') > MAX_BODY) return reply(413, 'too-large');
  const text = await request.text();
  if (text.length > MAX_BODY) return reply(413, 'too-large');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return reply(400, 'invalid'); }
  const uses = parseUses(raw);
  const note = uses === null ? parseNote(raw) : null;
  if (uses === null && note === null) return reply(400, 'invalid');

  // Read to limit how many one address may send, never stored or logged.
  const address = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  if (!allow(address, Date.now())) return reply(429, 'too-many');

  const key = dayKey(new Date(), process.env.VERCEL_ENV);
  const { fixed, open } = note === null ? { fixed: (uses ?? []).map((u) => `use:${u}`), open: [] } : fieldsOf(note);
  const fields = fullDay === key ? fixed : [...fixed, ...open];
  try {
    const res = await fetch(`${store.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${store.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([
        ...fields.map((f) => ['HINCRBY', key, f, '1']),
        ['EXPIRE', key, String(KEEP_DAYS * 86_400)],
        ['HLEN', key],
      ]),
    });
    if (!res.ok) {
      console.error(`The count store refused a note: HTTP ${res.status}`);
      return reply(502, 'upstream');
    }
    const answers = (await res.json()) as readonly { readonly result?: unknown; readonly error?: string }[];
    const bad = answers.find((a) => a.error !== undefined);
    if (bad) {
      console.error(`The count store refused a command: ${bad.error}`);
      return reply(502, 'upstream');
    }
    const size = answers[answers.length - 1]?.result;
    if (typeof size === 'number' && size >= MAX_FIELDS) fullDay = key;
  } catch (err) {
    console.error('The count store could not be reached', err);
    return reply(502, 'upstream');
  }
  return reply(200);
}
