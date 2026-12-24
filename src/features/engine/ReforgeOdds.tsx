import React, { useMemo, useState } from 'react';
import { Fold } from '../../components/ui/fold';
import { InfoTip } from '../../components/ui/info-tip';
import { Chip } from '../../components/ui/chip';
import { Segmented } from '../../components/ui/segmented';
import { SideTag, tierWords } from '../../components/ui/tags';
import { reforgeOdds, type ReforgeOdds as ReforgeResult, type ReforgeOutcome } from '../../../packages/engine/src/reforgeOdds.ts';
import { RUNE_BY_ID } from '../../../packages/engine/src/runes.ts';
import type { CurrencyTier, ItemState, PatchData } from '../../../packages/engine/src/types.ts';
import { reforgeSetup, type ReforgeSetup } from '../../lib/reforge';
import { formatChance, formatCost, type Rates } from '../../lib/currency';
import { chanceWords } from '../../lib/orbNames';
import { modWords } from '../../lib/modWords';
import { parsePrice } from '../../lib/startingItem';
import type { Engine } from '../../lib/engine';
import type { ExistingItem } from '../../lib/engineTypes';
import EstimatedOddsNote from './EstimatedOddsNote';
import { selectCls } from './ui';

const SIDES = [{ side: 'prefix', title: 'Prefixes' }, { side: 'suffix', title: 'Suffixes' }] as const;

/**
 * "What comes out if I mark these and reforge?" — beside the single-orb odds, folded so it does not bury them.
 * Exact and instant (`reforgeOdds`): no solve, no worker.
 */
const ReforgeOdds: React.FC<{ engine: Engine; item: ExistingItem; rates?: Rates }> = ({ engine, item, rates }) => {
  const setup = useMemo(
    () => reforgeSetup(engine, item),
    // `item` is rebuilt every render by the parent, so depend on its contents, not its identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, item.baseId, item.level, item.rarity, item.prefixes, item.suffixes, item.runes],
  );
  // What was ticked, kept outside the fold. Only what is still on the item counts (below).
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<CurrencyTier | null>(null);
  /** modId → the worst tier index accepted (0: any that can land). */
  const [wants, setWants] = useState<ReadonlyMap<string, number>>(new Map());
  const [basePrice, setBasePrice] = useState('');
  if (!setup) return null;
  return (
    <Fold title="Reforge odds" line="Forgemarks">
      {setup.reason
        ? <p className="text-sm text-muted-foreground">{setup.reason}</p>
        : (
          <Panel
            engine={engine} baseId={item.baseId} setup={setup} rates={rates}
            ticked={ticked} setTicked={setTicked} picked={picked} setPicked={setPicked}
            wants={wants} setWants={setWants} basePrice={basePrice} setBasePrice={setBasePrice}
          />
        )}
    </Fold>
  );
};

/**
 * The odds, kept between renders: six marks on a wide pool take a few hundred ms, too slow to redo on each key
 * typed in the price box. Marks and wants come as strings so that the same ticks are the same answer.
 */
function useOdds(
  data: PatchData, state: ItemState, markKey: string, wantKey: string, tier: CurrencyTier | undefined,
): ReforgeResult | undefined {
  return useMemo(() => {
    if (!tier || !markKey) return undefined;
    const wanted = (JSON.parse(wantKey) as [string, number][]).map(([modId, minTierIndex]) => ({ modId, minTierIndex }));
    return reforgeOdds(data, state, markKey.split(','), wanted, tier);
  }, [data, state, markKey, wantKey, tier]);
}

