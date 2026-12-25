import React from 'react';
import { cn } from '../../lib/utils';
import { InfoTip } from '../../components/ui/info-tip';
import { Chip } from '../../components/ui/chip';
import { OtherUnits } from '../../components/ui/other-units';
import { Fold } from '../../components/ui/fold';
import { mainLine } from '../../lib/policyPath';
import type { EngineMarkovResult } from '../../lib/engineTypes';
import { formatIn, type CostUnit, type Rates } from '../../lib/currency';
import {
  START_NAMES, WATCH_TIERS, oddsSource, plainBreakEven, searchIsLoose, searchLeavesOut, standIns as listStandIns, setPriceKey, spendBreakdown, summarizePlan, tradeStatsFor, watchText,
  type StartKind, type TabletBase, type WatchEntry, type WatchMod, type WatchTier,
} from '../../lib/tablets';
import type { PriceEntry, TypedPrice } from '../../lib/tabletPrices';
import { FULL_USES, tradeUrl } from '../../lib/tradeLink';
import PolicyGraph from '../engine/PolicyGraph';
import { oneIn } from './TabletModPicker';
import { ProfitVerdict } from '../profit/ProfitVerdict';
import { RunPlanView } from '../profit/RunPlan';
import { StandInTip } from './StandInTip';
import { TabletMoves } from './TabletMoves';
import { AddWatch } from './AddWatch';
import { ProfitBreakdown } from '../profit/ProfitBreakdown';
import { planRuns } from '../../lib/profit';
import { RiskChart } from '../profit/RiskChart';
import { OwnPricesChip } from '../engine/PlanPrices';
import { TradePrice } from './TradePrice';

/** One solve and everything it was asked: the tablet, the modifiers wanted, the watch list replayed. */
export interface SolvedTablet {
  readonly tablet: TabletBase;
  readonly chosen: readonly string[];
  /** The list the solver replayed — `markov.replay.seen[i]` is the odds of `watch[i]`. */
  readonly watch: readonly WatchEntry[];
  readonly markov: EngineMarkovResult;
  /** The tablet the craft starts from. The model prices the restarts; this first one is added here. */
  readonly plainCost: number;
  /** What that tablet is: plain, or a Magic one off the market holding one unwanted modifier. */
  readonly start: StartKind;
  /** Its price is the filled-in one, not one the player typed. */
  readonly assumed: boolean;
  /** What a missed tablet was counted as selling for, never more than `plainCost`; 0 when unsaid. */
  readonly missSells: number;
  /** How many of the player’s own orb prices it was solved on. */
  readonly own?: number;
  /** What was asked, for the tab to tell whether its fields still say the same. */
  readonly key: string;
}

const TIER_TITLE: Record<WatchTier, string> = {
  yours: 'Yours',
  superJackpot: 'Super jackpot',
  jackpot: 'Jackpot',
  veryGood: 'Very good',
  good: 'Good',
};

/** Each tier's colour — its heading, its dot, and the bar of how often a row turns up. The words say the rank. */
const TIER_TONE: Record<WatchTier, { text: string; fill: string; dot: string }> = {
  yours: { text: 'text-foreground', fill: 'bg-foreground', dot: 'bg-foreground' },
  superJackpot: { text: 'text-primary', fill: 'bg-primary', dot: 'bg-primary' },
  jackpot: { text: 'text-good', fill: 'bg-good', dot: 'bg-good' },
  veryGood: { text: 'text-info', fill: 'bg-info', dot: 'bg-info' },
  good: { text: 'text-muted-foreground', fill: 'bg-muted-foreground', dot: 'bg-muted-foreground' },
};

/** The plan's strategy, in a few words. */
const STRATEGY: Record<'fresh' | 'chaos' | 'mixed' | 'direct', string> = {
  fresh: 'Fresh tablets',
  chaos: 'Chaos rerolls',
  mixed: 'Fresh tablets + Chaos',
  direct: 'Straight up',
};

