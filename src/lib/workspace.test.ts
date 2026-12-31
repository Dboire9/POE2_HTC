import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { loadPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { PREFS_PREFIX } from './currencyPrefs';
import type { ItemModInput } from './engineTypes';
import {
  STORAGE_KEY, decodeWorkspace, defaultWorkspace, encodeWorkspace, getWorkspace, migrateWorkspace, renamedNote,
  setWorkspace, useField, type Workspace,
} from './workspace';

const data = loadPatch(SHIPPED_PATCH_DIR);
const wands = data.bases.get('Wands')!;
const P = wands.pools.normal.prefixes.slice(0, 3);
const S = wands.pools.normal.suffixes.slice(0, 2);

const filled = (): Workspace => ({
  mode: 'item',
  lab: {
    baseId: 'Wands', level: 79,
    targets: [{ modId: P[0]!, tierDisplay: 1 }, { modId: S[0]!, tierDisplay: 4 }],
    fractured: new Set([P[0]!]),
    pinned: new Set([S[0]!]),
    budget: '600',
    baseCost: '2.5',
    runes: ['astrids-creativity'],
    // No FREE SLOTS here on purpose: the version tests below strip the runes off this fixture and
    // assert it falls back to version 1, which a free slot would silently prevent.
    spare: { prefixes: 0, suffixes: 0 }, rareOnly: true, othersOk: false,
  },
  item: {
    baseId: 'Wands', level: 81, rarity: 'rare',
    prefixes: [{ modId: P[1]!, tierDisplay: 2, fractured: true }],
    suffixes: [{ modId: S[1]!, tierDisplay: 3 }],
    subMode: 'plan',
    target: [{ modId: P[2]!, tierDisplay: 1 }],
    runes: ['serles-triumph'],
    another: '120',
    spare: { prefixes: 0, suffixes: 0 }, rareOnly: true, othersOk: false,
  },
});

/** The wire object a payload carries, for the tests that care what was written rather than read. */
const wireOf = (payload: string): { v: number; l: { ru?: string[] }; i: { ru?: string[] } } => {
  const b64 = payload.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
};

describe('URL codec — a workspace survives the round trip', () => {
  it('preserves every field, including the Sets', () => {
    const before = filled();
    const out = decodeWorkspace(encodeWorkspace(before), data);
    expect(out).not.toBeNull();
    expect(out!.dropped).toEqual([]);
    expect(out!.workspace).toEqual(before);
    // toEqual compares Sets structurally; assert the type survived too, since the components call
    // `.has()` on these and an array would fail silently at runtime rather than in the diff.
    expect(out!.workspace.lab.fractured).toBeInstanceOf(Set);
  });

  it('keeps an empty workspace empty rather than inventing defaults', () => {
    const out = decodeWorkspace(encodeWorkspace(defaultWorkspace()), data);
    expect(out!.workspace).toEqual(defaultWorkspace());
  });

  // The prefix strip is what keeps a link short; it has to survive being put back.
  it('strips the base prefix from ids on the wire and restores it on the way out', () => {
    const payload = encodeWorkspace(filled());
    const b64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    expect(json).not.toContain('Wands/'); // …carried once as the base, never per mod
    expect(decodeWorkspace(payload, data)!.workspace.lab.targets[0]!.modId).toBe(P[0]);
  });

  it('produces a link short enough to paste for a full 6-mod craft', () => {
    const big = filled();
    const six = [...wands.pools.normal.prefixes.slice(0, 3), ...wands.pools.normal.suffixes.slice(0, 3)];
    const payload = encodeWorkspace({
      ...big,
      lab: { ...big.lab, targets: six.map((modId) => ({ modId, tierDisplay: 1 })) },
    });
    expect(payload.length).toBeLessThan(1500);
  });
});

describe('URL codec — socketed runes', () => {
  /**
   * A rune changes what the item may HOLD — a second crafted modifier, a fourth suffix — so a build
   * that ignored `ru` would not lose a detail: it would plan a craft the player never described. The
   * link says so in its version, exactly as slot alternatives do, and an old build refuses it.
   */
  it('marks a link that names a rune, and leaves every other link at version 1', () => {
    expect(wireOf(encodeWorkspace(filled())).v).toBe(3);
    const ws = filled();
    const none = { ...ws, lab: { ...ws.lab, runes: [] }, item: { ...ws.item, runes: [] } };
    expect(wireOf(encodeWorkspace(none)).v).toBe(1);
    // …and writes nothing at all for a craft with no runes, so those links keep their old bytes.
    expect(wireOf(encodeWorkspace(none)).l.ru).toBeUndefined();
  });

  it('carries each tab’s runes back', () => {
    const out = decodeWorkspace(encodeWorkspace(filled()), data)!;
    expect(out.workspace.lab.runes).toEqual(['astrids-creativity']);
    expect(out.workspace.item.runes).toEqual(['serles-triumph']);
  });

  /** A rune this build has never heard of is a real loss: the craft it describes allows something this
   *  one will not, so it is reported rather than quietly dropped into a stricter craft. */
  it('drops a rune it does not know, and reports it', () => {
    const ws = filled();
    const payload = encodeWorkspace({ ...ws, lab: { ...ws.lab, runes: ['astrids-creativity', 'rune-from-0-6'] } });
    const out = decodeWorkspace(payload, data)!;
    expect(out.dropped).toContain('rune-from-0-6');
    expect(out.workspace.lab.runes).toEqual(['astrids-creativity']);
  });
});

describe('URL codec — a link from another build must degrade, not crash', () => {
  // `resolveMod` THROWS on an unknown id, so an unvalidated link would take the planner down rather
  // than lose a mod. A data refresh renaming or removing a mod is the realistic way this happens.
  it('drops mods this build no longer knows, and reports them', () => {
    const ws = filled();
    const payload = encodeWorkspace({
      ...ws,
      lab: { ...ws.lab, targets: [...ws.lab.targets, { modId: 'Wands/NoSuchModAnyMore', tierDisplay: 1 }] },
    });
    const out = decodeWorkspace(payload, data)!;
    expect(out.dropped).toContain('Wands/NoSuchModAnyMore');
    expect(out.workspace.lab.targets.map((t) => t.modId)).not.toContain('Wands/NoSuchModAnyMore');
    expect(out.workspace.lab.targets).toHaveLength(2); // the real ones survived
  });

  // Dropped until 2026-12-30, so the link of a pasted item planned another item, one modifier short.
  it.each(['essence', 'perfect_essence'] as const)('keeps a modifier from an Essence the item already holds (%s)', (source) => {
    const ws = filled();
    const crafted = [...data.mods.values()].find((m) => m.source === source && m.id.startsWith('Wands/'))!;
    const side = crafted.type === 'prefix' ? 'prefixes' : 'suffixes';
    const item = { ...ws.item, [side]: [...ws.item[side], { modId: crafted.id, tierDisplay: 1 }] };
    const out = decodeWorkspace(encodeWorkspace({ ...ws, item }), data)!;
    expect(out.workspace.item).toEqual(item);
    expect(out.dropped).toEqual([]);
  });

  it('drops a base that no longer exists rather than planning against nothing', () => {
    const ws = filled();
    const payload = encodeWorkspace({ ...ws, lab: { ...ws.lab, baseId: 'Trebuchets' } });
    const out = decodeWorkspace(payload, data)!;
    expect(out.dropped).toContain('Trebuchets');
    expect(out.workspace.lab.baseId).toBe('');
  });

  it.each([
    ['not base64 at all', '!!!!'],
    ['truncated', encodeWorkspace(filled()).slice(0, 12)],
    ['valid base64, not JSON', btoa('hello there')],
    ['empty', ''],
  ])('returns null for a payload that is %s', (_label, payload) => {
    expect(decodeWorkspace(payload, data)).toBeNull();
  });

  /**
   * A link shared BEFORE a field existed must still open.
   *
   * `baseCost` was added to the wire after FORMAT 1 shipped, without bumping the version — bumping it
   * would have made every link anyone had already sent decode to null, which is a far worse trade for
   * one optional field. So the missing key has to read as "use the default" rather than as corruption.
   */
  it('opens a link written before the base price existed', () => {
    const b64 = encodeWorkspace(filled()).replace(/-/g, '+').replace(/_/g, '/');
    const wire = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
    expect(wire.l.bc).toBe('2.5'); // or the deletion below proves nothing
    delete wire.l.bc;
    const old = btoa(JSON.stringify(wire)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const out = decodeWorkspace(old, data);
    expect(out).not.toBeNull();
    expect(out!.workspace.lab.baseCost).toBe('');
    expect(out!.workspace.lab.budget).toBe('600'); // the rest of the link is untouched
  });

  /**
   * A shared link is UNTRUSTED INPUT — a public URL anyone can hand you or mistype.
   *
   * Only the JSON parse used to be guarded, so a payload that was valid base64 holding valid JSON of
   * the WRONG SHAPE threw from inside the mapping helpers. That throw landed in EngineLab's loading
   * `useEffect`, where React unmounts the tree: one malformed link white-screened the whole app.
   *
   * Every case below crashed before the fix. `decodeWorkspace` promises null for anything that is not
   * a workspace, and the call site already renders that as "That link could not be read".
   */
  it.each([
    ['a targets list that is not a list', { v: 1, m: 'p', l: { b: 'Wands', lv: 'abc', t: 'notarray' }, i: {} }],
    ['a null where a mod id belongs', { v: 1, m: 'p', l: { b: 'Wands', t: [[null, null]] }, i: { b: 'Wands', px: [[1, 2, 3]] } }],
    ['objects where [id, tier] pairs belong', { v: 1, m: 'p', l: { b: {}, lv: {}, t: [{}] }, i: { b: [], sx: [{}] } }],
    ['a wire with null sections', { v: 1, m: 'p', l: null, i: null }],
    ['JSON that is not an object at all', []],
  ])('returns null rather than throwing on %s', (_label, wire) => {
    const payload = btoa(JSON.stringify(wire)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(() => decodeWorkspace(payload, data)).not.toThrow();
    expect(decodeWorkspace(payload, data)).toBeNull();
  });

  /**
   * A link is not a form, so nothing stops it carrying a level the input control would refuse. `??`
   * only catches null and undefined, so 1e308 sailed through to the engine's tier gating.
   */
  it('refuses an item level a link has no business carrying', () => {
    const wire = { v: 1, m: 'p', l: { b: 'Wands', lv: 1e308, t: [] }, i: { b: 'Wands' } };
    const payload = btoa(JSON.stringify(wire)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const out = decodeWorkspace(payload, data);
    expect(out).not.toBeNull();
    expect(out!.workspace.lab.level).toBe(defaultWorkspace().lab.level);
  });

  // A future format must be refused outright: silently reading v2 with v1's rules would produce a
  // workspace that looks plausible and isn't.
  it('refuses a version it does not understand', () => {
    const wrong = btoa(JSON.stringify({ v: 99, m: 'p', l: {}, i: {} }))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(decodeWorkspace(wrong, data)).toBeNull();
  });
});

/**
 * The mirror of the malformed-shape table above, and the reason that table was not enough.
 *
 * Those cases THROW inside the decoder, so the try/catch converts them into a clean null. These do
 * not. `bg`, `bc` and a target's tier decode without complaint and escape into app state carrying the
 * WRONG TYPE, where they throw later: `budget.trim()` runs in EngineLab on every Compute, which is
 * the one thing a shared link exists for. A link carrying `bg: 5` therefore killed the app for
 * whoever opened it, and no try/catch anywhere could have caught it.
 *
 * `clampLevel` fixed `lv` and missed `bg`/`bc` sitting two lines below it. The `WireIn` type is what
 * stops the next field repeating that — these tests pin the behaviour, the type pins the habit.
 */
describe('URL codec — a link that decodes cleanly must not smuggle a wrong TYPE into app state', () => {
  const link = (wire: unknown): string =>
    btoa(JSON.stringify(wire)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const lab = (over: Record<string, unknown>): string =>
    link({
      v: 1, m: 'p',
      l: { b: 'Wands', lv: 79, t: [], f: [], p: [], bg: '', bc: '', ...over },
      i: { b: 'Wands' },
    });

  it.each([[5], [{}], [[]], [true], [1e308]])('holds budget to a string when the link carries %j', (bg) => {
    const out = decodeWorkspace(lab({ bg }), data);
    expect(out).not.toBeNull();
    expect(out!.workspace.lab.budget).toBe('');
    expect(() => out!.workspace.lab.budget.trim()).not.toThrow(); // what EngineLab does on Compute
  });

  it.each([[7], [{}], [[]], [true]])('holds baseCost to a string when the link carries %j', (bc) => {
    const out = decodeWorkspace(lab({ bc }), data);
    expect(out).not.toBeNull();
    expect(out!.workspace.lab.baseCost).toBe('');
    expect(() => out!.workspace.lab.baseCost.trim()).not.toThrow();
  });

  it.each([[7], [{}], [[]], [true]])('holds the price of another item to a string when the link carries %j', (an) => {
    const out = decodeWorkspace(link({
      v: 1, m: 'i', l: { b: 'Wands', lv: 79, t: [], f: [], p: [], bg: '', bc: '' }, i: { b: 'Wands', an },
    }), data);
    expect(out).not.toBeNull();
    expect(out!.workspace.item.baseId).toBe('Wands');
    expect(out!.workspace.item.another).toBe('');
  });

  it('writes the price of another item only when there is one, so older links read the same', () => {
    const f = filled();
    expect(wireOf(encodeWorkspace(f)).i).toHaveProperty('an', '120');
    expect(wireOf(encodeWorkspace({ ...f, item: { ...f.item, another: '' } })).i).not.toHaveProperty('an');
  });

  // The quieter failure of the two: a tier reaches `n - tierDisplay` in engineMap, and NaN passes
  // straight through the Math.min/Math.max that clamp the range — so a non-number plans a garbage
  // tier index instead of crashing. `null` is in here for a different reason: it arithmetics as 0,
  // which silently selects the WORST tier rather than the best one the player would have added.
  it.each([['abc'], [{}], [null], [true]])('falls back to the best tier when a target carries %j', (tier) => {
    const out = decodeWorkspace(lab({ t: [[P[0]!, tier]] }), data);
    expect(out).not.toBeNull();
    const t = out!.workspace.lab.targets[0]!;
    expect(t.tierDisplay).toBe(1);
    expect(Number.isNaN(5 - t.tierDisplay)).toBe(false); // engineMap's expression, verbatim
  });

  it('leaves a legitimate tier alone', () => {
    const out = decodeWorkspace(lab({ t: [[P[0]!, 4]] }), data);
    expect(out!.workspace.lab.targets[0]!.tierDisplay).toBe(4);
  });

  // A non-string base is corrupt, not a base this build LOST, so it must not land in `dropped` —
  // that list renders as "... no longer exists", which with an object in it reads
  // "[object Object] no longer exists": a claim about the data that is simply untrue.
  it.each([[5], [{}], [[]]])('blanks a non-string base without claiming it once existed', (b) => {
    const out = decodeWorkspace(lab({ b }), data);
    expect(out).not.toBeNull();
    expect(out!.workspace.lab.baseId).toBe('');
    expect(out!.dropped).toEqual([]);
  });

  it('still reports a base that really did exist and is now gone', () => {
    const out = decodeWorkspace(lab({ b: 'NoSuchBase' }), data);
    expect(out!.workspace.lab.baseId).toBe('');
    expect(out!.dropped).toEqual(['NoSuchBase']);
  });
});

/**
 * 1.0.0 split `Shields_str`, `Shields_str_dex` and `Shields_str_int` into Tower Shields, Targes and Crest
 * Shields, one for one. A link or a saved craft made before that holds the old ids, and the planner would
 * have found no base: the data now says which class replaced which (`base_items.json` `renamedBases`, written
 * by the refresh from `tools/refresh/patch.mjs`), and the app reads it.
 */
describe('a base this patch renamed or split still opens', () => {
  const RENAMED = [['Shields_str', 'Tower_Shields'], ['Shields_str_dex', 'Targes'], ['Shields_str_int', 'Crest_Shields']] as const;
  const idOf = (base: string): string => data.bases.get(base)!.pools.normal.prefixes[0]!;
  /** What a build before 1.0.0 wrote: the old base id, and its mods under that id. */
  const old = (from: string, to: string): Workspace => {
    const tail = idOf(to).slice(to.length + 1);
    return {
      ...defaultWorkspace(), mode: 'plan',
      lab: { ...defaultWorkspace().lab, baseId: from, targets: [{ modId: `${from}/${tail}`, tierDisplay: 2 }] },
      item: { ...defaultWorkspace().item, baseId: from, prefixes: [{ modId: `${from}/${tail}`, tierDisplay: 1 }] },
    };
  };

  it.each(RENAMED)('carries a link on %s over to %s, with its modifiers, and says it moved', (from, to) => {
    const out = decodeWorkspace(encodeWorkspace(old(from, to)), data)!;
    expect(out.workspace.lab.baseId).toBe(to);
    expect(out.workspace.item.baseId).toBe(to);
    expect(out.workspace.lab.targets).toEqual([{ modId: idOf(to), tierDisplay: 2 }]);
    expect(out.workspace.item.prefixes).toEqual([{ modId: idOf(to), tierDisplay: 1 }]);
    expect(out.dropped, 'a base that moved is not a loss').toEqual([]);
    expect(out.renamed).toEqual([[from, to]]);
  });

  it('still drops a modifier the successor no longer has, by name, while carrying the base', () => {
    const ws = old('Shields_str', 'Tower_Shields');
    const gone = { ...ws, lab: { ...ws.lab, targets: [...ws.lab.targets, { modId: 'Shields_str/NoSuchModifier', tierDisplay: 1 }] } };
    const out = decodeWorkspace(encodeWorkspace(gone), data)!;
    expect(out.workspace.lab.baseId).toBe('Tower_Shields');
    expect(out.dropped).toEqual(['Tower_Shields/NoSuchModifier']);
  });

  it('reports a base with no successor as gone, the way it always did', () => {
    const out = decodeWorkspace(encodeWorkspace(old('Shields_dex', 'Targes')), data)!;
    expect(out.workspace.lab.baseId).toBe('');
    expect(out.dropped).toContain('Shields_dex');
    expect(out.renamed).toEqual([]);
  });

  it('follows the DATA, not a list in the app: a patch that maps nothing renames nothing', () => {
    const bare = { ...data, renamedBases: new Map<string, string>() };
    const out = decodeWorkspace(encodeWorkspace(old('Shields_str', 'Tower_Shields')), bare)!;
    expect(out.workspace.lab.baseId).toBe('');
    expect(out.dropped).toContain('Shields_str');
  });

  it('brings a saved workspace up to date, and leaves a current one exactly as it was', () => {
    const moved = migrateWorkspace(old('Shields_str_dex', 'Targes'), data)!;
    expect(moved.workspace.lab.baseId).toBe('Targes');
    expect(moved.workspace.item.baseId).toBe('Targes');
    expect(moved.renamed).toEqual([['Shields_str_dex', 'Targes']]);
    expect(migrateWorkspace(filled(), data)).toBeNull();
    expect(migrateWorkspace(defaultWorkspace(), data)).toBeNull();
  });

  it('leaves the work alone when the data holds no bases at all, which is a failed load', () => {
    expect(migrateWorkspace(old('Shields_str', 'Tower_Shields'), { ...data, bases: new Map() })).toBeNull();
  });

  it('names the new class on screen from the data', () => {
    expect(renamedNote([['Shields_str', 'Tower_Shields']], data))
      .toBe(`In the ${data.patch} game data “Shields_str” is now Tower Shields; the modifiers it still has were kept.`);
    expect(renamedNote([], data)).toBe('');
  });
});

describe('store', () => {
  beforeEach(() => {
    localStorage.clear();
    setWorkspace(defaultWorkspace());
  });

  it('round-trips through localStorage with Sets intact', () => {
    setWorkspace(filled());
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(raw.lab.fractured).toEqual([...filled().lab.fractured]); // arrays on disk…
    expect(getWorkspace().lab.fractured).toBeInstanceOf(Set); // …Sets in memory
  });

  // main.tsx wipes localStorage on a CACHE_VERSION bump. The user's work is not a cache, and losing it
  // on an upgrade would be indistinguishable from the bug this whole change fixes.
  it('lives under the prefix that survives the cache wipe', () => {
    expect(STORAGE_KEY.startsWith(PREFS_PREFIX)).toBe(true);
  });

  // A player who last left the app on Streamer gear (removed 2026-12-21) comes back to a tab that exists.
  it('opens the plan tab when the saved tab no longer exists', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...JSON.parse(JSON.stringify(defaultWorkspace())), mode: 'gear', lab: { ...defaultWorkspace().lab, fractured: [], pinned: [] } }));
    vi.resetModules();
    const fresh = await import('./workspace');
    expect(fresh.getWorkspace().mode).toBe('plan');
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...JSON.parse(JSON.stringify(defaultWorkspace())), mode: 'tablets', lab: { ...defaultWorkspace().lab, fractured: [], pinned: [] } }));
    vi.resetModules();
    expect((await import('./workspace')).getWorkspace().mode).toBe('tablets');
  });
});

