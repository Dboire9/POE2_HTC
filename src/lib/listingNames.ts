// What a market listing is called in the game, so a price typed beside it is the price of the right thing.

import type { ForgemarkMaterial, PatchData } from '../../packages/engine/src/types.ts';
import { essenceLevelOf } from '../../packages/optimizer/src/cost.ts';
import { catalystOfKey } from './catalysts.ts';
import { forgemarkName, omenLabel } from './engineMap.ts';

const ORB: Readonly<Record<string, string>> = {
  transmute: 'Orb of Transmutation', augment: 'Orb of Augmentation', regal: 'Regal Orb', exalt: 'Exalted Orb',
  alchemy: 'Orb of Alchemy', chaos: 'Chaos Orb', annul: 'Orb of Annulment', fracture: 'Fracturing Orb', divine: 'Divine Orb',
};

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The name of a listing (`listingOf`, packages/optimizer/src/ownPrices.ts): "Greater Regal Orb", "Preserved Jawbone". */
export function listingName(data: PatchData, listing: string): string {
  if (listing.startsWith('Omen')) return omenLabel(listing);
  const catalyst = catalystOfKey(listing);
  if (catalyst !== undefined) return catalyst;
  const essence = /^essence:([a-z]+):(.+)$/.exec(listing);
  if (essence) {
    const [, level = '', modId = ''] = essence;
    const tiers = data.mods.get(modId)?.tiers ?? [];
    // An Essence is bought by name, and an essence mod's tiers are its levels. An Alloy has one, with no level word.
    const named = tiers.find((t) => essenceLevelOf(t.name) === level) ?? (level === 'perfect' ? tiers[0] : undefined);
    return named?.name ?? `${level === 'normal' ? '' : `${cap(level)} `}Essence`;
  }
  const [head = listing, grade] = (listing.split(':')[1] ?? listing).split('_');
  if (listing.startsWith('bone:')) return `${grade === 'ancient' ? 'Ancient' : 'Preserved'} ${cap(head)}`;
  if (listing.startsWith('mark:')) {
    return forgemarkName(head as ForgemarkMaterial, grade === 'greater' || grade === 'perfect' ? grade : 'base');
  }
  const orb = ORB[head];
  return orb === undefined ? listing.replace(/_/g, ' ') : `${grade ? `${cap(grade)} ` : ''}${orb}`;
}
