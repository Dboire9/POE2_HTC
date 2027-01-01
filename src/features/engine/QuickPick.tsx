import React, { useRef, useState } from 'react';
import { Card } from '../../components/ui/card';
import { Chip } from '../../components/ui/chip';
import { InfoTip } from '../../components/ui/info-tip';
import { SideTag, SourceTag } from '../../components/ui/tags';
import ModPicker from './ModPicker';
import { FOCUS_RING, selectCls } from './ui';
import type { ItemCraft } from './useItemCraft';

type Side = 'prefix' | 'suffix';
const SIDES: readonly { readonly side: Side; readonly label: string }[] = [
  { side: 'prefix', label: 'Prefix' }, { side: 'suffix', label: 'Suffix' },
];

/** "Odds of one orb", the left half: what the orb should add, and what it may take off. */
const QuickPick: React.FC<{ it: ItemCraft }> = ({ it }) => {
  const { engine, baseId, level, checkAddable, itemMods, addModId, removeModId, setAddPick, setRemovePick } = it;
  const [picking, setPicking] = useState<Side | null>(null);
  const toggles = useRef<Partial<Record<Side, HTMLButtonElement | null>>>({});
  const close = (side: Side) => { setPicking(null); toggles.current[side]?.focus(); };
  const added = checkAddable.find((m) => m.id === addModId);
  const lists = {
    prefixes: checkAddable.filter((m) => m.type === 'prefix' && m.id !== addModId),
    suffixes: checkAddable.filter((m) => m.type === 'suffix' && m.id !== addModId),
  };
  return (
    <Card className="space-y-3 p-3 sm:p-4">
      <h3 aria-label="What one orb should do" className="flex items-center gap-1.5 text-base font-semibold">
        <span>What one orb should do</span>
        <InfoTip label="About single-orb odds">
          These are the chances of a <strong>single orb</strong> doing exactly what you asked. For the whole craft,
          and how many orbs it takes, use <strong>Finish this item</strong>.
        </InfoTip>
      </h3>
      <div className="space-y-2">
        <p className="text-sm font-medium">Modifier to add</p>
        {added && (
          <div className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1">
            <span className="min-w-0 flex-1 break-words text-base whitespace-pre-line">{added.text}</span>
            <SideTag side={added.type} />
            {/* The plan asks for one tier or better; this check counts them all, so its odds read higher. */}
            <Chip text="any tier" />
            <SourceTag source={added.source} />
            <button
              type="button" onClick={() => setAddPick(null)} aria-label={`Stop adding ${added.text}`}
              className={`${FOCUS_RING} grid h-10 w-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent sm:h-8 sm:w-8`}
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          {SIDES.map(({ side, label }) => (
            <button
              key={side} type="button" ref={(el) => { toggles.current[side] = el; }}
              aria-expanded={picking === side} aria-label={`${label} to add`}
              onClick={() => setPicking(picking === side ? null : side)}
              className={`flex min-h-10 items-center justify-center gap-x-2 rounded-md border px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                picking === side ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent/50'}`}
            >
              <span aria-hidden="true">+</span>
              <span>{label}</span>
            </button>
          ))}
        </div>
        {picking !== null && (
          // Nothing is blocked here: an orb that can't land it says why, in the list of odds.
          <ModPicker
            key={`${baseId}-${picking}`} data={engine?.data} lists={lists} side={picking} level={level} blockFor={() => null}
            onAdd={(mod) => { setAddPick(mod.id); close(picking); }}
            onClose={() => close(picking)}
          />
        )}
      </div>
      {itemMods.length > 0 && (
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-medium">Modifier to remove or fracture (Chaos, Annulment, Forgemark, Fracturing Orb)</span>
          <select
            className={`${selectCls} h-10 w-full min-w-0`} value={removeModId ?? ''}
            onChange={(e) => setRemovePick(e.target.value || null)}
          >
            <option value="">none</option>
            {itemMods.map((m) => (
              <option key={m.id} value={m.id}>{`${m.type === 'prefix' ? 'Prefix' : 'Suffix'} · ${m.text}`}</option>
            ))}
          </select>
        </label>
      )}
    </Card>
  );
};

export default QuickPick;
