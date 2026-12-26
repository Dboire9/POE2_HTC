import { describe, expect, it } from 'vitest';
import { percentCheaper } from './saving';

const exact = (cost: number) => ({ cost, bound: 'exact' as const });

describe('how much cheaper one cost is than another', () => {
  it('rounds down, and says 100% only where it costs nothing', () => {
    expect(percentCheaper(exact(284), exact(146))).toEqual({ percent: 48, atLeast: false });
    expect(percentCheaper(exact(126.06), exact(0.88))).toEqual({ percent: 99, atLeast: false });
    expect(percentCheaper(exact(100_000), exact(1))).toEqual({ percent: 99, atLeast: false });
    expect(percentCheaper(exact(10), exact(0))).toEqual({ percent: 100, atLeast: false });
    expect(percentCheaper(exact(10), exact(5))).toEqual({ percent: 50, atLeast: false });
  });

  it('is the least it can be when the dear cost is a floor or the cheap one a ceiling', () => {
    expect(percentCheaper({ cost: 200, bound: 'lower' }, exact(50))).toEqual({ percent: 75, atLeast: true });
    expect(percentCheaper(exact(200), { cost: 50, bound: 'upper' })).toEqual({ percent: 75, atLeast: true });
  });

  it('says nothing where the bounds leave it open, or nothing is saved', () => {
    expect(percentCheaper({ cost: 200, bound: 'upper' }, exact(50))).toBeNull();
    expect(percentCheaper(exact(200), { cost: 50, bound: 'lower' })).toBeNull();
    expect(percentCheaper(exact(50), exact(50))).toBeNull();
    expect(percentCheaper(exact(0), exact(0))).toBeNull();
  });
});
