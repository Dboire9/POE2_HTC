import React from 'react';
import { Button } from '../../components/ui/button';
import { Chip } from '../../components/ui/chip';
import { Segmented } from '../../components/ui/segmented';
import { tierWords } from '../../components/ui/tags';
import { modWords } from '../../lib/modWords';
import { priceBasis, routeFor, type Engine, type EngineMarkovResult, type TargetInput } from '../../lib/engine';
import { exactExalts, formatIn, pickUnit, type CostUnit, type Rates } from '../../lib/currency';
import { EFFORT_PRESETS, nextEffort, setEffort } from '../../lib/searchEffort';
import { bestStart, parsePrice, startOptions, startSizes, type StartOption } from '../../lib/startingItem';
import { cn } from '../../lib/utils';
import { InfoTip } from '../../components/ui/info-tip';
import PolicyGraph from './PolicyGraph';
import { GearTradeLink } from './GearTradeLink';
import { OutOfRoom } from './OutOfRoom';
import { slotsOfHolding } from '../../lib/gearTrade';

/**
 * "Which item should I buy to start from — and how do I finish it from there?"
 *
 * The "Buy a head start" fold under the from-scratch plan on the Lab. A solve from a white base already prices every item the craft
 * passes through, so each card here is a cell of that solve read out — changing how many modifiers the
 * item carries, or typing a price, re-reads it rather than solving again. So does drawing the route from
 * a card: the result carries the solved policy (`routes`), and `routeFor` walks it from that item's state.
 *
 * Read from the from-WHITE solve, which may start over, on purpose: once an item is bought its price is
 * spent either way, so if it goes wrong the cheapest honest plan still bins it when repairing costs more
 * than a fresh craft (the player's choice, 2026-09-11). The Item tab's `WhatToBuy` asks the other
 * question — you keep the item you have — from its own solve, and stays there. Measured on a 4-target
 * Wand, restart semantics save 18% where a held Rare saves 37%: both right, for their own question.
 */

/** Nothing saved: finishing from this item costs what crafting from scratch does, so its move is to start over. */
const worthNothing = (o: StartOption, scratch: number): boolean => o.worthUpTo <= scratch * 1e-12;

/** One modifier in words; a hybrid's two printed lines stay one modifier (`modWords`). */
const nameOf = (r: StartOption): string => `${r.rarity === 'magic' ? 'Magic' : 'Rare'} · ${r.present.map(modWords).join(' + ')}`;

/** The game's colours for the two rarities, so the kind of item reads before its modifiers do. */
const RARITY_CLS: Record<StartOption['rarity'], string> = {
  magic: 'border-info/50 text-info',
  rare: 'border-border text-foreground',
};

const TOP_EFFORT = EFFORT_PRESETS[EFFORT_PRESETS.length - 1]!;

/**
 * The one thing that settles an unfinished solve: compute it again at the next Search effort, or say there
 * is none left. Both the clock and the sweep cap rise with Search effort.
 */
