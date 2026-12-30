import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { act, renderHook } from '@testing-library/react';
import {
  ALL_GROUPS, CURRENCY_GROUPS, OMEN_GROUP, STORAGE_KEY, STRENGTH_GROUP,
  describeGroup, getExclusions, setExclusions, toExcludedKeys, useExclusions,
  DEFAULT_EXCLUSIONS,
} from './currencyPrefs';
import { catalystKey, currencyKey } from '../../packages/optimizer/src/cost';
import { CATALYST_TAGS } from '../../packages/optimizer/src/markovCatalyst';

// The UI speaks in groups ("I don't have Chaos Orbs"); the planners speak in price-sheet keys. This is
// the translation, and a mistake in it is silent: the app would look like it excluded something while
// the planners happily kept using it.
describe('toExcludedKeys — group settings become price-sheet keys', () => {
  it('a marked group with no narrowing excludes all of it', () => {
    expect(toExcludedKeys({ chaos: { only: [] } }).sort())
      .toEqual(['chaos', 'chaos_greater', 'chaos_perfect']);
  });

  it('a narrowing excludes only the members named', () => {
    expect(toExcludedKeys({ chaos: { only: ['perfect'] } })).toEqual(['chaos_perfect']);
    expect(toExcludedKeys({ chaos: { only: ['greater', 'perfect'] } }).sort())
      .toEqual(['chaos_greater', 'chaos_perfect']);
  });

  // The agreed rule, and the reason the UI must state its effect in words: removing your last tick
  // does not narrow to nothing, it widens back to the whole group.
  it('narrowing down to nothing means the whole group again, not an empty exclusion', () => {
    expect(toExcludedKeys({ chaos: { only: [] } }).length).toBe(3);
  });

  it('a currency with no variants excludes its single key', () => {
    expect(toExcludedKeys({ annul: { only: [] } })).toEqual(['annul']);
  });

  /** Bones come in two grades priced apart. The whole row is both; a tick is just that one. An older
   *  build stored `{ desecrate: { only: [] } }`, which still reads as "no bones at all". */
  it('Desecration excludes both grades of bone, or only the one ticked', () => {
    expect(toExcludedKeys({ desecrate: { only: [] } }).sort()).toEqual(['desecrate', 'desecrate_ancient']);
    expect(toExcludedKeys({ desecrate: { only: ['ancient'] } })).toEqual(['desecrate_ancient']);
    expect(toExcludedKeys({ desecrate: { only: ['preserved'] } })).toEqual(['desecrate']);
  });

  it('the global strength row spans every family that has one, essences included', () => {
    expect(toExcludedKeys({ strengths: { only: ['perfect'] } }).sort()).toEqual([
      'augment_perfect', 'chaos_perfect', 'exalt_perfect', 'perfect_essence', 'regal_perfect',
      'transmute_perfect',
    ]);
    expect(toExcludedKeys({ strengths: { only: ['greater'] } }).sort()).toEqual([
      'augment_greater', 'chaos_greater', 'essence_greater', 'exalt_greater', 'regal_greater',
      'transmute_greater',
    ]);
  });

  /**
   * The bug this row shipped with: its keys were a hand-written list of five orb families, so Essences
   * — which carry `greater`/`perfect` members exactly like the orbs — were never in it, and a row
   * labelled "any type" quietly meant five of the six. A user could tick Perfect at the top, be told
   * every Perfect was excluded, and still get a Perfect Essence in their plan.
   *
   * So the assertion is not "the list is right" (a literal list can be re-broken with the code) but
   * "the shortcut and the rows agree": whatever you can reach by ticking Greater family-by-family
   * must be exactly what ticking Greater once reaches. Re-hardcode the list and this goes red.
   */
  it('reaches exactly what ticking the same member row-by-row would', () => {
    for (const memberId of ['greater', 'perfect'] as const) {
      const viaShortcut = toExcludedKeys({ strengths: { only: [memberId] } }).sort();
      const viaRows = [...new Set(
        CURRENCY_GROUPS.flatMap((g) => g.members.filter((m) => m.id === memberId).flatMap((m) => m.keys)),
      )].sort();
      expect(viaRows.length, `no family declares a '${memberId}' member`).toBeGreaterThan(1);
      expect(viaShortcut).toEqual(viaRows);
    }
  });

  // Omens have no strengths — "Omen of Greater Exaltation" is its own currency, not a Greater version
  // of one — and the label promises orbs and essences. Sweeping omens in would silently exclude a
  // ~4300ex currency the user never mentioned.
  it('leaves omens alone, including the one with Greater in its name', () => {
    const keys = toExcludedKeys({ strengths: { only: ['greater'] } });
    expect(keys).not.toContain('OmenofGreaterExaltation');
    expect(keys.some((k) => k.startsWith('Omen'))).toBe(false);
  });

  it('unions overlapping rows without duplicating', () => {
    const keys = toExcludedKeys({ strengths: { only: ['perfect'] }, chaos: { only: ['perfect'] } });
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('chaos_perfect');
  });

  it('excludes every omen when the omen row is marked', () => {
    // Derived from the group rather than pinned to a count: the number changed 13 -> 14 the day
    // Whittling became priceable, and a hard-coded 14 would just move the same chore one omen along.
    expect(toExcludedKeys({ omens: { only: [] } })).toHaveLength(OMEN_GROUP.members.length);
    expect(toExcludedKeys({ omens: { only: [] } })).toContain('OmenofWhittling');
  });

  it('nothing is excluded by default — no hidden state', () => {
    // Whittling was briefly default-excluded with a pinned toggle; both were removed. A currency
    // silently excluded with NO visible control is hidden state: the app would refuse a route and
    // nothing on screen would say why. See DEFAULT_EXCLUSIONS for the full reasoning.
    expect(toExcludedKeys(DEFAULT_EXCLUSIONS)).toEqual([]);
  });

  it('nothing marked excludes nothing', () => {
    expect(toExcludedKeys({})).toEqual([]);
  });

  // Saved settings outlive the build that wrote them; a removed group must not throw at a returning user.
  it('ignores a group id it no longer knows', () => {
    expect(toExcludedKeys({ someRemovedGroup: { only: [] } })).toEqual([]);
  });

  // Every key produced must be one the price sheet — and therefore the planners — actually use.
  /**
   * What this really guards is TYPOS: a key the UI emits that nothing will ever match excludes
   * nothing, silently. The shipped sheet was the proxy for "a key the model knows", and a league
   * start broke the proxy — `OmenofWhittling` vanished from poe.ninja's Ritual feed for Forbidden
   * Rites (0 of 19 lines), so a correct key read as a typo.
   *
   * An omen the market has not priced is not a typo, and it is not a hazard either: `withOmen`
   * (levers.ts) declines to offer an omen with no price precisely so a missing key cannot come back
   * free. So the reference is the ENGINE — a key it names in `cost.ts` is real whatever the market
   * did this week — read from source rather than imported, because `tools/refresh/prices.mjs` calls
   * `main()` at the top level and importing it would run the whole refresh.
   */
  // Erasure was priced from 2026-12-10 and played nowhere, so nobody saw it had no switch; the day it was played it needed one.
  it('has a switch for every omen the sheet prices', () => {
    const sheet = JSON.parse(readFileSync(`${SHIPPED_PATCH_DIR}/prices.json`, 'utf8')) as { omens: Record<string, number> };
    const switches = new Set(OMEN_GROUP.members.flatMap((m) => m.keys));
    expect(Object.keys(sheet.omens).filter((id) => !switches.has(id))).toEqual([]);
  });

  it('only ever emits keys the price model knows', () => {
    const sheet = JSON.parse(readFileSync(`${SHIPPED_PATCH_DIR}/prices.json`, 'utf8')) as { prices: Record<string, number>; omens?: Record<string, number> };
    const engineSource = readFileSync(
      join(__dirname, '../../packages/optimizer/src/cost.ts'), 'utf8',
    );
    // The orb strengths come from the engine's own key function, not from what today's sheet lists: a
    // new league's first hours carry no Perfect orb (2026-12-12), and `exalt_perfect` is no typo then.
    const strengthKeys = ['transmute', 'augment', 'regal', 'exalt', 'chaos'].flatMap((currency) =>
      (['greater', 'perfect'] as const).map((tier) =>
        currencyKey({ currency: currency as 'chaos', tier })));
    // Likewise the catalysts: a feed that lists twelve of them one day must not hold back the prices.
    const catalystKeys = CATALYST_TAGS.map(catalystKey);
    const known = new Set([...Object.keys(sheet.prices), ...Object.keys(sheet.omens ?? {}), ...strengthKeys, ...catalystKeys]);
    const everything = Object.fromEntries(ALL_GROUPS.map((g) => [g.id, { only: [] }]));
    for (const key of toExcludedKeys(everything)) {
      const real = known.has(key) || engineSource.includes(`'${key}'`);
      expect(real, `${key} is in neither prices.json nor cost.ts — typo?`).toBe(true);
    }
  });
});

