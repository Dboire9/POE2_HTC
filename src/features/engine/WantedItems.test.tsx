import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest } from '../../lib/solve';

// Save a wanted item, paste a drop, press once: the real solver is asked for the drop and that item, and answers.
const mocks = vi.hoisted(() => ({ solve: vi.fn(), loadEngine: vi.fn() }));
vi.mock('../../lib/engineClient', async (orig) => ({
  ...(await orig<typeof import('../../lib/engineClient')>()), solve: mocks.solve, prewarm: () => undefined,
}));
vi.mock('../../lib/engine', async (orig) => ({ ...(await orig<typeof import('../../lib/engine')>()), loadEngine: mocks.loadEngine }));

import { ItemActions, LabWithTabs } from '../../test/shells';
import { getWanted, reloadWanted, saveWanted } from '../../lib/wantedItems';
import { defaultWorkspace, getWorkspace, setWorkspace } from '../../lib/workspace';

const engine = { data: loadShippedPatch(SHIPPED_PATCH_DIR), prices: loadFrozenPrices() };
const asked: SolveRequest[] = [];
const ring = (...lines: string[]) => ['Item Class: Rings', 'Rarity: Rare', 'Storm Loop', 'Sapphire Ring', '--------', 'Item Level: 82', '--------', ...lines].join('\n');
const LIFE = { modId: 'Rings/IncreasedLife', tierDisplay: 9 };
const FIRE = { modId: 'Rings/FireResistance', tierDisplay: 8 };
const COLD = { modId: 'Rings/ColdResistance', tierDisplay: 8 };
const wanted = (...targets: (typeof LIFE)[]) => ({ baseId: 'Rings', level: 82, targets, runes: [], spare: { prefixes: 0, suffixes: 0 }, othersOk: false });

beforeEach(() => {
  localStorage.clear();
  reloadWanted();
  asked.length = 0;
  setWorkspace({ ...defaultWorkspace(), mode: 'item' });
  mocks.loadEngine.mockResolvedValue(engine);
  mocks.solve.mockImplementation((req: SolveRequest) => {
    asked.push(req);
    return { promise: Promise.resolve().then(() => runSolve(engine, req)), cancel: () => undefined };
  });
});
afterEach(cleanup);

const box = () => screen.findByLabelText('Paste your item’s text from the game');
const paste = async (user: ReturnType<typeof userEvent.setup>, text: string) => {
  await user.click(await box());
  await user.paste(text);
};
const close = () => screen.queryByRole('group', { name: 'Your wanted items for this base' });

describe('wanted items', () => {
  it('saves a pasted item, and plans the next drop towards it in one press', async () => {
    const user = userEvent.setup();
    render(<ItemActions />);
    await paste(user, ring('+129 to maximum Life', '+43% to Fire Resistance'));
    expect(close()).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save as a wanted item' }));
    expect(getWanted()[0]!.targets.map((t) => t.modId)).toEqual([LIFE.modId, FIRE.modId]);
    // Saving is not using: nothing is on the tab yet.
    expect(getWorkspace().item.prefixes).toEqual([]);

    await user.clear(await box());
    await paste(user, ring('+129 to maximum Life', '+43% to Cold Resistance'));
    const row = within(close()!);
    expect(row.getByText('1 of 2 on it')).toBeTruthy();
    await user.click(row.getByRole('button', { name: 'Craft it: maximum Life, Fire Resistance' }));

    expect(asked[0]).toMatchObject({ kind: 'item', item: { baseId: 'Rings' }, targets: getWanted()[0]!.targets });
    const first = asked[0] as Extract<SolveRequest, { kind: 'item' }>;
    expect([...first.item.prefixes, ...first.item.suffixes].map((m) => m.modId)).toEqual([LIFE.modId, COLD.modId]);
    expect(await screen.findByRole('heading', { name: 'Average cost' })).toBeTruthy();
    // The box is ready for the next drop.
    expect((await box() as HTMLTextAreaElement).value).toBe('');
  });

  it('waits where a line of the drop has a question left', async () => {
    saveWanted(wanted(LIFE));
    const user = userEvent.setup();
    render(<ItemActions />);
    await paste(user, ring('+129 to maximum Life', '30% increased Rarity of Items found'));
    expect(within(close()!).getByText('Answer the questions above first.')).toBeTruthy();
    expect(within(close()!).getByRole('button', { name: /^Craft it/ }).hasAttribute('disabled')).toBe(true);
    // Nor is half an item saved.
    expect(screen.queryByRole('button', { name: 'Save as a wanted item' })).toBeNull();
  });

  it('lists every one, compared with the item on the tab where it is of that base, and takes one off', async () => {
    saveWanted({ ...wanted({ modId: 'Amulets/IncreasedLife', tierDisplay: 5 }), baseId: 'Amulets' });
    saveWanted(wanted(LIFE, FIRE));
    setWorkspace({ ...defaultWorkspace(), mode: 'item', item: { ...defaultWorkspace().item, baseId: 'Rings', prefixes: [LIFE], subMode: 'plan' } });
    const user = userEvent.setup();
    render(<ItemActions />);
    const list = within(await screen.findByRole('list', { name: 'Your wanted items' }));
    expect(list.getAllByText(/of \d on it/)).toHaveLength(1);
    await user.click(list.getByRole('button', { name: 'Craft it: maximum Life, Fire Resistance' }));
    await waitFor(() => { expect(asked.length).toBeGreaterThan(0); });
    expect(asked[0]).toMatchObject({ kind: 'item', item: { prefixes: [LIFE] }, targets: [LIFE, FIRE] });
    await screen.findByRole('heading', { name: 'Average cost' });

    const before = asked.filter((r) => r.kind === 'item').length;
    await user.click(list.getByRole('button', { name: 'Open: maximum Life' }));
    // Another base: there is no item to plan from, so it is opened and nothing is solved.
    expect(getWorkspace().item).toMatchObject({ baseId: 'Amulets', prefixes: [], target: [{ modId: 'Amulets/IncreasedLife', tierDisplay: 5 }] });
    expect(asked.filter((r) => r.kind === 'item')).toHaveLength(before);
    await user.click(screen.getByRole('button', { name: 'Remove from your wanted items: maximum Life' }));
    expect(getWanted().map((w) => w.baseId)).toEqual(['Rings']);
  });

  it('is saved from the Plan tab too, once', async () => {
    setWorkspace({ ...defaultWorkspace(), lab: { ...defaultWorkspace().lab, baseId: 'Rings', targets: [LIFE, FIRE], othersOk: true } });
    const user = userEvent.setup();
    render(<LabWithTabs />);
    await user.click(await screen.findByRole('button', { name: 'Save as a wanted item' }));
    expect(getWanted()).toEqual([{ ...wanted(LIFE, FIRE), othersOk: true }]);
    expect(screen.getByRole('button', { name: 'In your wanted items' }).hasAttribute('disabled')).toBe(true);
  });
});
