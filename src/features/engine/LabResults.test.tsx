import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import LabResults from './LabResults';
import type { LabCraft } from './useLabCraft';
import { DEFAULT_EFFORT, nextEffort, setEffort } from '../../lib/searchEffort';

/** Only what the no-cost state reads; the rest of the tab's state is left empty. */
const lab = (over: Record<string, unknown>): LabCraft => ({
  stale: false, runErr: null, engine: null, solvedFor: null, alts: null, budget: '', fractured: new Set(), excludedKeys: [],
  freeSlots: 0, markovEffort: DEFAULT_EFFORT, computing: false, foundResult: false, starterResult: false, solvedReq: null,
  result: { frontier: [], plansEvaluated: 0, assumedOdds: false },
  markov: {
    applicable: true, feasible: false, expectedCost: Infinity, converged: false, bound: 'exact', assumedOdds: false,
    nodes: [], edges: [], reason: 'the solve ran out of time', stoppedEarly: true,
  },
  ...over,
}) as unknown as LabCraft;

describe('LabResults — no average cost', () => {
  it('says why, and offers to compute again at the next effort when the clock was the reason', () => {
    const compute = vi.fn();
    render(<LabResults lab={lab({ compute })} />);
    expect(screen.getByRole('heading', { name: 'No average cost for this craft' })).toBeInTheDocument();
    expect(screen.getByText('the solve ran out of time')).toBeInTheDocument();
    const next = nextEffort(DEFAULT_EFFORT)!;
    fireEvent.click(screen.getByRole('button', { name: `Compute again at ${next.label}` }));
    expect(compute).toHaveBeenCalledWith(next.id);
    setEffort(DEFAULT_EFFORT);
  });

  it('offers no second run for a reason more time cannot fix', () => {
    render(<LabResults lab={lab({
      markov: { applicable: false, feasible: false, expectedCost: Infinity, converged: true, bound: 'exact', assumedOdds: false, nodes: [], edges: [], reason: 'no legal item' },
    })} />);
    expect(screen.getByText('no legal item')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Compute again/ })).toBeNull();
    // Nothing promises step lists that are not there.
    expect(screen.queryByText(/The step lists below/)).toBeNull();
  });
});
