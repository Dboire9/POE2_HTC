import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { pricesForBase } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import type { ActionDef } from './markovActions.ts';
import { createActionSpace } from './markovActions.ts';
import { createForgemark } from './markovForgemark.ts';
import { createJunk } from './markovJunk.ts';
import type { Rolls } from './markovRoll.ts';
import { createRolls } from './markovRoll.ts';
import { resolveSiblings } from './markovSiblings.ts';
import type { ForgeTag, McState, McTarget } from './markovState.ts';
import { BRICK_KEY, BRICK_TAG, decodeState, encodeState, enumerateStates, forgedKey, keyOf, occupiedFamilies, sideIndexOf } from './markovState.ts';

const data = loadShippedPatch('data/patches/1.0.0');
const base = data.bases.get('Amulets')!;
const position = (id: string): McTarget => {
  const mod = data.mods.get(id)!;
  return { type: mod.type, mods: [{ mod, minIndex: mod.tiers.length - 2 }], fractured: false };
};
const list = [position(base.pools.normal.prefixes[0]!), position(base.pools.normal.suffixes[0]!)];
const side = sideIndexOf(list);
const frozen = loadFrozenPrices();
const prices = pricesForBase({
  currency: { ...frozen.currency, catalyst_life: 1, exalt_perfect: 5, desecrate_ancient: 5 },
  omens: { ...frozen.omens, OmenofCatalysingExaltation: 1, OmenofSinistralExaltation: 1, OmenofDextralExaltation: 1 },
}, base);
// No restart, so a Rare item is one cleaned and rolled again, and a Magic one is not: their junk reads differently.
const params = {
  data, prices, level: 82, pools: base.pools, list, side, desecratable: true, bossTargetable: true, junkFamilies: true,
  limits: { prefixes: 3, suffixes: 3 }, siblings: resolveSiblings(data, base.pools, list, true), catalysts: { tags: ['life'] as const, times: 4, slotMasks: [1, 2] },
};
/** Every roll worked out afresh: nothing remembered, so nothing shared that should not be. */
const { limits: _limits, siblings, catalysts } = params;
const afresh: Rolls = (roll) => createRolls({
  data, pools: base.pools, level: 82, list, sameSide: siblings.sameSide, catalysts,
  junkTakesOut: createJunk(data, base.pools, 82, occupiedFamilies(3, 0, list)).takesOut,
})(roll);
const states = enumerateStates(2, side, true, ['magic', 'rare']).map(decodeState);
const plain = (defs: readonly ActionDef[]) => defs.map((d) => [JSON.stringify(d.action), [...d.dist]]);

describe('rolls worked out once and shared', () => {
  it('give every state exactly what it gets on its own', () => {
    const { actionsOf } = createActionSpace(params);
    expect(states.length).toBeGreaterThan(200);
    const alone = createActionSpace({ ...params, rolls: afresh });
    for (const s of states) expect(plain(actionsOf(s)), keyOf(s)).toEqual(plain(alone.actionsOf(s)));
  });

  it('give an item with a locked modifier exactly what it gets without the rolls of the items beside it', () => {
    const { actionsOf, rolls } = createActionSpace(params);
    for (const s of states) actionsOf(s); // every unforged roll is known
    const forge = (extra: object) => createForgemark({
      ...params, ...extra, grades: [], material: 'gold', twoMarks: { prefix: false, suffix: false },
    });
    for (const tag of [{ fp: 1, fjp: 0, fjs: 0 }, { fp: 2, fjp: 0, fjs: 0 }, { fp: 0, fjp: 1, fjs: 0 }, { fp: 0, fjp: 0, fjs: 2 }] satisfies ForgeTag[]) {
      const shared = forge({ rolls }).classOf(tag);
      const alone = forge({ rolls: afresh }).classOf(tag);
      const inside = states.filter((s) => s.rarity === 'rare' && (s.present & tag.fp) === tag.fp && (s.blocked & tag.fp) === 0
        && s.jp + tag.fjp <= 2 && s.js + tag.fjs <= 2);
      expect(inside.length).toBeGreaterThan(5);
      for (const s of inside) {
        const forged: McState = { ...s, forge: tag };
        expect(plain(shared.actionsOf(forged)), keyOf(forged)).toEqual(plain(alone.actionsOf(forged)));
      }
    }
  });
});

describe('a state read back from its key', () => {
  it('is the state that was written, forged or not', () => {
    for (const s of states) expect(decodeState(keyOf(s))).toEqual(s);
    const far: McState = { present: 4095, blocked: 1 << 20, jp: 10, js: 12, flagged: 14, rarity: 'normal' };
    expect(decodeState(keyOf(far))).toEqual(far);
    const tag: ForgeTag = { fp: 1027, fjp: 2, fjs: 10 };
    expect(decodeState(forgedKey(encodeState(1027, 4, 0, 1), tag))).toMatchObject({ present: 1027, blocked: 4, jp: 0, js: 1, forge: tag });
    expect(decodeState(BRICK_KEY).forge).toEqual(BRICK_TAG);
  });
});
