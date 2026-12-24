import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import type { PricesFile } from '../../packages/optimizer/src/cost.ts';
import type { WorkerResponse } from './engine.worker.ts';
import { fetchLiveSheet, LIVE_PRICES_URL, newerSheet, withinGrace } from './livePrices.ts';
import type { SolveRequest } from './solve.ts';

const sheet = (more: Partial<PricesFile> = {}): PricesFile =>
  ({ patch: '1.0.0', updatedAt: '2026-12-23T00:10:00.000Z', prices: { exalt: 1, chaos: 10 }, ...more });
const LATER = '2026-12-23T15:00:00.000Z';

describe('newerSheet', () => {
  const shipped = sheet();

  it('takes the live sheet when it is newer', () => {
    const live = sheet({ updatedAt: LATER });
    expect(newerSheet(shipped, live)).toBe(live);
  });

  it('keeps the shipped one when that is as new or newer', () => {
    expect(newerSheet(shipped, sheet())).toBe(shipped);
    expect(newerSheet(shipped, sheet({ updatedAt: '2026-12-22T23:00:00.000Z' }))).toBe(shipped);
  });

  it('never prices this build with another patch’s sheet', () => {
    expect(newerSheet(shipped, sheet({ updatedAt: LATER, patch: '1.1.0' }))).toBe(shipped);
  });

  it('refuses anything that is not a dated price sheet', () => {
    const noDate = { patch: '1.0.0', prices: { exalt: 1 } };
    for (const bad of [null, 'no', [], {}, noDate, { ...noDate, updatedAt: 'soon' }, { patch: '1.0.0', updatedAt: LATER },
      { patch: '1.0.0', updatedAt: LATER, prices: {} }, { patch: '1.0.0', updatedAt: LATER, prices: { exalt: null } }]) {
      expect(newerSheet(shipped, bad)).toBe(shipped);
    }
  });
});

describe('fetchLiveSheet never fails', () => {
  const from = (res: () => Promise<Response>): Promise<unknown> => fetchLiveSheet(res);
  it('answers null for a refusal, a page that is not JSON, and no network', async () => {
    expect(await from(() => Promise.resolve(new Response('429: Too Many Requests', { status: 429 })))).toBeNull();
    expect(await from(() => Promise.resolve(new Response('<!doctype html>', { status: 200 })))).toBeNull();
    expect(await from(() => Promise.reject(new TypeError('offline')))).toBeNull();
  });
});

describe('withinGrace', () => {
  const never = new Promise<never>(() => undefined);
  it('gives up on a silent server once the rest has arrived', async () => {
    expect(await withinGrace(never, Promise.resolve(), 5)).toBeNull();
  });
  // A slow line delays every file alike: the clock must not start before the others are in.
  it('keeps waiting while the page is still loading the rest', async () => {
    const slowly = <T>(value: T, ms: number): Promise<T> => new Promise((r) => { setTimeout(() => r(value), ms); });
    expect(await withinGrace(slowly('live', 60), slowly('rest', 50), 30)).toBe('live');
  });
});

/** The page and the worker, on the shipped modifiers and a sheet made up here: no market price is asserted. */
describe('the page and the solver use one sheet', () => {
  const file = (name: string): string => readFileSync(`${SHIPPED_PATCH_DIR}/${name}`, 'utf8');
  const shipped = JSON.parse(file('prices.json')) as PricesFile;
  const times7 = (block: Record<string, number> = {}): Record<string, number> =>
    Object.fromEntries(Object.entries(block).map(([k, v]) => [k, v * 7]));
  const live: PricesFile = {
    ...shipped, updatedAt: '2099-01-01T00:00:00.000Z',
    // Every price, omens and bones too: on some days the cheapest plan plays one.
    prices: times7(shipped.prices), omens: times7(shipped.omens), bones: times7(shipped.bones), forgemarks: times7(shipped.forgemarks),
  };
  const asked: string[] = [];
  let answer: () => Promise<Response>;

  beforeEach(() => {
    vi.resetModules();
    asked.length = 0;
    answer = () => Promise.resolve(Response.json(live));
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      asked.push(url);
      if (url === LIVE_PRICES_URL) return answer();
      const name = ['mods.json', 'base_items.json', 'prices.json'].find((n) => url.includes(n))!;
      return Promise.resolve(new Response(file(name)));
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('loads the live sheet, and remembers it for the worker', async () => {
    const { loadEngine } = await import('./engine.ts');
    const { loadedSheet } = await import('./livePrices.ts');
    expect((await loadEngine()).prices.currency.chaos).toBe(live.prices.chaos);
    expect(loadedSheet()?.updatedAt).toBe(live.updatedAt);
  });

  it('works on the shipped sheet when the live one cannot be read', async () => {
    answer = () => Promise.resolve(new Response('Not Found', { status: 404 }));
    const { loadEngine } = await import('./engine.ts');
    const { loadedSheet } = await import('./livePrices.ts');
    expect((await loadEngine()).prices.currency.chaos).toBe(shipped.prices.chaos);
    expect(loadedSheet()).toEqual(shipped);
  });

  it('sends the page’s sheet with a solve', async () => {
    const sent: { sheet?: PricesFile }[] = [];
    vi.stubGlobal('Worker', class { postMessage(m: { sheet?: PricesFile }): void { sent.push(m); } terminate(): void {} });
    const { loadEngine } = await import('./engine.ts');
    await loadEngine();
    const { solve } = await import('./engineClient.ts');
    void solve({} as SolveRequest);
    expect(sent[0]!.sheet?.updatedAt).toBe(live.updatedAt);
  });

  // The real worker file, which nothing else in the unit tests runs: the app's stand-in is in src/test/setup.ts.
  it('prices the craft in the worker with the sheet it was sent, and asks for none of its own', async () => {
    const posted: WorkerResponse[] = [];
    vi.stubGlobal('postMessage', (m: WorkerResponse) => { posted.push(m); });
    await import('./engine.worker.ts');
    const { listMods, loadPatchData } = await import('./engine.ts');
    const mod = listMods(await loadPatchData(), 'Wands').prefixes.find((m) => m.id === 'Wands/IncreasedMana')!;
    const req = {
      kind: 'item', targets: [{ modId: mod.id, tierDisplay: 99 }],
      item: { baseId: 'Wands', level: 82, rarity: 'normal', prefixes: [], suffixes: [] },
    } as unknown as SolveRequest;
    const costOn = async (s: PricesFile): Promise<number> => {
      posted.length = 0;
      await (self.onmessage as unknown as (e: unknown) => Promise<void>)({ data: { id: 1, req, sheet: s } });
      const last = posted.at(-1)!;
      if (last.type !== 'done' || last.result.kind !== 'item') throw new Error(JSON.stringify(last));
      return last.result.markov.expectedCost;
    };
    // Every price times seven, so the same plan costs seven times as much, whichever it is.
    const once = await costOn(shipped);
    expect(once).toBeGreaterThan(0);
    expect(await costOn(live) / once).toBeCloseTo(7, 4); // the solver stops at a relative tolerance
    expect(asked.some((u) => u.includes('prices.json'))).toBe(false);
    self.onmessage = null;
  });
});
