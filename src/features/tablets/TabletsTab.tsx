import React, { useMemo, useState } from 'react';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Spinner } from '../../components/ui/spinner';
import { InfoTip } from '../../components/ui/info-tip';
import { Chip } from '../../components/ui/chip';
import { Fold } from '../../components/ui/fold';
import { Segmented } from '../../components/ui/segmented';
import { RunButton, RunSpot, Workbench } from '../../components/ui/workbench';
import { cn } from '../../lib/utils';
import { orbText } from '../../lib/orbNames';
import { priceBasis } from '../../lib/engine';
import { parsePrice } from '../../lib/startingItem';
import {
  ODDS_CREDIT, PER_SIDE, START_NAMES, listTablets, oddsSource, ruledOutBy, setPriceKey, standInFilters, standInJunk, watchList,
  type StartKind, type TabletBase, type WatchEntry, type WatchMod,
} from '../../lib/tablets';
import { addMine, hide, prefsFor, readWatch, removeMine, unhideAll, type WatchStore } from '../../lib/tabletWatch';
import { readPrices, readShownUnit, writePrice, writeShownUnit, type PriceEntry, type TypedPrice } from '../../lib/tabletPrices';
import { formatIn, priceUnits, type CostUnit } from '../../lib/currency';
import { FULL_USES, tradeUrl } from '../../lib/tradeLink';
import { toExcludedKeys, useExclusions } from '../../lib/currencyPrefs';
import { ownPricesIn, useOwnPrices } from '../../lib/ownPrices';
import PlanPrices from '../engine/PlanPrices';
import { limitsFor, useEffort } from '../../lib/searchEffort';
import SolveProgressBar from '../engine/SolveProgress';
import { useEngine } from '../engine/useEngine';
import { useSolveRunner } from '../engine/useSolveRunner';
import { TabletModPicker } from './TabletModPicker';
import { TabletResult, type SolvedTablet } from './TabletResult';
import { PriceInput } from '../profit/PriceInput';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** What a starting tablet's price box holds until the player types their own, and is said to be. */
const ASSUMED_PRICE = '1';

const NO_PICKS: readonly string[] = [];

const START_LABELS: Record<StartKind, string> = { plain: 'Plain tablet', prefix: 'Magic · one prefix', suffix: 'Magic · one suffix' };

/**
 * What an answer was asked for, as one string: two that differ are two crafts. Search effort is left out
 * (the same craft searched longer is not another craft), and so are the watch list and its prices, which
 * recount the answer by themselves.
 */
const jobKey = (tabletId: string, chosen: readonly string[], start: StartKind, cost: number, miss: number, excluded: readonly string[], own: object): string =>
  JSON.stringify([tabletId, [...chosen].sort(), start, cost, miss, [...excluded].sort(), own]);

/**
 * Precursor Tablets: what a tablet costs to craft, what it sells for, and what ELSE you might roll on
 * the way that is worth more than what you asked for.
 *
 * Its own tab because almost nothing the gear tabs offer applies — a tablet has no item level, no runes,
 * no essences, no desecration, and two modifiers a side — and because the market half works the other
 * way round: nothing lists tablets, so the player brings the prices and the app does the arithmetic.
 */
