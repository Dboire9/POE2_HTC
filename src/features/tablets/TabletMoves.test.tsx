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
const markov = (nodes: EnginePolicyNode[]): EngineMarkovResult => ({ nodes, bound: 'exact' } as unknown as EngineMarkovResult);

describe('TabletMoves', () => {
  it('gives each state its move, and no cost beside Stop', () => {
    const { container } = render(<TabletMoves startName="plain tablet" fmt={(e) => `${e} ex`} markov={markov([
      node({ key: 'a', junkPrefixes: 1 }),
      node({ key: 'b', junkSuffixes: 2, action: START_OVER }),
      node({ key: 'g', isGoal: true }),
    ])} />);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    const stop = container.querySelectorAll('tbody tr')[1]!;
    expect(stop.textContent).toContain('Stop, start a new plain tablet');
    expect(stop.textContent).toContain('run or sell this one');
    expect(stop.textContent).not.toMatch(/\d ex|still to spend/);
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
      'Rare · one prefix you did not ask for · blocks “an Essence”Chaos Orb5 ex still to spend',
      'Rare · one suffix you did not ask for · “Essence chance” blocks one you wantChaos Orb5 ex still to spend',
      'Rare · one prefix you did not ask forExalted Orb5 ex still to spend',
    ]);
  });

  it('draws nothing with no moves', () => {
    const { container } = render(<TabletMoves startName="plain tablet" fmt={String} markov={markov([])} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('TabletMoves — why that orb', () => {
  it('names what the tablet does not hold yet, and marks a cost that is only a bound', () => {
    const want = (text: string) => ({ text, type: 'prefix' as const });
    const { container } = render(<TabletMoves startName="plain tablet" fmt={(e) => `${e} ex`} markov={{
      bound: 'upper',
      nodes: [
        node({ key: 'a', present: [want('Gold')] }),
        node({ key: 'g', isGoal: true, present: [want('Gold'), want('Experience')] }),
      ],
    } as unknown as EngineMarkovResult} />);
    const row = container.querySelector('tbody tr')!.textContent;
    expect(row).toContain('aims for “Experience”');
    expect(row).not.toContain('“Gold”');
    expect(row).toContain('at most 5 ex still to spend');
    expect(row).not.toContain('has what you want');
  });

  it('says a tablet holding everything asked only needs filling', () => {
    const want = { text: 'Gold', type: 'prefix' as const };
    const { container } = render(<TabletMoves startName="plain tablet" fmt={String} markov={markov([
      node({ key: 'a', rarity: 'magic', present: [want], action: 'Augment' }),
      node({ key: 'g', isGoal: true, present: [want] }),
    ])} />);
    expect(container.querySelector('tbody tr')!.textContent).toContain('has what you want; fill the free places');
  });
});
