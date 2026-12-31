import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';

// The Item tab with more on a side than three: the tab trims a side the item can't hold, and used to trim a Rare to three.
const mocks = vi.hoisted(() => ({ loadEngine: vi.fn() }));
vi.mock('../../lib/engineClient', async (orig) => ({
  ...(await orig<typeof import('../../lib/engineClient')>()), prewarm: () => undefined,
}));
vi.mock('../../lib/engine', async (orig) => ({ ...(await orig<typeof import('../../lib/engine')>()), loadEngine: mocks.loadEngine }));

import { ItemActions } from '../../test/shells';
import { defaultWorkspace, getWorkspace, setWorkspace, type Workspace } from '../../lib/workspace';

const engine = { data: loadShippedPatch(SHIPPED_PATCH_DIR), prices: loadFrozenPrices() };
const mods = (...ids: string[]) => ids.map((id) => ({ modId: id, tierDisplay: 5 }));
const PREFIXES = ['Amulets/IncreasedLife', 'Amulets/IncreasedMana', 'Amulets/BaseSpirit', 'Amulets/EnergyShield'];
const SUFFIXES = ['Rings/FireResistance', 'Rings/ColdResistance', 'Rings/LightningResistance', 'Rings/Strength'];
const show = async (item: Partial<Workspace['item']>): Promise<Workspace['item']> => {
  const ws = defaultWorkspace();
  setWorkspace({ ...ws, mode: 'item', item: { ...ws.item, level: 81, subMode: 'plan', target: [], ...item } });
  render(<ItemActions />);
  await waitFor(() => { expect(screen.getAllByRole('button', { name: /from your item$/ }).length).toBeGreaterThan(0); });
  return getWorkspace().item;
};

beforeEach(() => { localStorage.clear(); mocks.loadEngine.mockResolvedValue(engine); });
afterEach(cleanup);

it('keeps the four prefixes of a Rare Dusk Amulet', async () => {
  expect((await show({ baseId: 'Amulets_p4s2', rarity: 'rare', prefixes: mods(...PREFIXES), suffixes: [] })).prefixes).toHaveLength(4);
});

it('keeps the fourth suffix a Serle’s Triumph allows', async () => {
  expect((await show({ baseId: 'Rings', rarity: 'rare', prefixes: [], suffixes: mods(...SUFFIXES), runes: ['serles-triumph'] })).suffixes).toHaveLength(4);
});

it('trims a Magic item to what it holds: two prefixes and no suffix on a Dusk Amulet', async () => {
  const item = await show({ baseId: 'Amulets_p4s2', rarity: 'magic', prefixes: mods(...PREFIXES), suffixes: mods('Amulets/FireResistance') });
  expect([item.prefixes.length, item.suffixes.length]).toEqual([2, 0]);
});
