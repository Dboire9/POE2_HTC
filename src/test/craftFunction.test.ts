// Not beside `api/craft.ts`: Vercel builds every file in `api/`, and this one reads the whole game data.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { COST_RANGES, TIME_RANGES, USES as PAGE_USES } from '../lib/craftCounts';
import { allow, COSTS, dayKey, fieldsOf, KEEP_DAYS, LIMIT, MAX_FIELDS, parseNote, parseUses, POST, TIMES, USES, type CraftNote } from '../../api/craft';

const URL_ = 'https://store.example.upstash.io';
const NOTE: CraftNote = {
  tab: 'plan', base: 'Wands', level: 82, slots: [[['Wands/SpellDamage', 2]], [['Wands/Mana', 3]]],
  outcome: 'solved', cost: '100 to 1k', time: '1 to 5 s', ready: false,
};
const HELD: NonNullable<CraftNote['held']> = { rarity: 'rare', mods: [['Wands/SpellDamage', 4, 'fd'], ['Wands/Mana', 3, 'f'], ['Wands/B', 1, '']] };

let address = 0;
const post = (body: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  POST(new Request('https://poe2htc.com/api/craft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'sec-fetch-site': 'same-origin', 'x-real-ip': `10.1.0.${++address}`, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));

let size: number;
let store: ReturnType<typeof vi.fn<(url: string, init: RequestInit) => Promise<Response>>>;
const sent = (call = 0): string[][] => JSON.parse(store.mock.calls[call]![1].body as string) as string[][];
beforeEach(() => {
  size = 12;
  store = vi.fn((_url: string, init: RequestInit) => Promise.resolve(new Response(
    JSON.stringify((JSON.parse(init.body as string) as string[][]).map(([c]) => ({ result: c === 'HLEN' ? size : 1 }))))));
  vi.stubGlobal('fetch', store);
  vi.stubEnv('VITE_CRAFT_COUNTS', 'on');
  vi.stubEnv('KV_REST_API_URL', URL_);
  vi.stubEnv('KV_REST_API_TOKEN', 'secret');
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('what a note may hold', () => {
  it('keeps a craft as the page sends it, and nothing sent beside it', () => {
    const item = { ...NOTE, tab: 'item', held: HELD };
    expect(parseNote({ ...item, held: { ...HELD, name: 'Storm Loop' } })).toEqual(item);
    expect(parseNote({ ...NOTE, pasted: 'Item Class: Wands', email: 'a@b.c' })).toEqual(NOTE);
  });

  it.each([
    ['no object', 'x'], ['an unknown tab', { ...NOTE, tab: 'admin' }], ['an unknown ending', { ...NOTE, outcome: 'hacked' }],
    ['a free-text cost', { ...NOTE, cost: '412.7 ex' }], ['a free-text time', { ...NOTE, time: '12:04' }],
    ['a base with a separator', { ...NOTE, base: 'Wands:x' }], ['a level of 0', { ...NOTE, level: 0 }],
    ['no modifier', { ...NOTE, slots: [] }], ['an empty position', { ...NOTE, slots: [[]] }],
    ['words for a modifier', { ...NOTE, slots: [[['hello there', 1]]] }], ['a tier that is no number', { ...NOTE, slots: [[['Wands/Mana', '1']]] }],
    ['nine positions', { ...NOTE, slots: Array.from({ length: 9 }, () => [['Wands/Mana', 1]]) }],
    ['twenty-five modifiers', { ...NOTE, slots: [Array.from({ length: 25 }, () => ['Wands/Mana', 1])] }],
    ['an item held from white', { ...NOTE, held: HELD }], ['an item that is not one', { ...NOTE, tab: 'item', held: 'Item Class: Rings' }],
    ['a made-up rarity', { ...NOTE, tab: 'item', held: { ...HELD, rarity: 'Storm Loop' } }],
    ['a line of its text', { ...NOTE, tab: 'item', held: { ...HELD, mods: [['+129 to maximum Life', 1, '']] } }],
    ['a made-up mark', { ...NOTE, tab: 'item', held: { ...HELD, mods: [['Wands/Mana', 1, '~b/o']] } }],
    ['a modifier with a roll', { ...NOTE, tab: 'item', held: { ...HELD, mods: [['Wands/Mana', 1, '', 129]] } }],
    ['nine modifiers held', { ...NOTE, tab: 'item', held: { ...HELD, mods: Array.from({ length: 9 }, () => ['Wands/Mana', 1, '']) } }],
  ])('refuses %s', (_what, raw) => { expect(parseNote(raw)).toBeNull(); });

  it('takes every base and modifier of the shipped data', () => {
    const data = loadShippedPatch(SHIPPED_PATCH_DIR);
    for (const base of data.bases.keys()) expect(parseNote({ ...NOTE, base }), base).not.toBeNull();
    for (const [id, m] of data.mods) expect(parseNote({ ...NOTE, slots: [[[id, m.tiers.length]]] }), id).not.toBeNull();
  });

  it('knows the ranges the page names', () => {
    expect(COST_RANGES.map(([, name]) => name)).toEqual(COSTS.filter((c) => c !== 'none'));
    expect(TIME_RANGES.map(([, name]) => name)).toEqual([...TIMES]);
  });
});

describe('the parts of the site a visit used', () => {
  it('takes the page’s own list, each once, and nothing else', () => {
    expect([...PAGE_USES]).toEqual([...USES]);
    expect(parseUses({ used: [...USES] })).toEqual([...USES]);
    expect(parseUses({ used: ['trade', 'along'], email: 'a@b.c' })).toEqual(['along', 'trade']);
    for (const used of [[], ['along', 'along'], ['admin'], ['along', 'admin'], 'along', [['along']], undefined]) expect(parseUses({ used }), JSON.stringify(used)).toBeNull();
    for (const raw of [null, 'x', [], NOTE]) expect(parseUses(raw)).toBeNull();
  });

  it('adds 1 for each, and to nothing about a craft', async () => {
    expect((await post({ used: ['sell', 'along'] })).status).toBe(200);
    expect(sent().filter(([c]) => c === 'HINCRBY').map((c) => c[2])).toEqual(['use:along', 'use:sell']);
    expect((await post({ used: ['admin'] })).status).toBe(400);
    expect(store).toHaveBeenCalledTimes(1);
  });
});

describe('what a note adds to', () => {
  // The store's free plan counts commands: this is what a craft costs of it.
  it('takes five commands a craft, an item held or not', async () => {
    await post(NOTE);
    await post({ ...NOTE, tab: 'item', held: HELD });
    expect([sent(0), sent(1)].map((s) => s.length)).toEqual([5, 5]);
  });

  it('keeps the item held after its craft, whatever the order of its modifiers', () => {
    const field = (mods: typeof HELD.mods): string => fieldsOf({ ...NOTE, tab: 'item', held: { ...HELD, mods } }).open[0]!;
    expect(field(HELD.mods)).toBe('ask:item:Wands:82+:solved:100 to 1k:1 to 5 s:Mana@3+SpellDamage@2~r~B@1+Mana@3f+SpellDamage@4fd');
    expect(field([...HELD.mods].reverse())).toBe(field(HELD.mods));
    expect(field([])).toMatch(/~r~$/);
  });

  it('adds to the day’s totals, one each', () => {
    expect(fieldsOf(NOTE)).toEqual({
      fixed: ['end:plan:solved', 'size:100 to 1k:1 to 5 s'],
      open: ['ask:plan:Wands:82+:solved:100 to 1k:1 to 5 s:Mana@3+SpellDamage@2'],
    });
  });

  it('counts the same craft picked in another order as the same craft', () => {
    const craft = (slots: CraftNote['slots']): string => fieldsOf({ ...NOTE, slots }).open.at(-1)!;
    expect(craft([[['Wands/Mana', 3]], [['Wands/SpellDamage', 2]]])).toBe(craft(NOTE.slots));
    expect(craft([[['Wands/B', 1], ['Wands/A', 1]]])).toBe('ask:plan:Wands:82+:solved:100 to 1k:1 to 5 s:A@1|B@1');
  });

  it('keeps what the site suggested apart from what players came for', () => {
    const { fixed, open } = fieldsOf({ ...NOTE, ready: true });
    for (const f of [...fixed, ...open]) expect(f).toMatch(/^ready-/);
  });

  it('keeps beta apart from the site', () => {
    const day = new Date('2026-12-24T23:59:00Z');
    expect(dayKey(day, 'production')).toBe('crafts:site:2026-12-24');
    expect(dayKey(day, 'preview')).toBe('crafts:beta:2026-12-24');
    expect(dayKey(day, undefined)).toBe('crafts:beta:2026-12-24');
  });
});

describe('POST /api/craft', () => {
  it('adds 1 to each total, lets the day expire, and sends nothing about who asked', async () => {
    const res = await post(NOTE, { 'x-real-ip': '203.0.113.9', 'user-agent': 'SomeBrowser/1.0' });
    expect(res.status).toBe(200);
    const [url, init] = store.mock.calls[0]!;
    expect(url).toBe(`${URL_}/pipeline`);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
    const { fixed, open } = fieldsOf(NOTE);
    const key = dayKey(new Date(), 'production');
    expect(sent()).toEqual([
      ...[...fixed, ...open].map((f) => ['HINCRBY', key, f, '1']), ['EXPIRE', key, String(KEEP_DAYS * 86400)], ['HLEN', key],
    ]);
    expect(init.body as string).not.toMatch(/203\.0\.113\.9|SomeBrowser/);
  });

  it('does nothing unless it is switched on', async () => {
    for (const v of ['', 'off', 'true']) {
      vi.stubEnv('VITE_CRAFT_COUNTS', v);
      expect((await post(NOTE)).status).toBe(503);
    }
    expect(store).not.toHaveBeenCalled();
  });

  it('says so when the store is not set up, and takes Upstash’s own names for it', async () => {
    vi.stubEnv('KV_REST_API_URL', undefined);
    vi.stubEnv('KV_REST_API_TOKEN', undefined);
    expect((await post(NOTE)).status).toBe(503);
    vi.stubEnv('UPSTASH_REDIS_REST_URL', `${URL_}/`);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'other');
    expect((await post(NOTE)).status).toBe(200);
    expect(store.mock.calls[0]![0]).toBe(`${URL_}/pipeline`);
  });

  it('refuses another site’s page, a big body and a malformed one, before the store', async () => {
    expect((await post(NOTE, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await post('x'.repeat(5000))).status).toBe(413);
    expect((await post('{')).status).toBe(400);
    expect((await post({ ...NOTE, base: '' })).status).toBe(400);
    expect(store).not.toHaveBeenCalled();
  });

  it('limits what one address may send, and lets it back in after the window', async () => {
    const same = { 'x-real-ip': '198.51.100.7' };
    for (let i = 0; i < LIMIT.count; i++) expect((await post(NOTE, same)).status).toBe(200);
    expect((await post(NOTE, same)).status).toBe(429);
    expect((await post(NOTE)).status).toBe(200);
    const seen = new Map([['a', Array.from({ length: LIMIT.count }, () => 0)]]);
    expect(allow('a', LIMIT.windowMs - 1, seen)).toBe(false);
    expect(allow('a', LIMIT.windowMs, seen)).toBe(true);
  });

  it('names no more modifiers once a day holds too many totals, and starts again the next day', async () => {
    vi.useFakeTimers({ now: new Date('2027-03-01T10:00:00Z'), toFake: ['Date'] });
    size = MAX_FIELDS;
    await post(NOTE);
    await post(NOTE);
    const names = (call: number): string[] => sent(call).filter(([c]) => c === 'HINCRBY').map((c) => c[2]!);
    expect(names(0)).toHaveLength(3);
    expect(names(1)).toEqual(fieldsOf(NOTE).fixed);
    size = 1;
    vi.setSystemTime(new Date('2027-03-02T10:00:00Z'));
    await post(NOTE);
    expect(names(2)).toHaveLength(3);
  });

  it('reports a store that refuses, whole or one command, without naming its key', async () => {
    store.mockResolvedValueOnce(new Response('no', { status: 401 }));
    expect((await post(NOTE)).status).toBe(502);
    store.mockResolvedValueOnce(new Response(JSON.stringify([{ error: 'ERR max requests limit exceeded' }])));
    expect((await post(NOTE)).status).toBe(502);
    store.mockRejectedValueOnce(new Error('down'));
    expect((await post(NOTE)).status).toBe(502);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('secret');
  });
});
