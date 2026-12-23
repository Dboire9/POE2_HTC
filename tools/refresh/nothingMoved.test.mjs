import { describe, expect, it } from 'vitest';
import { nothingMoved } from './priceDepth.mjs';

// The site redeploys whenever the sheet is rewritten, so the time of the run alone must never rewrite it.
describe('nothingMoved', () => {
  const sheet = { patch: '1.0.0', updated: '2026-12-22', prices: { regal: 1 }, league: 'L' };
  const at = (prev, updatedAt, prices = prev.prices) =>
    JSON.parse(JSON.stringify({ ...prev, prices, updated: '2026-12-23', updatedAt }));

  it('holds for a sheet that carries no time yet, and for one that does', () => {
    expect(nothingMoved(at(sheet, 'T1'), sheet)).toBe(true);
    const timed = at(sheet, 'T1');
    expect(nothingMoved(at(timed, 'T2'), timed)).toBe(true);
  });

  it('ends with one price', () => {
    expect(nothingMoved(at(sheet, 'T1', { regal: 2 }), sheet)).toBe(false);
  });
});
