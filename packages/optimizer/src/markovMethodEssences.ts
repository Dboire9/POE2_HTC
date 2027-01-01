// "Check my method" and the two Essences whose own modifier nobody asked for: the Essence of the Abyss, played for its Mark
// (markovActions.ts `markOutcomes`), and the regular Essence that only fills a free place (essenceFillers.ts).
//
// ON THE MARK THERE IS ONE MOVE, a Preserved bone, which takes it off. So a rule that says Desecration says that one there.
// Until 2027-01-01 no rule could name either Essence, and the best plan of about half the crafts from white could not be written
// as rules because of the first: `specOf` had nothing to call it, and the screen blamed items that read alike.

import { isEssenceMod } from '../../engine/src/probability.ts';
import type { McAction } from './markovActions.ts';
import type { McProblem } from './markovProblem.ts';
import type { McState } from './markovState.ts';
import { has, hasDesecrated, representative } from './markovState.ts';

type Side = 'prefix' | 'suffix';

export type OddEssenceSpec =
  /** An Essence of the Abyss, and with `side` the Omen of Crystallisation that says what it takes off. */
  | { readonly currency: 'abyss'; readonly side?: Side }
  /** The cheapest regular Essence that gives a modifier on this side, for a place left free. */
  | { readonly currency: 'filler'; readonly side: Side };

export type OddEssenceWhy =
  /** No Essence of the Abyss in this craft: not priced, not allowed, above the item's level, or no bone to follow it. */
  | 'no-abyss'
  /** The Mark is on the item, where the solve plays a Preserved bone and nothing else. */
  | 'on-the-mark'
  /** An item holds one modifier an Essence gave. */
  | 'already-crafted'
  /** No place on that side is left free in this craft, or no Essence can fill it. */
  | 'no-filler'
  /** It would not finish the item, or something unwanted is on that side already. */
  | 'filler-not-here';

export function oddEssenceAction(p: McProblem, m: OddEssenceSpec): McAction | { readonly why: OddEssenceWhy } {
  if (m.currency === 'abyss') {
    return p.mark ? { currency: 'perfect-essence', target: p.mark.id, ...(m.side ? { side: m.side } : {}), mark: true } : { why: 'no-abyss' };
  }
  const filler = p.fillers?.[m.side];
  return filler ? { currency: 'essence', ...filler, filler: m.side } : { why: 'no-filler' };
}

/** The spec for either Essence; undefined for any other move. */
export function oddEssenceSpec(a: McAction): OddEssenceSpec | undefined {
  if (a.currency === 'perfect-essence' && a.mark) return { currency: 'abyss', ...(a.side ? { side: a.side } : {}) };
  return a.currency === 'essence' && a.filler ? { currency: 'filler', side: a.filler } : undefined;
}

/** Why either Essence has no move on a Rare (the Abyss) or a Magic item (the filler) that does not carry the Mark. */
export function whyNoOddEssence(p: McProblem, st: McState, a: McAction, held: boolean): OddEssenceWhy | 'already-desecrated' | 'nothing-to-remove' | 'no-effect' | undefined {
  if (a.currency === 'essence' && a.filler) return 'filler-not-here';
  if (a.currency !== 'perfect-essence' || !a.mark) return undefined;
  if (!held) return 'nothing-to-remove';
  if (hasDesecrated(st)) return 'already-desecrated';
  return p.list.some((t, i) => has(st.present, i) && isEssenceMod(representative(t))) ? 'already-crafted' : 'no-effect';
}
