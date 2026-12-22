import React from 'react';
import { cn } from '../../lib/utils';
import type { EngineMod } from '../../lib/engineTypes';

const TAG = 'inline-block shrink-0 rounded bg-muted px-1.5 py-px text-xs text-muted-foreground whitespace-nowrap';

/** Which side of the item a modifier takes, in full: never "P" or "S". */
export const SideTag: React.FC<{ side: 'prefix' | 'suffix'; className?: string }> = ({ side, className }) => (
  <span className={cn(TAG, className)}>{side === 'prefix' ? 'Prefix' : 'Suffix'}</span>
);

/** Where a modifier comes from, for the ones no plain orb rolls. */
const SOURCE: Partial<Record<EngineMod['source'], string>> = {
  essence: 'Essence',
  perfect: 'Perfect Essence',
  desecrated: 'Desecrated',
};

/** The source of a modifier in full words; nothing for one an orb rolls. */
export const SourceTag: React.FC<{ source: EngineMod['source'] | undefined; className?: string }> = ({ source, className }) => {
  const word = source && SOURCE[source];
  return word ? <span className={cn(TAG, className)}>{word}</span> : null;
};

/** "tier 2 or better", and "best tier" for tier 1 — what a chosen tier asks for. */
export const tierWords = (tier: number): string => (tier <= 1 ? 'best tier' : `tier ${tier} or better`);
