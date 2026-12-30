import React from 'react';
import type { EnginePriceBasis } from '../../lib/engine';
import type { AssumedFrom } from '../../lib/engineTypes';
import { CATALYST_TIMES } from '../../../packages/optimizer/src/markovCatalyst';
import { MARK_FLOOR_SHARE } from '../../../packages/engine/src/bone';
import { Chip } from '../../components/ui/chip';

/** The assumed weight a plan leans on, said beside estimated odds. */
export const alsoAssumedLine = (from: AssumedFrom = 'desecration', catalysed = false, marked = false): string =>
  [...(from === 'catalyst' ? [] : [otherLine(from)]), ...(marked ? [MARK_LINE] : []), ...(catalysed || from === 'catalyst' ? [CATALYST_LINE] : [])].join(' ');

/** What the app takes a catalyst to do, and that nobody has published it. */
const CATALYST_LINE = `How much a catalyst helps is published nowhere: the app counts its modifiers as ${CATALYST_TIMES} times likelier at 20% quality, and each catalyst as 1% or 2%.`;

const otherLine = (from: Exclude<AssumedFrom, 'catalyst'>): string =>
  (from === 'rune-pool' ? 'The weights of the socketed rune’s modifiers come from players, not from the game’s data.'
    : from === 'both' ? `The weights of the socketed rune’s modifiers come from players, not from the game’s data. ${BONE_LINE}`
    : BONE_LINE);

/** Where the odds of a Desecration come from, and the part nobody has confirmed (bone.ts). */
const BONE_LINE = 'What a Desecration offers was counted by Krakenbul (Prohibited Library Discord) over 200 bones: one desecrated modifier for certain, and 8% for each of the other two. With a boss omen all three are that boss’s. Not confirmed: that both sides are as likely.';

/** What a bone on the Mark of the Abyssal Lord leaves out, and how little that rests on (`MARK_FLOOR_SHARE`, bone.ts). */
const MARK_LINE = `A bone on the Mark of the Abyssal Lord offers higher modifiers, but the game does not say how high: the app leaves out those below ${MARK_FLOOR_SHARE * 100}% of the item’s level, from five tests.`;

/**
 * The honesty label for every cost figure in the app.
 *
 * The probabilities here are exact — analytic weight-pool math, differential-tested and cross-checked
 * against Craft of Exile. The COSTS are those probabilities multiplied by a price sheet. Presenting
 * "expected cost: 33.58ex" with no caveat implies a precision the prices may not have, and because the
 * optimizer ranks plans BY cost, stale *relative* prices skew the recommendation itself, not just the
 * total. So wherever a cost is shown, this says where it came from.
 *
 * On screen it is one or two chips — what the prices are ("some prices estimated", "prices 2026-12-13")
 * and, when the odds are not exact, what they rest on ("odds assumed") — with each sentence in its ⓘ
 * (the text rule of 2026-12-15).
 *
 * A sheet can be PART observed and part guessed — the shipped one takes currency and omens from
 * poe.ninja but still hand-authors desecration and essence prices. So when the sheet supplies a
 * `caveat` naming what is estimated, show that instead of the blanket "all hand-authored" wording,
 * which would be its own overclaim in the opposite direction.
 */
/**
 * `exactOdds` defaults TRUE because it normally is: the probabilities are analytic weight-pool maths,
 * differential-tested and cross-checked against Craft of Exile. Pass `false` only where a shown number
 * leans on what a bone offers: its rules (bone.ts) come from players' counts, on few kinds of base.
 *
 * The flag is computed from the actual plan steps (`assumedOdds` in engineMap.ts), not from "the target
 * mentions a desecrated mod". Warning on every craft would be the overclaim in the
 * opposite direction, which is the mistake this component's own history is about.
 */
