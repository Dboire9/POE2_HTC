import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { TabletMoves } from './TabletMoves';
import { START_OVER } from '../../lib/stateWords';
import type { EngineMarkovResult, EnginePolicyNode } from '../../lib/engineTypes';

afterEach(cleanup);
const node = (over: Partial<EnginePolicyNode>): EnginePolicyNode => ({
  key: 'k', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false,
  action: 'Exalt', expectedCost: 5, ...over,
} as EnginePolicyNode);
const markov = (nodes: EnginePolicyNode[]): EngineMarkovResult => ({ nodes } as unknown as EngineMarkovResult);

describe('TabletMoves', () => {
  it('gives each state its move, and no cost beside Stop', () => {
    const { container } = render(<TabletMoves startName="plain tablet" fmt={(e) => `${e} ex`} markov={markov([
      node({ key: 'a', junkPrefixes: 1 }),
      node({ key: 'b', junkSuffixes: 2, action: START_OVER }),
      node({ key: 'g', isGoal: true }),
    ])} />);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(container.textContent).toMatch(/Stop — run or sell it, start a new plain tablet—/);
  });

  it('keeps a tablet that blocks a wanted modifier apart from one that does not: their moves differ', () => {
    const wanted = { text: 'an Essence', type: 'prefix' as const };
    const { container } = render(<TabletMoves startName="plain tablet" fmt={(e) => `${e} ex`} markov={markov([
      node({ key: 'a', blocked: [wanted], action: 'Chaos' }),
      node({ key: 'b', junkPrefixes: 1, action: 'Exalt' }),
      node({ key: 'c', junkPrefixes: 1, action: 'Exalt' }),
      node({ key: 'd', obstacles: [{ text: 'Essence chance', type: 'suffix' }], action: 'Chaos' }),
    ])} />);
    expect([...container.querySelectorAll('tbody tr')].map((r) => r.textContent)).toEqual([
      'Rare · one prefix, none of them wanted · blocks “an Essence”Chaos5 ex',
      'Rare · one suffix, none of them wanted · “Essence chance” blocks one you wantChaos5 ex',
      'Rare · one prefix, none of them wantedExalt5 ex',
    ]);
  });

  it('draws nothing with no moves', () => {
    const { container } = render(<TabletMoves startName="plain tablet" fmt={String} markov={markov([])} />);
    expect(container).toBeEmptyDOMElement();
  });
});
