import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import type { SolveRequest } from '../../lib/solve';
import { forgetCounting, newVisit } from '../../lib/craftCounts';

// "Other modifiers are fine": what each tab asks the planner once it is ticked, and the cheaper cost offered while it is not.
const mocks = vi.hoisted(() => ({ solve: vi.fn(), loadEngine: vi.fn() }));
vi.mock('../../lib/engineClient', async (orig) => ({
  ...(await orig<typeof import('../../lib/engineClient')>()), solve: mocks.solve, prewarm: () => undefined,
}));
vi.mock('../../lib/engine', async (orig) => ({ ...(await orig<typeof import('../../lib/engine')>()), loadEngine: mocks.loadEngine }));

import { openBase, openPicker, slotsOn } from '../../test/lab';
import { ItemActions, LabWithTabs } from '../../test/shells';
import { defaultWorkspace, getWorkspace, setWorkspace } from '../../lib/workspace';

const engine = { data: loadShippedPatch(SHIPPED_PATCH_DIR), prices: loadFrozenPrices() };
const lists = { frontier: [], plansEvaluated: 0, assumedOdds: false };
const answer = (expectedCost: number, more: object = {}) =>
  ({ applicable: true, feasible: true, expectedCost, converged: true, bound: 'exact', assumedOdds: false, nodes: [], edges: [], ...more });
const asked: SolveRequest[] = [];
const notes: unknown[] = [];
let strict: object;
let loose: object;
const spareOf = (r: SolveRequest | undefined) => (r && 'spare' in r ? r.spare : undefined);

