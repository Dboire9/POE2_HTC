import * as React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

/**
 * An ⓘ that holds the explanation a screen does not need to show all the time.
 *
 * The app is data-dense, and sentences around its numbers crowded them out (the text rule in
 * CLAUDE.md, 2026-12-15). So an explanation lives here, one tap or hover away, and the screen keeps the
 * number.
 *
 * It must work without a mouse, because the planner is used on phones. Hover with a mouse previews it,
 * and a click or tap pins it open. Escape, a second click or a click anywhere else closes it.
 *
 * It is drawn in a portal at a fixed position, so a parent with `overflow-x-auto` (the tables) cannot
 * clip it. It is placed under the icon and kept inside the viewport with a 16px gutter.
 */
export interface InfoTipProps {
  /** The button's accessible name, e.g. "About this cost". Tests and screen readers find it by this. */
  readonly label: string;
  readonly children: React.ReactNode;
  readonly className?: string;
}

const GUTTER = 16;
const WIDTH = 288; // max-w-72

export const InfoTip: React.FC<InfoTipProps> = ({ label, children, className }) => {
  const [pinned, setPinned] = React.useState(false);
  const [hovered, setHovered] = React.useState(false);
  const [pos, setPos] = React.useState<{ top: number; left: number } | null>(null);
  const button = React.useRef<HTMLButtonElement>(null);
  const panel = React.useRef<HTMLDivElement>(null);
  const id = React.useId();
  const open = pinned || hovered;

  const place = React.useCallback(() => {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const vw = window.innerWidth || document.documentElement.clientWidth;
    const width = Math.min(WIDTH, vw - 2 * GUTTER);
    const left = Math.max(GUTTER, Math.min(r.left + r.width / 2 - width / 2, vw - GUTTER - width));
    setPos({ top: r.bottom + 6, left });
  }, []);

  React.useLayoutEffect(() => {
    if (!open) return;
    place();
    const close = (e: Event): void => {
      const t = e.target as Node | null;
      if (t && (button.current?.contains(t) || panel.current?.contains(t))) return;
      setPinned(false);
      setHovered(false);
    };
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { setPinned(false); setHovered(false); }
    };
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open, place]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => { setPinned((p) => !p); setHovered(false); }}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHovered(true); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHovered(false); }}
        className={cn(
          // A 24px target around a 14px glyph: small to look at, big enough to tap.
          '-m-[5px] inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full align-middle',
          'text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          open && 'text-foreground',
          className,
        )}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="8" cy="8" r="6.75" />
          <path d="M8 7.25v4" strokeLinecap="round" />
          <circle cx="8" cy="4.9" r="0.6" fill="currentColor" stroke="none" />
        </svg>
      </button>
      {open && createPortal(
        <div
          ref={panel}
          id={id}
          role="note"
          aria-label={label}
          style={{ position: 'fixed', top: pos?.top ?? 0, left: pos?.left ?? 0, width: `min(${WIDTH}px, calc(100vw - ${2 * GUTTER}px))` }}
          className={cn(
            'z-50 rounded-md border border-border bg-popover px-3 py-2 text-xs font-normal normal-case tracking-normal',
            'text-left text-popover-foreground shadow-lg leading-relaxed [&_p+p]:mt-1.5',
            !pos && 'invisible',
          )}
        >
          {children}
        </div>,
        document.body,
      )}
    </>
  );
};

export default InfoTip;