const TabletsTab: React.FC = () => {
  const { engine, loadErr, retry } = useEngine();
  const [tabletId, setTabletId] = useState('Tablets_ritual');
  // What is ticked, kept for each tablet: looking at another one and coming back loses nothing.
  const [picks, setPicks] = useState<Readonly<Record<string, readonly string[]>>>({});
  const chosen = picks[tabletId] ?? NO_PICKS;
  // The modifier list is folded once a craft is asked for, and opens again from its line.
  const [listOpen, setListOpen] = useState(true);
  // The unit every number on the tab is shown in, and the one a new price box starts in: chaos unless
  // the player picked another, remembered in this browser.
  const [shownKey, setShownKey] = useState<CostUnit['key']>(readShownUnit);
  // What the craft starts from — a plain tablet or a Magic one off the market — and what each costs, kept
  // apart so switching back and forth keeps both prices.
  const [startKind, setStartKind] = useState<StartKind>('plain');
  const [startPrices, setStartPrices] = useState<Record<StartKind, {
    readonly text: string; readonly unit: CostUnit['key']; readonly typed: boolean;
  }>>(() => {
    const fresh = { text: ASSUMED_PRICE, unit: shownKey, typed: false };
    return { plain: fresh, prefix: fresh, suffix: fresh };
  });
  const baseCost = startPrices[startKind].text;
  const assumed = !startPrices[startKind].typed;
  const setBaseCost = (text: string): void => setStartPrices((p) => ({ ...p, [startKind]: { ...p[startKind], text, typed: true } }));
  const setBaseUnit = (unit: CostUnit['key']): void => setStartPrices((p) => ({ ...p, [startKind]: { ...p[startKind], unit, typed: true } }));
  // What a tablet the plan gives up on sells for: empty until said. Kept across tablet types and starts,
  // as the starting prices are.
  const [missText, setMissText] = useState('');
  const [missUnitKey, setMissUnitKey] = useState<CostUnit['key']>(shownKey);
  const [solved, setSolved] = useState<SolvedTablet | null>(null);
  // Every price the player typed, by set. Read once, at the first render: what they typed before is part
  // of the initial state. Kept here, not in the result, because a watch-list price is sent with the solve.
  const [prices, setPrices] = useState<Record<string, TypedPrice>>(readPrices);
  // The player's own sets to watch for, and the curated ones they hid — per browser, read once.
  const [watchStore, setWatchStore] = useState<WatchStore>(readWatch);
  const runner = useSolveRunner();
  const { computing, progress } = runner;
  const [runErr, setRunErr] = useState<string | null>(null);
  const excludedKeys = toExcludedKeys(useExclusions());
  const ownPrices = ownPricesIn(useOwnPrices());
  // The Search effort the rest of the app uses. At the default a tablet's rarest pairs solve exactly in
  // a fraction of a second; without it they stopped at a bound.
  const effort = useEffort();

  const tablets = useMemo(() => (engine ? listTablets(engine.data) : []), [engine]);
  const tablet = tablets.find((t) => t.id === tabletId) ?? tablets[0];
  const ruledOut = useMemo(() => (engine ? ruledOutBy(engine.data, chosen) : new Map<string, string>()), [engine, chosen]);
  const basis = engine ? priceBasis(engine) : undefined;
  const units = priceUnits(basis?.rates);
  const plainUnit = units.find((u) => u.key === startPrices[startKind].unit) ?? units[0]!;
  const shown = units.find((u) => u.key === shownKey) ?? units[0]!;
  const showIn = (key: CostUnit['key']): void => { setShownKey(key); writeShownUnit(key); };
  const plainTyped = parsePrice(baseCost);
  const startCostLabel = `A ${START_NAMES[startKind][0]} costs`;
  const plainCost = plainTyped === undefined ? undefined : plainTyped * plainUnit.perExalt;

  const missUnit = units.find((u) => u.key === missUnitKey) ?? units[0]!;
  const missTyped = parsePrice(missText);
  const missInvalid = missText.trim() !== '' && missTyped === undefined;
  const missAsked = (missTyped ?? 0) * missUnit.perExalt;
  // A miss fetching more than a fresh tablet would make starting over earn money; it counts as one.
  const missCapped = plainCost !== undefined && missAsked > plainCost;
  const miss = missCapped ? plainCost : missAsked;

  /** A price typed anywhere on the result. One for a watched set recounts the craft that was solved. */
  const onPrice = (key: string, price: PriceEntry | undefined): void => {
    const next = writePrice(key, price);
    setPrices(next);
    if (solved && solved.watch.some((e) => setPriceKey(solved.tablet.id, e.mods) === key)) {
      compute(again(solved), next);
    }
  };

  /** A change to the watch list: kept, then the solved craft recounted with the list as it now stands. */
  const onWatch = (change: { hide: WatchEntry } | { remove: WatchEntry } | { add: readonly WatchMod[] } | { showHidden: true }): void => {
    if (!solved) return;
    const id = solved.tablet.id;
    const keyOf = (mods: readonly WatchMod[]): string => setPriceKey(id, mods);
    const next = 'hide' in change ? hide(watchStore, keyOf(change.hide.mods))
      : 'remove' in change ? removeMine(watchStore, id, keyOf(change.remove.mods), keyOf)
      : 'add' in change ? addMine(watchStore, id, change.add, keyOf)
      : unhideAll(watchStore, id);
    setWatchStore(next);
    compute(again(solved), prices, next);
  };

  const toggle = (id: string): void => setPicks((p) => {
    const c = p[tabletId] ?? [];
    return { ...p, [tabletId]: c.includes(id) ? c.filter((x) => x !== id) : [...c, id] };
  });
  // Never an Annulment Orb on a tablet (the maintainer's call, 2026-09-23): at ~7 Chaos Orbs apiece it
  // pays only on the rarest pairs with dear plain tablets — crafts that lose hundreds of div anyway —
  // and costs under 1% more on half the crafts that ever reach for it.
  const excluded = [...new Set([...excludedKeys, 'annul'])];

  /**
   * Solve a craft: by default the one ticked now; after a watch-list price changes, the one already
   * solved, again — with `priceMap` holding that price, which state has not delivered yet.
   */
  const compute = (
    spec: { tablet: TabletBase | undefined; chosen: readonly string[]; plain: number | undefined; miss: number; start: StartKind; assumed: boolean }
      = { tablet, chosen, plain: plainCost, miss, start: startKind, assumed },
    priceMap: Readonly<Record<string, TypedPrice>> = prices,
    store: WatchStore = watchStore,
  ): void => {
    const { tablet, chosen, plain: cost, miss, start, assumed } = spec;
    // A starting tablet nobody priced is not a free one: with no cost the solve would buy as many as it likes.
    if (!engine || !tablet || chosen.length === 0 || cost === undefined) return;
    // A Magic starting tablet is planned as holding the likeliest modifier on its side that the craft
    // neither wants nor is blocked by; a start over buys another of the same.
    const junk = start === 'plain' ? undefined : standInJunk(tablet, chosen, ruledOutBy(engine.data, chosen), start);
    if (start !== 'plain' && !junk) { setRunErr('No modifier on that side can sit beside the ones you picked.'); return; }
    // Asked for at solve time and kept with the answer, so the odds shown belong to the craft that was
    // solved — not to whatever is ticked now.
    const watch = watchList(tablet, chosen, prefsFor(store, tablet.id));
    // A price typed while a recount runs starts another, superseding the one running: it is for prices
    // now out of date.
    setRunErr(null);
    const picked = (side: readonly { id: string }[]): number => chosen.filter((id) => side.some((m) => m.id === id)).length;
    runner.run({
      kind: 'lab',
      from: junk === undefined ? { baseId: tablet.id, level: 100 } : {
        item: {
          baseId: tablet.id, level: 100, rarity: 'magic',
          prefixes: start === 'prefix' ? [{ modId: junk, tierDisplay: 1 }] : [],
          suffixes: start === 'suffix' ? [{ modId: junk, tierDisplay: 1 }] : [],
        },
      },
      ...(junk === undefined ? {} : { rebuyable: true }),
      targets: chosen.map((modId) => ({ modId, tierDisplay: 1 })),
      baseCost: cost,
      ...(miss > 0 ? { missSells: miss } : {}),
      // A tablet is always run with all four modifiers: whatever lands beside the ones picked is fine,
      // and any slot still empty at the end is filled with an Exalt, which the cost includes.
      spare: { prefixes: PER_SIDE - picked(tablet.prefixes), suffixes: PER_SIDE - picked(tablet.suffixes) },
      fillOnFinish: true,
      // A tablet's lattice is a few hundred states: solved the sure way, its rarest four modifiers
      // included, which no Search effort settled otherwise (asked 2026-09-23: "compute the ones we want").
      smallLattice: true,
      // Always, even empty: the replay behind it also gives the spread of what a craft costs.
      watch: watch.map((e) => e.mods),
      // What each of those sells for, as typed: the replay then sells one whenever that beats carrying on.
      sell: watch.map((e) => priceMap[setPriceKey(tablet.id, e.mods)]?.ex ?? 0),
      effort: limitsFor(effort),
      excluded, uses: true, ...ownPrices,
    }, {
      onResult: (res) => {
        if (res.kind !== 'lab') return;
        setSolved({ own: Object.keys(ownPrices.ownPrices ?? {}).length, tablet, chosen, watch, markov: res.markov, plainCost: cost, missSells: miss, start, assumed, key: jobKey(tablet.id, chosen, start, cost, miss, excluded, ownPrices) });
      },
      onError: (e, appUpdated) => {
        setSolved(null);
        setRunErr(appUpdated ? 'The site was updated while this ran — reload the page and try again.'
          : e instanceof Error ? e.message : String(e));
      },
    }, { tab: 'tablets' });
  };

  if (loadErr) {
    return (
      <Card className="space-y-3 p-4">
        <p className="text-sm text-bad">The tablet data could not be loaded: {loadErr}</p>
        <Button onClick={retry}>Try again</Button>
      </Card>
    );
  }
  if (!tablet) return <Spinner />;

  const outdated = solved !== null && (plainCost === undefined || missInvalid
    || jobKey(tablet.id, chosen, startKind, plainCost, miss, excluded, ownPrices) !== solved.key);
  const canRun = !computing && chosen.length > 0 && plainCost !== undefined && !missInvalid;
  const run = (): void => { setListOpen(false); compute(); };
  const progressBar = computing
    ? <SolveProgressBar progress={progress} onCancel={runner.cancel} startedAt={runner.startedAt} />
    : undefined;
  // The phone bar's glance: what it costs, and the first orb.
  const answer = solved?.markov.feasible ? solved : undefined;
  const first = answer?.markov.nodes.find((n) => n.isStart)?.action;
  const bound = answer?.markov.bound === 'lower' ? 'at least ' : answer?.markov.bound === 'upper' ? 'at most ' : '';
  const summary = answer && {
    cost: `${bound}${formatIn(shown, answer.plainCost + answer.markov.expectedCost)}`,
    next: first === undefined ? undefined : orbText(first),
  };
  // What is set away from the plain case, on the Options line.
  const optionsLine = [
    ...(startKind === 'plain' ? [] : [START_LABELS[startKind]]),
    ...(shownKey === 'chaos' ? [] : [`prices in ${shown.label}`]),
  ].join(' · ') || 'none set';

  const setup = (
    <>
      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Tablet type"
            value={tablet.id}
            options={tablets.map((t) => ({ value: t.id, label: t.name }))}
            // A solve still running is for the tablet being left: stop it, as its Cancel button would.
            onChange={(id) => { runner.cancel(); setTabletId(id); setListOpen(true); }}
          />
          {/* The list below shows odds before any solve, and these were counted on other tablets. */}
          {!tablet.counted && (
            <Chip data-chip="uncounted" tone="info" text="odds estimated" tip="Where this tablet’s odds come from">
              {oddsSource(tablet)}
            </Chip>
          )}
        </div>

        <TabletModPicker
          tablet={tablet} chosen={chosen} ruledOut={ruledOut} onToggle={toggle}
          open={listOpen || chosen.length === 0} onOpen={setListOpen}
        />

        {/* What the craft starts from, and buys again on every start over (2026-09-23). */}
        <div className="space-y-1">
          <span className="block text-sm font-medium" aria-hidden="true">{startCostLabel}</span>
          <div className="flex flex-wrap items-center gap-2">
            <PriceInput
              text={baseCost}
              onText={setBaseCost}
              unit={plainUnit}
              units={units}
              onUnit={(u) => setBaseUnit(u.key)}
              label={startCostLabel}
              invalid={baseCost.trim() !== '' && plainTyped === undefined}
              placeholder="price"
              size="md"
            />
            {assumed && (
              <Chip text="assumed" tone="info" tip="About this price" data-chip="assumed">
                Nothing lists tablet prices, so {ASSUMED_PRICE} {plainUnit.label} is filled in until you type what a{' '}
                {START_NAMES[startKind][0]} really costs.
              </Chip>
            )}
            {basis?.league && (
              // What the starting tablet goes for, to type into the box: a plain one is Normal; a Magic one
              // holds only that side's modifier (the empty-slot filter the trade site answers, standInFilters).
              <a
                href={tradeUrl(startKind === 'plain'
                  ? { league: basis.league, baseName: tablet.name, rarity: 'normal', require: [FULL_USES], stats: [] }
                  : { league: basis.league, baseName: tablet.name, rarity: 'magic', require: [FULL_USES, ...standInFilters({ side: startKind, worth: 0 })], stats: [] })}
                target="_blank"
                rel="noopener noreferrer"
                className={cn('inline-flex min-h-10 items-center rounded border border-border px-2 text-sm hover:border-primary/60 sm:min-h-8', FOCUS)}
                title={startKind === 'plain'
                  ? `Opens the trade site: Normal ${tablet.name}s with all 10 uses, instant buyout, cheapest first`
                  : `Opens the trade site: Magic ${tablet.name}s holding only a ${startKind}, all 10 uses, instant buyout, cheapest first`}
              >
                {startKind === 'plain' ? 'Find a plain one on trade' : 'Find one on trade'}
              </a>
            )}
          </div>
        </div>

        {/* What a tablet the plan gives up on brings back; empty counts it as nothing. */}
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium" aria-hidden="true">A missed tablet sells for</span>
            <InfoTip label="What a missed tablet is">
              A tablet the plan gives up on, sold as it is, Magic or Rare. Type what the cheapest Rare ones go for;
              empty counts it as nothing.
            </InfoTip>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PriceInput
              text={missText}
              onText={setMissText}
              unit={missUnit}
              units={units}
              onUnit={(u) => setMissUnitKey(u.key)}
              label="A missed tablet sells for"
              invalid={missInvalid}
              placeholder="nothing"
              size="md"
            />
            {missCapped && (
              <Chip data-chip="capped" tone="info" text={`counted as ${formatIn(missUnit, plainCost)}`} tip="Why it is capped">
                A missed tablet is never counted above what a {START_NAMES[startKind][0]} costs: starting over cannot
                earn money.
              </Chip>
            )}
            {basis?.league && (
              <a
                href={tradeUrl({ league: basis.league, baseName: tablet.name, rarity: 'rare', require: [FULL_USES], stats: [] })}
                target="_blank"
                rel="noopener noreferrer"
                className={cn('inline-flex min-h-10 items-center rounded border border-border px-2 text-sm hover:border-primary/60 sm:min-h-8', FOCUS)}
                title={`Opens the trade site: Rare ${tablet.name}s with all 10 uses, instant buyout, cheapest first`}
              >
                Find cheap Rare ones on trade
              </a>
            )}
          </div>
        </div>

        <Fold title="Options" line={optionsLine}>
          <div className="space-y-3">
            <div className="space-y-1">
              <span className="block text-sm text-muted-foreground" aria-hidden="true">Start from</span>
              <Segmented
                label="Start from"
                value={startKind}
                options={(['plain', 'prefix', 'suffix'] as const).map((k) => ({ value: k, label: START_LABELS[k] }))}
                onChange={setStartKind}
              />
            </div>
            <div className="space-y-1">
              <span className="block text-sm text-muted-foreground" aria-hidden="true">Show prices in</span>
              <Segmented
                label="Show prices in"
                value={shown.key}
                options={units.map((u) => ({ value: u.key, label: u.label }))}
                onChange={showIn}
              />
            </div>
          </div>
        </Fold>

        <RunSpot className="space-y-1">
          <RunButton onRun={run} blocked={!canRun} running={computing}>
            {computing ? 'Working…' : 'Find the cheapest craft'}
          </RunButton>
          {(chosen.length === 0 || plainCost === undefined || missInvalid) && (
            <p className="text-sm text-muted-foreground">
              {chosen.length === 0 ? 'Pick at least one modifier.' : plainCost === undefined ? `Type what a ${START_NAMES[startKind][0]} costs.`
                : 'The missed tablet’s price is not a number.'}
            </p>
          )}
        </RunSpot>

        {progressBar}
        {runErr && <p className="text-sm text-bad">{runErr}</p>}
      </Card>

      {/* The credits stay on screen (CLAUDE.md: data a third party shared is credited where it is shown). */}
      <p className="text-xs text-muted-foreground">
        <span>
          Modifier odds: {ODDS_CREDIT.who}’s rolling data ({ODDS_CREDIT.rolls.toLocaleString('en')} modifiers seen) ·
          trade ids: Exiled Exchange 2
        </span>
        {' '}
        <InfoTip label="About this tab’s data">
          Prices are the ones you type, kept in this browser. Plans never use an Annulment Orb.
        </InfoTip>
      </p>
    </>
  );

  return (
    <Workbench
      setup={setup}
      answer={solved ? (
        <TabletResult
          solved={solved}
          league={basis?.league}
          rates={basis?.rates}
          orbPrices={engine?.prices.currency ?? {}}
          prices={prices}
          onPrice={onPrice}
          recounting={computing}
          unit={shown}
          units={units}
          onWatch={onWatch}
          priceList={engine && <PlanPrices engine={engine} baseId={solved.tablet.id} markov={solved.markov} rates={basis?.rates} />}
          hiddenCount={watchStore.hidden.filter((k) => k.startsWith(`${solved.tablet.id}|`)).length}
        />
      ) : (
        <Card className="p-4">
          <p className="text-base text-muted-foreground">The average cost and what to do with each tablet show here.</p>
        </Card>
      )}
      outdated={outdated}
      answerKey={solved?.key}
      bar={{
        runLabel: 'Find the cheapest craft',
        onRun: run,
        canRun,
        idle: chosen.length === 0,
        ...(progressBar ? { progress: progressBar } : {}),
        summary,
      }}
    />
  );
};

/** The craft on screen, to solve again as it was asked — whatever is ticked by now. */
const again = (s: SolvedTablet): {
  tablet: TabletBase; chosen: readonly string[]; plain: number; miss: number; start: StartKind; assumed: boolean;
} => ({ tablet: s.tablet, chosen: s.chosen, plain: s.plainCost, miss: s.missSells, start: s.start, assumed: s.assumed });

export default TabletsTab;
