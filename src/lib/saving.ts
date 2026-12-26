type Bound = 'exact' | 'upper' | 'lower';
interface Cost { readonly cost: number; readonly bound: Bound }

/**
 * How much cheaper `now` is than `was`, in whole percent rounded down ("100%" only where it costs nothing), and whether it is only the least it can be.
 * `null` where the bounds leave it open: a `was` that is a ceiling may really cost less than it shows, and a `now` that is a floor, more.
 */
export function percentCheaper(was: Cost, now: Cost): { readonly percent: number; readonly atLeast: boolean } | null {
  if (was.bound === 'upper' || now.bound === 'lower' || !(was.cost > 0) || !(now.cost < was.cost)) return null;
  const percent = now.cost === 0 ? 100 : Math.min(99, Math.floor((1 - now.cost / was.cost) * 100 + 1e-9));
  return { percent, atLeast: was.bound === 'lower' || now.bound === 'upper' };
}

/** What a craft costs when other modifiers may stay ("Other modifiers are fine"). */
export interface LooserCost { readonly exalts: number; readonly bound: 'exact' | 'upper' }

/** Whether the looser craft is worth offering beside a cost: a coin or two is not worth a choice. */
export const clearlyCheaper = (exalts: number, than: number): boolean => exalts < than * 0.95;
