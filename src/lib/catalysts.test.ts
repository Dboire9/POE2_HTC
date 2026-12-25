import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { CATALYST_TAGS } from '../../packages/optimizer/src/markovCatalyst.ts';
import { CATALYST_KEYS, catalystName, catalystOfKey } from './catalysts.ts';
import { OMEN_GROUP, toExcludedKeys } from './currencyPrefs.ts';
import { actionLabel } from './engineMap.ts';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);

describe('catalysts on screen', () => {
  it('names a move by its orb, its catalyst and its omen', () => {
    expect(actionLabel(data, { currency: 'exalt', strength: 'greater', catalyst: 'minion' }))
      .toBe('Exalt (Greater, Necrotic Catalyst, Omen of Catalysing Exaltation)');
    expect(actionLabel(data, { currency: 'exalt', strength: 'base', catalyst: 'life' }))
      .toBe('Exalt (Flesh Catalyst, Omen of Catalysing Exaltation)');
  });

  it('gives each of the 13 a name of its own, and no other key one', () => {
    expect(new Set(CATALYST_TAGS.map(catalystName)).size).toBe(13);
    expect(catalystOfKey('catalyst_speed')).toBe('Skittering Catalyst');
    expect(catalystOfKey('exalt')).toBeUndefined();
  });

  it('can be left out, the catalysts or the omen', () => {
    expect(toExcludedKeys({ catalyst: { only: [] } }).sort()).toEqual([...CATALYST_KEYS].sort());
    expect(toExcludedKeys({ [OMEN_GROUP.id]: { only: ['catalysing'] } })).toEqual(['OmenofCatalysingExaltation']);
  });

  it('has a modifier to help on a Ring or an Amulet for every tag, spelt as the data spells it', () => {
    const tags = new Set([...data.mods.values()].filter((m) => /^(Rings|Amulets)\//.test(m.id)).flatMap((m) => [...m.tags]));
    for (const t of CATALYST_TAGS) expect(tags, t).toContain(t);
  });

  it('is fetched by the price script under the keys the planner reads', () => {
    const script = readFileSync(join(import.meta.dirname, '../../tools/refresh/prices.mjs'), 'utf8');
    const block = /const CATALYSTS = \{([\s\S]*?)\};/.exec(script)![1]!;
    expect([...block.matchAll(/(\w+): '/g)].map((m) => m[1]).sort()).toEqual([...CATALYST_TAGS].sort());
  });
});
