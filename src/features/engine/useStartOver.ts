import { useEffect, useRef, useState } from 'react';
import { solving } from '../../lib/engineClient';
import type { SolveRequest } from '../../lib/solve';
import { parsePrice, unreadPrice } from '../../lib/startingItem';
import type { SolveRunner } from './useSolveRunner';

/** What the same modifiers cost from a white base, the first base included: exact, or at most this. */
export interface FromScratch { readonly exalts: number; readonly bound: 'exact' | 'upper' }

/** A solve of the Item tab that can be compared: the same modifiers from a white base, bases free. */
interface Comparable {
  readonly scratchReq: Extract<SolveRequest, { kind: 'lab' }>;
  readonly solvedFor: { readonly baseId: string };
}

/** After the last key, before the price typed is worked out; and between two looks at a worker that is busy. */
const TYPED_MS = 600;
const BUSY_MS = 300;

/**
 * The from-scratch cost beside a held item's answer, and the price of the white bases it uses.
 *
 * The price matters: a plan that starts over buys a base each time. A Gloves craft of one modifier costs 81 ex with bases
 * free and 796 ex at 5 ex each (2026-12-27), so with bases free "99% cheaper" could be wrong for the player reading it.
 */
export function useStartOver<Job extends Comparable>(runner: SolveRunner, solved: Job | null) {
  // Kept with the base it was typed for: another base has another price.
  const [typed, setTyped] = useState({ baseId: '', text: '' });
  const [found, setFound] = useState<{ readonly job: Job; readonly price: number; readonly cost: FromScratch } | null>(null);
  const [comparing, setComparing] = useState(false);
  /** A price was typed and its solve has not started yet. */
  const [waiting, setWaiting] = useState(false);
  // What a timer reads when it fires, long after the render that set it.
  const now = useRef<{ typed: typeof typed; job: Job | null; done: { job: Job; price: number } | null }>({ typed, job: null, done: null });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const textFor = (job: Job | null, t: typeof typed): string => (job !== null && t.baseId === job.solvedFor.baseId ? t.text : '');

  /** Work it out for an answer, at the price typed by now. In the background: `runQuietly` holds the terms. */
  const compare = (job: Job): void => {
    const text = textFor(job, now.current.typed);
    if (unreadPrice(text)) return;
    const price = parsePrice(text) ?? 0;
    if (now.current.done?.job === job && now.current.done.price === price) return;
    setComparing(true);
    runner.runQuietly(price > 0 ? { ...job.scratchReq, baseCost: price } : job.scratchReq, (res) => {
      if (res.kind !== 'lab' || !res.markov.applicable || !res.markov.feasible || res.markov.bound === 'lower') return;
      now.current.done = { job, price };
      setFound({ job, price, cost: { exalts: res.markov.expectedCost + (res.markov.restartCost ?? 0), bound: res.markov.bound } });
    }, () => setComparing(false));
  };

  /**
   * One solve runs at a time, so this waits for whatever is running: the player's own on another tab would be cancelled
   * without a word, and this tab's play-out would be lost.
   */
  const soon = (ms: number): void => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (solving()) { soon(BUSY_MS); return; }
      setWaiting(false);
      if (now.current.job !== null) compare(now.current.job);
    }, ms);
  };
  const setBaseCost = (text: string): void => {
    const next = { baseId: solved?.solvedFor.baseId ?? '', text };
    now.current.typed = next;
    setTyped(next);
    setWaiting(!unreadPrice(text));
    soon(TYPED_MS);
  };

  const baseCost = textFor(solved, typed);
  const price = parsePrice(baseCost) ?? 0;
  const cost = found !== null && found.job === solved && found.price === price && !unreadPrice(baseCost) ? found.cost : undefined;
  return {
    /** The answer now on screen, for a price typed beside it. */
    answered: (job: Job): void => { now.current.job = job; },
    compare, comparing, setComparing, cost, baseCost, setBaseCost,
    /** The cost may still be on its way: something runs, asked for or in the background. */
    working: waiting || runner.computing || runner.quiet,
  };
}
