import type { PricesFile } from '../../packages/optimizer/src/cost.ts';

/**
 * The hourly prices, read at run time from the site's own address.
 *
 * `vercel.json` forwards this path to `prices.json` on the repo's `prices` branch, which the price bot rewrites
 * when a price moves (docs/engineering-notes.md, "Prices"). The copy built into the site is the fallback, at most
 * about a day behind, so nothing that goes wrong here may reach the player as an error or a wait.
 */
export const LIVE_PRICES_URL = '/live/prices.json';

/** How long the page waits for the live sheet once everything else it needs has arrived. */
export const LIVE_GRACE_MS = 1500;

/** The live file, unchecked, or null for any reason at all. Never rejects. */
export async function fetchLiveSheet(fetcher: typeof fetch = fetch): Promise<unknown> {
  try {
    const res = await fetcher(LIVE_PRICES_URL);
    return res.ok ? await res.json() as unknown : null;
  } catch {
    return null;
  }
}

const madeAt = (sheet: { updatedAt?: unknown }): number =>
  typeof sheet.updatedAt === 'string' ? Date.parse(sheet.updatedAt) : NaN;

/**
 * The live sheet when it is a newer sheet for the SAME patch, else the shipped one.
 *
 * Another patch's sheet is keyed by modifiers this build does not have. An older one is what the branch holds
 * just after a sheet was put on `main` by hand, which is also how a bad live sheet is overruled.
 */
export function newerSheet(shipped: PricesFile, live: unknown): PricesFile {
  if (typeof live !== 'object' || live === null) return shipped;
  const sheet = live as Partial<PricesFile>;
  if (sheet.patch === undefined || sheet.patch !== shipped.patch) return shipped;
  if (typeof sheet.prices !== 'object' || sheet.prices === null || typeof sheet.prices.exalt !== 'number') return shipped;
  const at = madeAt(sheet);
  if (Number.isNaN(at) || at <= madeAt(shipped)) return shipped;
  return sheet as PricesFile;
}

/** `live`, or null when it is not there `LIVE_GRACE_MS` after `rest` settled: a slow reply never holds the page. */
export function withinGrace(live: Promise<unknown>, rest: Promise<unknown>, ms = LIVE_GRACE_MS): Promise<unknown> {
  const late = rest.then(() => undefined, () => undefined)
    .then(() => new Promise<null>((resolve) => { setTimeout(() => resolve(null), ms); }));
  return Promise.race([live, late]);
}

let loaded: PricesFile | undefined;

/**
 * The price sheet this page runs on, once `loadEngine` has it. `engineClient` sends it with every solve: the live
 * sheet can move between two fetches, and a worker that fetched its own could price a craft differently from the page.
 */
export const loadedSheet = (): PricesFile | undefined => loaded;
export const setLoadedSheet = (sheet: PricesFile): void => { loaded = sheet; };