describe('describeGroup — the UI must state the effect, since the rule is non-monotone', () => {
  it('says "all" when the group is marked without narrowing', () => {
    expect(describeGroup(OMEN_GROUP, [])).toMatch(/excluding all omens/i);
  });

  it('names the members when narrowed', () => {
    expect(describeGroup(STRENGTH_GROUP, ['perfect'])).toBe('excluding only Perfect');
  });

  it('says "all" for a group that has no members to narrow', () => {
    const annul = CURRENCY_GROUPS.find((g) => g.id === 'annul')!;
    expect(describeGroup(annul, [])).toMatch(/excluding all/i);
  });
});

describe('persistence', () => {
  beforeEach(() => {
    localStorage.clear();
    setExclusions({});
  });

  it('round-trips through localStorage', () => {
    setExclusions({ omens: { only: [] } });
    expect(getExclusions()).toEqual({ omens: { only: [] } });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ omens: { only: [] } });
  });

  // Both planners must run under identical rules, and the two tabs are separate component trees that
  // mount and unmount — so a component reading the store has to be told when another one changes it.
  // A stale copy in one tab is the sort of silent divergence that let the D8 pricing bug hide.
  it('re-renders every subscriber when the setting changes anywhere', () => {
    const { result } = renderHook(() => useExclusions());
    expect(result.current).toEqual({});

    act(() => setExclusions({ chaos: { only: ['perfect'] } }));
    expect(result.current).toEqual({ chaos: { only: ['perfect'] } });

    act(() => setExclusions({}));
    expect(result.current).toEqual({});
  });

  // main.tsx wipes localStorage on a CACHE_VERSION bump to drop stale caches. A saved preference is
  // not a cache, and silently losing it would change the user's plans with no explanation — so the
  // key lives under a prefix that wipe preserves.
  it('is stored under the preserved prefs prefix', () => {
    expect(STORAGE_KEY.startsWith('poe2htc.')).toBe(true);
  });
});

describe('exclusions saved in another shape', () => {
  it('leave out what does not read, instead of failing every load', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ omens: null, chaos: {}, annul: { only: [3] }, exalt: { only: ['perfect'] } }));
    vi.resetModules();
    const fresh = await import('./currencyPrefs');
    expect(fresh.getExclusions()).toEqual({ exalt: { only: ['perfect'] } });
    localStorage.clear();
  });
});
