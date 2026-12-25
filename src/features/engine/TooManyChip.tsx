import React from 'react';
import { Chip } from '../../components/ui/chip';
import { MAX_POSITIONS } from '../../../packages/optimizer/src/essenceTwins.ts';

/**
 * Said as soon as the last modifier too many is picked: the solve ends without an average cost, and looking for the fixed
 * lists first made the player wait 14 seconds to be told so (2026-12-25).
 */
export const TooManyChip: React.FC<{ named: number }> = ({ named }) => (named <= MAX_POSITIONS ? null : (
  <p className="text-center">
    <Chip tone="bad" className="whitespace-normal" text={`${named} modifiers: ${MAX_POSITIONS} at most for an average cost`} tip="About the most modifiers">
      Every modifier you named counts, each “or” choice too. Past {MAX_POSITIONS} the solver gives no average cost, only
      fixed step lists. Take {named - MAX_POSITIONS} out to get one.
    </Chip>
  </p>
));