const Panel: React.FC<{
  engine: Engine; baseId: string; setup: ReforgeSetup; rates: Rates | undefined;
  ticked: ReadonlySet<string>; setTicked: (s: ReadonlySet<string>) => void;
  picked: CurrencyTier | null; setPicked: (t: CurrencyTier) => void;
  wants: ReadonlyMap<string, number>; setWants: (w: ReadonlyMap<string, number>) => void;
  basePrice: string; setBasePrice: (s: string) => void;
}> = ({
  engine, baseId, setup, rates, ticked, setTicked, picked, setPicked, wants, setWants, basePrice, setBasePrice,
}) => {
  const { data } = engine;
  const marks = setup.mods.filter((m) => !m.reason && ticked.has(m.modId)).map((m) => m.modId);
  const open = setup.grades.filter((g) => !g.reason);
  const grade = open.find((g) => g.tier === picked) ?? open[0];
  const odds = useOdds(data, setup.state, marks.join(), JSON.stringify([...wants]), grade?.tier);
  const landing = odds && !odds.refusal ? odds.landing : [];
  const wanted = landing.filter((o) => wants.has(o.modId));
  const cost = grade ? setup.costOf(grade.tier, marks) : undefined;
  const price = parsePrice(basePrice);
  const all = odds && !odds.refusal ? odds.all : 0;

  const toggleMark = (id: string) => {
    const next = new Set(ticked);
    if (!next.delete(id)) next.add(id);
    setTicked(next);
  };
  const setWant = (id: string, min: number | null) => {
    const next = new Map(wants);
    if (min === null) next.delete(id); else next.set(id, min);
    setWants(next);
  };

  return (
    <div className="space-y-3">
      <fieldset className="space-y-1">
        <legend className="mb-1 flex items-center gap-1.5 text-sm font-medium">
          <span>Mark</span>
          <InfoTip label="About reforging">
            Each marked modifier is replaced by a random one. You can reforge an item <strong>once</strong>: the new
            modifiers are locked for good.
          </InfoTip>
        </legend>
        {setup.mods.map((m) => (
          <div key={m.modId} className="flex items-center gap-2 text-sm">
            <label className="flex min-h-8 min-w-0 flex-1 items-center gap-2">
              <input
                type="checkbox" className="h-4 w-4 shrink-0" disabled={m.reason !== undefined}
                checked={marks.includes(m.modId)} onChange={() => toggleMark(m.modId)}
              />
              <span className="min-w-0 whitespace-pre-line break-words">{m.text}</span>
            </label>
            {m.reason && <Chip text={m.reason} />}
            <SideTag side={m.side} />
          </div>
        ))}
      </fieldset>

      <div className="space-y-1">
        <Segmented
          label="Forgemark grade" value={grade?.tier ?? 'base'} onChange={setPicked}
          options={setup.grades.map((g) => ({
            value: g.tier,
            label: `${g.name} · ${g.price === undefined ? 'no price' : formatCost(g.price, rates)}`,
            disabled: g.reason !== undefined,
          }))}
        />
        {setup.grades.filter((g) => g.reason).map((g) => (
          <p key={g.tier} className="text-xs text-muted-foreground">{g.reason}</p>
        ))}
      </div>

      {marks.length === 0 && <p className="text-sm text-muted-foreground">Tick a modifier to mark.</p>}
      {odds?.refusal === 'nothing-rolls' && <p className="text-sm text-muted-foreground">Nothing can be revealed here.</p>}

      {odds && !odds.refusal && (
        <>
          <div className="space-y-1" aria-live="polite">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-semibold">What can come out</h4>
              <EstimatedOddsNote odds={{ data, baseId, modIds: wanted.map((o) => o.modId) }} what="odds" />
            </div>
            {wanted.length === 0
              ? <p className="text-sm text-muted-foreground">Tick what you want.</p>
              : (
                <>
                  <Headline
                    label={marks.length === 1 ? 'The mark lands on what you want' : 'All marks land on what you want'}
                    p={odds.all}
                  />
                  {marks.length > 1 && <Headline label="At least one does" p={odds.atLeastOne} />}
                </>
              )}
          </div>

          {all > 0 && (
            <div className="space-y-1 text-sm">
              <label className="flex flex-wrap items-center gap-2">
                <span>A base like this costs</span>
                <input
                  type="text" inputMode="decimal" value={basePrice} onChange={(e) => setBasePrice(e.target.value)}
                  className="h-9 w-24 rounded-md border border-border bg-background px-2 tabular-nums"
                />
                <span aria-hidden="true">ex</span>
              </label>
              {price !== undefined && (cost === undefined
                ? <p className="text-muted-foreground">No price for {grade!.name}.</p>
                : (
                  <p className="flex flex-wrap items-center gap-1.5 tabular-nums">
                    <span>
                      About <strong>{basesWords(1 / all)}</strong>,{' '}
                      <strong>{formatCost((price + cost) / all, rates)}</strong> until one hits
                    </span>
                    <Chip text="average" tip="About this average">
                      One base and its {marks.length === 1 ? 'mark' : 'marks'} ({formatCost(price + cost, rates)}), divided
                      by the chance that {marks.length === 1 ? 'the mark lands' : 'every mark lands'}. A run of bad luck costs more.
                    </Chip>
                  </p>
                ))}
            </div>
          )}

          {SIDES.map(({ side, title }) => {
            const list = landing.filter((o) => o.side === side);
            return list.length === 0 ? null : (
              <fieldset key={side}>
                <legend className="text-sm font-medium">{title}</legend>
                <ul className="divide-y divide-border">
                  {list.map((o) => (
                    <Landing
                      key={o.modId} outcome={o} text={modWords(data.mods.get(o.modId)!.text ?? o.modId)}
                      rune={runeName(data.mods.get(o.modId)!.rune)}
                      tierCount={data.mods.get(o.modId)!.tiers.length} want={wants.get(o.modId)}
                      onWant={(min) => setWant(o.modId, min)}
                    />
                  ))}
                </ul>
              </fieldset>
            );
          })}
        </>
      )}
    </div>
  );
};

