import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest } from '../../lib/solve';

// A fractured modifier nobody asked for stays on the item, so a target without it has no plan: the card that says so keeps it
// in one press. The real solver answers, so the button is tied to its refusal and not to a sentence written here.
const mocks = vi.hoisted(() => ({ solve: vi.fn(), loadEngine: vi.fn() }));
vi.mock('../../lib/engineClient', async (orig) => ({
  ...(await orig<typeof import('../../lib/engineClient')>()), solve: mocks.solve, prewarm: () => undefined,
}));
vi.mock('../../lib/engine', async (orig) => ({ ...(await orig<typeof import('../../lib/engine')>()), loadEngine: mocks.loadEngine }));

import { ItemActions } from '../../test/shells';
import { defaultWorkspace, getWorkspace, setWorkspace } from '../../lib/workspace';

const engine = { data: loadShippedPatch(SHIPPED_PATCH_DIR), prices: loadFrozenPrices() };
const pool = engine.data.bases.get('Wands')!.pools.normal;
/** Three suffixes of three families: one held and wanted, one held and fractured, one more to fill the side with. */
const suffixes = [...new Map(pool.suffixes.map((id) => [engine.data.mods.get(id)!.family, id])).values()].slice(0, 4);
const worst = (modId: string): number => engine.data.mods.get(modId)!.tiers.length;
const at = (modId: string) => ({ modId, tierDisplay: worst(modId) });
const asked: SolveRequest[] = [];

beforeEach(() => {
  localStorage.clear();
  asked.length = 0;
  mocks.loadEngine.mockResolvedValue(engine);
  mocks.solve.mockImplementation((req: SolveRequest) => {
    asked.push(req);
    return { promise: Promise.resolve().then(() => runSolve(engine, req)), cancel: () => undefined };
  });
});
afterEach(cleanup);

const open = async (target: readonly string[], held: readonly { modId: string; tierDisplay: number; fractured?: boolean }[]) => {
  const w = defaultWorkspace();
  setWorkspace({ ...w, item: { ...w.item, baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [], suffixes: [...held], subMode: 'plan', target: target.map(at) } });
  const user = userEvent.setup();
  render(<ItemActions />);
  await user.click(await screen.findByRole('button', { name: /Find the cheapest craft/i }));
  await screen.findByText('No average cost for this craft');
  return user;
};
const keep = () => screen.queryByRole('button', { name: 'Keep it and solve again' });

describe('a fractured modifier the target does not name', () => {
  it('is kept and solved again in one press', async () => {
    const [wanted, stuck] = suffixes as [string, string];
    const user = await open([wanted], [at(wanted), { ...at(stuck), fractured: true }]);
    await user.click(keep()!);
    await waitFor(() => { expect(screen.queryByText('No average cost for this craft')).toBeNull(); });
    expect(getWorkspace().item.target).toEqual([at(wanted), at(stuck)]);
    // The solve was for the new target, and the item is already it.
    expect(asked.filter((r) => r.kind === 'item').at(-1)).toMatchObject({ targets: [at(wanted), at(stuck)] });
    expect(keep()).toBeNull();
  });

  it('is the only one kept where another fractured one is asked for already', async () => {
    const [named, stuck] = suffixes as [string, string];
    const user = await open([named], [{ ...at(named), fractured: true }, { ...at(stuck), fractured: true }]);
    await user.click(keep()!);
    await waitFor(() => { expect(getWorkspace().item.target).toEqual([at(named), at(stuck)]); });
  });

  it('is not offered where the target has no room for it', async () => {
    const [a, b, c, stuck] = suffixes as [string, string, string, string];
    await open([a, b, c], [at(a), { ...at(stuck), fractured: true }]);
    expect(keep()).toBeNull();
  });
});
