import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import type { SolveRequest } from '../../lib/solve';

// "Any two elemental resistances" (TODO 53) on both tabs: what the player sees, and what the planner is asked.
const mocks = vi.hoisted(() => ({ solve: vi.fn(), loadEngine: vi.fn() }));
vi.mock('../../lib/engineClient', async (orig) => ({
  ...(await orig<typeof import('../../lib/engineClient')>()), solve: mocks.solve, prewarm: () => undefined,
}));
vi.mock('../../lib/engine', async (orig) => ({ ...(await orig<typeof import('../../lib/engine')>()), loadEngine: mocks.loadEngine }));

import { fractureBox, slotsOn } from '../../test/lab';
import { ItemActions, LabWithTabs } from '../../test/shells';
import { defaultWorkspace, getWorkspace, setWorkspace } from '../../lib/workspace';

const engine = { data: loadShippedPatch(SHIPPED_PATCH_DIR), prices: loadFrozenPrices() };
const asked: SolveRequest[] = [];
const RES = ['Rings/FireResistance', 'Rings/ColdResistance', 'Rings/LightningResistance'];
const three = RES.map((modId) => ({ modId, tierDisplay: 3, slot: 0 }));
const textOf = (id: string): string => engine.data.mods.get(id)!.text!;

beforeEach(() => {
  localStorage.clear();
  asked.length = 0;
  mocks.loadEngine.mockResolvedValue(engine);
  mocks.solve.mockImplementation((req: SolveRequest) => {
    asked.push(req);
    const markov = { applicable: true, feasible: true, expectedCost: 5, converged: true, bound: 'exact', assumedOdds: false, nodes: [], edges: [] };
    const lists = { frontier: [], plansEvaluated: 0, assumedOdds: false };
    return { promise: Promise.resolve(req.kind === 'item' ? { kind: 'item', plan: lists, markov } : { kind: 'lab', result: lists, alts: null, markov }), cancel: () => undefined };
  });
});
afterEach(cleanup);

const many = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'How many of them' });
const ask = (n: 1 | 2) => fireEvent.change(many(), { target: { value: String(n) } });
const lab = () => {
  setWorkspace({ ...defaultWorkspace(), lab: { ...defaultWorkspace().lab, baseId: 'Rings', targets: [...three] } });
  render(<LabWithTabs />);
};

describe('Plan from scratch', () => {
  it('takes a second place on the side, and gives it back', async () => {
    lab();
    await waitFor(() => expect(slotsOn('suffix')).toBe('1 of 3'));
    ask(2);
    expect(slotsOn('suffix')).toBe('2 of 3');
    expect(getWorkspace().lab.targets.map((t) => [t.modId, t.tierDisplay, t.slot])).toEqual([0, 1].flatMap((s) => RES.map((m) => [m, 3, s])));
    fireEvent.change(screen.getByRole('combobox', { name: 'Target tier for Any two elemental resistances' }), { target: { value: '4' } });
    expect(getWorkspace().lab.targets.every((t) => t.tierDisplay === 4)).toBe(true);
    ask(1);
    expect(slotsOn('suffix')).toBe('1 of 3');
    expect(getWorkspace().lab.targets).toHaveLength(3);
  });

  it('takes another modifier beside the three in both places, in one press', async () => {
    lab();
    await waitFor(() => many());
    ask(2);
    fireEvent.click(screen.getByRole('button', { name: 'More choices for Any two elemental resistances' }));
    fireEvent.click(screen.getByRole('button', { name: 'Or another modifier…' }));
    fireEvent.click(screen.getByRole('button', { name: `Add ${textOf('Rings/ChaosResistance')}` }));
    const chaos = getWorkspace().lab.targets.filter((t) => t.modId === 'Rings/ChaosResistance');
    expect(chaos.map((t) => t.slot)).toEqual([0, 1]);
    expect(slotsOn('suffix')).toBe('2 of 3');
    expect(screen.getAllByRole('button', { name: /^Remove .* from the target$/ })).toHaveLength(4);
  });

  it('puts a fractured one on the base once', async () => {
    lab();
    await waitFor(() => many());
    ask(2);
    fireEvent.click(screen.getByRole('button', { name: 'More choices for Any two elemental resistances' }));
    fireEvent.click(screen.getByRole('button', { name: 'Set each on its own' }));
    fireEvent.click(fractureBox(textOf(RES[0]!)));
    fireEvent.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    const from = (asked[0] as Extract<SolveRequest, { kind: 'lab' }>).from;
    expect('item' in from && from.item.suffixes.map((m) => m.modId)).toEqual([RES[0]]);
  });
});

describe('I have an item', () => {
  it('counts the one it holds as one of the two', async () => {
    setWorkspace({ ...defaultWorkspace(), mode: 'item', item: {
      ...defaultWorkspace().item, baseId: 'Rings', rarity: 'rare', suffixes: [{ modId: RES[0]!, tierDisplay: 2 }], subMode: 'plan', target: [...three],
    } });
    render(<ItemActions />);
    await waitFor(() => many());
    const tally = () => document.querySelector('[data-tally]')!.textContent;
    expect(tally()).toBe('1 modifier: 1 already on your item');
    ask(2);
    expect(tally()).toBe('2 modifiers: 1 already on your item · 1 to add');
    expect(many().selectedOptions[0]).toHaveTextContent('Any two of');
    fireEvent.click(screen.getByRole('button', { name: `Remove ${textOf(RES[1]!)} from the target` }));
    // Two left to hold two of: both, each its own.
    expect(getWorkspace().item.target).toEqual([{ modId: RES[0], tierDisplay: 3 }, { modId: RES[2], tierDisplay: 3 }]);
  });
});
