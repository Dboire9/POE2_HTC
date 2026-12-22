import React, { useRef, useState } from 'react';
import { Card } from '../../components/ui/card';
import { Chip } from '../../components/ui/chip';
import { SideTag, SourceTag } from '../../components/ui/tags';
import type { EngineMod } from '../../lib/engine';
import { modTextAtTier } from '../../lib/engineMap';
import { importToItem } from '../../lib/importItem';
import BaseSelect, { BaseOddsHint, baseWords } from './BaseSelect';
import LevelInput from './LevelInput';
import ModPicker from './ModPicker';
import PasteItem from './PasteItem';
import { FOCUS_RING, selectCls } from './ui';
import type { ItemCraft } from './useItemCraft';

type Side = 'prefix' | 'suffix';
const SIDES: readonly { readonly side: Side; readonly label: string }[] = [
  { side: 'prefix', label: 'Prefix' }, { side: 'suffix', label: 'Suffix' },
];
const ICON = 'grid h-10 w-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent sm:h-8 sm:w-8';
const CHOICE = 'flex min-h-10 items-center gap-2 text-sm sm:min-h-8';
const LINK = `${FOCUS_RING} min-h-10 shrink-0 px-1 text-sm underline underline-offset-4 sm:min-h-8`;

/** The tier a modifier is rolled at, with the values it rolls: what the item has, not what is asked for. */
function rolledWords(t: EngineMod['tiers'][number]): string {
  const head = t.display === 1 ? 'best tier' : `tier ${t.display}`;
  const values = t.values.join(', ') || t.range;
  return values ? `${head} · ${values}` : head;
}

