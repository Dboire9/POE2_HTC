/// <reference lib="webworker" />
// The worker side of the solve. Deliberately the thinnest thing that will work: load the engine once,
// then for each request run `runSolve` and post what comes back. All the logic worth testing lives in
// solve.ts, because jsdom provides no Worker and so nothing in THIS file can be unit-tested.
//
// Note it loads its own copy of the patch snapshot rather than receiving one. The main thread still
// needs the data for the mod lists it filters synchronously while you type, so a copy has to exist
// there regardless; sending it across would just add a structured-clone of several MB to startup.
// A second parse costs ~10ms (8ms JSON.parse + 2ms indexPatch, measured), which is also what makes
// cancel-by-terminate cheap enough to be the whole cancellation story — see engineClient.ts.

import { indexPrices, type PricesFile } from '../../packages/optimizer/src/cost.ts';
import { loadEngine, loadPatchData } from './engine.ts';
import { runSolve, type SolveProgress, type SolveRequest, type SolveResult } from './solve.ts';

/** `sheet` is the page's own price sheet, so the two sides can never price a craft differently (`loadedSheet`). */
export type WorkerRequest = { readonly id: number; readonly req: SolveRequest; readonly sheet?: PricesFile | undefined };

export type WorkerResponse =
  | { readonly id: number; readonly type: 'progress'; readonly progress: SolveProgress }
  | { readonly id: number; readonly type: 'done'; readonly result: SolveResult }
  // `stack` is carried because the main thread is the only side with Sentry on it: a worker error
  // with no stack arrives in the issue tracker as a bare sentence and is nearly useless. See
  // engineClient.ts, which rebuilds an Error from these two fields before reporting it.
  | { readonly id: number; readonly type: 'error'; readonly message: string; readonly stack?: string };

const post = (msg: WorkerResponse): void => { (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg); };

/*
 * Start loading the data the moment the worker exists, not on its first message.
 *
 * `prewarm()` spawns this worker at page load "so the first Compute doesn't also pay for startup" — but
 * the part of startup that matters is the fetch, and it did not begin until the first request. That gap
 * is not only slow, it is where a real failure lived: the data URLs are content-hashed, a deploy replaces
 * them, and a tab opened before one and first computed after it asked the NEW deployment for the OLD file — `Unexpected token 'T', "The page c"... is not valid JSON`, seen in
 * the wild at 07:26 on a tab opened at 00:10, an hour after the 06:22 refresh. Fetching now does it
 * while the page and its files are the same build, and it is almost always an HTTP-cache hit, because
 * the main thread has just fetched the same URLs. The prices are not among them: they come with each request.
 *
 * The rejection is swallowed HERE only so it is not reported as unhandled before anyone asks. It is not
 * lost: `loadPatchData` forgets a failed load, so the first request retries it and surfaces whatever
 * happens then.
 */
void loadPatchData().catch(() => undefined);

self.onmessage = async (e: MessageEvent<WorkerRequest>): Promise<void> => {
  const { id, req, sheet } = e.data;
  try {
    // No sheet means the page solved before its own load finished, which no screen does: then load one here.
    const eng = sheet ? { data: await loadPatchData(), prices: indexPrices(sheet) } : await loadEngine();
    // Progress is posted synchronously from inside the solve. The main thread is NOT free to drain it:
    // every message wakes a React re-render of the progress bar, so the cost is per-message and lands
    // on the thread the worker exists to protect. Value iteration once reported per sweep — ~100,001
    // messages for a solve that renders at most 1001 distinct values — and a 24-second solve took ten
    // minutes in the browser while measuring 24 seconds in node. Solvers must throttle to changes the
    // UI can actually show; this adapter deliberately adds no buffering of its own, so that stays a
    // property of the solver rather than something a thin adapter silently papers over.
    const result = runSolve(eng, req, (progress) => post({ id, type: 'progress', progress }));
    post({ id, type: 'done', result });
  } catch (err) {
    // Carry the failure across rather than letting the worker die with an unhandled rejection — the UI
    // shows the message verbatim.
    //
    // This USED to be where the planner's own "that target is illegal" refusals surfaced. It mostly
    // is not any more: `runSolve` wraps both planners (`frontierOrReason`, `markovOrReason`) and turns
    // their refusals into a `reason` on a result that returns normally. So what reaches here should be
    // genuinely unexpected, which is why engineClient reports it to Sentry. If the issue tracker fills
    // with validation sentences, that is the signal that some path is not wrapped — not a reason to
    // stop reporting.
    post({
      id, type: 'error',
      message: err instanceof Error ? err.message : String(err),
      ...(err instanceof Error && err.stack ? { stack: err.stack } : {}),
    });
  }
};
