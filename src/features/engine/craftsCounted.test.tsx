import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import { EXAMPLE_CRAFTS } from '../../lib/exampleCrafts';
import { forgetCounting, newVisit } from '../../lib/craftCounts';

// Every tab's button ends in one note, sent from the real page: only the data's download, the worker and the network
// are stubbed.
const mocks = vi.hoisted(() => ({ solve: vi.fn(), loadEngine: vi.fn() }));
vi.mock('../../lib/engineClient', async (orig) => ({
  ...(await orig<typeof import('../../lib/engineClient')>()), solve: mocks.solve, prewarm: () => undefined,
}));
vi.mock('../../lib/engine', async (orig) => ({ ...(await orig<typeof import('../../lib/engine')>()), loadEngine: mocks.loadEngine }));

import EngineLab from './EngineLab';
import TabletsTab from '../tablets/TabletsTab';
import { openPicker } from '../../test/lab';
import { ItemActions } from '../../test/shells';

const engine = { data: loadShippedPatch(SHIPPED_PATCH_DIR), prices: loadFrozenPrices() };
const markov = { applicable: true, feasible: true, expectedCost: 50, converged: true, bound: 'exact', assumedOdds: false, nodes: [], edges: [] };
const routes = { frontier: [], plansEvaluated: 0, assumedOdds: false };
const notes: Record<string, unknown>[] = [];

beforeEach(() => {
  localStorage.clear();
  newVisit();
  forgetCounting();
  notes.length = 0;
  mocks.loadEngine.mockResolvedValue(engine);
  mocks.solve.mockImplementation((req: { kind: string }) => ({
    promise: Promise.resolve(req.kind === 'item' ? { kind: 'item', plan: routes, markov } : { kind: 'lab', result: routes, alts: null, markov }),
    cancel: () => undefined,
  }));
  vi.stubEnv('VITE_CRAFT_COUNTS', 'on');
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/craft') notes.push(JSON.parse(init!.body as string) as Record<string, unknown>);
    return Promise.resolve(new Response('{}'));
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const find = /Find the cheapest craft/i;
/** Pick the first modifier on offer; the gear tabs keep their list closed until asked. */
const addFirst = async (user: ReturnType<typeof userEvent.setup>, closed = true): Promise<void> => {
  if (closed) await waitFor(() => { openPicker('prefix'); });
  await user.click((await screen.findAllByRole('button', { name: /^Add / })).find((b) => !b.hasAttribute('disabled'))!);
};

describe('each tab counts the craft it was asked for', () => {
  it('Plan from scratch', async () => {
    const user = userEvent.setup();
    render(<EngineLab />);
    await addFirst(user);
    await user.click(screen.getByRole('button', { name: find }));
    await waitFor(() => { expect(notes).toHaveLength(1); });
    expect(notes[0]).toMatchObject({ tab: 'plan', ready: false, outcome: 'solved', cost: '10 to 100' });
  });

  it('Plan from scratch, a ready-made craft: said to be one', async () => {
    const user = userEvent.setup();
    render(<EngineLab />);
    const group = await screen.findByRole('button', { name: /^Caster/i });
    await user.click(group);
    await user.click(await screen.findByRole('button', { name: new RegExp(EXAMPLE_CRAFTS[0]!.name) }));
    await waitFor(() => { expect(notes).toHaveLength(1); });
    expect(notes[0]).toMatchObject({ tab: 'plan', base: 'Wands', ready: true });
  });

  it('I have an item', async () => {
    const user = userEvent.setup();
    render(<ItemActions />);
    await user.click(await screen.findByRole('button', { name: /Finish this item/i }));
    await addFirst(user);
    await user.click(screen.getByRole('button', { name: find }));
    await waitFor(() => { expect(notes).toHaveLength(1); });
    expect(notes[0]).toMatchObject({ tab: 'item', ready: false });
  });

  it('Tablets', async () => {
    const user = userEvent.setup();
    render(<TabletsTab />);
    await addFirst(user, false);
    await user.click(screen.getByRole('button', { name: find }));
    await waitFor(() => { expect(notes).toHaveLength(1); });
    expect(notes[0]).toMatchObject({ tab: 'tablets', level: 100, ready: false });
  });
});
