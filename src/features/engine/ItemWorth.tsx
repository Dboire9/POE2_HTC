import React from 'react';
import type { EngineMarkovResult } from '../../lib/engine';
import { exactExalts, formatIn, pickUnit, type Rates } from '../../lib/currency';
import { InfoTip } from '../../components/ui/info-tip';

/**
 * How far this item gets you: what it saves against a bare base, or null when nothing may be claimed
 * (an unsettled solve, a bare start, no baseline).
 */
export function itemWorth(markov: EngineMarkovResult): { readonly worth: number; readonly share: number } | null {
  const bare = markov.bareCost;
  // An item that can be bought again is worth its price at most: a share of the craft says nothing there.
  if (bare === undefined || markov.bound !== 'exact' || markov.restartCost !== undefined) return null;
  const start = markov.nodes.find((n) => n.isStart);
  const bareStart = start !== undefined && start.present.length === 0 && start.blocked.length === 0
    && start.junkPrefixes === 0 && start.junkSuffixes === 0;
  if (bareStart || bare <= 0) return null;
  const worth = bare - markov.expectedCost;
  return { worth, share: worth / bare };
}

/** "18.2%", and "under 0.1%" rather than a share rounded away. */
export const shareWords = (share: number): string => `${share < 0.001 ? 'under 0.1' : (share * 100).toFixed(1)}%`;

/**
 * What the item you are holding is actually worth to this craft.
 *
 * "I have four of the six, I just need two more" feels two-thirds done. Measured on a 6-target T2
 * Wand it is **4.4%** — the last mod alone is 53% of the craft and the first three together are 0.27%
 * of it (docs/validation.md, 2026-09-03). Cost is back-loaded because every mod added leaves fewer
 * open slots for the next one to land in, while a miss then needs an Annulment that picks uniformly
 * and can take what was banked. Nothing on screen said this, and counting mods invites exactly the
 * wrong conclusion, so the panel says it in currency.
 *
 * The comparison is free: `bareCost` is a value the solve already computed for another state in the
 * same lattice, not a second solve.
 *
 * Three things it refuses to do:
 *  - **Claim a figure it cannot stand behind.** Shown only when `bound` is `exact`. Both numbers come
 *    from one solve, so when that solve ran out of clock they are two floors on values still climbing
 *    and their DIFFERENCE is not a bound on anything.
 *  - **Assume progress is positive.** A dirty item costs more than a clean one because the junk has to
 *    come off, and that is worth saying plainly rather than rendering as a negative percentage.
 *  - **State the obvious.** A bare start IS the baseline, so there is nothing to compare and the row
 *    does not appear — which is also what silences it on the Lab tab, where every craft starts bare.
 *
 * Its figure is written in the unit of the Average cost it sits under. Formatted on its own it
 * took whichever unit suited the smaller number, so a player read "saves 3,321 chaos" one line below
 * "1,733 div" — the side-by-side conversion `pickUnit` exists to spare them.
 */
export const ItemWorth: React.FC<{ markov: EngineMarkovResult; rates?: Rates }> = ({ markov, rates }) => {
  const found = itemWorth(markov);
  if (!found) return null;
  const { worth, share } = found;
  const unit = pickUnit(markov.expectedCost, rates); // the headline's own choice, via formatBoundedCost
  return (
    // One line: the share and the saving on screen, the why behind the ⓘ (2026-12-15).
    <p className="flex flex-wrap items-center gap-x-1.5 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
      {worth > 0 ? (
        <>
          <strong className="text-foreground">
            Your item has done {shareWords(share)} of this craft
          </strong>
          <span>· saves <span title={exactExalts(worth)}>{formatIn(unit, worth)}</span></span>
          <InfoTip label="About how far along your item is">
            <p>
              Saved against the same base carrying none of these modifiers. The rest is in what you still need:
              cost is back-loaded, because every modifier already on the item leaves fewer open slots for the next
              one to land in.
            </p>
            <p><strong>Counting modifiers overstates how far along you are.</strong></p>
          </InfoTip>
        </>
      ) : (
        <>
          <strong className="text-foreground">Your item is behind a clean start</strong>
          <span>· costs <span title={exactExalts(-worth)}>{formatIn(unit, -worth)}</span> more</span>
          <InfoTip label="Why your item is behind">
            More than the same base carrying none of these modifiers, because what you do not want has to come off
            first, and an Annulment takes a modifier at random rather than the one you picked.
          </InfoTip>
        </>
      )}
    </p>
  );
};
