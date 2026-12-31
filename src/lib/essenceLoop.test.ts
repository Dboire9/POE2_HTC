// The essence-cycle loop as the app words it: bone the open prefix, take the desecrated miss off with an
// Alloy, then a Sinistral Necromancy bone replaces the Alloy's mod. The craft is the one in
// packages/optimizer/src/essenceCycle.test.ts, solved and read through the app's own functions.
import { describe, it, expect } from 'vitest';
import {
  locateItem, optimizeItemMarkov, stepFor, type Engine, type EnginePolicyNode, type ExistingItem,
} from './engine.ts';
import { tableNode } from './engineMap.ts';
import { outcomeWords } from './stateWords.ts';
import type { ItemBase, Mod, PatchData } from '../../packages/engine/src/types.ts';

const mod = (id: string, type: 'prefix' | 'suffix', tiers: [string, number][], source: Mod['source'] = 'normal'): Mod => ({
  id, source, type, family: id, tags: [], text: id, tiers: tiers.map(([name, weight]) => ({ name, ilvl: 1, weight, ranges: [] })),
});
const base: ItemBase = {
  id: 'Am', name: 'Am', category: 'Amulets',
  pools: {
    normal: { prefixes: ['SP', 'L', 'M', 'F1', 'F2'], suffixes: ['A', 'B', 'C', 'K'] },
    desecrated: { prefixes: ['D1', 'D2', 'D3'], suffixes: [] },
    essence: { prefixes: ['AL'], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't', bases: new Map([[base.id, base]]),
  mods: new Map([
    mod('SP', 'prefix', [['s1', 500], ['s2', 400]]), mod('L', 'prefix', [['l1', 2000]]), mod('M', 'prefix', [['m1', 2000]]),
    mod('F1', 'prefix', [['f1', 1000]]), mod('F2', 'prefix', [['f2', 1000]]),
    mod('D1', 'prefix', [['d1', 1000]], 'desecrated'), mod('D2', 'prefix', [['d2', 1000]], 'desecrated'),
    mod('D3', 'prefix', [['d3', 1000]], 'desecrated'),
    mod('A', 'suffix', [['a1', 1000]]), mod('B', 'suffix', [['b1', 1000]]), mod('C', 'suffix', [['c1', 1000]]),
    mod('K', 'suffix', [['k1', 1000]]), mod('AL', 'prefix', [['Runic Alloy', 1]], 'perfect_essence'),
  ].map((m) => [m.id, m])),
};
const eng: Engine = {
  data,
  prices: {
    currency: { exalt: 500, annul: 500, chaos: 500, desecrate: 10, transmute: 1, augment: 1, regal: 2, 'essence:perfect:AL': 3 },
    omens: { OmenofSinistralNecromancy: 5, OmenofDextralNecromancy: 5, OmenofLight: 3000 },
  },
};
/** The item with its two fractured prefixes, the three wanted suffixes and whatever holds the third prefix. */
const holding = (...third: ExistingItem['prefixes']): ExistingItem => ({
  baseId: 'Am', level: 100, rarity: 'rare',
  prefixes: [{ modId: 'F1', tierDisplay: 1, fractured: true }, { modId: 'F2', tierDisplay: 1, fractured: true }, ...third],
  suffixes: ['A', 'B', 'C'].map((modId) => ({ modId, tierDisplay: 1 })),
});

const markov = optimizeItemMarkov(eng, holding(), ['SP', 'A', 'B', 'C'].map((modId) => ({ modId, tierDisplay: 1 })),
  { spare: { prefixes: 2, suffixes: 0 }, tolerance: 1e-9, keepRoutes: true });

const at = (item: ExistingItem): string => {
  const found = locateItem(eng, markov, item);
  if (!found.ok) throw new Error(found.reason);
  return found.key;
};
/** The move at a state and what each outcome of it reads, likeliest first. */
const step = (key: string): { node: EnginePolicyNode; said: string[] } => {
  const s = stepFor(eng, markov, key)!;
  const node = s.nodes[0]!;
  return {
    node,
    said: [...s.edges].sort((a, b) => b.prob - a.prob).map((e) => outcomeWords(node, s.nodes.find((n) => n.key === e.to), e)),
  };
};

describe('the essence-cycle loop, in words', () => {
  const start = at(holding());
  const junkCarved = at(holding({ modId: 'L', tierDisplay: 1, desecrated: true }));
  const lowCarved = at(holding({ modId: 'SP', tierDisplay: 2, desecrated: true }));
  const alloyed = at(holding({ modId: 'AL', tierDisplay: 1 }));

  it('places each of the loop’s items, the Alloy’s crafted mod included', () => {
    expect(new Set([start, junkCarved, lowCarved, alloyed]).size).toBe(4);
    expect(step(junkCarved).node.desecratedJunk).toBe('prefix');
    expect(step(lowCarved).node.blocked.map((m) => m.text)).toEqual(['SP']);
    expect(step(alloyed).node.junkPrefixes).toBe(1);
    // A desecrated-pool mod is the same state as any junk a bone placed.
    expect(at(holding({ modId: 'D1', tierDisplay: 1 }))).toBe(junkCarved);
  });

  it('adds with the first bone: nothing to replace', () => {
    expect(step(start).node.action).toBe('Desecrate');
    expect(step(start).said[0]).toBe('A prefix you did not ask for lands');
  });

  it('says the Alloy takes the desecrated mod off', () => {
    expect(step(junkCarved)).toMatchObject({
      node: { action: 'Runic Alloy · removes the desecrated mod' }, said: ['The desecrated prefix is removed · a prefix you did not ask for lands'],
    });
    expect(step(lowCarved).said).toEqual(['SP below the tier you asked is removed · a prefix you did not ask for lands']);
  });

  it('says the omened bone replaces, and what its miss leaves', () => {
    const { node, said } = step(alloyed);
    expect(node.action).toBe('Desecrate (Sinistral) · replaces a prefix');
    // SP below its tier is never what is kept: one of the three offers is always a desecrated one, which is worth more here.
    expect(said).toEqual([
      'A desecrated prefix you did not ask for lands',
      'SP lands — finished',
    ]);
  });

  it('labels the move one way on the graph and on a state read off the table', () => {
    const drawn = markov.nodes.find((n) => n.key === alloyed)!;
    expect(drawn.action).toBe('Desecrate (Sinistral) · replaces a prefix');
    expect(tableNode(data, markov.routes!, markov.routes!.keys.indexOf(alloyed as never)).action).toBe(drawn.action);
  });
});
