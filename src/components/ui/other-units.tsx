import React from 'react';
import { inOtherUnits, type CostUnit, type Rates } from '../../lib/currency';

/**
 * The main cost again in the orbs its own figure is not in, small beside it. Nothing when the sheet has no rate.
 * A <small>, since the figure is read as the one <span> beside its heading.
 */
export const OtherUnits: React.FC<{ unit: CostUnit; exalts: number; rates: Rates | undefined }> = ({ unit, exalts, rates }) => {
  const words = inOtherUnits(unit, exalts, rates);
  return words.length === 0 ? null : (
    <small data-other-units="" className="text-base tabular-nums text-muted-foreground">{`= ${words.join(' = ')}`}</small>
  );
};
