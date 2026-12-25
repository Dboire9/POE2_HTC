import React, { createContext } from 'react';
import { cn } from '../../lib/utils';
import { setAnswerView, type AnswerView } from '../../lib/answerView';
import { countUse } from '../../lib/craftCounts';
import { FOCUS_RING } from './ui';

/** True under the tabs, whose own name already says what the lists are: `FrontierView` draws no heading there. */
export const UnderTabs = createContext(false);

export interface AnswerTab {
  readonly view: AnswerView;
  readonly name: string;
  /** The key number, read before the tab is opened. */
  readonly line: string;
}

/**
 * The three answers to one craft, side by side and the same size: the best plan, the fixed step lists, every
 * situation. Until 2026-12-23 the last two were folds at the foot of the page, where few would meet them.
 *
 * The lists' line is a CHANCE, never a total: one run's price over its chance is the free-restart total,
 * billions of divine on a long-shot craft, and the lists do not claim it (docs/ALGORITHM.md).
 */
const AnswerTabs: React.FC<{ tabs: readonly AnswerTab[]; view: AnswerView }> = ({ tabs, view }) => (
  <div
    role="group" aria-label="Answers"
    className={cn('grid gap-1.5', tabs.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}
  >
    {tabs.map((t) => (
      <button
        key={t.view} type="button" aria-pressed={view === t.view} onClick={() => { setAnswerView(t.view); if (t.view !== 'plan') countUse(t.view); }}
        className={cn(
          'flex min-h-14 flex-col items-start justify-between gap-0.5 rounded-md border px-2 py-2 text-left sm:px-3', FOCUS_RING,
          view === t.view ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent/50',
        )}
      >
        <span className={cn('text-base font-semibold leading-tight', view === t.view && 'text-primary')}>{t.name}</span>{' '}
        <span className="text-sm leading-tight text-muted-foreground tabular-nums">{t.line}</span>
      </button>
    ))}
  </div>
);

export default AnswerTabs;
