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
  const mods = c.slots.map((s) => data.mods.get(s[0]!.id)!);
  return [...new Set([
    ...c.slots.flat().flatMap((m) => data.mods.get(m.id)!.rune ?? []),
    ...(mods.filter((m) => m.type === 'suffix').length > 3 ? ['serles-triumph'] : []),
    ...(mods.filter(isEssenceMod).length > 1 ? ['astrids-creativity'] : []),
  ])];
}

/**
 * The craft on *Plan from scratch*. One asked about an item already held opens there too: the totals do not say what
 * that item held. A link cannot carry a tablet craft, so one of those opens the Tablets tab alone.
 */
export function craftLink(data: PatchData, c: Craft): string {
  const at = defaultWorkspace();
  if (c.tab === 'tablets') return `${SITE}?s=${encodeWorkspace({ ...at, mode: 'tablets' })}`;
  const targets = c.slots.flatMap((s, i) => s.map((m) => ({ modId: m.id, tierDisplay: m.tier, ...(s.length > 1 ? { slot: i } : {}) })));
  return `${SITE}?s=${encodeWorkspace({ ...at, lab: { ...at.lab, baseId: c.base, level: LEVEL_OF[c.band ?? ''] ?? at.lab.level, targets, runes: runesFor(data, c) } })}`;
}
