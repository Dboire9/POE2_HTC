type Bound = 'exact' | 'upper' | 'lower';
interface Cost { readonly cost: number; readonly bound: Bound }

/**
 * How much cheaper `now` is than `was`, in whole percent rounded down (never "100%"), and whether it is only the least it can be.
 * `null` where the bounds leave it open: a `was` that is a ceiling may really cost less than it shows, and a `now` that is a floor, more.
 */
export function percentCheaper(was: Cost, now: Cost): { readonly percent: number; readonly atLeast: boolean } | null {
  if (was.bound === 'upper' || now.bound === 'lower' || !(was.cost > 0) || !(now.cost < was.cost)) return null;
  const percent = Math.min(99, Math.floor((1 - now.cost / was.cost) * 100 + 1e-9));
  return { percent, atLeast: was.bound === 'lower' || now.bound === 'upper' };
}
