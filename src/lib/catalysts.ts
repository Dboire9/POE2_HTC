// What each catalyst is called in the game, by the tag it makes likelier (RePoE's item texts, read 2026-12-25). The
// solver knows a catalyst by its tag (markovCatalyst.ts); the player looks for it by name.

import { catalystKey } from '../../packages/optimizer/src/cost.ts';
import { CATALYST_TAGS, type CatalystTag } from '../../packages/optimizer/src/markovCatalyst.ts';

const NAMES: Readonly<Record<CatalystTag, string>> = {
  life: 'Flesh Catalyst', mana: 'Neural Catalyst', defences: 'Carapace Catalyst', physical: 'Uul-Netol’s Catalyst',
  fire: 'Xoph’s Catalyst', cold: 'Tul’s Catalyst', lightning: 'Esh’s Catalyst', chaos: 'Chayula’s Catalyst',
  attack: 'Reaver Catalyst', caster: 'Sibilant Catalyst', speed: 'Skittering Catalyst', attribute: 'Adaptive Catalyst',
  minion: 'Necrotic Catalyst',
};

export const catalystName = (tag: CatalystTag): string => NAMES[tag];

/** Every sheet key a catalyst is priced under. */
export const CATALYST_KEYS: readonly string[] = CATALYST_TAGS.map(catalystKey);

/** The catalyst behind a sheet key, or undefined for any other key. */
export const catalystOfKey = (key: string): string | undefined => {
  const tag = CATALYST_TAGS.find((t) => catalystKey(t) === key);
  return tag === undefined ? undefined : NAMES[tag];
};
