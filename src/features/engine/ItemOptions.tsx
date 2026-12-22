import React from 'react';
import { Button } from '../../components/ui/button';
import { Fold } from '../../components/ui/fold';
import { RUNES } from '../../../packages/engine/src/runes.ts';
import { useExclusions, toExcludedKeys } from '../../lib/currencyPrefs';
import { DEFAULT_EFFORT, EFFORT_PRESETS, useEffort } from '../../lib/searchEffort';
import CurrencyExclusions from './CurrencyExclusions';
import RareOnlyBox from './RareOnlyBox';
import RunePicker from './RunePicker';
import { SearchEffort } from './SearchEffort';
import type { ItemCraft } from './useItemCraft';

/** Everything about this craft that is not the item or the target, behind one line that says what is set. */
const ItemOptions: React.FC<{ it: ItemCraft }> = ({ it }) => {
  const { category, runes, setRunes, canEndMagic, rareOnly, setRareOnly, share, clearItem, itemMods, target, plan } = it;
  const excluded = toExcludedKeys(useExclusions()).length;
  const effort = useEffort();
  const set = [
    ...runes.map((id) => RUNES.find((r) => r.id === id)?.name ?? null),
    canEndMagic && rareOnly ? 'must be a Rare' : null,
    excluded > 0 ? `${excluded} excluded` : null,
    effort !== DEFAULT_EFFORT ? `${EFFORT_PRESETS.find((p) => p.id === effort)?.label ?? effort} search` : null,
  ].filter((x): x is string => x !== null);
  return (
    <Fold title="Options" line={set.join(', ') || 'none set'}>
      <div className="space-y-3">
        <SearchEffort />
        {canEndMagic && <RareOnlyBox checked={rareOnly} onChange={setRareOnly} />}
        <RunePicker category={category} value={runes} onChange={setRunes} />
        <CurrencyExclusions />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void share()} disabled={itemMods.length === 0 && target.length === 0}>
            Copy link
          </Button>
          {/* Keeps the base and item level: clears the item, the target and any result. */}
          <Button variant="outline" onClick={clearItem} disabled={itemMods.length === 0 && target.length === 0 && plan === null}>
            Reset
          </Button>
        </div>
      </div>
    </Fold>
  );
};

export default ItemOptions;
