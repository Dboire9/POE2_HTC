import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest } from '../../lib/solve';

// A player's Helmet (2026-12-30): Rarity fractured on it, from an Essence, and the plain one asked for. The same modifier.
const mocks = vi.hoisted(() => ({ solve: vi.fn(), loadEngine: vi.fn() }));
vi.mock('../../lib/engineClient', async (orig) => ({
  ...(await orig<typeof import('../../lib/engineClient')>()), solve: mocks.solve, prewarm: () => undefined,
}));
vi.mock('../../lib/engine', async (orig) => ({ ...(await orig<typeof import('../../lib/engine')>()), loadEngine: mocks.loadEngine }));

import { ItemActions } from '../../test/shells';
import { defaultWorkspace, getWorkspace, setWorkspace } from '../../lib/workspace';

const engine = { data: loadShippedPatch(SHIPPED_PATCH_DIR), prices: loadFrozenPrices() };
const at = (tierDisplay: number) => {
  const ws = defaultWorkspace();
  setWorkspace({ ...ws, mode: 'item', item: {
    ...ws.item, baseId: 'Helmets_int', level: 81, rarity: 'rare', subMode: 'plan',
    prefixes: [{ modId: 'Helmets_int/LocalEnergyShield', tierDisplay: 3 }],
    suffixes: [{ modId: 'Helmets_int/Essence_ItemFoundRarityIncrease', tierDisplay, fractured: true }],
    target: [{ modId: 'Helmets_int/LocalEnergyShield', tierDisplay: 3 }, { modId: 'Helmets_int/ItemFoundRarityIncrease', tierDisplay: 1 }],
  } });
};

beforeEach(() => {
  localStorage.clear();
  mocks.loadEngine.mockResolvedValue(engine);
  mocks.solve.mockImplementation((req: SolveRequest) => ({ promise: Promise.resolve().then(() => runSolve(engine, req)), cancel: () => undefined }));
});
afterEach(cleanup);

it('says it is on the item, does not offer it again, and has a cost', async () => {
  at(1);
  const user = userEvent.setup();
  render(<ItemActions />);
  await waitFor(() => { expect(screen.getAllByText('on your item')).toHaveLength(2); });
  expect(screen.getByRole('button', { name: /^Remove .*Rarity.* from your item$/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Keep / })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Find the cheapest craft' }));
  expect(await screen.findByRole('heading', { name: 'Average cost' })).toBeTruthy();
  expect(screen.queryByText(/shares a family with/)).toBeNull();
});

it('says a lower one is below the tier asked for', async () => {
  at(2);
  const user = userEvent.setup();
  render(<ItemActions />);
  expect(await screen.findByText('needs a better tier than yours')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Find the cheapest craft' }));
  expect(await screen.findByText(/fractured below the tier asked for/)).toBeTruthy();
});

it('shows it on the item, and keeps it in one press', async () => {
  at(1);
  const ws = getWorkspace();
  setWorkspace({ ...ws, item: { ...ws.item, target: [] } });
  const user = userEvent.setup();
  render(<ItemActions />);
  await user.click(await screen.findByRole('button', { name: /^Keep 15–18% increased Rarity/ }));
  expect(getWorkspace().item.target.map((t) => t.modId)).toEqual(['Helmets_int/Essence_ItemFoundRarityIncrease']);
});
