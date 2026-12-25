import { afterEach, expect, it, vi } from 'vitest';
import { mergeParetoRuns } from './optimize.ts';

afterEach(() => { vi.restoreAllMocks(); });

it('gives every combination a share of one clock, a quick one leaving its time to the next', () => {
  let t = 1_000;
  vi.spyOn(Date, 'now').mockImplementation(() => t);
  const took = [1_000, 3_000, 5_000, 0];
  const given: (number | undefined)[] = [];
  mergeParetoRuns(took, (ms, opts) => {
    given.push(opts.maxMillis);
    t += ms;
    return { frontier: [], plansEvaluated: 1 };
  }, { maxMillis: 8_000 });
  // 8 s for four; 7 s for the three left; 4 s for two, of which the third takes 5; nothing is left, and never less than nothing.
  expect(given).toEqual([2_000, 7_000 / 3, 2_000, 0]);
});

it('sets no clock where none was asked for', () => {
  const given: unknown[] = [];
  mergeParetoRuns([1, 2], (_, opts) => { given.push('maxMillis' in opts); return { frontier: [], plansEvaluated: 0 }; });
  expect(given).toEqual([false, false]);
});
