import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Button } from './button';
import { Chip } from './chip';
import { cn } from '../../lib/utils';

/** The bar at the bottom of a phone, as each tab fills it. */
export interface WorkbenchBar {
  /** The main button's words, and what it does: the same button the setup column holds (`RunSpot`). */
  readonly runLabel: string;
  readonly onRun: () => void;
  readonly canRun: boolean;
  /** Nothing to run yet, so the button is left out rather than shown greyed. */
  readonly idle?: boolean;
  /** Set while a solve runs: its progress and Cancel take the bar over. After a cancel, what to do next does. */
  readonly progress?: React.ReactNode;
  /** The answer in one glance: the cost, and the first orb. */
  readonly summary?: { readonly cost: string; readonly next?: string | undefined } | undefined;
}

const RunContext = createContext<(el: HTMLElement | null) => void>(() => {});

/** Put around the tab's main button, so the phone bar can leave it out while the real one is on screen. */
export const RunSpot: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => (
  <div ref={useContext(RunContext)} className={className}>{children}</div>
);

/**
 * The tab's main button. While a solve runs it only says it cannot be pressed: a truly disabled button drops
 * the keyboard's focus, and the player who pressed Enter on it was sent back to the top of the page.
 */
export const RunButton: React.FC<{
  onRun: () => void; blocked: boolean; running: boolean; children: React.ReactNode;
}> = ({ onRun, blocked, running, children }) => (
  <Button
    size="lg" className={cn('w-full', running && 'cursor-default opacity-50')}
    disabled={blocked && !running} aria-disabled={running || undefined}
    onClick={() => { if (!running) onRun(); }}
  >
    {children}
  </Button>
);

/** The height the cost needs under the answer's top edge before the bar may leave: less, and neither is on screen.
 *  On a gear tab the three answer tabs sit above the cost, 150 px of it on a phone. */
const COST_ROOM = 310;

/**
 * Where an element is against the window, whose last `skip` pixels do not count. Null where it cannot be told
 * (jsdom has no observer).
 */
function useSeen(el: HTMLElement | null, skip = 0): 'here' | 'above' | 'below' | null {
  const [seen, setSeen] = useState<'here' | 'above' | 'below' | null>(null);
  useEffect(() => {
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const o = new IntersectionObserver(([e]) => {
      if (e) setSeen(e.isIntersecting ? 'here' : e.boundingClientRect.top < 0 ? 'above' : 'below');
    }, { rootMargin: `0px 0px ${-skip}px 0px` });
    o.observe(el);
    return () => o.disconnect();
  }, [el, skip]);
  return el ? seen : null;
}

/**
 * The two halves of every tab: what you want on the left, the answer on the right.
 *
 * From 1024 px the left column stays in view while the answer scrolls. Below that it is one column with a
 * bar at the bottom of the screen, which holds whatever is next and out of sight: the main button, then the
 * progress, then the cost and the first orb.
 *
 * `outdated` keeps the old answer on screen, dimmed and labelled, with the button that replaces it. Dropping
 * it would lose what the player is comparing with; leaving it unmarked is a number for another craft.
 */
export const Workbench: React.FC<{
  setup: React.ReactNode;
  answer: React.ReactNode;
  bar: WorkbenchBar;
  outdated?: boolean;
  /** On a phone, the answer half first: an empty tab, whose right side is what to start from. */
  answerFirst?: boolean;
  /** Changes with every answer the player asked for: a new one is brought into view. */
  answerKey?: unknown;
}> = ({ setup, answer, bar, outdated = false, answerFirst = false, answerKey }) => {
  const [runEl, setRunEl] = useState<HTMLElement | null>(null);
  const [topEl, setTopEl] = useState<HTMLElement | null>(null);
  const run = useSeen(runEl);
  const top = useSeen(topEl, COST_ROOM);
  const shown = useRef(answerKey);
  useEffect(() => {
    if (shown.current === answerKey) return;
    shown.current = answerKey;
    // Side by side the answer starts at the top of the page: a player who had scrolled down it would be left
    // reading the middle of the new one. On a phone the bar says it is there, and nothing moves by itself.
    if (topEl && window.matchMedia?.('(min-width: 1024px)').matches && topEl.getBoundingClientRect().top < 0) {
      topEl.scrollIntoView({ block: 'start' });
    }
  }, [answerKey, topEl]);

  const fresh = bar.summary !== undefined && !outdated;
  const showSummary = fresh && top === 'below';
  const showRun = !fresh && !bar.idle && (run === 'above' || run === 'below');
  const showBar = bar.progress !== undefined ? top !== null : showSummary || showRun;

  // Keyed, so that swapping them moves the boxes without remounting what is in them. The order in the page is
  // the order on a phone; from 1024 px each has its own column whatever the order.
  const left = (
    // The padding is for focus rings, which a scrolling box would cut off at its edge.
    <div key="setup" className="min-w-0 space-y-4 lg:sticky lg:top-2 lg:col-start-1 lg:row-start-1 lg:-m-1 lg:max-h-[calc(100vh-1rem)] lg:overflow-y-auto lg:p-1">
      {setup}
    </div>
  );
  const right = (
    <div key="answer" className="relative min-w-0 lg:col-start-2 lg:row-start-1">
      <div ref={setTopEl} className="absolute top-0 h-px w-px scroll-mt-4" aria-hidden="true" />
      {outdated && (
        <div className="sticky top-2 z-10 mb-4 flex flex-wrap items-center gap-3 rounded-md border border-info/40 bg-card px-3 py-2">
          <Chip text="for your previous choices" tone="info" />
          <Button size="sm" className="ml-auto" onClick={bar.onRun} disabled={!bar.canRun}>Update</Button>
        </div>
      )}
      <div className={cn('space-y-4', outdated && 'opacity-60')}>{answer}</div>
    </div>
  );

  return (
    <RunContext.Provider value={setRunEl}>
      <div className={cn('flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start', showBar && 'pb-24 lg:pb-0')}>
        {answerFirst ? [right, left] : [left, right]}
      </div>
      {showBar && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card px-4 py-3 shadow-lg lg:hidden" data-bar="">
          {bar.progress ?? (showSummary && bar.summary ? (
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-lg font-bold leading-tight tabular-nums text-primary">{bar.summary.cost}</p>
                {bar.summary.next && <p className="line-clamp-2 text-sm">First: {bar.summary.next}</p>}
              </div>
              <Button onClick={() => topEl?.scrollIntoView({ block: 'start' })}>See the plan</Button>
            </div>
          ) : (
            <Button size="lg" className="w-full" onClick={bar.onRun} disabled={!bar.canRun}>
              {outdated ? 'Update' : bar.runLabel}
            </Button>
          ))}
        </div>
      )}
    </RunContext.Provider>
  );
};

export default Workbench;
