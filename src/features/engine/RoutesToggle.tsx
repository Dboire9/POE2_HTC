import React, { createContext } from 'react';
import { Fold } from '../../components/ui/fold';

/** True inside the fold, whose own title already names the lists: `FrontierView` draws no heading there. */
export const InFold = createContext(false);

/**
 * The fold over the step routes, once the average cost has answered — on both gear tabs.
 *
 * The count is the line; why the lists read higher than the cost above is the first thing inside. Shared so
 * the two tabs cannot drift: the Plan tab showed its routes open under the true cost until 2026-11-10, where
 * a "1 in 54,612 · 295 ex" card sat beneath "151 chaos" with nothing saying they answer different questions.
 */
const RoutesToggle: React.FC<{
  open: boolean; count: number; onToggle: (open: boolean) => void; children: React.ReactNode;
}> = ({ open, count, onToggle, children }) => (
  // NOT the cheapest expected cost on the line. That figure is the free-restart total — billions of divine on
  // a long-shot craft — and putting it there meant you met the number without ever opening the section.
  <Fold title="Fixed step lists" line={count} open={open} onToggle={onToggle}>
    <div className="space-y-3">
      {open && (
        <>
          <p className="text-sm text-muted-foreground">
            Higher: each step must hit a <em>named</em> modifier; the plan above takes whatever lands.
          </p>
          <InFold.Provider value>{children}</InFold.Provider>
        </>
      )}
    </div>
  </Fold>
);

export default RoutesToggle;
