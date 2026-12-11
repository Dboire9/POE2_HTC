import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { directUrl } from './workerBlocked.ts';

/**
 * 2026-12-11: on Google Translate's web proxy the browser refuses `new Worker(...)` with a SecurityError.
 * It used to throw out of `prewarm()` into a React effect; now the client remembers and `solve` rejects.
 */
describe('engineClient — the browser refuses to construct the worker', () => {
  const reportError = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    reportError.mockReset();
    vi.doMock('./sentry.ts', () => ({ reportError }));
    vi.stubGlobal('Worker', class {
      constructor() {
        throw new DOMException("Failed to construct 'Worker': Script cannot be accessed from origin 'https://poe2htc-com.translate.goog'.", 'SecurityError');
      }
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock('./sentry.ts'); });

  const req = { kind: 'item' as const, item: { baseId: 'Wands', level: 82, rarity: 'rare' as const, prefixes: [], suffixes: [] }, targets: [] };

  it('prewarm returns quietly and remembers it', async () => {
    const { prewarm, workerBlocked } = await import('./engineClient.ts');
    expect(() => prewarm()).not.toThrow();
    expect(workerBlocked()).not.toBeNull();
  });

  it('solve rejects with WorkerBlocked, every time, and nothing is reported', async () => {
    const { solve, isWorkerBlocked, isCancelled } = await import('./engineClient.ts');
    let first: ReturnType<typeof solve> | undefined;
    expect(() => { first = solve(req); }).not.toThrow();
    const e1 = await first!.promise.then(() => null, (e: unknown) => e);
    expect(isWorkerBlocked(e1)).toBe(true);
    expect(isCancelled(e1)).toBe(false);
    const e2 = await solve(req).promise.then(() => null, (e: unknown) => e);
    expect(isWorkerBlocked(e2)).toBe(true);
    expect(reportError).not.toHaveBeenCalled();
  });
});

describe('directUrl', () => {
  it('sends the translated page to the same path on poe2htc.com, minus the proxy parameters', () => {
    expect(directUrl({ hostname: 'poe2htc-com.translate.goog', pathname: '/', search: '?s=abc&_x_tr_sl=en&_x_tr_tl=ru&_x_tr_hl=ru', hash: '#plan' }))
      .toBe('https://poe2htc.com/?s=abc#plan');
    expect(directUrl({ hostname: 'poe2htc-com.translate.goog', pathname: '/', search: '?_x_tr_sl=en&_x_tr_tl=ru&_x_tr_hl=ru', hash: '' }))
      .toBe('https://poe2htc.com/');
  });
});
