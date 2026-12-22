import React, { useEffect, useId, useRef, useState } from 'react';
import { cn } from '../lib/utils';

export interface HeaderMenuItem {
  /** Said in full to a screen reader; starts with, or contains, the visible words. */
  readonly label: string;
  readonly text: string;
  readonly icon: string;
  readonly onPick: () => void;
  /** For an item that opens a panel on the page. */
  readonly controls?: string;
  readonly expanded?: boolean;
}

/**
 * The header's "Feedback and links": everything that is not the job, behind one button.
 *
 * A plain disclosure, not an ARIA menu: its items are ordinary buttons reached with Tab. Escape closes it
 * and gives the focus back; a click elsewhere or a pick closes it too.
 */
const HeaderMenu: React.FC<{ items: readonly HeaderMenuItem[]; className?: string }> = ({ items, className }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event): void => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent): void => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <button
        ref={button} type="button" aria-label="Feedback and links" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}
        className={className}
      >
        <span>Feedback<span className="hidden sm:inline"> and links</span></span>
        <span aria-hidden="true">▾</span>
      </button>
      <ul
        id={id} hidden={!open}
        className={cn('absolute right-0 top-full z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-border bg-popover p-1 text-sm shadow-lg', !open && 'hidden')}
      >
        {items.map((i) => (
          <li key={i.text}>
            <button
              type="button" aria-label={i.label}
              {...(i.controls ? { 'aria-controls': i.controls, 'aria-expanded': i.expanded ?? false } : {})}
              onClick={() => { setOpen(false); i.onPick(); }}
              className="flex min-h-10 w-full items-center gap-2 rounded px-3 py-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span aria-hidden="true" className="w-5 text-center">{i.icon}</span>
              <span>{i.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default HeaderMenu;
