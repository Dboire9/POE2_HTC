import React from 'react';
import { toast } from 'sonner';
import type { PatchData } from '../../../packages/engine/src/types.ts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Chip } from '../../components/ui/chip';
import { InfoTip } from '../../components/ui/info-tip';
import { TONE_TEXT } from '../../components/ui/tones';
import type { ImportedItem } from '../../lib/engineTypes';
import {
  closestWanted, forgetWanted, MAX_WANTED, saveWanted, standingOf, useWanted, wantedFrom, wantedIn, wantedKey,
  type Standing, type WantedItem, type WantedPlace,
} from '../../lib/wantedItems';
import { baseWords } from './BaseSelect';
import { FOCUS_RING } from './ui';
import type { ItemCraft } from './useItemCraft';

// The items a player would like to own (`wantedItems.ts`): saved once from a gear tab or a pasted item, then every drop pasted
// on "I have an item" is held against them, and one press plans it (a player's idea, 2026-12-30).

/** Save what a target names. It says so once saved, and a second press would change nothing. */
export const SaveWanted: React.FC<{ wanted: WantedItem; className?: string }> = ({ wanted, className }) => {
  const list = useWanted();
  const saved = list.some((w) => wantedKey(w) === wantedKey(wanted));
  const full = !saved && list.length >= MAX_WANTED;
  return (
    <Button
      variant="outline" size="sm" className={`min-h-10 sm:min-h-8 ${className ?? ''}`} disabled={saved || full || wanted.targets.length === 0}
      onClick={() => {
        saveWanted(wanted);
        toast.success('Saved to your wanted items', { description: 'Paste what drops on “I have an item” to see how close it is.' });
      }}
    >
      {saved ? 'In your wanted items' : full ? `Wanted items are full (${MAX_WANTED})` : 'Save as a wanted item'}
    </Button>
  );
};

const PLACE: Record<WantedPlace['state'], { readonly sign: string; readonly tone: string; readonly says: string }> = {
  have: { sign: '✓', tone: TONE_TEXT.good, says: 'on it' },
  reroll: { sign: '↻', tone: TONE_TEXT.bad, says: 'needs a better tier' },
  add: { sign: '+', tone: TONE_TEXT.neutral, says: 'to add' },
};

/** The modifiers of a wanted item, each marked as there, too low, or to add. `plain`: nothing to compare with. */
const Places: React.FC<{ standing: Standing; plain?: boolean }> = ({ standing, plain = false }) => (
  <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm">
    {standing.places.map((p, i) => {
      const { sign, tone, says } = PLACE[p.state];
      return (
        <li key={`${i}-${p.words}`} className={plain ? '' : tone}>
          {!plain && <span aria-hidden="true">{`${sign} `}</span>}
          <span>{p.words}</span>
          {!plain && (p.state === 'reroll' ? <span>{` (${says})`}</span> : <span className="sr-only">{` (${says})`}</span>)}
        </li>
      );
    })}
  </ul>
);

const HowClose: React.FC<{ standing: Standing }> = ({ standing }) => (
  <>
    <Chip text={`${standing.have} of ${standing.places.length} on it`} tone={standing.have > 0 ? 'good' : 'neutral'} />
    {standing.needsLevel !== undefined && <Chip text={`needs item level ${standing.needsLevel}`} tone="bad" />}
  </>
);
const nameOf = (s: Standing): string => s.places.map((p) => p.words).join(', ');

/** Under a pasted item: the wanted items of its base, the closest first, each one press from its plan. */
export const PastedAgainstWanted: React.FC<{
  data: PatchData;
  item: ImportedItem;
  /** Why it cannot be planned yet, or null: a line left off would plan another item. */
  waits: string | null;
  onCraft: (wanted: WantedItem, item: ImportedItem) => void;
}> = ({ data, item, waits, onCraft }) => {
  const close = closestWanted(wantedIn(useWanted(), data), item, data);
  return (
    <div className="space-y-2 border-t border-border pt-2">
      {close.length > 0 && (
        <div role="group" aria-label="Your wanted items for this base" className="space-y-2">
          <p className="text-sm font-semibold">Your wanted items for this base</p>
          {waits !== null && <p className="text-xs text-info">{waits}</p>}
          <ul className="space-y-2">
            {close.map(({ key, wanted, standing }) => (
              <li key={key} className="space-y-1 rounded-md border border-border px-2 py-1.5">
                <Places standing={standing} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-1.5"><HowClose standing={standing} /></span>
                  <Button
                    size="sm" variant="outline" className="min-h-10 sm:min-h-8" disabled={waits !== null}
                    aria-label={`Craft it: ${nameOf(standing)}`} onClick={() => onCraft(wanted, item)}
                  >
                    Craft it
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* A line left off would be a modifier missing from the wanted item. */}
      {waits === null && <SaveWanted wanted={wantedFrom(item)} />}
    </div>
  );
};

/** Every wanted item, those of the item on the tab first: how close it is, its plan in one press, and off the list. */
export const WantedItemsCard: React.FC<{ it: ItemCraft }> = ({ it }) => {
  const { engine, bases, item, itemMods, craftWanted, computing } = it;
  const list = useWanted();
  if (!engine) return null;
  const live = wantedIn(list, engine.data);
  const held = itemMods.length > 0;
  const here = closestWanted(live, item, engine.data);
  const rest = live.filter((w) => w.wanted.baseId !== item.baseId)
    .map((w) => ({ ...w, standing: standingOf(w.wanted, null, engine.data) }));
  return (
    <Card className="space-y-2 p-3 sm:p-4">
      <h3 aria-label="Wanted items" className="flex items-center gap-1.5 text-base font-semibold">
        <span>Wanted items</span>
        <InfoTip label="About wanted items">
          Save the items you would like to own. Paste what drops, and the ones for that base show how many of their modifiers it
          already has. The list stays in this browser: clearing its data removes it.
        </InfoTip>
      </h3>
      {live.length === 0 && (
        <p className="text-sm text-muted-foreground">Save an item you want, then paste your drops to see how close they are.</p>
      )}
      {live.length > 0 && (
        <ul className="space-y-2" aria-label="Your wanted items">
          {[...here, ...rest].map(({ key, wanted, standing }) => {
            const compared = held && wanted.baseId === item.baseId;
            return (
              <li key={key} className="space-y-1 rounded-md border border-border px-2 py-1.5">
                <div className="flex items-start gap-1">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted-foreground">{baseWords(bases, wanted.baseId)}</p>
                    <Places standing={standing} plain={!compared} />
                  </div>
                  <button
                    type="button" onClick={() => forgetWanted(key)} aria-label={`Remove from your wanted items: ${nameOf(standing)}`}
                    className={`grid h-10 w-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent sm:h-8 sm:w-8 ${FOCUS_RING}`}
                  >
                    <span aria-hidden="true">✕</span>
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-1.5">{compared && <HowClose standing={standing} />}</span>
                  <Button
                    size="sm" variant="outline" className="min-h-10 sm:min-h-8" disabled={computing}
                    aria-label={`${compared ? 'Craft it' : 'Open'}: ${nameOf(standing)}`} onClick={() => craftWanted(wanted, undefined, compared)}
                  >
                    {compared ? 'Craft it' : 'Open'}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
};
