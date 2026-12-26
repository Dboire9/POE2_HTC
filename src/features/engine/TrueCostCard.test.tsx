import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import TrueCostCard from './TrueCostCard';
import type { EngineMarkovResult } from '../../lib/engine';

afterEach(cleanup);

/** A settled craft of 7,340 ex whose unluckiest play-outs run past the point where a unit steps up. */
const markov = (over: Partial<EngineMarkovResult> = {}): EngineMarkovResult => ({
  applicable: true, feasible: true, expectedCost: 7_340, converged: true, bound: 'exact', assumedOdds: false,
  nodes: [], edges: [],
  replay: {
    runs: 2_000, seen: [], meanCost: 7_340, stdErr: 1, movesPerCraft: {}, spendByMove: [],
    costPercentiles: Array.from({ length: 101 }, (_, p) => p * 200),
  },
  ...over,
});
const card = (m: EngineMarkovResult) => render(<TrueCostCard markov={m} rates={{ chaos: 15, divine: 400 }} spare={{ prefixes: 0, suffixes: 0 }} />);

describe('the average cost card', () => {
  it('writes the spread in the unit of the figure above it', () => {
    card(markov());
    expect(screen.getByText('Average cost').nextElementSibling).toHaveTextContent('7,340 ex');
    expect(screen.getByText(/^Half finish under/)).toHaveTextContent('Half finish under about 10K ex; 1 in 10 goes over about 18K ex.');
  });

  it('says the cost in chaos and div too, after the figure', () => {
    card(markov());
    expect(screen.getByText('Average cost').nextElementSibling!.nextElementSibling).toHaveTextContent(/^= 489 chaos = 18.4 div$/);
  });

  it('says beside the figure whether a white base is counted in it', () => {
    card(markov({ restartCost: 0 }));
    expect(screen.getByText('base free')).toBeInTheDocument();
    cleanup();
    card(markov({ restartCost: 5 }));
    expect(screen.getByText('+ 5 ex base')).toBeInTheDocument();
    cleanup();
    // An item you hold has no base to count.
    card(markov());
    expect(screen.queryByText(/base/)).toBeNull();
  });

  it('says what another item costs on a craft from the player’s own, and never calls it a base', () => {
    render(<TrueCostCard markov={markov({ restartCost: 5 })} rates={{ chaos: 15, divine: 400 }} spare={{ prefixes: 0, suffixes: 0 }} held />);
    expect(screen.getByText('another costs 5 ex')).toBeInTheDocument();
    expect(screen.queryByText(/base/)).toBeNull();
  });

  it('says what the same modifiers cost from scratch, in the figure’s unit, and when that is cheaper', () => {
    const held = (scratch: { exalts: number; bound: 'exact' | 'upper' }, over: Partial<EngineMarkovResult> = {}) => {
      cleanup();
      render(<TrueCostCard markov={markov(over)} rates={{ chaos: 15, divine: 400 }} spare={{ prefixes: 0, suffixes: 0 }} held scratch={scratch} />);
    };
    held({ exalts: 419, bound: 'exact' });
    expect(screen.getByText('cheaper from scratch: 419 ex')).toBeInTheDocument();
    held({ exalts: 419, bound: 'upper' });
    expect(screen.getByText('cheaper from scratch: ≤ 419 ex')).toBeInTheDocument();
    held({ exalts: 9_000, bound: 'exact' });
    expect(screen.getByText('from scratch 9,000 ex')).toBeInTheDocument();
    // "At most 7,340" can still end under 419: neither is known to be the cheaper one.
    held({ exalts: 419, bound: 'exact' }, { bound: 'upper' });
    expect(screen.getByText('from scratch 419 ex')).toBeInTheDocument();
    // At least 7,340 is over it whatever it settles at.
    held({ exalts: 419, bound: 'exact' }, { bound: 'lower' });
    expect(screen.getByText('cheaper from scratch: 419 ex')).toBeInTheDocument();
  });

  it('says when the Omen of Whittling was not tried, beside a figure that stays exact', () => {
    card(markov({ omenUntried: true }));
    expect(screen.getByText('Whittling not tried')).toBeInTheDocument();
    expect(screen.getByText('Average cost').nextElementSibling).toHaveTextContent(/^7,340 ex$/);
    cleanup();
    card(markov());
    expect(screen.queryByText(/Whittling/)).toBeNull();
  });

  it('puts Prices last, after every other fold', () => {
    render(
      <TrueCostCard
        markov={markov()} rates={{}} spare={{ prefixes: 0, suffixes: 0 }}
        priceList={<p>the prices</p>} headStart={<p>a head start</p>} sell={<p>sell it</p>} method={<p>my method</p>}
      />,
    );
    const prices = screen.getByText('the prices');
    for (const fold of ['a head start', 'sell it', 'my method']) {
      expect(screen.getByText(fold).compareDocumentPosition(prices) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('says when the plan stops on a Magic item, and whether it always does', () => {
    const goal = (rarity: 'magic' | 'rare') => ({
      key: rarity, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity, isStart: false, isGoal: true,
      depth: 0, expectedCost: 0, visitRate: 1,
    }) as EngineMarkovResult['nodes'][number];
    card(markov({ nodes: [goal('magic')] }));
    expect(screen.getByText('ends as a Magic item')).toBeInTheDocument();
    cleanup();
    card(markov({ nodes: [goal('magic'), goal('rare')] }));
    expect(screen.getByText('can end as a Magic item')).toBeInTheDocument();
    cleanup();
    card(markov({ nodes: [goal('rare')] }));
    expect(screen.queryByText(/Magic item/)).toBeNull();
  });
});