describe('useField — a useState-shaped view of the store', () => {
  beforeEach(() => setWorkspace(defaultWorkspace()));

  it('sets a value directly', () => {
    const { result } = renderHook(() => useField('lab', 'level'));
    act(() => result.current[1](66));
    expect(getWorkspace().lab.level).toBe(66);
  });

  // The components rely on this form: setFractured((f) => { const n = new Set(f); …; return n; }).
  it('supports functional updates over the previous value', () => {
    const { result } = renderHook(() => useField('lab', 'fractured'));
    act(() => result.current[1]((f) => new Set([...f, 'a'])));
    act(() => result.current[1]((f) => new Set([...f, 'b'])));
    expect([...getWorkspace().lab.fractured].sort()).toEqual(['a', 'b']);
  });

  // Two updates in one tick must both land. Reading the render-time snapshot instead of the store
  // would make the second silently discard the first — e.g. removing a target also clears its pin.
  it('does not lose an update when two land in the same tick', () => {
    const { result: targets } = renderHook(() => useField('lab', 'targets'));
    const { result: pinned } = renderHook(() => useField('lab', 'pinned'));
    act(() => {
      targets.current[1]([{ modId: 'x', tierDisplay: 1 }]);
      pinned.current[1](new Set(['x']));
    });
    expect(getWorkspace().lab.targets).toHaveLength(1);
    expect([...getWorkspace().lab.pinned]).toEqual(['x']);
  });

  it('re-renders subscribers when another component changes the same field', () => {
    const { result } = renderHook(() => useField('item', 'rarity'));
    expect(result.current[0]).toBe('rare');
    act(() => setWorkspace({ ...getWorkspace(), item: { ...getWorkspace().item, rarity: 'magic' } }));
    expect(result.current[0]).toBe('magic');
  });
});