beforeEach(() => {
  localStorage.clear();
  setWorkspace(defaultWorkspace());
  newVisit();
  forgetCounting();
  asked.length = 0;
  notes.length = 0;
  strict = answer(284);
  loose = answer(146);
  mocks.loadEngine.mockResolvedValue(engine);
  mocks.solve.mockImplementation((req: SolveRequest) => {
    asked.push(req);
    const markov = spareOf(req) ? loose : strict;
    return {
      promise: Promise.resolve(req.kind === 'item' ? { kind: 'item', plan: lists, markov } : { kind: 'lab', result: lists, alts: null, markov }),
      cancel: () => undefined,
    };
  });
  vi.stubEnv('VITE_CRAFT_COUNTS', 'on');
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/craft') notes.push(JSON.parse(init!.body as string));
    return Promise.resolve(new Response('{}'));
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

type User = ReturnType<typeof userEvent.setup>;
const find = async (user: User) => user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
const pick = async (user: User, side: 'prefix' | 'suffix') => {
  await waitFor(() => { openPicker(side); });
  await user.click((await screen.findAllByRole('button', { name: /^Add / })).find((b) => !b.hasAttribute('disabled'))!);
};
const box = () => screen.getByRole('checkbox', { name: 'Other modifiers are fine' });
const offer = () => screen.queryByRole('button', { name: /if other modifiers are fine$/ });
const openPlan = async (): Promise<User> => {
  const user = userEvent.setup();
  render(<LabWithTabs />);
  await pick(user, 'prefix');
  return user;
};
const settle = () => new Promise((done) => setTimeout(done, 50));

describe('Plan from scratch: "Other modifiers are fine"', () => {
  it('is not there before a modifier is picked, and off until the player ticks it', async () => {
    render(<LabWithTabs />);
    await waitFor(() => { openPicker('prefix'); });
    expect(screen.queryByRole('checkbox', { name: 'Other modifiers are fine' })).toBeNull();
    cleanup();
    const user = await openPlan();
    expect(box()).not.toBeChecked();
    await find(user);
    expect(spareOf(asked[0])).toBeUndefined();
  });

  it('asks with every unnamed place free, and follows as modifiers come and go', async () => {
    const user = await openPlan();
    await user.click(box());
    await find(user);
    expect(spareOf(asked[0])).toEqual({ prefixes: 2, suffixes: 3 });
    await pick(user, 'suffix');
    await find(user);
    expect(spareOf(asked.at(-1))).toEqual({ prefixes: 2, suffixes: 2 });
    await user.click(screen.getAllByRole('button', { name: /^Remove / })[0]!);
    await find(user);
    expect(spareOf(asked.at(-1))).toEqual({ prefixes: 3, suffixes: 2 });
  });

  it('takes the place of the places picked one by one, and leaves both sides open to more modifiers', async () => {
    const user = await openPlan();
    openPicker('prefix');
    await user.click(screen.getByRole('button', { name: /^Any prefix will do/ }));
    expect(slotsOn('prefix')).toBe('2 of 3');
    await user.click(box());
    expect(slotsOn('prefix')).toBe('1 of 3');
    expect(screen.queryByText(/anything, or empty/)).toBeNull();
    openPicker('prefix');
    expect(screen.queryByRole('button', { name: /will do/ })).toBeNull();
    expect(screen.getByText('fixed step lists don’t use it')).toBeInTheDocument();
  });

  it('marks the answer as for other choices when it is ticked after it', async () => {
    const user = await openPlan();
    await find(user);
    await screen.findByText('Average cost');
    expect(screen.queryByText('for your previous choices')).toBeNull();
    await user.click(box());
    expect(await screen.findByText('for your previous choices')).toBeInTheDocument();
  });

  it('stays through a base change, and Reset clears it', async () => {
    const user = await openPlan();
    await user.click(box());
    openBase();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Base' }), 'Rings');
    expect(getWorkspace().lab).toMatchObject({ baseId: 'Rings', targets: [], othersOk: true });
    await pick(user, 'prefix');
    expect(box()).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(getWorkspace().lab.othersOk).toBe(false);
  });
});

describe('Plan from scratch: the cheaper cost beside the answer', () => {
  it('is worked out by itself, on a short clock, and not counted as a craft', async () => {
    const user = await openPlan();
    await find(user);
    expect(await screen.findByRole('button', { name: '146 ex if other modifiers are fine' })).toBeInTheDocument();
    expect(asked).toHaveLength(2);
    expect(spareOf(asked[1])).toEqual({ prefixes: 2, suffixes: 3 });
    expect(asked[1]!.effort!.maxMillis).toBeLessThanOrEqual(15_000);
    expect(asked[1]!.effort!.withBonesMillis).toBeLessThanOrEqual(15_000);
    const same = (r: SolveRequest) => JSON.stringify({ ...r, spare: undefined, effort: undefined });
    expect(same(asked[1]!)).toBe(same(asked[0]!));
    expect(notes).toHaveLength(1);
  });

  it('waits for the spread, and leaves out the budget search', async () => {
    strict = answer(284, { routes: {} });
    const user = await openPlan();
    await user.type(screen.getByLabelText(/^Budget/), '50');
    await find(user);
    await waitFor(() => { expect(asked).toHaveLength(3); });
    expect(asked[1]).toMatchObject({ playOut: true, budget: 50 });
    expect(asked[2]).not.toHaveProperty('budget');
    expect(asked[2]).not.toHaveProperty('want');
  });

  it('ticks the box and solves in one press', async () => {
    const user = await openPlan();
    await find(user);
    await user.click(await screen.findByRole('button', { name: /if other modifiers are fine$/ }));
    expect(box()).toBeChecked();
    await waitFor(() => { expect(screen.getByText('Average cost').nextElementSibling).toHaveTextContent('146 ex'); });
    await settle();
    expect(offer()).toBeNull();
    expect(asked).toHaveLength(3);
    expect(screen.queryByText('for your previous choices')).toBeNull();
  });

  it.each([
    ['barely cheaper', answer(280)],
    ['only a lower limit', answer(20, { bound: 'lower' })],
    ['no answer', { applicable: true, feasible: false }],
  ])('is not shown when %s', async (_name, other) => {
    loose = other;
    const user = await openPlan();
    await find(user);
    await waitFor(() => { expect(asked).toHaveLength(2); });
    await settle();
    expect(offer()).toBeNull();
    expect(screen.getByText('Average cost')).toBeInTheDocument();
  });

  it('leads with the saving at half the cost or less, and one press still ticks the box and solves', async () => {
    loose = answer(100);
    const user = await openPlan();
    await find(user);
    const wide = await screen.findByRole('button', { name: '64% cheaper 100 ex if other modifiers are fine' });
    await user.click(screen.getByRole('button', { name: 'About the cheaper cost' }));
    expect(screen.getByRole('note', { name: 'About the cheaper cost' })).toHaveTextContent('holds only what you asked for');
    await user.click(wide);
    expect(box()).toBeChecked();
    await waitFor(() => { expect(screen.getByText('Average cost').nextElementSibling).toHaveTextContent('100 ex'); });
  });

  it.each([
    ['at least, beside a cost that is itself a lower limit', { bound: 'lower' }, {}, 'At least 64% cheaper 100 ex if other modifiers are fine'],
    ['at least, when its own solve ran out', {}, { bound: 'upper' }, /^At least 64% cheaper ≤ ?100 ex if other/],
    ['no saving beside an upper limit, which may cost less itself', { bound: 'upper' }, {}, '100 ex if other modifiers are fine'],
  ])('says %s', async (_name, dear, cheap, name) => {
    strict = answer(284, dear);
    loose = answer(100, cheap);
    const user = await openPlan();
    await find(user);
    expect(await screen.findByRole('button', { name })).toBeInTheDocument();
  });

  it('says "at most" with the sign when its own solve ran out', async () => {
    loose = answer(146, { bound: 'upper' });
    const user = await openPlan();
    await find(user);
    expect(await screen.findByRole('button', { name: /^≤ ?146 ex if other/ })).toBeInTheDocument();
  });
});

describe('I have an item: "Other modifiers are fine"', () => {
  it('asks for the item and its from-scratch comparison with every unnamed place free', async () => {
    const user = userEvent.setup();
    render(<ItemActions />);
    await user.click(await screen.findByRole('button', { name: /Finish this item/i }));
    await pick(user, 'prefix');
    expect(box()).not.toBeChecked();
    await user.click(box());
    await find(user);
    await waitFor(() => { expect(asked).toHaveLength(2); });
    expect(asked.map((r) => [r.kind, spareOf(r)])).toEqual([['item', { prefixes: 2, suffixes: 3 }], ['lab', { prefixes: 2, suffixes: 3 }]]);
    await user.click(screen.getByRole('button', { name: 'About the target' }));
    expect(screen.getByRole('note', { name: 'About the target' })).toHaveTextContent('Anything else on your item may stay or go');
  });
});