/**
 * The answer for one solved tablet: what crafting it costs, what it sells for, and what else can land on
 * the way. Everything here reads from `solved` — never from what is ticked in the picker since — so the
 * odds, the searches and the prices on it always describe the same tablet.
 */
/** How many of something a craft uses, readably: 72, 3.2, 0.4. */
const howMany = (n: number): string => (n >= 10 ? Math.round(n).toLocaleString('en') : `${+n.toFixed(1)}`);

export const TabletResult: React.FC<{
  solved: SolvedTablet;
  league: string | undefined;
  rates: Rates | undefined;
  /** Chaos and Annul prices, for saying why the plan uses one and not the other. */
  /** Orb prices off the sheet, by key: the Why box quotes Chaos and Annul, the breakdown every orb it used. */
  orbPrices: Readonly<Record<string, number | undefined>>;
  /** The prices the player typed, by set — the tab keeps them, since a watch-list price recounts the craft. */
  prices: Readonly<Record<string, TypedPrice>>;
  onPrice: (key: string, price: PriceEntry | undefined) => void;
  /** The craft is being solved again with prices just typed. */
  recounting: boolean;
  /** The unit every number here is shown in, and the one a new price box starts in. */
  unit: CostUnit;
  /** The units there is a rate for, for a price box's menu. */
  units: readonly CostUnit[];
  /** Change the watch list: hide a curated set, drop one of your own, add one, or show the hidden again. */
  onWatch: (change: { hide: WatchEntry } | { remove: WatchEntry } | { add: readonly WatchMod[] } | { showHidden: true }) => void;
  /** Curated sets hidden on this tablet. */
  hiddenCount: number;
  /** What each orb costs, and a box for the player's own price (`PlanPrices`). */
  priceList?: React.ReactNode;
}> = ({ solved: { tablet, chosen, watch, markov, plainCost, start, assumed, missSells, own = 0 }, league, rates, orbPrices, prices, onPrice, recounting, unit, units, onWatch, hiddenCount, priceList }) => {
  // What the whole craft costs: the plain tablet you start from, then rolling it — restarts, and the
  // Exalts that fill it to four modifiers, included.
  const cost = markov.feasible ? plainCost + markov.expectedCost : undefined;
  // The tablet the craft starts from and buys again on each start over, as every line names it.
  const [startOne] = START_NAMES[start];
  const modOf = (id: string) => [...tablet.prefixes, ...tablet.suffixes].find((m) => m.id === id);
  const modText = (id: string): string => modOf(id)?.text ?? id;
  const asMods = (ids: readonly string[]): WatchMod[] => ids.map((id) => ({ id }));
  const label = (mods: readonly WatchMod[]): string[] => mods.map((m) => watchText(modText(m.id), m));
  const keyOf = (mods: readonly WatchMod[]): string => setPriceKey(tablet.id, mods);
  const targetPrice = prices[keyOf(asMods(chosen))];

  /**
   * The trade search and price box for a tablet holding `mods`. Keyed by that set, so a box never keeps
   * the text typed for another tablet — it would otherwise be saved under this one on the next blur.
   */
  const tradePrice = (mods: readonly WatchMod[]): React.ReactElement => (
    <TradePrice
      key={keyOf(mods)}
      url={league ? tradeUrl({ league, baseName: tablet.name, require: [FULL_USES], stats: tradeStatsFor(mods) }) : ''}
      loose={searchIsLoose(mods)}
      leavesOut={searchLeavesOut(mods)}
      unit={unit}
      units={units}
      price={prices[keyOf(mods)]}
      onPrice={(p) => onPrice(keyOf(mods), p)}
      label={`Price of a ${tablet.name} with ${label(mods).join(', ')}`}
    />
  );

  const sales = markov.replay?.sales;
  const watchRow = (entry: WatchEntry, seen: number | undefined, sold: number | undefined): React.ReactElement => {
    const price = prices[keyOf(entry.mods)];
    // A modifier's odds per roll say nothing about which value it rolls, so they are shown only for a
    // single modifier priced at any value.
    const only = entry.mods.length === 1 ? entry.mods[0]! : undefined;
    const single = only && only.min === undefined && only.max === undefined ? modOf(only.id) : undefined;
    return (
      <li key={keyOf(entry.mods)} className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>{label(entry.mods).join(' + ')}</span>
        {seen !== undefined && (
          <span className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span
              key={Math.round(seen * 1000)}
              className={cn('block h-full origin-left rounded-full motion-safe:animate-grow-x', TIER_TONE[entry.tier].fill)}
              style={{ width: `${Math.max(2, Math.round(seen * 100))}%` }}
            />
          </span>
        )}
        <span className="text-xs text-muted-foreground">
          {seen !== undefined
            ? `turns up in ${seen < 0.005 ? 'under 1' : Math.round(seen * 100)}% of crafts`
            // Only a settled plan is played out: a bound's policy is not one anybody should follow. When the
            // replay declined, the reason is said once, under the cost.
            : markov.bound === 'exact' ? 'odds not played out' : 'no odds while the cost is only a bound'}
          {single && <> · <span className="tabular-nums">{oneIn(single.share)}</span> rolls on that side</>}
        </span>
        {/* Once priced, what the plan does with it: sells it whenever that beats carrying on. */}
        {price && sold !== undefined && (
          <span className="rounded-full border border-good/40 bg-good/10 px-2 py-0.5 text-xs text-good motion-safe:animate-fade-up">
            {sold >= 1 ? `you'd sell about ${howMany(sold)} a craft` : `you'd sell one in ${Math.round(sold * 100)}% of crafts`}
          </span>
        )}
        {tradePrice(entry.mods)}
        {/* Against what the asked-for tablet sells for once that is typed; until then, against the craft's cost. */}
        {price && cost !== undefined && price.ex > (targetPrice?.ex ?? cost) && (
          <span className="text-good">
            {targetPrice ? 'worth more than the tablet you asked for' : 'worth more than the craft costs'}
          </span>
        )}
        {entry.note && <span className="text-xs text-muted-foreground">{entry.note}</span>}
        <button
          type="button"
          onClick={() => onWatch(entry.tier === 'yours' ? { remove: entry } : { hide: entry })}
          aria-label={`${entry.tier === 'yours' ? 'Remove' : 'Hide'} ${label(entry.mods).join(' + ')}`}
          className="min-h-10 rounded px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground sm:min-h-8"
        >
          {entry.tier === 'yours' ? 'Remove' : 'Hide'}
        </button>
      </li>
    );
  };

  // The replay's spread is for rolling alone; the first plain tablet is added to every craft of it.
  const spread = markov.replay?.costPercentiles.length ? markov.replay.costPercentiles.map((c) => c + plainCost) : undefined;
  // Selling what lands on the way, at the prices typed below: what it brings back, and — played out,
  // with the fresh tablets those sales force — what the craft then costs net.
  const revenue = sales?.revenue ?? 0;
  const net = sales && markov.replay && revenue > 0 ? plainCost + markov.replay.meanCost - revenue : undefined;
  const anyWatchPriced = watch.some((e) => prices[keyOf(e.mods)]);
  const price = (ex: number | undefined): string => (ex === undefined ? '?' : formatIn(unit, ex));
  const plan = markov.replay ? summarizePlan(markov.replay.movesPerCraft, start) : undefined;
  // A run of crafts, once the tablet has a price: how many to make, what they should bring, what to have.
  const sale = targetPrice?.ex;
  // The verdict taken apart: every orb and plain tablet a craft uses, against the tablet and the sales.
  const breakdown = markov.replay && sale !== undefined ? {
    spend: spendBreakdown(markov.replay, plainCost, orbPrices['exalt'], start, missSells),
    get: [
      { name: 'The tablet you asked for', count: 1, each: sale, total: sale },
      ...watch.flatMap((e, i) => {
        const each = prices[keyOf(e.mods)]?.ex;
        const n = sales?.perEntry[i] ?? 0;
        return each !== undefined && n > 0 ? [{ name: `Sold on the way: ${label(e.mods).join(' + ')}`, count: n, each, total: n * each }] : [];
      }),
    ],
  } : undefined;
  // Tablets someone already rolled, priced off this very solve: what each is worth against a plain one.
  const standIns = React.useMemo(() => {
    const table = markov.routes;
    if (!table || !markov.feasible || markov.bound !== 'exact') return [];
    const at = new Map<string, number>(table.keys.map((k, i) => [k, i]));
    const all = listStandIns((key) => { const i = at.get(key); return i === undefined ? undefined : table.value[i]; }, markov.expectedCost, plainCost);
    // One the plan would stop on at once is worth exactly what a miss sells for: buying it to sell it again.
    return missSells > 0 ? all.filter((s) => s.worth > missSells * (1 + 1e-6)) : all;
  }, [markov, plainCost, missSells]);
  // Keyed on the numbers, not the arrays rebuilt every render: a plan is a million draws.
  const runPlan = React.useMemo(() => {
    const replay = markov.replay;
    if (sale === undefined || !replay || replay.costPercentiles.length === 0) return undefined;
    const own = (pct: readonly number[]): number[] => pct.map((c) => c + plainCost);
    // What a craft costs net of what THAT craft sold on the way, so a run only counts the sales it makes.
    const net = plainCost + replay.meanCost - (replay.sales?.revenue ?? 0);
    const costs = own(replay.sales?.netPercentiles ?? replay.costPercentiles);
    return { plan: planRuns(costs, net, sale, own(replay.sales?.spentAt ?? replay.costPercentiles)), perCraft: sale - net };
  }, [sale, markov.replay, plainCost]);
  // Why the plan goes the way it does, in the terms a player weighs: the prices of the alternatives.
  const startOverCost = missSells > 0
    ? `${price(plainCost)}, less the ${price(missSells)} the missed one sells for`
    : price(plainCost);
  const why: Record<NonNullable<typeof plan>['strategy'], string> = {
    fresh: `It starts a fresh tablet whenever a roll misses. At these prices that is cheaper than repairing a wrong roll with Chaos `
      + `Orbs: each costs ${price(orbPrices.chaos)} and swaps a random modifier — maybe one you wanted — so a wrong roll usually takes `
      + `several to fix, while a new ${startOne} costs ${startOverCost}.`,
    chaos: `It keeps one tablet and rerolls it with Chaos Orbs. At these prices a Chaos Orb (${price(orbPrices.chaos)}) costs less than `
      + `starting over on a new ${startOne} (${startOverCost}) and rolling it back up.`,
    mixed: `It mixes the two, taking whichever costs less from where the tablet stands: starting over on a new ${startOne} `
      + `(${startOverCost}), or rerolling it with a Chaos Orb (${price(orbPrices.chaos)}).`,
    direct: 'What you asked for is common enough that most crafts land it on the way up, '
      + 'without starting over or rerolling.',
  };
  const steps = React.useMemo(() => (markov.feasible ? mainLine(markov).steps.length : 0), [markov]);
  const spendAll = markov.replay ? plainCost + markov.replay.meanCost : undefined;
  const run = runPlan?.plan.rows.find((r) => r.crafts === runPlan.plan.best);
  return (
    <>
      <section className="space-y-2 rounded-lg border border-border bg-card p-4">
        <p className="text-sm text-muted-foreground">{chosen.map(modText).join(' · ')}</p>
        {cost === undefined ? (
          <p className="text-base text-bad">{markov.reason ?? 'No route reaches this tablet.'}</p>
        ) : (
          <>
            <h2 className="text-base font-semibold">Average cost</h2>
            {/* The figure, then what it includes and how sure it is as chips — the sentences are one tap away. */}
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <strong data-cost="" className="text-3xl font-bold tabular-nums text-primary">{formatIn(unit, cost)}</strong>
              <OtherUnits unit={unit} exalts={cost} rates={rates} />
              {markov.bound !== 'exact' && (
                <Chip data-chip="bound" tone="info" text={markov.bound === 'lower' ? 'at least' : 'at most'} />
              )}
              <Chip data-chip="includes" text="tablet included" tip="What the cost includes">
                Following the plan below: the {startOne} you start from and the Exalts that fill it to four
                modifiers included.{missSells > 0 && ' What the missed tablets sell for is taken off.'}
              </Chip>
              {missSells > 0 && <Chip data-chip="misses" tone="info" text={`misses sell ${formatIn(unit, missSells)}`} />}
              {assumed && (
                <Chip data-chip="assumed-cost" tone="info" text="tablet price assumed" tip="About the assumed price">
                  The {startOne} is counted at {formatIn(unit, plainCost)}, which you did not type. Type what one costs
                  in its price box.
                </Chip>
              )}
              {own > 0 && <OwnPricesChip count={own} />}
              <Chip data-chip="estimated" tone="info" text="odds estimated" tip="About these odds">
                {oddsSource(tablet)}
              </Chip>
            </p>
            {!markov.replay && markov.replayReason && (
              <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                <span>Not played out: {markov.replayReason}.</span>
                <InfoTip label="What not played out means">
                  So there is no spread, no odds of what else lands and nothing sold on the way — the cost above
                  stands on its own.
                </InfoTip>
              </p>
            )}
            {spread && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base">
                <span>
                  Half the crafts cost less than <span className="tabular-nums">{formatIn(unit, spread[50]!)}</span>;
                  {' '}1 in 10 more than <span className="tabular-nums">{formatIn(unit, spread[90]!)}</span>
                </span>
                {/* Measured, so the count is the disclosure; a short run is flagged rough. */}
                {markov.replay!.runs < 500 ? (
                  <Chip data-chip="runs" tone="info" text={`${markov.replay!.runs.toLocaleString('en')} played out · rough`} tip="Why a rough read">
                    A long craft, so only {markov.replay!.runs.toLocaleString('en')} crafts were played out: a rough read.
                  </Chip>
                ) : (
                  <Chip data-chip="runs" text={`${markov.replay!.runs.toLocaleString('en')} played out`} />
                )}
              </p>
            )}
          </>
        )}
      </section>

      {cost !== undefined && <TabletMoves markov={markov} startName={startOne} missSells={missSells} fmt={(ex) => formatIn(unit, ex)} />}

      {cost !== undefined && (
        <section className="space-y-3 rounded-lg border border-border bg-card p-4">
          <h3 className="text-base font-semibold">What it sells for</h3>
          <div className="flex flex-wrap items-center gap-2 text-sm">{tradePrice(asMods(chosen))}</div>
          {net !== undefined && (
            <div className="space-y-1 rounded-md border border-good/30 bg-good/5 p-3 text-sm">
              <div className="flex items-center gap-1.5">
                <h4 className="text-sm font-semibold">Selling what lands on the way</h4>
                <InfoTip label="How selling on the way works">
                  <p>
                    Whenever the tablet holds one of the sets you priced below and selling it beats carrying on, fill it
                    to four modifiers first — a third or fourth good one can only raise its price — then sell it and
                    start a fresh tablet.
                  </p>
                  <p>
                    Played out that way: {formatIn(unit, plainCost + markov.replay!.meanCost)} spent (the filling
                    included{missSells > 0 && ', missed tablets taken off'}), less what you sell.
                  </p>
                </InfoTip>
              </div>
              <p>
                About <strong className="tabular-nums">{formatIn(unit, revenue)}</strong> a craft
                <span className="text-muted-foreground">
                  {net > 0
                    ? <>{' '}· the craft costs about <span className="tabular-nums text-foreground">{formatIn(unit, net)}</span> net</>
                    : <>{' '}· that pays for the craft, with about <span className="tabular-nums text-foreground">{formatIn(unit, -net)}</span> over</>}
                </span>
              </p>
            </div>
          )}
          {(sale !== undefined || revenue > 0) && (
            <ProfitVerdict
              spend={net !== undefined ? spendAll! : cost}
              salePrice={sale}
              salesOnWay={revenue}
              fmt={(ex) => formatIn(unit, ex)}
            />
          )}
          {breakdown && sale !== undefined && (() => {
            // Where it stops paying, both ways: the dearest plain tablet it still pays at, and the
            // cheapest the tablet can sell for. The first is a floor — the plan adapts to the price.
            const spendNow = net !== undefined ? plainCost + markov.replay!.meanCost : cost;
            const most = plainBreakEven(breakdown.spend, sale + revenue, spendNow);
            const least = spendNow - revenue;
            return (
              <div className="space-y-1 rounded-lg border border-border/70 bg-background/40 p-3 text-sm">
                <p>
                  {most === undefined
                    ? <>No plain-tablet price makes it pay: the orbs alone cost more than it brings back.</>
                    : <>
                        Pays while a {startOne} costs{' '}
                        <strong className="tabular-nums text-good">{formatIn(unit, most)} or less</strong>
                        {' '}— you typed{' '}
                        <span className={cn('tabular-nums', plainCost <= most ? 'text-good' : 'text-bad')}>{formatIn(unit, plainCost)}</span>
                        {' '}
                        {/* A floor, not the exact line: said as a chip, the reason in its ⓘ. */}
                        <Chip data-chip="floor" tone="info" text="floor" tip="Why this is a floor" className="align-middle">
                          At a dearer or cheaper tablet the plan adapts, so the real line may sit a little higher.
                        </Chip>
                      </>}
                </p>
                <p>
                  {least <= 0 ? 'Whatever it sells for: what you sell on the way already covers the craft.' : <>
                    {most === undefined ? 'It pays once it sells for' : 'Or while it sells for'}{' '}
                    <strong className="tabular-nums text-good">{formatIn(unit, least)} or more</strong>
                    {' '}— you typed{' '}
                    <span className={cn('tabular-nums', sale >= least ? 'text-good' : 'text-bad')}>{formatIn(unit, sale)}</span>.
                  </>}
                </p>
              </div>
            );
          })()}
        </section>
      )}

      {/* Not under the cost's condition: what can land is listed whether or not the craft has a figure. */}
      <Fold title="What else can land" line={recounting ? 'recounting…' : `${watch.length} watched`}>
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {recounting
                ? 'Recounting with your prices…'
                : anyWatchPriced
                  ? 'Your prices are counted.'
                  : 'Type a price to sell one whenever that pays.'}
            </p>
            <InfoTip label="About what else can land">
              <p>Modifiers worth having that can land while you roll for yours, with how often each turned up.</p>
              <p>
                Type what one of these sells for, and the craft is recounted with you selling it whenever that pays:
                the plan fills a tablet holding one to four modifiers and sells it, whenever that beats carrying on.
              </p>
            </InfoTip>
          </div>
          {WATCH_TIERS.map((tier) => {
            // Shown by tier, but `seen` follows the list the solver was given, so each row keeps its
            // index in that list rather than its place in the tier.
            const rows = watch.flatMap((entry, i) => (entry.tier === tier
              ? [watchRow(entry, markov.replay?.seen[i], sales?.perEntry[i])] : []));
            return rows.length === 0 ? null : (
              <section key={tier} className="space-y-1">
                <h5 className={cn('flex items-center gap-2 text-sm font-semibold', TIER_TONE[tier].text)}>
                  <span className={cn('inline-block h-2 w-2 rounded-full', TIER_TONE[tier].dot)} aria-hidden="true" />
                  {TIER_TITLE[tier]}
                </h5>
                <ul className="space-y-1.5 text-sm">{rows}</ul>
              </section>
            );
          })}
          {markov.replay && (
            <p className="text-xs text-muted-foreground">
              Played out {markov.replay.runs.toLocaleString('en')} times.
            </p>
          )}
          <AddWatch tablet={tablet} chosen={chosen} onAdd={(mods) => onWatch({ add: mods })} />
          {hiddenCount > 0 && (
            <button type="button" onClick={() => onWatch({ showHidden: true })} className="min-h-10 text-sm text-muted-foreground underline hover:text-foreground sm:min-h-8">
              {hiddenCount} hidden — show {hiddenCount === 1 ? 'it' : 'them'} again
            </button>
          )}
        </div>
      </Fold>

      {runPlan && (
        <Fold title="A run of tablets" line={run && runPlan.perCraft > 0 ? `${run.crafts.toLocaleString('en')}: about ${formatIn(unit, run.profit)} profit` : 'no sure profit'}>
          <RunPlanView plan={runPlan.plan} perCraft={runPlan.perCraft} fmt={(ex) => formatIn(unit, ex)} />
        </Fold>
      )}

      {/* The Magic tip reads its worths off a plain-tablet solve; planned from a Magic one, it is moot. */}
      {start === 'plain' && plainCost > 0 && standIns.length > 0 && (
        <Fold title="Buy a Magic one instead" line={`worth up to ${formatIn(unit, Math.max(...standIns.map((x) => x.worth)))}`}>
          <StandInTip
            standIns={standIns} plainCost={plainCost} fmt={(ex) => formatIn(unit, ex)}
            urlFor={(filters) => (league
              ? tradeUrl({ league, baseName: tablet.name, rarity: 'magic', require: [FULL_USES, ...filters], stats: [] })
              : '')}
          />
        </Fold>
      )}

      {cost !== undefined && plan && (
        <Fold title="Where the money goes" line={STRATEGY[plan.strategy]}>
          <div className="space-y-3">
            <div className="space-y-1 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="font-semibold">Why this plan</h4>
                <Chip text={STRATEGY[plan.strategy]} />
                <InfoTip label="Why this plan">{why[plan.strategy]}</InfoTip>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                <span>Average craft:</span>
                {plan.uses.map((u) => (
                  <span key={u.name} className="rounded-md border border-border px-1.5 py-0.5">
                    <strong className="tabular-nums text-foreground">{howMany(u.perCraft)}</strong> {u.name}
                  </span>
                ))}
                <Chip data-chip="no-annul" text="no Annul" tip="Why no Annulment Orbs">
                  No Annulment Orbs ({price(orbPrices.annul)} each): on a tablet they rarely pay for themselves.
                </Chip>
              </div>
            </div>
            {breakdown && (
              <ProfitBreakdown
                spend={breakdown.spend} get={breakdown.get} runs={markov.replay!.runs} stdErr={markov.replay!.stdErr}
                {...(net === undefined ? { exactSpend: cost } : {})}
                fmt={(ex) => formatIn(unit, ex)}
              />
            )}
          </div>
        </Fold>
      )}

      {cost !== undefined && spread && (
        // "Y% finish within the price" is the chart's own label once a price is typed (RiskChart).
        <Fold title="The spread" line={`9 in 10 under ${formatIn(unit, spread[90]!)}`}>
          <RiskChart percentiles={spread} mean={net !== undefined ? spendAll! : cost} salePrice={sale} fmt={(ex) => formatIn(unit, ex)} />
        </Fold>
      )}

      {markov.feasible && (
        <Fold title="The steps" {...(steps > 0 ? { line: `${steps} step${steps === 1 ? '' : 's'}` } : {})}>
          <PolicyGraph result={markov} rates={rates} unit={unit} />
        </Fold>
      )}

      {cost !== undefined && priceList}
    </>
  );
};