/**
 * SLOT ALTERNATIVES on the wire.
 *
 * A slot changes what a craft MEANS: "any one of Cold, Lightning, Chaos" against "Cold and Lightning
 * and Chaos, all three" — the second being an item that cannot exist. An older build silently dropping
 * the grouping would therefore plan something the link never said, which is the exact failure the `v`
 * field exists to prevent. So a link carrying alternatives is written as version 2 and refused by
 * builds that predate them, while everything else keeps writing version 1.
 */
describe('slot alternatives round-trip, without stranding old links', () => {
  const ver = (payload: string): number =>
    JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).v;

  const withSlots = (): Workspace => {
    const w = defaultWorkspace();
    return {
      ...w,
      lab: {
        ...w.lab, baseId: 'Wands',
        targets: [
          { modId: P[0]!, tierDisplay: 1, slot: 0 },
          { modId: P[1]!, tierDisplay: 3, slot: 0 },
          { modId: S[0]!, tierDisplay: 2 },
        ],
      },
    };
  };

  it('carries the grouping and the per-candidate tiers through a link', () => {
    const back = decodeWorkspace(encodeWorkspace(withSlots()), data)!;
    expect(back.workspace.lab.targets).toEqual([
      { modId: P[0]!, tierDisplay: 1, slot: 0 },
      { modId: P[1]!, tierDisplay: 3, slot: 0 },
      { modId: S[0]!, tierDisplay: 2 },
    ]);
  });

  it('writes version 2 only when a craft actually uses alternatives', () => {
    expect(ver(encodeWorkspace(withSlots()))).toBe(2);
    // `filled()` names socketed runes, which carry a version of their own — take them off so this
    // says what it means: no ALTERNATIVES, so not version 2.
    const f = filled();
    const noRunes = { ...f, lab: { ...f.lab, runes: [] }, item: { ...f.item, runes: [] } };
    expect(ver(encodeWorkspace(noRunes))).toBe(1);
    expect(ver(encodeWorkspace(defaultWorkspace()))).toBe(1);
  });

  /**
   * A slot of ONE is not a choice, and an id gets left on one whenever a two-candidate slot loses a
   * candidate. Writing it would push the link to version 2 — locking it out of every older build — in
   * exchange for a disjunction with a single option. The encoder derives which slots are real rather
   * than trusting the list it was handed, so the same craft always produces the same bytes.
   */
  it('drops a slot id that no longer groups anything, and stays on version 1', () => {
    const w = withSlots();
    const orphaned: Workspace = {
      ...w,
      lab: { ...w.lab, targets: w.lab.targets.filter((t) => t.modId !== P[1]!) },
    };
    const payload = encodeWorkspace(orphaned);
    expect(ver(payload)).toBe(1);
    expect(decodeWorkspace(payload, data)!.workspace.lab.targets)
      .toEqual([{ modId: P[0]!, tierDisplay: 1 }, { modId: S[0]!, tierDisplay: 2 }]);
  });

  // Version 1 links were written before slots existed and must keep opening, untouched.
  it('still opens every link written before slots existed', () => {
    const back = decodeWorkspace(encodeWorkspace(filled()), data)!;
    for (const t of back.workspace.lab.targets) expect(t.slot).toBeUndefined();
  });

  // A slot id is an opaque grouping key. Rubbish in it must degrade the target to "no slot" rather
  // than reach app state — the same rule every other leaf on this wire follows.
  it('reads a nonsense slot id as no slot at all', () => {
    const bad = btoa(JSON.stringify({
      v: 2, m: 'p',
      l: { b: 'Wands', lv: 80, t: [[P[0]!.replace('Wands/', ''), 1, 'boom']], f: [], p: [], bg: '' },
      i: { b: '', lv: 80, r: 'r', px: [], sx: [], sm: 'c', t: [] },
    })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const back = decodeWorkspace(bad, data);
    expect(back).not.toBeNull();
    expect(back!.workspace.lab.targets[0]!.slot).toBeUndefined();
  });
});

