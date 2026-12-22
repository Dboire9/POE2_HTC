import React, { useId, useState } from 'react';
import { cn } from '../../lib/utils';

/**
 * One line that opens: what it holds on the left, its key number on the right.
 *
 * Everything a newcomer does not need first goes behind one of these. The line must answer something on its
 * own ("Sell it … about 1,200 ex profit"), so nobody has to open it to learn whether it matters.
 *
 * What is inside mounts at the first opening and then stays, hidden, so a half-typed price or a running
 * check survives closing it. `open` and `onToggle` are for a caller that keeps the state itself.
 */
export const Fold: React.FC<{
  title: string;
  /** The key number or a few words, on the closed line. */
  line?: React.ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  className?: string;
  children: React.ReactNode;
}> = ({ title, line, defaultOpen = false, open: given, onToggle, className, children }) => {
  const [own, setOwn] = useState(defaultOpen);
  const open = given ?? own;
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  const body = useId();
  return (
    <div className={cn('rounded-md border border-border bg-card', className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={body}
        onClick={() => { setOwn(!open); onToggle?.(!open); }}
        className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span aria-hidden="true" className={cn('shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}>▸</span>
        <span className="font-medium">{title}</span>
        {/* The space is for the accessible name: the two spans would read as one word. */}
        {line !== undefined && <>{' '}<span className="ml-auto text-right text-muted-foreground tabular-nums">{line}</span></>}
      </button>
      <div id={body} hidden={!open} className={open ? 'border-t border-border p-3' : 'hidden'}>
        {mounted && children}
      </div>
    </div>
  );
};

export default Fold;
