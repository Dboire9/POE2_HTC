import { useCallback, useEffect, useMemo, useState } from 'react';
import { ownPricesIn, useOwnPrices } from '../../lib/ownPrices';
import { listBases, loadEngine, pricedWith, type Engine } from '../../lib/engine';
import { prewarm, workerBlocked } from '../../lib/engineClient';
import { toast } from 'sonner';
import { getWorkspace, migrateWorkspace, renamedNote, setWorkspace, useField } from '../../lib/workspace';

/**
 * The patch data and price sheet, for a screen that needs them — and the solver worker started
 * alongside the load, so the first Compute does not also pay for spinning one up and fetching the
 * snapshot into it.
 *
 * `blocked` is the sentence to show when the browser would not start the worker (see `WorkerBlockedNotice`).
 *
 * `retry` loads again after a failure (`loadEngine` forgets a failed load, so it really asks again).
 *
 * `onLoad` runs once the engine is there (the gear tabs default their base from it). Pass a STABLE
 * function: the load re-runs when it changes.
 */
export function useEngine(onLoad?: (eng: Engine) => void): { readonly engine: Engine | null; readonly loadErr: string | null; readonly blocked: string | null; readonly retry: () => void } {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  // Started here, once, rather than in the effect: the browser may refuse the worker outright (Google
  // Translate's proxy), and the first render can then say so up front instead of at Compute. `prewarm` is
  // idempotent, so a double-invoked initializer is harmless.
  const [blocked] = useState<string | null>(() => { prewarm(); return workerBlocked()?.message ?? null; });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => { setLoadErr(null); setAttempt((n) => n + 1); }, []);
  useEffect(() => {
    loadEngine()
      .then((eng) => { setEngine(eng); onLoad?.(eng); })
      .catch((e: unknown) => setLoadErr(e instanceof Error ? e.message : String(e)));
  }, [onLoad, attempt]);
  // On the player's own prices: what the page works out by itself must agree with what the worker solves.
  const own = useOwnPrices();
  const priced = useMemo(() => (engine ? pricedWith(engine, ownPricesIn(own).ownPrices) : null), [engine, own]);
  return { engine: priced, loadErr, blocked, retry };
}

/**
 * An `onLoad` for `useEngine` that gives a tab its default base, Wands.
 *
 * Only DEFAULT the base — never overwrite one restored from the workspace, or a reload would silently
 * drag the user back to Wands.
 */
export function useDefaultBase(section: 'lab' | 'item'): (eng: Engine) => void {
  const [, setBaseId] = useField(section, 'baseId');
  return useCallback((eng: Engine) => {
    // What the browser remembers can name a base this patch has renamed or lost (1.0.0 split `Shields_*`).
    // Done here, once the data is in, and before the default below, so a lost base falls to the default.
    const moved = migrateWorkspace(getWorkspace(), eng.data);
    if (moved) {
      setWorkspace(moved.workspace);
      const note = [
        moved.dropped.length > 0
          ? `${moved.dropped.length} entr${moved.dropped.length === 1 ? 'y' : 'ies'} in your saved craft aren’t part of this build and were left out.`
          : '',
        renamedNote(moved.renamed, eng.data),
      ].filter(Boolean).join(' ');
      if (note) toast.info('Your saved craft was updated', { description: note });
    }
    const bases = listBases(eng.data);
    setBaseId((b) => b || bases.find((x) => x.id === 'Wands')?.id || bases[0]?.id || '');
  }, [setBaseId]);
}
