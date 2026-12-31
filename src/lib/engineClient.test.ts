import { describe, it, expect, vi } from 'vitest';
import { loadPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';

// `loadEngine` fetches the snapshot by URL, which jsdom cannot resolve from a root-relative path.
// Feed it the same data off disk instead: the point of this file is the message protocol, and the
// solve behind it should stay real so the progress reports it emits are the real ones.
vi.mock('./engine.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./engine.ts')>();
  const { loadPrices } = await import('../../packages/optimizer/src/loadPrices.ts');
  const eng = { data: loadPatch(SHIPPED_PATCH_DIR), prices: loadPrices(SHIPPED_PATCH_DIR) };
  return { ...actual, loadEngine: () => Promise.resolve(eng) };
});

import { solve, isCancelled } from './engineClient.ts';
import type { SolveProgress } from './solve.ts';
import { listMods } from './engine.ts';

// The client is the one link in the chain nothing else covers: solve.ts is tested directly, and the
// component tests only assert that a planner ran. Between them sits the id-keyed message protocol —
// and a break there produces exactly the symptom that is hard to diagnose from a screenshot: the
// elapsed timer keeps counting (it is local to the component) while the bar never moves, because the
// progress messages never arrive.
// Named, not "the first in the list": on 1.0.0 the first Wand suffix is one whose weight poe2db has not
// published (kept at 1), a target so rare that the solve takes seconds instead of milliseconds and this
// file's protocol tests time out. The protocol does not care which mods; it does care that they settle.
const mods = listMods(loadPatch(SHIPPED_PATCH_DIR), 'Wands');
const PREFIX = mods.prefixes.find((m) => m.id === 'Wands/IncreasedMana')!;
const SUFFIX = mods.suffixes.find((m) => m.id === 'Wands/IncreasedCastSpeed')!;
// The item must NOT already satisfy `targets`. It used to: the item held p0 and s0 and the targets
// were p0 and s0 at the same tier, so the start state was already the goal — and `markovFromItem` now
// short-circuits that in ~1 ms without building a state space (see its `isAccepting` guard). Every
// test below that needs a real solve — progress messages, sweep limits — was silently measuring the
// solver grinding through a lattice for a craft that was already finished, and passed only because
// that waste existed. Hold ONE of them and ask for both.
const item = {
  baseId: 'Wands', level: 82, rarity: 'rare' as const,
  prefixes: [{ modId: PREFIX.id, tierDisplay: 99 }],
  suffixes: [],
};
const targets = [
  { modId: PREFIX.id, tierDisplay: 99 },
  { modId: SUFFIX.id, tierDisplay: 99 },
];

describe('engineClient — the progress messages actually reach the caller', () => {
  it('forwards progress from the worker for an item solve', async () => {
    const seen: SolveProgress[] = [];
    const { promise } = solve({ kind: 'item', item, targets }, (p) => seen.push(p));
    await promise;
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[seen.length - 1]!.fraction).toBe(1);
  });

  // Declared timeout: a budgeted lab solve runs the frontier, the MDP and the near-miss search — ~9s
  // locally, and CI is slower than the 30s default allows.
  it('forwards progress for a lab solve with a budget', async () => {
    const seen: SolveProgress[] = [];
    const { promise } = solve(
      { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, budget: 600 },
      (p) => seen.push(p),
    );
    await promise;
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[seen.length - 1]!.fraction).toBe(1);
  }, 60_000);

  it('resolves with the result the worker computed', async () => {
    const { promise } = solve({ kind: 'item', item, targets });
    const res = await promise;
    expect(res.kind).toBe('item');
  });

  /** The worker cannot ask the browser how much memory there is: the page says it with each solve (memoryRoom.ts). */
  it('tells the worker how much memory there is, so a craft too big for it stops', async () => {
    Object.defineProperty(performance, 'memory', { value: { jsHeapSizeLimit: 1e4 }, configurable: true });
    try {
      const res = await solve({ kind: 'item', item, targets }).promise;
      expect(res.kind === 'item' && res.markov?.outOfRoom).toBe(true);
    } finally {
      delete (performance as { memory?: unknown }).memory;
    }
  });

  it('rejects with a cancellation marker the UI can tell apart from a failure', async () => {
    const { promise, cancel } = solve({ kind: 'item', item, targets });
    cancel();
    await expect(promise).rejects.toSatisfy(isCancelled);
  });

  // Starting a solve while one runs must not leave the first one's listener able to resolve the
  // second's promise, or a stale answer would be rendered as if it were current.
  it('supersedes a running solve rather than interleaving the two', async () => {
    const first = solve({ kind: 'item', item, targets });
    const second = solve({ kind: 'item', item, targets });
    await expect(first.promise).rejects.toSatisfy(isCancelled);
    await expect(second.promise).resolves.toMatchObject({ kind: 'item' });
  });
});
