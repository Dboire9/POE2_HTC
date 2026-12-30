import { useRef, useState } from 'react';
import { solve, isAppUpdated, isCancelled } from '../../lib/engineClient';
import { countCraft, outcomeOf, type CountAs } from '../../lib/craftCounts';
import type { SolveProgress, SolveRequest, SolveResult } from '../../lib/solve';

/** What a tab does with the solve it started. Only the CURRENT run's handlers are ever called. */
export interface SolveHandlers {
  readonly onResult: (res: SolveResult) => void;
  /**
   * It failed — never called for a cancel, which is what the player asked for rather than an error.
   * `appUpdated` means the site was redeployed under this tab, which only a reload fixes (see
   * AppUpdatedNotice), so every tab words it apart from a planner failure.
   */
  readonly onError: (e: unknown, appUpdated: boolean) => void;
  /** How long it ran, however it ended. */
  readonly onSettled?: (ms: number) => void;
}

export interface SolveRunner {
  readonly computing: boolean;
  readonly progress: SolveProgress | null;
  /**
   * Start a solve in the worker. One already running is superseded (engineClient cancels it). `countAs`: a craft
   * the player asked for, to be counted when it ends (`craftCounts.ts`); absent, it never is.
   */
  readonly run: (req: SolveRequest, handlers: SolveHandlers, countAs?: CountAs) => void;
  readonly cancel: () => void;
  /** The player cancelled the last run (`CancelledNote`): until the next one, or until they close the note. */
  readonly cancelled: boolean;
  readonly closeCancelled: () => void;
  /** When the running solve started, so its timer survives the progress bar leaving the screen. */
  readonly startedAt: number | null;
  /**
   * Start a solve the player did not ask for: no progress bar and no busy buttons, and a failure is silent.
   * Any other solve replaces it, on this tab or another (engineClient runs one at a time). Never call it
   * while a solve is running: it would cancel that one. `then` runs once it is over, failed or not, but never when another solve
   * cut it short: the other tabs have runners of their own, and what `then` starts would cancel the player's solve.
   */
  readonly runQuietly: (req: SolveRequest, onResult: (res: SolveResult) => void, then?: () => void) => void;
  readonly quiet: boolean;
}

/**
 * Run solves in the worker, one at a time, for one tab.
 *
 * The run-id guard is the reason this exists as one piece. Starting a solve supersedes the one running,
 * whose rejection then arrives AFTER its replacement began — without a stamp per run, the superseded
 * one's `finally` would clear `computing` while the new one is still going, and the page would look idle
 * mid-solve. Each tab used to carry its own copy of that guard.
 */
export function useSolveRunner(): SolveRunner {
  const [computing, setComputing] = useState(false);
  const [progress, setProgress] = useState<SolveProgress | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [quiet, setQuiet] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  // Refs, not state: changing them must not re-render.
  const cancelRef = useRef<(() => void) | null>(null);
  const runIdRef = useRef(0);

  const run = (req: SolveRequest, handlers: SolveHandlers, countAs?: CountAs): void => {
    const runId = ++runIdRef.current;
    const current = (): boolean => runIdRef.current === runId;
    const began = Date.now();
    setComputing(true);
    setCancelled(false);
    setStartedAt(began);
    setQuiet(false);
    setProgress(null);
    const handle = solve(req, (p) => { if (current()) setProgress(p); });
    cancelRef.current = handle.cancel;
    handle.promise
      .then((res) => {
        if (!current()) return;
        handlers.onResult(res);
        if (countAs) countCraft(req, countAs, outcomeOf(res), Date.now() - began);
      })
      .catch((e: unknown) => {
        // Superseded: the player went on to another craft, which is counted in its own turn.
        if (!current()) return;
        const stopped = isCancelled(e);
        // A site redeployed under this tab says nothing about the craft.
        if (countAs && !isAppUpdated(e)) {
          countCraft(req, countAs, { outcome: stopped ? 'cancelled' : 'failed', cost: null }, Date.now() - began);
        }
        if (!stopped) handlers.onError(e, isAppUpdated(e));
      })
      .finally(() => {
        if (!current()) return;
        cancelRef.current = null;
        setComputing(false);
        setProgress(null);
        setStartedAt(null);
        handlers.onSettled?.(Date.now() - began);
      });
  };

  const runQuietly = (req: SolveRequest, onResult: (res: SolveResult) => void, then?: () => void): void => {
    const runId = ++runIdRef.current;
    const current = (): boolean => runIdRef.current === runId;
    let cutShort = false;
    setQuiet(true);
    solve(req).promise
      .then((res) => { if (current()) onResult(res); })
      // Nobody asked for this run, so nobody is told it failed: the button that asks for it is still there.
      .catch((e: unknown) => { cutShort = isCancelled(e); })
      .finally(() => {
        if (!current()) return;
        setQuiet(false);
        if (!cutShort) then?.();
      });
  };

  // Cancelling leaves the run current, so its rejection still reaches the `finally` above and resets
  // the page — nothing to unwind here.
  // Said here and not where it rejects: another tab's solve rejects this one the same way, and nobody pressed Cancel.
  const cancel = (): void => {
    if (!cancelRef.current) return;
    setCancelled(true);
    cancelRef.current();
  };

  return { computing, progress, startedAt, run, cancel, cancelled, closeCancelled: () => setCancelled(false), runQuietly, quiet };
}
