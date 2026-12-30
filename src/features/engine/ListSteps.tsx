import React from 'react';
import type { EngineStep } from '../../lib/engine';
import { formatIn, type Rates } from '../../lib/currency';
import { unitFor, usePriceUnit } from '../../lib/priceUnit';
import { allOf, chanceWords, stepOrbName } from '../../lib/orbNames';
import { stepAim } from '../../lib/stepWords';

const costOf = (s: EngineStep): number => (s.spends ?? []).reduce((sum, p) => sum + p.price * (p.count ?? 1), 0);

/**
 * The steps of one fixed list, numbered like the plan's own (`RouteSteps`): the orb by the game's name, the
 * chance that step lands, and what it is played for. No "on a miss" per row: a list has no way back, which
 * the caller says once above the lists.
 */
const ListSteps: React.FC<{ steps: readonly EngineStep[]; rates?: Rates | undefined }> = ({ steps, rates }) => {
  const unit = unitFor(usePriceUnit(), Math.max(0, ...steps.map(costOf)), rates);
  return (
  <ol className="divide-y divide-border rounded-md border border-border">
    {steps.map((s) => {
      const { name, omens } = stepOrbName(s.label);
      return (
        <li key={s.n} className="flex gap-3 px-3 py-2 text-base">
          <span className="w-6 shrink-0 text-right tabular-nums text-muted-foreground">{`${s.n}.`}</span>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3">
              <strong>{name}</strong>
              <span className="text-sm tabular-nums text-muted-foreground">
                {costOf(s) > 0 && `${formatIn(unit, costOf(s))} · `}{chanceWords(Math.min(s.prob, 1))}
              </span>
            </p>
            {omens.length > 0 && <p className="text-sm">{`with ${allOf(omens)} active`}</p>}
            <p className="text-sm break-words">{stepAim(s.target)}</p>
          </div>
        </li>
      );
    })}
  </ol>
  );
};

export default ListSteps;