/** One modifier on the item: its words, what it is, the tier it is rolled at, and ⋯ for the two marks. */
const ItemModRow: React.FC<{
  it: ItemCraft; mod: EngineMod; helpFractured: boolean; helpDesecrated: boolean;
  /** Taking a modifier off the item is editing it by hand: offered while Change is open. */
  removable: boolean;
}> = ({ it, mod, helpFractured, helpDesecrated, removable }) => {
  const { level, heldTier, fracturedIds, desecratedIds, patchItemMod, toggleFractured, toggleDesecrated, dropItemMod } = it;
  const [open, setOpen] = useState(false);
  const menu = `item-choices-${mod.id}`;
  const tier = heldTier.get(mod.id) ?? 1;
  const isFractured = fracturedIds.has(mod.id);
  // A desecrated-POOL mod could only have arrived by Desecration, so it is always flagged and there is
  // nothing to toggle; an ordinary one has to be told to us.
  const alwaysDesecrated = mod.source === 'desecrated';
  const isDesecrated = alwaysDesecrated || desecratedIds.has(mod.id);
  return (
    <li className={`rounded-md border px-2 py-1 ${isFractured ? 'border-good/50 bg-good/5' : 'border-border/60'}`}>
      <div className="flex items-start gap-1">
        <span className="min-w-0 flex-1 break-words py-1 text-base whitespace-pre-line">{modTextAtTier(mod, tier)}</span>
        <button
          type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={menu}
          aria-label={`More choices for ${mod.text} on your item`} className={`${ICON} ${FOCUS_RING}`}
        >
          <span aria-hidden="true">⋯</span>
        </button>
        {removable && (
          <button
            type="button" onClick={() => dropItemMod(mod.id)}
            aria-label={`Remove ${mod.text} from your item`} className={`${ICON} ${FOCUS_RING}`}
          >
            <span aria-hidden="true">✕</span>
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
        <SideTag side={mod.type} />
        {!alwaysDesecrated && <SourceTag source={mod.source} />}
        {(mod.source === 'perfect' || mod.source === 'alloy') && <Chip text="crafted" />}
        <select
          className={`${selectCls} h-10 max-w-full min-w-0 sm:h-8`}
          value={tier}
          onChange={(e) => patchItemMod(mod.id, Number(e.target.value))}
          aria-label={`Tier this mod is rolled at: ${mod.text}`}
        >
          {mod.tiers.filter((t) => t.ilvl <= level || t.display === tier).map((t) => (
            <option key={t.display} value={t.display}>{rolledWords(t)}</option>
          ))}
        </select>
        {isFractured && (helpFractured ? (
          <Chip text="fractured" tone="good" tip="About fractured mods">
            <p>
              Fractured modifiers are locked: the plan keeps them, never removes them, and they are left out of
              what an Annulment, a Chaos Orb or an Essence can randomly remove, so those odds go up.
            </p>
            <p>
              Mark every one your item has: a Fracturing Orb locks one modifier, a Forgemark reveal can lock
              several.
            </p>
          </Chip>
        ) : <Chip text="fractured" tone="good" />)}
        {isDesecrated && (helpDesecrated ? (
          <Chip text="desecrated" tip="About desecrated modifiers">
            <p>
              A Desecration flags the modifier it placed, whether that modifier came from the desecrated pool or
              is an ordinary one. While the flag is on the item the Well of Souls won’t touch it again, so
              removing that modifier is what lets you desecrate a second time.
            </p>
            <p>
              It takes a slot and a family like any other modifier. In <strong>Odds of one orb</strong>, pick it
              as the one to remove to see <strong>Orb of Annulment + Omen of Light</strong>, which removes it for
              certain: a plain Annulment only hits it 1-in-N at random.
            </p>
          </Chip>
        ) : <Chip text="desecrated" />)}
      </div>
      <div id={menu} hidden={!open} className={open ? 'mt-1 border-t border-border pt-1' : 'hidden'}>
        {open && (
          <>
            <label className={CHOICE}>
              <input
                type="checkbox" checked={isFractured} onChange={() => toggleFractured(mod.id)}
                className="h-4 w-4 accent-primary" aria-label={`Fractured (locked on the item): ${mod.text}`}
              />
              <span>Fractured (locked on the item)</span>
            </label>
            {!alwaysDesecrated && (
              <label className={CHOICE}>
                <input
                  type="checkbox" checked={isDesecrated} onChange={() => toggleDesecrated(mod.id)}
                  className="h-4 w-4 accent-primary" aria-label={`Placed by a Desecration: ${mod.text}`}
                />
                <span>Placed by a Desecration</span>
              </label>
            )}
          </>
        )}
      </div>
    </li>
  );
};

/** The base, item level and rarity, and the two pickers that put a modifier on the item by hand. */
const ByHand: React.FC<{ it: ItemCraft }> = ({ it }) => {
  const { engine, bases, baseId, changeBase, level, setLevel, rarity, setRarity, pool, onItem, capOf, itemBlock, addItemMod, item } = it;
  const [picking, setPicking] = useState<Side | null>(null);
  const toggles = useRef<Partial<Record<Side, HTMLButtonElement | null>>>({});
  const close = (side: Side) => { setPicking(null); toggles.current[side]?.focus(); };
  const lists = {
    prefixes: pool.prefixes.filter((m) => !onItem.has(m.id)),
    suffixes: pool.suffixes.filter((m) => !onItem.has(m.id)),
  };
  const held = (side: Side): number => (side === 'prefix' ? item.prefixes.length : item.suffixes.length);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <BaseSelect bases={bases} value={baseId} onChange={changeBase} />
        <LevelInput level={level} onLevel={setLevel} />
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">Rarity</span>
          <select className={`${selectCls} h-9`} value={rarity} onChange={(e) => setRarity(e.target.value as 'magic' | 'rare')}>
            <option value="rare">Rare (3 + 3)</option>
            <option value="magic">Magic (1 + 1)</option>
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {SIDES.map(({ side, label }) => (
          <button
            key={side} type="button" ref={(el) => { toggles.current[side] = el; }}
            aria-expanded={picking === side}
            aria-label={`${label} ${held(side)} of ${capOf(side)} on your item`}
            onClick={() => setPicking(picking === side ? null : side)}
            className={`flex min-h-10 flex-wrap items-center justify-center gap-x-2 rounded-md border px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              picking === side ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent/50'}`}
          >
            <span aria-hidden="true">+</span>
            <span>{label}</span>{' '}
            <span className="font-normal text-muted-foreground">{`${held(side)} of ${capOf(side)}`}</span>
          </button>
        ))}
      </div>
      {picking !== null && (
        <ModPicker
          key={`${baseId}-${picking}`} data={engine?.data} lists={lists} side={picking} level={level} blockFor={itemBlock}
          onAdd={(mod, tier) => { addItemMod(mod, tier); close(picking); }}
          onClose={() => close(picking)}
          full={held(picking) < capOf(picking) ? null
            : `${picking === 'prefix' ? 'Prefixes' : 'Suffixes'} are full: remove one to pick another.`}
          intro={<p className="text-xs text-muted-foreground">What is on your item now.</p>}
        />
      )}
    </div>
  );
};

/**
 * The item you hold: a box to paste it into, then one line for it and its modifiers as rows. Everything that
 * can be set by hand stays behind Change (base, level, rarity, more modifiers) and each row's ⋯.
 */
const YourItemCard: React.FC<{ it: ItemCraft }> = ({ it }) => {
  const { engine, bases, baseId, level, rarity, itemMods, target, byHand, setByHand } = it;
  // Open while the item has no modifier, until the player says otherwise.
  const [change, setChange] = useState<boolean | null>(null);
  const changing = change ?? itemMods.length === 0;
  const empty = !byHand && itemMods.length === 0 && target.length === 0;
  const first = (test: (m: EngineMod) => boolean): string | undefined => itemMods.find(test)?.id;
  const firstFractured = first((m) => it.fracturedIds.has(m.id));
  const firstDesecrated = first((m) => m.source === 'desecrated' || it.desecratedIds.has(m.id));
  // Its own "change" state is dropped with a paste: the pasted item arrives closed, on one line.
  const apply: typeof importToItem = (pasted) => { importToItem(pasted); setByHand(true); setChange(null); };
  return (
    <Card className="space-y-3 p-3 sm:p-4">
      <h3 className="text-base font-semibold">Your item</h3>
      {empty ? (
        <>
          {engine && <PasteItem data={engine.data} onApply={apply} bare />}
          <button type="button" className={LINK} onClick={() => { setByHand(true); setChange(true); }}>
            or build it by hand
          </button>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-base">
                <span>{`${baseWords(bases, baseId)}, item level ${level}, ${rarity === 'magic' ? 'Magic' : 'Rare'}`}</span>
              </p>
              <BaseOddsHint bases={bases} value={baseId} inline />
            </div>
            <button
              type="button" aria-expanded={changing} aria-label="Change your item" className={LINK}
              onClick={() => setChange(!changing)}
            >
              Change
            </button>
          </div>
          {changing && <ByHand it={it} />}
          {itemMods.length > 0 && (
            <ul className="space-y-2" aria-label="Modifiers on your item">
              {itemMods.map((m) => (
                <ItemModRow
                  key={m.id} it={it} mod={m} removable={changing}
                  helpFractured={m.id === firstFractured} helpDesecrated={m.id === firstDesecrated}
                />
              ))}
            </ul>
          )}
          {engine && <PasteItem data={engine.data} onApply={apply} label="Paste another" />}
        </>
      )}
    </Card>
  );
};

export default YourItemCard;
