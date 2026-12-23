import React from 'react';
import { Fold } from '../../components/ui/fold';
import { Button } from '../../components/ui/button';
import { InfoTip } from '../../components/ui/info-tip';
import { RUNES } from '../../../packages/engine/src/runes.ts';
import { toExcludedKeys, useExclusions } from '../../lib/currencyPrefs';
import { DEFAULT_EFFORT, EFFORT_PRESETS, useEffort } from '../../lib/searchEffort';
import { exactExalts } from '../../lib/currency';
import { parsePrice, unreadPrice } from '../../lib/startingItem';
import CurrencyExclusions from './CurrencyExclusions';
import RareOnlyBox from './RareOnlyBox';
import RunePicker from './RunePicker';
import { SearchEffort } from './SearchEffort';
import { selectCls } from './ui';
import type { LabCraft } from './useLabCraft';

/** A price field in exalts, with its ⓘ outside the <label> so the field's name stays its words. */
const PriceField: React.FC<{
  id: string; label: string; tip: React.ReactNode; value: string; placeholder: string; onChange: (v: string) => void;
}> = ({ id, label, tip, value, placeholder, onChange }) => (
  <div className="flex flex-col gap-1">
    <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
      <label htmlFor={id}>{label} <span className="font-normal">(ex, optional)</span></label>
      <InfoTip label={`About ${label}`}>{tip}</InfoTip>
    </span>
    <input
      id={id} type="text" inputMode="decimal" value={value} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)} aria-invalid={unreadPrice(value)}
      className={`${selectCls} h-10 w-32 sm:h-9 ${unreadPrice(value) ? 'border-bad' : ''}`}
    />
  </div>
);

/** Everything about a craft that is not the item itself: open from the start, and foldable to a line that says what is set. */
const LabOptions: React.FC<{ lab: LabCraft }> = ({ lab }) => {
  const {
    budget, setBudget, baseCost, setBaseCost, fractured, craftFound, category, runes, setRunes, share, targets,
    reset, result, canEndMagic, rareOnly, setRareOnly,
  } = lab;
  const excluded = toExcludedKeys(useExclusions()).length;
  const effort = useEffort();
  // Budget and Base cost are typed in exalts, and a craft counted in what drops reads neither (`jobFor`):
  // a field that does nothing is not shown. Base cost: only a from-WHITE craft can start over.
  const showBudget = !craftFound;
  const showBaseCost = fractured.size === 0 && !craftFound;
  const priced = (name: string, typed: string): string | null => {
    if (unreadPrice(typed)) return `${name} is not a price`;
    const v = parsePrice(typed);
    return v === undefined ? null : `${name} ${exactExalts(v)}`;
  };
  const set = [
    showBudget ? priced('Budget', budget) : null,
    showBaseCost ? priced('Base cost', baseCost) : null,
    ...runes.map((id) => RUNES.find((r) => r.id === id)?.name ?? null),
    canEndMagic && rareOnly ? 'must be a Rare' : null,
    excluded > 0 ? `${excluded} excluded` : null,
    effort !== DEFAULT_EFFORT ? `${EFFORT_PRESETS.find((p) => p.id === effort)?.label ?? effort} search` : null,
  ].filter((x): x is string => x !== null);
  const bad = set.some((s) => s.endsWith('not a price'));
  return (
    <Fold title="Options" defaultOpen line={<span className={bad ? 'text-bad' : undefined}>{set.join(', ') || 'none set'}</span>}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          {showBudget && (
            <PriceField
              id="lab-budget" label="Budget" value={budget} placeholder="ex" onChange={setBudget}
              tip="What you're willing to spend, in Exalted-Orb equivalents. Adds a panel showing the closest items this much money can actually finish."
            />
          )}
          {showBaseCost && (
            <PriceField
              id="lab-base-cost" label="Base cost" value={baseCost} placeholder="0" onChange={setBaseCost}
              tip="What another white base costs you. At 0 the planner will bin a nearly-finished item rather than pay to fix it — right if bases are free, wrong if they aren't."
            />
          )}
          <SearchEffort />
        </div>
        {canEndMagic && <RareOnlyBox checked={rareOnly} onChange={setRareOnly} />}
        <RunePicker category={category} value={runes} onChange={setRunes} />
        <CurrencyExclusions />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void share()} disabled={targets.length === 0}>Copy link</Button>
          <Button variant="outline" onClick={reset} disabled={targets.length === 0 && !result}>Reset</Button>
        </div>
      </div>
    </Fold>
  );
};

export default LabOptions;
