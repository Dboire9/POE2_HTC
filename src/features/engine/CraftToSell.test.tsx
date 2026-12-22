import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import CraftToSell, { spendLines } from './CraftToSell';
import type { Engine, EngineMarkovResult } from '../../lib/engine';

afterEach(cleanup);
const engine = { data: { bases: new Map(), mods: new Map() }, prices: {} } as unknown as Engine;
const markov = (over: Partial<EngineMarkovResult> = {}): EngineMarkovResult => ({
  applicable: true, feasible: true, expectedCost: 90, converged: true, bound: 'exact', assumedOdds: false,
  nodes: [], edges: [], restartCost: 10, ...over,
});
const replay = {
  runs: 1000, meanCost: 90, stdErr: 2, meanActions: 3, seen: [], movesPerCraft: {},
  costPercentiles: Array.from({ length: 101 }, (_, p) => p * 2),
  spendByMove: [{ label: 'Exalt', count: 90, spent: 90 }],
};
const view = (m: EngineMarkovResult, ex: number | undefined) => render(
  <CraftToSell engine={engine} markov={m} solvedFor={{ baseId: 'x', targets: [] }} rates={undefined}
    sale={ex === undefined ? undefined : { ex, on: '2026-12-22' }} saleKey="k" onSale={() => {}} />,
).container;
const clean = (c: HTMLElement) => expect(c.innerHTML).not.toMatch(/NaN|Infinity|undefined|\[object/);

describe('CraftToSell', () => {
  it('asks for a price first', () => {
    expect(view(markov(), undefined).textContent).not.toMatch(/Profit|Loss/);
  });

  it('gives no verdict against a bound', () => {
    const c = view(markov({ bound: 'lower' }), 500);
    expect(c.textContent).toMatch(/No verdict yet/);
    expect(c.textContent).not.toMatch(/Profit per|Loss per/);
  });

  it.each([0, 50, 1e12])('verdict at a sale of %s, not played out', (sale) => {
    const c = view(markov(), sale);
    expect(c.textContent).toMatch(sale >= 100 ? /Profit per item/ : /Loss per item/);
    expect(c.textContent).toMatch(/Play it out, above/);
    clean(c);
  });

  it('counts the white base once in the lines, the pay-off share and the run plan', () => {
    const m = markov({ replay });
    expect(spendLines(m)!.reduce((a, l) => a + l.total, 0)).toBe(100);
    const c = view(m, 110);
    // costs are 10 + 2p, so 110 covers percentiles 0..50.
    expect(c.textContent).toMatch(/pays for itself 50% of the time/);
    expect(c.textContent).toMatch(/Profit per item: about 10 ex/);
    clean(c);
  });
});
