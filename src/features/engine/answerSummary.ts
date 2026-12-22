import { priceBasis, type Engine, type EngineMarkovResult } from '../../lib/engine';
import { formatBoundedCost } from '../../lib/currency';
import { orbText } from '../../lib/orbNames';

/**
 * An answer in one glance, for the phone's bottom bar: what the craft costs and the first orb to play.
 * Undefined when there is no plan. `found`: a starter recipe counted in what drops has no cost to show.
 */
export function answerSummary(
  markov: EngineMarkovResult | null, engine: Engine | null, found = false,
): { readonly cost: string; readonly next?: string | undefined } | undefined {
  if (!engine || !markov?.applicable || !markov.feasible) return undefined;
  const first = markov.nodes.find((n) => n.isStart)?.action;
  return {
    cost: found ? 'Your plan is ready' : formatBoundedCost(markov.bound, markov.expectedCost, priceBasis(engine).rates),
    next: first === undefined ? undefined : orbText(first),
  };
}
