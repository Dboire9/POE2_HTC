// A counted craft as a link that opens it on the site, for the page `npm run craft-counts` writes.
//
// IT IS THE SITE'S OWN SHARE LINK (`encodeWorkspace`): a second spelling of that format would drift from the one the
// site reads. The totals hold what was wanted, not everything that was set, so a link is that craft on the defaults:
// currency left out, a base cost, a budget and free places are not in it.

import { isEssenceMod } from '../../packages/engine/src/probability.ts';
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { Craft } from './craftCountsReport.ts';
import { defaultWorkspace, encodeWorkspace } from './workspace.ts';

const SITE = 'https://poe2htc.com/';

/** The highest item level of a band: every tier that could be asked for in it can roll there. */
const LEVEL_OF: Readonly<Record<string, number>> = { '75-81': 81, '65-74': 74, 'under 65': 64 };

/** The runes a craft cannot do without: the one that adds a modifier it names, a fourth suffix, a second crafted one. */
function runesFor(data: PatchData, c: Craft): string[] {
  // What is wanted, and what an item held has: either can be more than an item without the rune holds.
  const items = [c.slots.map((s) => data.mods.get(s[0]!.id)!), (c.held?.mods ?? []).map((m) => data.mods.get(m.id)!)];
  return [...new Set([
    ...[...c.slots.flat(), ...(c.held?.mods ?? [])].flatMap((m) => data.mods.get(m.id)!.rune ?? []),
    ...(items.some((mods) => mods.filter((m) => m.type === 'suffix').length > 3) ? ['serles-triumph'] : []),
    ...(items.some((mods) => mods.filter(isEssenceMod).length > 1) ? ['astrids-creativity'] : []),
  ])];
}

/**
 * The craft on *Plan from scratch*, or on *I have an item* with the item it was asked about. One counted before 2026-12-27
 * did not say what that item had, and opens from scratch. A share link does not say that a bone put a modifier there: the
 * page's own words do. A link cannot carry a tablet craft, so one of those opens the Tablets tab alone.
 */
export function craftLink(data: PatchData, c: Craft): string {
  const at = defaultWorkspace();
  if (c.tab === 'tablets') return `${SITE}?s=${encodeWorkspace({ ...at, mode: 'tablets' })}`;
  const targets = c.slots.flatMap((s, i) => s.map((m) => ({ modId: m.id, tierDisplay: m.tier, ...(s.length > 1 ? { slot: i } : {}) })));
  const level = LEVEL_OF[c.band ?? ''] ?? at.lab.level;
  const runes = runesFor(data, c);
  if (c.held) {
    const on = (side: 'prefix' | 'suffix') => c.held!.mods.filter((m) => m.side === side)
      .map((m) => ({ modId: m.id, tierDisplay: m.tier, ...(m.fractured ? { fractured: true } : {}) }));
    const item = { ...at.item, baseId: c.base, level, rarity: c.held.rarity === 'magic' ? 'magic' as const : 'rare' as const, prefixes: on('prefix'), suffixes: on('suffix'), target: targets, runes };
    return `${SITE}?s=${encodeWorkspace({ ...at, mode: 'item', item })}`;
  }
  return `${SITE}?s=${encodeWorkspace({ ...at, lab: { ...at.lab, baseId: c.base, level, targets, runes } })}`;
}