// ── A link keeps every fractured mark ────────────────────────────────────────
// A Forgemark reveal fractures every mark at once, so an item can hold several (two on a side is the
// essence cycle's item). The link kept only the first until 2026-12-22, and planned another item.
describe('decodeWorkspace — every fractured modifier survives', () => {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  it('keeps several fractured targets on the base', () => {
    const wire = {
      v: 1, m: 'p',
      l: { b: 'Wands', lv: 82, t: [], f: ['IncreasedMana', 'LocalAttributeRequirements'], p: [] },
      i: { b: 'Wands', lv: 82 },
    };
    const got = decodeWorkspace(b64(wire), data)?.workspace;
    expect(got?.lab.fractured.size).toBe(2);
  });

  it('keeps the fractured mods on both sides of the item', () => {
    const wire = {
      v: 1, m: 'i',
      l: { b: 'Wands', lv: 82, t: [], f: [], p: [] },
      i: {
        b: 'Wands', lv: 82, r: 'r',
        px: [['IncreasedMana', 1, 1]],
        sx: [['LocalAttributeRequirements', 1, 1]],
      },
    };
    const got = decodeWorkspace(b64(wire), data)?.workspace;
    const all = [...(got?.item.prefixes ?? []), ...(got?.item.suffixes ?? [])];
    expect(all.length).toBe(2);
    expect(all.filter((m) => m.fractured === true)).toHaveLength(2);
  });

  it('leaves an ordinary link alone', () => {
    const wire = {
      v: 1, m: 'i',
      l: { b: 'Wands', lv: 82, t: [], f: [], p: [] },
      i: { b: 'Wands', lv: 82, r: 'r', px: [['IncreasedMana', 1, 1]], sx: [['LocalAttributeRequirements', 1]] },
    };
    const got = decodeWorkspace(b64(wire), data)?.workspace;
    expect(got?.item.prefixes[0]?.fractured).toBe(true);
    expect(got?.item.suffixes[0]?.fractured).toBeUndefined();
    expect(got?.item.prefixes[0]?.desecrated).toBeUndefined();
  });

  // Without it the plan desecrates an item that can't be, and the Omen of Light has nothing to take (TODO 62).
  it('keeps the mark of the modifier a bone placed, on its own and beside a fracture', () => {
    const ws = filled();
    const mana = { modId: 'Wands/IncreasedMana', tierDisplay: 1 };
    const attr = { modId: 'Wands/LocalAttributeRequirements', tierDisplay: 1 };
    const there = (prefixes: ItemModInput[], suffixes: ItemModInput[]) => {
      const got = decodeWorkspace(encodeWorkspace({ ...ws, item: { ...ws.item, baseId: 'Wands', prefixes, suffixes } }), data)!.workspace.item;
      return [got.prefixes, got.suffixes];
    };
    expect(there([mana], [{ ...attr, desecrated: true }])).toEqual([[mana], [{ ...attr, desecrated: true }]]);
    expect(there([{ ...mana, fractured: true, desecrated: true }], [attr])).toEqual([[{ ...mana, fractured: true, desecrated: true }], [attr]]);
  });

  it('takes one bone mark from a link that names two', () => {
    const wire = {
      v: 1, m: 'i', l: { b: 'Wands', lv: 82, t: [], f: [], p: [] },
      i: { b: 'Wands', lv: 82, r: 'r', px: [['IncreasedMana', 1, 0, 1]], sx: [['LocalAttributeRequirements', 1, 0, 1]] },
    };
    const got = decodeWorkspace(b64(wire), data)!.workspace.item;
    expect([...got.prefixes, ...got.suffixes].filter((m) => m.desecrated)).toHaveLength(1);
    expect([...got.prefixes, ...got.suffixes].some((m) => m.fractured)).toBe(false);
  });
});


