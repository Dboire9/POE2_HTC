import React from 'react';
import { Button } from '../../components/ui/button';
import { InfoTip } from '../../components/ui/info-tip';
import { cn } from '../../lib/utils';
import { lowerEffort, useEffort } from '../../lib/searchEffort';
import { FOCUS_RING } from './ui';

/**
 * What stands where the progress bar was once the player cancels: how to wait less, and one press that does it. The default
 * looks for as long as it takes (`DEFAULT_EFFORT`), so a cancel most often means "too long". At the lowest setting there is
 * nothing to say.
 */
export const CancelledNote: React.FC<{ onLower: (effortId: string) => void; onClose: () => void }> = ({ onLower, onClose }) => {
  const lower = lowerEffort(useEffort());
  if (!lower) return null;
  return (
    <div className="flex items-start gap-2 text-sm" role="status">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <span>Cancelled. A lower <strong>Search effort</strong> takes less time.</span>
        <Button size="sm" variant="outline" className="min-h-10 sm:min-h-0" onClick={() => onLower(lower.id)}>
          Try at {lower.label}
        </Button>
        <InfoTip label={`About ${lower.label}`}>{lower.hint}</InfoTip>
      </div>
      <button
        type="button" aria-label="Dismiss this note" onClick={onClose}
        className={cn(FOCUS_RING, 'min-h-10 shrink-0 rounded px-2 text-muted-foreground hover:text-foreground sm:min-h-8')}
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
};

export default CancelledNote;
