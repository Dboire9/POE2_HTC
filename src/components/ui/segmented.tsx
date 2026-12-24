import React from 'react';
import { cn } from '../../lib/utils';

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: React.ReactNode;
  /** This one choice cannot be taken now; the caller says why beside the group. */
  readonly disabled?: boolean;
}

/**
 * A few choices of one thing, side by side, one of them on. The tab bar, a view switch, a basis switch: the
 * same kind of choice looks the same everywhere. Wraps rather than run off a phone's side.
 */
export function Segmented<T extends string>({ label, value, options, onChange, disabled, className }: {
  /** The group's accessible name. */
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}): React.ReactElement {
  return (
    <div
      role="group" aria-label={label}
      className={cn('inline-flex flex-wrap rounded-md border border-border bg-muted/40 p-0.5 text-sm', className)}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          disabled={disabled || o.disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded px-2 py-1.5 sm:px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
            value === o.value ? 'bg-primary/15 font-medium text-primary' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
