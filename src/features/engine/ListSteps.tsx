import React from 'react';
import type { EngineStep } from '../../lib/engine';
import { chanceWords, stepOrbName } from '../../lib/orbNames';
import { stepAim } from '../../lib/stepWords';

/**
 * The steps of one fixed list, numbered like the plan's own (`RouteSteps`): the orb by the game's name, the
 * chance that step lands, and what it is played for. No "on a miss" per row: a list has no way back, which
 * the caller says once above the lists.
 */
const ListSteps: React.FC<{ steps: readonly EngineStep[] }> = ({ steps }) => (
  <ol className="divide-y divide-border rounded-md border border-border">
    {steps.map((s) => {
      const { name, omens } = stepOrbName(s.label);
      return (
        <li key={s.n} className="flex gap-3 px-3 py-2 text-base">
          <span className="w-6 shrink-0 text-right tabular-nums text-muted-foreground">{`${s.n}.`}</span>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3">
              <strong>{name}</strong>
              <span className="text-sm text-muted-foreground">{chanceWords(Math.min(s.prob, 1))}</span>
            </p>
            {omens.length > 0 && <p className="text-sm">{`with ${omens.join(' and ')} active`}</p>}
            <p className="text-sm break-words">{stepAim(s.target)}</p>
          </div>
        </li>
      );
    })}
  </ol>
);

export default ListSteps;
