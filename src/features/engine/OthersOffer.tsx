import React from 'react';
import { Button } from '../../components/ui/button';
import { InfoTip } from '../../components/ui/info-tip';
import { TONE_PANEL, TONE_TEXT } from '../../components/ui/tones';
import { boundedIn, type CostUnit } from '../../lib/currency';
import { percentCheaper, type LooserCost } from '../../lib/saving';

/** What the craft on screen costs when other modifiers may stay, and the press that asks for it instead. */
export interface Looser extends LooserCost {
  readonly onPick: () => void;
  readonly busy: boolean;
}

/**
 * The cheaper cost of the same craft when other modifiers are fine. At half the cost or less it is the first thing a
 * player should see after the figure, so it is a wide button led by the saving; a smaller gain keeps a small one.
 */
const OthersOffer: React.FC<{
  readonly looser: Looser;
  readonly cost: number;
  readonly bound: 'exact' | 'upper' | 'lower';
  readonly unit: CostUnit;
  /** The craft starts from the player's own item. */
  readonly held: boolean;
}> = ({ looser, cost, bound, unit, held }) => {
  const saving = percentCheaper({ cost, bound }, { cost: looser.exalts, bound: looser.bound });
  const big = saving !== null && saving.percent >= 50;
  const figure = <span><strong className="tabular-nums">{boundedIn(looser.bound, unit, looser.exalts)}</strong> if other modifiers are fine</span>;
  if (!big) {
    return (
      <Button variant="outline" size="sm" className="h-auto min-h-10 max-w-full whitespace-normal py-1 sm:min-h-8" disabled={looser.busy} onClick={looser.onPick}>
        {figure}
      </Button>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        className={`h-auto min-h-12 min-w-0 flex-1 flex-wrap justify-start gap-x-3 gap-y-0.5 whitespace-normal py-2 text-left text-base sm:flex-none ${TONE_PANEL.gold}`}
        disabled={looser.busy} onClick={looser.onPick}
      >
        <strong className={`tabular-nums ${TONE_TEXT.good}`}>{saving.atLeast ? 'At least ' : ''}{saving.percent}% cheaper</strong>
        {' '}
        {figure}
      </Button>
      <InfoTip label="About the cheaper cost">
        {held
          ? <p>The average cost above also takes off everything on your item that you did not list. Here the rest may stay, or go. To be sure one stays, press <strong>Keep</strong> on it.</p>
          : <p>The average cost above is for an item that holds only what you asked for. This one may hold other modifiers too.</p>}
        <p>It ticks <strong>Other modifiers are fine</strong> and plans the craft again.</p>
      </InfoTip>
    </div>
  );
};

export default OthersOffer;