const basesWords = (n: number): string =>
  n < 1.05 ? '1 base' : `${n < 10 ? n.toFixed(1) : Math.round(n).toLocaleString('en-US')} bases`;

/** A rune's modifier can read exactly like an ordinary one on the same side: Kolr's Hunt has its own Critical Hit Chance. */
const runeName = (id: string | undefined): string | undefined => (id === undefined ? undefined : RUNE_BY_ID.get(id)?.name ?? id);

const Headline: React.FC<{ label: string; p: number }> = ({ label, p }) => (
  <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
    <span>{label}:</span>
    <strong className="text-base tabular-nums">{chanceWords(p)}</strong>
    <span className="text-xs text-muted-foreground tabular-nums">{formatChance(p)}</span>
  </p>
);

const Landing: React.FC<{
  outcome: ReforgeOutcome; text: string; rune: string | undefined; tierCount: number; want: number | undefined;
  onWant: (min: number | null) => void;
}> = ({ outcome, text, rune, tierCount, want, onWant }) => {
  // Index 0 is the worst tier and tier 1 the best. The worst that can land is "any tier".
  const [worst, ...better] = outcome.tiers.map((t) => t.index);
  const value = want === undefined || want <= worst! ? 0 : want;
  const choices = value === 0 || better.includes(value) ? better : [...better, value].sort((a, b) => a - b);
  return (
    <li className="flex flex-wrap items-center gap-x-2 py-1 text-sm">
      <label className="flex min-h-8 min-w-0 flex-1 basis-40 items-center gap-2">
        <input
          type="checkbox" className="h-4 w-4 shrink-0" checked={want !== undefined}
          onChange={() => onWant(want === undefined ? 0 : null)}
        />
        <span className="min-w-0 whitespace-pre-line break-words">{text}</span>
        {rune !== undefined && <Chip text={`from ${rune}`} />}
      </label>
      {want !== undefined && better.length > 0 && (
        <select
          className={`${selectCls} h-8`} aria-label={`Worst tier wanted: ${text}`} value={value}
          onChange={(e) => onWant(Number(e.target.value))}
        >
          <option value={0}>any tier</option>
          {choices.map((i) => <option key={i} value={i}>{tierWords(tierCount - i)}</option>)}
        </select>
      )}
      <span className="ml-auto tabular-nums text-muted-foreground">{formatChance(outcome.chance)}</span>
    </li>
  );
};

export default ReforgeOdds;
