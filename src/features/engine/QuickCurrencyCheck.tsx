import React, { useMemo } from 'react';
import { Card } from '../../components/ui/card';
import {
  currencyActions,
  type CurrencyAction, type ExistingItem, type loadEngine,
} from '../../lib/engine';
import { exactExalts, formatChance, formatIn, pickUnit, type Rates } from '../../lib/currency';
import { chanceWords } from '../../lib/orbNames';
import EstimatedOddsNote from './EstimatedOddsNote';

/**
 * "What does one orb do?" — the odds a single currency does exactly what was asked, for every orb that could.
 * What is asked for is picked on the left (`QuickPick`). No solve, no worker, no policy.
 */
const QuickCurrencyCheck: React.FC<{
  engine: Awaited<ReturnType<typeof loadEngine>>;
  item: ExistingItem;
  /** The modifier to add and the one to remove, already clamped to what is on offer. */
  addModId: string | null;
  removeModId: string | null;
  rates?: Rates;
}> = ({ engine, item, addModId, removeModId, rates }) => {
  const actions: CurrencyAction[] = useMemo(() => {
    if (!addModId && !removeModId) return [];
    const sel: { addModId?: string; removeModId?: string } = {};
    if (addModId) sel.addModId = addModId;
    if (removeModId) sel.removeModId = removeModId;
    try { return currencyActions(engine, item, sel); } catch { return []; }
    // `item` is rebuilt every render by the parent, so depend on its contents, not its identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, item.baseId, item.level, item.rarity, item.prefixes, item.suffixes, addModId, removeModId]);

  if (actions.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        Pick a modifier to add or one to remove: each orb’s chance will show here.
      </p>
    );
  }
  // One unit for every price on the list, from the dearest.
  const unit = pickUnit(Math.max(0, ...actions.map((a) => a.cost ?? 0)), rates);
  // Those that can apply first, in the order they came; the rest after them, quieter.
  const can = actions.filter((a) => a.feasible);
  const cannot = actions.filter((a) => !a.feasible);
  return (
    <Card className="p-3 sm:p-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-bold">Odds with each orb</h2>
        {/* The odds below are a weight over the pool's total, so they rest on whatever the base's weights
            rest on (EstimatedOddsNote); the mod to add is the one whose own weight is in them. */}
        <EstimatedOddsNote
          odds={{ data: engine.data, baseId: item.baseId, modIds: addModId ? [addModId] : [] }} what="odds"
        />
      </div>
      <ul className="divide-y divide-border">
        {/* Keyed by label, not currency: Annulment appears twice (plain and with Omen of Light). */}
        {can.map((a) => (
          <li key={a.label} data-orb="can" className="flex flex-wrap items-start gap-x-4 gap-y-1 py-2">
            <div className="min-w-0 flex-1 basis-48">
              <p className="text-base font-semibold">{a.label}</p>
              <p className="text-xs text-muted-foreground">{a.detail}</p>
            </div>
            <div className="ml-auto text-right tabular-nums">
              <p className="text-base font-semibold"><span>{chanceWords(a.prob)}</span></p>
              <p className="text-xs text-muted-foreground"><span>{formatChance(a.prob)}</span></p>
              <p
                className="text-xs text-muted-foreground"
                title={a.cost === undefined ? undefined : exactExalts(a.cost)}
              >
                <span>{a.cost === undefined ? 'no price' : `${formatIn(unit, a.cost)} per orb`}</span>
              </p>
            </div>
          </li>
        ))}
        {cannot.map((a) => (
          <li key={a.label} data-orb="cannot" className="py-2 text-sm text-muted-foreground">
            <span className="font-medium">{a.label}</span>
            <span>{`: can’t apply, ${a.reason ?? 'no way here'}`}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
};

export default QuickCurrencyCheck;