export const ComputeAgain: React.FC<{ ranAt: string; computing: boolean; recompute: (effortId: string) => void; outOfRoom?: true | undefined }> = ({
  ranAt, computing, recompute, outOfRoom,
}) => {
  if (outOfRoom) return <p className="text-sm text-muted-foreground"><OutOfRoom /></p>;
  const next = nextEffort(ranAt);
  if (!next) {
    return (
      <p className="text-sm text-muted-foreground">
        This is <strong>{TOP_EFFORT.label}</strong> already: the craft is beyond what the solver can settle.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Button size="sm" className="min-h-10 sm:min-h-0" disabled={computing} onClick={() => { setEffort(next.id); recompute(next.id); }}>
        {computing ? 'Computing…' : `Compute again at ${next.label}`}
      </Button>
      <InfoTip label={`About ${next.label}`}>{next.hint}</InfoTip>
    </div>
  );
};

interface Props {
  readonly markov: EngineMarkovResult;
  readonly engine: Engine;
  readonly rates?: Rates;
  /** The craft starts from fractured mods: a real item, so there is no white base for a bought one to replace. */
  readonly carved: boolean;
  /** The Search effort `markov` was solved at — "compute again" offers the rung above it. */
  readonly ranAt: string;
  /** A solve is running; the one-click recompute waits for it. */
  readonly computing: boolean;
  /** Solve the same craft again at this Search effort. */
  readonly recompute: (effortId: string) => void;
  /** The base and targets `markov` was solved for — each row's trade search asks for its modifiers at their tiers. */
  readonly solvedFor?: { readonly baseId: string; readonly targets: readonly TargetInput[] };
}

const StartFromItem: React.FC<Props> = ({ markov, engine, rates, carved, ranAt, computing, recompute, solvedFor }) => {
  const sizes = startSizes(markov.holdings);
  const [k, setK] = React.useState(() => (sizes.includes(2) ? 2 : sizes[0] ?? 1));
  // What the player typed, per row, as text — so a half-typed "1." or "0," stays in the box.
  const [typed, setTyped] = React.useState<Readonly<Record<string, string>>>({});
  const scratch = (markov.restartCost ?? 0) + markov.expectedCost;
  // ONE unit for the table, from its largest value — crafting from scratch, which bounds every row.
  const unit = pickUnit(scratch, rates);
  const units: CostUnit[] = [
    { key: 'exalt', label: 'ex', perExalt: 1 },
    ...(rates?.chaos ? [{ key: 'chaos' as const, label: 'chaos', perExalt: rates.chaos }] : []),
    ...(rates?.divine ? [{ key: 'divine' as const, label: 'div', perExalt: rates.divine }] : []),
  ];
  const [priceUnitKey, setPriceUnitKey] = React.useState<CostUnit['key']>(unit.key);
  const [chosen, setChosen] = React.useState<string | null>(null);
  // Walking a route is quick but not free on a big craft, so the click lands first and the graph after.
  const drawn = React.useDeferredValue(chosen);
  const route = React.useMemo(() => (drawn === null ? null : routeFor(engine, markov, drawn)), [engine, markov, drawn]);
  // Every key typed in a price box re-renders this panel, and the route under it stays the same. On a
  // big craft that graph is thousands of states, so it is built once per route, not once per key.
  const graph = React.useMemo(
    () => (route === null ? null : <PolicyGraph result={route} rates={rates} startLabel="The item you buy" />),
    [route, rates],
  );

  if (carved) {
    return (
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <span>Not available when the craft starts from fractured modifiers.</span>
        <InfoTip label="Why not available">
          That item is already the start, so there is no white base for a bought one to replace.
        </InfoTip>
      </p>
    );
  }
  /**
   * The solve stopped before it settled — a bound, or no number at all. A bound is not an answer, and a
   * list of bounds compared with each other is worse than one, so there are no cards; but the panel
   * stays, and offers the one thing that fixes it in one click.
   */
  if (markov.applicable && (markov.stoppedEarly === true || (markov.feasible && markov.bound !== 'exact'))) {
    return (
      <div className="space-y-2">
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <span>The solve stopped before its costs settled.</span>
          <InfoTip label="Why there is no list">
            Every item here is a cost from the solve above, so there is no list to trust until it settles.
          </InfoTip>
        </p>
        <ComputeAgain ranAt={ranAt} computing={computing} recompute={recompute} outOfRoom={markov.outOfRoom} />
      </div>
    );
  }
  // No true cost for a reason trying harder cannot fix; the card above says which. Only a from-white
  // solve prices "instead of a white base", and it always echoes `restartCost`.
  if (!markov.applicable || !markov.feasible || markov.restartCost === undefined) return null;
  if (sizes.length === 0) {
    return (
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <span>Needs two or more modifiers.</span>
        <InfoTip label="Why two modifiers">
          With a single modifier there is nothing to start from: an item already holding it is the finished item.
        </InfoTip>
      </p>
    );
  }

  const fmt = (x: number): string => formatIn(unit, x);
  const priceUnit = units.find((u) => u.key === priceUnitKey) ?? units[0]!;
  const prices = new Map<string, number>();
  for (const [key, text] of Object.entries(typed)) {
    const v = parsePrice(text);
    if (v !== undefined) prices.set(key, v * priceUnit.perExalt);
  }
  const rows = startOptions(markov.holdings!, scratch, k, prices);
  const best = bestStart(rows);
  const wins = best !== undefined && best.total < scratch;
  const base = markov.restartCost;
  /** "maximum Mana, tier 2 or better": what a position holds, and the tier the costs assume. */
  const heldWords = (r: StartOption, i: number): { text: string; tier: string } => {
    const id = r.positions[i]?.[0];
    const want = solvedFor?.targets.find((t) => t.modId === id);
    return { text: modWords(r.present[i]!), tier: want ? tierWords(want.tierDisplay) : '' };
  };

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-1.5 text-base">
        <span>Buy an item that already has some of your modifiers, and finish it.</span>
        <InfoTip label="About starting from a bought item">
          <p>
            Type what such an item costs on trade to see whether buying it beats crafting from scratch. The
            price sheet has no prices for items with specific modifiers, so the price is yours to type: a dot
            or a comma both work (0.5 or 0,5).
          </p>
          <p>
            Each one assumes the <strong>rest of the item is empty</strong>: a listing that also carries
            modifiers you do not want costs more to finish, because they have to come off first.
          </p>
          <p>
            If a bought item goes badly, the plan may drop it and start over from a white base when that is
            cheaper than fixing it. What you paid is spent either way.
          </p>
        </InfoTip>
      </p>

      {/* The figure every item is held against. What it includes is a chip, not a sentence. */}
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="text-muted-foreground">From scratch</span>
        <strong className="text-base tabular-nums" title={exactExalts(scratch)}>{fmt(scratch)}</strong>
        <Chip text={base > 0 ? `incl. base ${fmt(base)}` : 'base free'} data-chip="base" tone={base > 0 ? 'neutral' : 'info'} tip="What from scratch includes">
          {base > 0
            ? <>A white base ({fmt(base)}) plus the craft.</>
            : <>The white base is counted as free. Set <strong>Base cost</strong> in Options if it is not.</>}
        </Chip>
      </p>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        {sizes.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">Modifiers already on it</span>
            <Segmented
              label="Modifiers already on the item" value={String(k)}
              options={sizes.map((n) => ({ value: String(n), label: String(n) }))}
              onChange={(n) => { setK(Number(n)); setChosen(null); }}
            />
          </div>
        )}
        <label className="flex items-center gap-1.5">
          <span className="text-muted-foreground">Prices in</span>
          <select
            value={priceUnit.key}
            onChange={(e) => setPriceUnitKey(e.target.value as CostUnit['key'])}
            className="min-h-10 rounded border border-border bg-background px-1 sm:min-h-8"
          >
            {units.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
          </select>
        </label>
      </div>

      {best && (
        <p role="status" className={cn('rounded-md border px-3 py-2 text-sm', wins ? 'border-good/50 bg-good/10' : 'border-bad/50 bg-bad/10')}>
          {wins ? (
            <span>
              Best buy: <strong>{nameOf(best)}</strong>: {fmt(best.total)} all in, <strong>saves {fmt(scratch - best.total)}</strong>
            </span>
          ) : (
            <span>
              Nothing priced beats from scratch. Cheapest: <strong>{nameOf(best)}</strong>, {fmt(best.total)}
              {' '}({fmt(best.total - scratch)} more)
            </span>
          )}
        </p>
      )}

      {/* One card an item, in the order of the cost to finish: typing a price never moves one. */}
      <ul aria-label="Items to buy" className="divide-y divide-border rounded-md border border-border">
        {rows.map((r) => {
          const text = typed[r.key] ?? '';
          const unreadable = text.trim() !== '' && parsePrice(text) === undefined;
          const isBest = wins && best.key === r.key;
          const open = chosen === r.key;
          return (
            <li key={r.key} className={cn('space-y-2 p-3', open ? 'bg-primary/10' : isBest && 'bg-good/10')}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn('rounded border px-1.5 text-sm font-semibold', RARITY_CLS[r.rarity])}>
                  {r.rarity === 'magic' ? 'Magic' : 'Rare'}
                </span>
                <span className="text-sm text-muted-foreground">item with</span>
                {isBest && <Chip text="best buy" tone="good" />}
              </div>
              <ul className="space-y-0.5 text-base">
                {r.present.map((m, i) => {
                  const held = heldWords(r, i);
                  return (
                    <li key={m}>
                      <span>{held.text}</span>
                      {held.tier && <span className="text-sm text-muted-foreground">{`, ${held.tier}`}</span>}
                    </li>
                  );
                })}
              </ul>
              <p className="flex flex-wrap items-baseline gap-x-3 text-base">
                {worthNothing(r, scratch)
                  ? <span className="text-bad">not worth buying</span>
                  : (
                    <span>
                      <span>Pay at most </span>
                      <strong className="tabular-nums" title={exactExalts(r.worthUpTo)}>{fmt(r.worthUpTo)}</strong>
                    </span>
                  )}
                <span className="text-sm text-muted-foreground">
                  <span>then finishing it costs </span>
                  <span className="tabular-nums" title={exactExalts(r.finish)}>{fmt(r.finish)}</span>
                </span>
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                <label className="flex items-center gap-1.5">
                  <span>Trade price</span>
                  <input
                    type="text" inputMode="decimal" autoComplete="off" placeholder="—"
                    value={text}
                    onChange={(e) => { const v = e.target.value; setTyped((t) => ({ ...t, [r.key]: v })); }}
                    aria-label={`Trade price for ${nameOf(r)}, in ${priceUnit.label}`}
                    aria-invalid={unreadable || undefined}
                    className={cn('min-h-10 w-20 rounded border bg-background px-2 text-right tabular-nums sm:min-h-8', unreadable ? 'border-bad' : 'border-border')}
                  />
                  <span className="text-muted-foreground">{priceUnit.label}</span>
                </label>
                {unreadable && <span className="text-bad">not a number</span>}
                {r.total !== undefined && (
                  <span className="tabular-nums" title={exactExalts(r.total)}>
                    <span>{`${fmt(r.total)} all in`}</span>
                    <span className={r.total < scratch ? 'text-good' : 'text-bad'}>
                      {` · ${r.total < scratch ? `saves ${fmt(scratch - r.total)}` : `${fmt(r.total - scratch)} more`}`}
                    </span>
                  </span>
                )}
                {/* The price comes from the trade site, so the search sits with the box it fills. */}
                {solvedFor && (
                  <GearTradeLink
                    data={engine.data} league={priceBasis(engine).league} baseId={solvedFor.baseId}
                    slots={slotsOfHolding(r.positions, solvedFor.targets)} rarity={r.rarity} label={nameOf(r)}
                  />
                )}
                <button
                  type="button"
                  aria-expanded={open}
                  aria-label={`${open ? 'Hide' : 'Show'} the steps from ${nameOf(r)}`}
                  onClick={() => setChosen(open ? null : r.key)}
                  className="min-h-10 rounded-md border border-border px-3 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
                >
                  {open ? 'Hide the steps' : 'Show the steps'}
                </button>
              </div>
              {open && (
                <div className="space-y-2 border-t border-border pt-2">
                  {worthNothing(r, scratch) ? (
                    <p className="text-sm text-info">Cheapest move from here: start over from a white base.</p>
                  ) : graph === null || drawn !== chosen ? (
                    <p className="text-sm text-muted-foreground">Drawing the steps…</p>
                  ) : graph}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default StartFromItem;