/**
 * The tab rides in the share link. A link an older build wrote for a tab this one no longer has (`g`,
 * Streamer gear, removed 2026-12-21) must open the plan tab, never take the app down.
 */
describe('the tab in a share link', () => {
  it('opens a link to the removed Streamer gear tab on the plan tab', () => {
    const link = JSON.parse(atob(
      encodeWorkspace(defaultWorkspace()).replace(/-/g, '+').replace(/_/g, '/'),
    )) as Record<string, unknown>;
    const b64 = btoa(JSON.stringify({ ...link, m: 'g' })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(decodeWorkspace(b64, data)!.workspace.mode).toBe('plan');
  });

  it('round-trips each of the three tabs', () => {
    for (const mode of ['plan', 'item', 'tablets'] as const) {
      const out = decodeWorkspace(encodeWorkspace({ ...defaultWorkspace(), mode }), data);
      expect(out!.workspace.mode, mode).toBe(mode);
    }
  });

  /**
   * A stranger's link. `m` is untrusted like every other leaf, so an unrecognised one opens the tab a
   * first-time visitor gets rather than throwing — a white screen from a crafted URL is the failure
   * this decoder exists to prevent.
   */
  it('falls back to the plan tab on a mode it does not recognise', () => {
    const b64 = (o: unknown) =>
      btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const link = JSON.parse(atob(
      encodeWorkspace(defaultWorkspace()).replace(/-/g, '+').replace(/_/g, '/'),
    )) as Record<string, unknown>;

    for (const m of ['z', '', 42, null, {}]) {
      const out = decodeWorkspace(b64({ ...link, m }), data);
      expect(out, JSON.stringify(m)).not.toBeNull();
      expect(out!.workspace.mode, JSON.stringify(m)).toBe('plan');
    }
  });
});

/**
 * FREE SLOTS on the wire.
 *
 * A free slot changes what "finished" means — the item may end up carrying a modifier nobody named —
 * so the link says so in its version and an older build refuses it, exactly as slot alternatives and
 * socketed runes do. Measured on the craft the feature was built for: an old reader dropping `sp`
 * would plan the strict item and quote 366.84 ex for a link describing 191.27.
 */
describe('URL codec — free slots', () => {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const raw = (payload: string): Record<string, { sp?: unknown }> =>
    JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
  const withFree = (): Workspace => {
    const w = filled();
    return {
      ...w,
      lab: { ...w.lab, spare: { prefixes: 0, suffixes: 1 } },
      item: { ...w.item, spare: { prefixes: 2, suffixes: 0 } },
    };
  };

  it('carries each tab’s free slots back', () => {
    const out = decodeWorkspace(encodeWorkspace(withFree()), data)!;
    expect(out.workspace.lab.spare).toEqual({ prefixes: 0, suffixes: 1 });
    expect(out.workspace.item.spare).toEqual({ prefixes: 2, suffixes: 0 });
  });

  it('writes version 4 only when a craft actually leaves one free', () => {
    expect(wireOf(encodeWorkspace(withFree())).v).toBe(4);
    // `filled()` names socketed runes, which carry a version of their own — so this asserts the
    // FALLBACK is to that, not that the whole scheme collapses to 1.
    expect(wireOf(encodeWorkspace(filled())).v).toBe(3);
    expect(wireOf(encodeWorkspace(defaultWorkspace())).v).toBe(1);
  });

  it('writes nothing at all for a craft with none, so those links keep their old bytes', () => {
    const w = raw(encodeWorkspace(filled()));
    expect(w.l!.sp).toBeUndefined();
    expect(w.i!.sp).toBeUndefined();
  });

  /**
   * A link is not a form. `?? default` catches null and undefined and nothing else, so a hand-written
   * `sp` can carry a negative, a fraction, a string or a count no item could hold. Those are read as
   * zero rather than reported as a loss: unlike an unknown rune id this is not a feature the build
   * lacks, it is a number that was never legal.
   */
  it('clamps a free-slot count that no item could have', () => {
    const link = raw(encodeWorkspace(withFree()));
    for (const sp of [[99, 1], [-1, 2], ['a', 1], [1.5, 1], [null, 3], 'nope', {}, []]) {
      const out = decodeWorkspace(b64({ ...link, l: { ...link.l, sp } }), data);
      expect(out, JSON.stringify(sp)).not.toBeNull();
      const got = out!.workspace.lab.spare;
      expect(got.prefixes, JSON.stringify(sp)).toBeGreaterThanOrEqual(0);
      expect(got.prefixes, JSON.stringify(sp)).toBeLessThanOrEqual(3);
      expect(Number.isInteger(got.suffixes), JSON.stringify(sp)).toBe(true);
    }
    // …and spelled out for the two that matter: too many is dropped, a good one beside it survives.
    const out = decodeWorkspace(b64({ ...link, l: { ...link.l, sp: [99, 2] } }), data)!;
    expect(out.workspace.lab.spare).toEqual({ prefixes: 0, suffixes: 2 });
  });

  /** A link written before free slots existed has no `sp`, and must read as a craft that has none. */
  it('reads a link with no sp as no free slots', () => {
    const link = raw(encodeWorkspace(filled()));
    const out = decodeWorkspace(b64(link), data)!;
    expect(out.workspace.lab.spare).toEqual({ prefixes: 0, suffixes: 0 });
    expect(out.workspace.item.spare).toEqual({ prefixes: 0, suffixes: 0 });
  });
});

describe('“Must end as a Rare” in a link', () => {
  const put = (ro: unknown): string => {
    const w = wireOf(encodeWorkspace({ ...filled(), lab: { ...filled().lab, rareOnly: false } })) as { l: { ro?: unknown } };
    if (ro !== undefined) w.l.ro = ro;
    return btoa(JSON.stringify(w)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  it('is off when the link does not say, and only the encoder’s own value turns it on', () => {
    expect(put(undefined)).not.toBe(put(1));
    expect(decodeWorkspace(put(1), data)!.workspace.lab.rareOnly).toBe(true);
    for (const junk of [undefined, 0, true, 'yes', {}, [1]]) {
      expect(decodeWorkspace(put(junk), data)!.workspace.lab.rareOnly).toBe(false);
    }
  });
});

describe('“Other modifiers are fine” in a link', () => {
  const ticked = (tab: 'lab' | 'item'): Workspace => ({ ...filled(), [tab]: { ...filled()[tab], othersOk: true } });
  it('travels on its own tab, in a version no older build reads as the strict craft', () => {
    for (const tab of ['lab', 'item'] as const) {
      const link = encodeWorkspace(ticked(tab));
      expect(wireOf(link).v).toBe(5);
      const out = decodeWorkspace(link, data)!.workspace;
      expect([out.lab.othersOk, out.item.othersOk]).toEqual([tab === 'lab', tab === 'item']);
    }
  });
  it('is off when the link does not say, and only the encoder’s own value turns it on', () => {
    expect(decodeWorkspace(encodeWorkspace(filled()), data)!.workspace.lab.othersOk).toBe(false);
    for (const junk of [0, true, 'yes', {}, [1]]) {
      const w = wireOf(encodeWorkspace(ticked('lab'))) as { l: { oo?: unknown } };
      w.l.oo = junk;
      const link = btoa(JSON.stringify(w)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      expect(decodeWorkspace(link, data)!.workspace.lab.othersOk).toBe(false);
    }
  });
});

describe('what an older build saved', () => {
  it('drops and reports a modifier that is gone from a base that stayed', () => {
    const ws = filled();
    const old: Workspace = { ...ws, lab: { ...ws.lab, targets: [...ws.lab.targets, { modId: 'Wands/Removed', tierDisplay: 1 }] } };
    const out = migrateWorkspace(old, data)!;
    expect(out.workspace.lab.targets.map((t) => t.modId)).toEqual([P[0], S[0]]);
    expect(out.dropped).toContain('Wands/Removed');
    expect(migrateWorkspace(ws, data)).toBeNull();
  });

  /** One field of the wrong shape used to end every load in "Something went wrong". */
  it('starts whatever shape is saved, keeping what reads', async () => {
    const saved = {
      mode: 'constructor',
      lab: { baseId: 'Wands', level: '82', targets: null, fractured: 5, pinned: {}, budget: 5, spare: null, runes: null },
      item: { baseId: 'Wands', prefixes: null, suffixes: [{ modId: S[0], tierDisplay: 2 }, { modId: 3 }, null], target: 'abc' },
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    vi.resetModules();
    const fresh = (await import('./workspace')).getWorkspace();
    expect(fresh.mode).toBe('plan');
    expect(fresh.lab).toEqual({ ...defaultWorkspace().lab, baseId: 'Wands' });
    expect(fresh.item).toEqual({ ...defaultWorkspace().item, baseId: 'Wands', suffixes: [{ modId: S[0], tierDisplay: 2 }] });
    localStorage.clear();
  });

  it('reads a link’s unknown tab and broken tier as the defaults', () => {
    const wire = JSON.parse(atob(encodeWorkspace(filled()).replace(/-/g, '+').replace(/_/g, '/'))) as { m: string; l: { t: unknown[][] } };
    wire.m = 'constructor';
    wire.l.t[0]![1] = 1.5;
    const out = decodeWorkspace(btoa(JSON.stringify(wire)), data)!;
    expect(out.workspace.mode).toBe('plan');
    expect(out.workspace.lab.targets[0]!.tierDisplay).toBe(1);
  });
});

describe('a base that rolls another one’s modifiers', () => {
  it('survives a link: the ids are the class’s, not the base’s', () => {
    const ws = filled();
    const targets = ['IncreasedLife', 'IncreasedMana', 'BaseSpirit', 'EnergyShield'].map((m) => ({ modId: `Amulets/${m}`, tierDisplay: 2 }));
    const out = decodeWorkspace(encodeWorkspace({
      ...ws, lab: { ...ws.lab, baseId: 'Amulets_p4s2', targets, fractured: new Set<string>(), pinned: new Set<string>(), spare: { prefixes: 0, suffixes: 2 } },
    }), data)!;
    expect(out.dropped).toEqual([]);
    expect(out.workspace.lab).toMatchObject({ baseId: 'Amulets_p4s2', targets, spare: { prefixes: 0, suffixes: 2 } });
  });

  it('keeps five free places, as many as one side can leave unnamed', () => {
    const ws = filled();
    const out = decodeWorkspace(encodeWorkspace({ ...ws, lab: { ...ws.lab, spare: { prefixes: 0, suffixes: 5 } } }), data)!;
    expect(out.workspace.lab.spare).toEqual({ prefixes: 0, suffixes: 5 });
  });
});