const PriceBasisNote: React.FC<{
  basis: EnginePriceBasis; className?: string; exactOdds?: boolean;
  /** WHICH assumption the odds rest on, when `exactOdds` is false. Defaults to what a bone offers,
   *  which was the only one that existed when this note was written. */
  assumedFrom?: AssumedFrom;
  /** The plan also plays an Exalt with catalysts, whose boost is an estimate. */
  catalysed?: boolean;
  /** The plan also uses a bone on the Mark of the Abyssal Lord. */
  marked?: boolean;
  /**
   * The base's own weights are partly estimates (`EstimatedOddsNote` says which). Then "the odds are
   * exact" would be false whatever else holds, so it is replaced — never added to — and any other assumption
   * is named beside it.
   */
  oddsEstimated?: boolean;
  /**
   * The `EstimatedOddsNote` chip ("odds estimated") is drawn right beside this one, for the same craft. Then
   * a second "odds estimated" chip would only repeat it, so none is drawn for that alone; the sentence moves
   * into the prices ⓘ. An assumed weight is then said in that chip's own ⓘ (`also`), not as a second chip: "odds
   * estimated" beside "odds assumed" read as two different warnings.
   */
  estimatedBeside?: boolean;
}> = ({ basis, className, exactOdds = true, assumedFrom = 'desecration', catalysed = false, marked = false, oddsEstimated = false, estimatedBeside = false }) => {
  // Three whole sentences rather than one frame with the cause spliced in, because the TAIL differs
  // too. A Desecration qualifies its own steps and leaves every other probability exact; a
  // socketed pool rune changes the denominator of every weighted draw, so nothing in the craft is
  // left exact and saying otherwise would be the more comfortable lie.
  const alsoAssumed = exactOdds ? null : <> {alsoAssumedLine(assumedFrom, catalysed, marked)}</>;
  const markLine = marked ? ` ${MARK_LINE}` : '';
  const oddsLine = oddsEstimated ? (
    <>The <strong>odds are estimates</strong>, not exact — see the note on this base.{alsoAssumed}</>
  ) : exactOdds ? (
    <>The <strong>odds are exact</strong> — use costs to compare plans, not to budget precisely.</>
  ) : assumedFrom === 'catalyst' ? (
    <>{CATALYST_LINE} Treat those steps as an estimate; every other probability here is exact.</>
  ) : assumedFrom === 'rune-pool' ? (
    <>A <strong>rune's own modifiers</strong> can roll here. The game's data publishes no spawn weight
      for them, so theirs come from <strong>players' tests</strong>. They count in the odds of{' '}
      <strong>every</strong> random step in this craft, not just the ones that land a rune modifier —
      treat the odds as estimates.</>
  ) : assumedFrom === 'both' ? (
    <>The weights of the socketed <strong>rune's modifiers</strong> come from players' tests, and count in{' '}
      <strong>every</strong> random step in this craft — treat the odds as estimates. {BONE_LINE}{markLine}</>
  ) : (
    <>This plan uses a <strong>Desecration</strong>. {BONE_LINE}{markLine} {catalysed
        ? <>{CATALYST_LINE} Treat those steps as estimates.</>
        : <>Treat those steps as an estimate; every other probability here is exact.</>}</>
  );
  const group = `inline-flex flex-wrap items-center gap-1.5 ${className ?? ''}`;
  // The found sheet: the plan counts what it uses and prices nothing, so the note says where the plan
  // comes from in a beginner's words. It is the sheet's own caveat (data/found/prices.json: a judgement
  // of how often a new player finds each currency, not market prices) restated for counts — its wording
  // names weights, which nothing in a counted result shows.
  if (basis.found) {
    return (
      <span className={group}>
        <Chip text="counted, not priced" tip="About this plan">
          This plan is picked by how often a new player finds each orb and Essence — the app’s own estimate,
          not trade prices. It shows how many you use, not what they are worth.
        </Chip>
      </span>
    );
  }
  // What the odds rest on, when it is not "exact": its own chip, unless the only thing to say is the
  // estimated base and that chip is already beside this one (`estimatedBeside`).
  const oddsChip = oddsEstimated ? !estimatedBeside : !exactOdds;
  const oddsWord = oddsEstimated && !estimatedBeside ? 'odds estimated' : 'odds assumed';
  const oddsSaid = !basis.estimated ? !exactOdds || oddsEstimated : true;
  const odds = oddsChip && (
    <Chip text={oddsWord} tip="About the odds" tone="info">
      {oddsLine}{catalysed && !oddsEstimated && (assumedFrom === 'rune-pool' || assumedFrom === 'both') && <> {CATALYST_LINE}</>}
    </Chip>
  );
  // The odds sentence goes in the prices ⓘ when no chip of its own carries it.
  const oddsInPrices = oddsSaid && !oddsChip ? <p>{oddsLine}</p> : null;
  if (!basis.estimated) {
    return (
      <span className={group}>
        <Chip text={basis.asOf ? `prices ${basis.asOf}` : 'live prices'} tip="About these prices">
          <p>
            Costs in {basis.unit ?? 'exalt-equivalents'}
            {basis.asOf ? `, prices as of ${basis.asOf}` : ''}.
          </p>
          {oddsInPrices}
        </Chip>
        {odds}
      </span>
    );
  }
  // The caveat is a COMPLETE SENTENCE supplied by the price sheet, rendered as one. It used to be
  // spliced into the middle of this one ("…the odds are exact, but {caveat}"), which only read
  // correctly while the caveat happened to be a lowercase fragment — the moment the sheet described
  // itself in a full sentence the line became "…but All prices are live market data, except …." with
  // a capital mid-clause and a date stranded after the full stop.
  const caveat = basis.caveat ?? 'These prices are hand-authored estimates, not live market data.';
  const asOf = [basis.asOf, basis.patch ? `patch ${basis.patch}` : null].filter(Boolean).join(', ');
  return (
    <span className={group}>
      <Chip text={basis.caveat ? 'some prices estimated' : 'prices estimated'} tip="About these prices" tone="info">
        <p>{caveat}{asOf ? ` (${asOf})` : ''}</p>
        {oddsInPrices}
        <p>
          Treat costs as ballpark. Plans are ranked by cost, so if your economy differs the recommended plan
          may differ too.
        </p>
      </Chip>
      {odds}
    </span>
  );
};

export default PriceBasisNote;
