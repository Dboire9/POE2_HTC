import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { optimizeItemMarkov, stepFor } from './engine.ts';
import { randomCraft } from '../test/randomCrafts.ts';
import { outcomeWords } from './stateWords.ts';

// A held item's own unwanted modifiers, told apart by the plan (markovOwn.test.ts): what the page gets of it.

const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
const on = (id: string) => ({ modId: `Wands/${id}`, tierDisplay: 1 });
const wand = { baseId: 'Wands', level: 82, rarity: 'rare' as const, prefixes: [on('DamageGainedAsFire'), on('DamageGainedAsCold')], suffixes: [on('Intelligence')] };

describe('a held item with modifiers nobody asked for', () => {
  const markov = optimizeItemMarkov(eng, wand, [{ modId: 'Wands/WeaponSpellDamage', tierDisplay: 5 }], { solver: 'policy', keepRoutes: true, spare: { prefixes: 2, suffixes: 3 } });

  it('is planned with the ones it has, and Craft along names the one that went', () => {
    const t = markov.routes!;
    expect(t.locate.own?.map((m) => m.modId)).toEqual(['Wands/DamageGainedAsFire', 'Wands/DamageGainedAsCold', 'Wands/Intelligence']);
    const step = stepFor(eng, markov, '0:0:3:1:0:2ABC')!;
    const words = step.edges.map((e) => outcomeWords(step.nodes[0]!, step.nodes.find((n) => n.key === e.to), e));
    expect(words).toContainEqual('A desecrated prefix you did not ask for lands · Gain Damage as Extra Fire Damage is removed');
    // No two buttons read the same.
    expect(new Set(words).size).toBe(words.length);
  });
});

// Craft along goes on from the button the player picks, so two buttons in the same words are a wrong turn waiting (TODO 69).
describe('every outcome of every step', () => {
  /** The first items of the plan met from its start, and the words of what each one's move can do. */
  const twins = (n: number): string[] => {
    const c = randomCraft(eng.data, 4242, n);
    if (c.kind !== 'item') return [];
    const m = optimizeItemMarkov(eng, c.item, c.targets, { solver: 'policy', keepRoutes: true, spare: { prefixes: 1, suffixes: 1 }, maxMillis: 20_000 });
    const t = m.routes;
    if (!t) return [];
    met++;
    const [seen, queue, out] = [new Set<string>(), [t.keys[t.restartIdx] as string], [] as string[]];
    for (const key of queue) {
      if (seen.has(key) || seen.size >= 60) continue;
      seen.add(key);
      const { nodes, edges } = stepFor(eng, m, key)!;
      const said = edges.map((e) => outcomeWords(nodes[0]!, nodes.find((x) => x.key === e.to), e));
      said.forEach((w, k) => { if (said.indexOf(w) !== k) out.push(`${n} ${key}: ${w}`); });
      queue.push(...edges.map((e) => e.to));
    }
    return out;
  };
  let met = 0;
  it('has words of its own', () => {
    expect(Array.from({ length: 24 }, (_, n) => twins(n)).flat()).toEqual([]);
    expect(met).toBeGreaterThan(5);
  }, 120_000);
});
