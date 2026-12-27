import React from 'react';
import { InfoTip } from './ui/info-tip';
import { countsOn, setCounting, useCounting } from '../lib/craftCounts';

/**
 * The foot of every page: what is counted, and the switch that stops it. Shown only by a build that counts.
 *
 * The room under it on a phone is the bottom bar's (`Workbench`), which would otherwise cover the switch.
 */
const CraftCounts: React.FC = () => {
  const on = useCounting();
  if (!countsOn()) return null;
  return (
    <footer className="container flex flex-wrap items-center justify-center gap-x-2 px-3 pb-24 pt-2 text-xs text-muted-foreground lg:pb-4">
      <span>{on ? 'Crafts are counted, never who makes them' : 'Your crafts are not counted'}</span>
      <InfoTip label="About counting crafts">
        When a craft ends, the site adds 1 to the day’s totals for its base, item level, modifiers and result, and
        for the modifiers of an item you started from. When you leave, it adds 1 for each part of the site you used, such as Craft along. No name, no cookie, no typed prices, no
        pasted text. It shows what to improve first.
      </InfoTip>
      <button
        type="button" onClick={() => setCounting(!on)}
        className="min-h-10 rounded-md px-2 underline hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {on ? 'Don’t count mine' : 'Count mine'}
      </button>
    </footer>
  );
};

export default CraftCounts;
