import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import type { SolveRequest } from '../../lib/solve';
import { forgetCounting, newVisit } from '../../lib/craftCounts';

// The comparison is a solve nobody asked for: what it asks, when, and what it must never do to the answer.
const mocks = vi.hoisted(() => ({ solve: vi.fn(), loadEngine: vi.fn() }));
vi.mock('../../lib/engineClient', async (orig) => ({
  ...(await orig<typeof import('../../lib/engineClient')>()), solve: mocks.solve, prewarm: () => undefined,
}));
vi.mock('../../lib/engine', async (orig) => ({ ...(await orig<typeof import('../../lib/engine')>()), loadEngine: mocks.loadEngine }));

import { DEFAULT_EFFORT, setEffort } from '../../lib/searchEffort';
import { openPicker } from '../../test/lab';
import { ItemActions } from '../../test/shells';

const engine = { data: loadShippedPatch(SHIPPED_PATCH_DIR), prices: loadFrozenPrices() };
const lists = { frontier: [], plansEvaluated: 0, assumedOdds: false };
const answer = (expectedCost: number, more: object = {}) =>
  ({ applicable: true, feasible: true, expectedCost, converged: true, bound: 'exact', assumedOdds: false, nodes: [], edges: [], ...more });
const asked: SolveRequest[] = [];
const notes: unknown[] = [];
/** What each solve answers: the held item, and the same modifiers from scratch. */
let held: object;
/** The held item when other modifiers may stay. */
let looser: () => Promise<object>;
let scratch: () => Promise<object>;

beforeEach(() => {
  localStorage.clear();
  setEffort(DEFAULT_EFFORT);
  newVisit();
  forgetCounting();
  asked.length = 0;
  notes.length = 0;
  held = answer(7_340);
  looser = () => Promise.resolve(answer(7_300)); // not clearly cheaper: no offer
  scratch = () => Promise.resolve(answer(419));
  mocks.loadEngine.mockResolvedValue(engine);
  mocks.solve.mockImplementation((req: SolveRequest) => {
    asked.push(req);
    const itemWith = (markov: object) => ({ kind: 'item', plan: lists, markov });
    const promise = req.kind === 'item' ? (req.spare ? looser().then(itemWith) : Promise.resolve(itemWith(held)))
      : scratch().then((markov) => ({ kind: 'lab', result: lists, alts: null, markov }));
    return { promise, cancel: () => undefined };
  });
  vi.stubEnv('VITE_CRAFT_COUNTS', 'on');
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/craft') notes.push(JSON.parse(init!.body as string));
    return Promise.resolve(new Response('{}'));
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const find = async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
const solveHeld = async (): Promise<ReturnType<typeof userEvent.setup>> => {
  const user = userEvent.setup();
  render(<ItemActions />);
  await user.click(await screen.findByRole('button', { name: /Finish this item/i }));
  await waitFor(() => { openPicker('prefix'); });
  await user.click((await screen.findAllByRole('button', { name: /^Add / })).find((b) => !b.hasAttribute('disabled'))!);
  await find(user);
  return user;
};
const settle = () => new Promise((done) => setTimeout(done, 50));

describe('a held item, compared with the same modifiers from scratch', () => {
  it('asks for them from a white base of the same kind once the answer is in, and is not counted as a craft', async () => {
    await solveHeld();
    expect(await screen.findByText('cheaper from scratch: 419 ex')).toBeInTheDocument();
    expect(asked.map((r) => r.kind)).toEqual(['item', 'item', 'lab']);
    const [first, , second] = asked as [Extract<SolveRequest, { kind: 'item' }>, SolveRequest, Extract<SolveRequest, { kind: 'lab' }>];
    expect(second.from).toEqual({ baseId: first.item.baseId, level: first.item.level });
    expect(second.targets).toEqual(first.targets);
    expect(second.effort!.maxMillis).toBeLessThanOrEqual(15_000);
    expect(second.effort!.withBonesMillis).toBeLessThanOrEqual(15_000);
    expect(notes).toHaveLength(1);
  });

  it('waits for what the craft can cost, which is asked for first', async () => {
    held = answer(7_340, { routes: {} });
    await solveHeld();
    await waitFor(() => { expect(asked).toHaveLength(4); });
    expect(asked.map((r) => ('playOut' in r && r.playOut ? 'play out' : r.kind))).toEqual(['item', 'play out', 'item', 'lab']);
  });

  it('says nothing when it fails, and nothing about an item already finished', async () => {
    scratch = () => Promise.reject(new Error('no'));
    await solveHeld();
    await waitFor(() => { expect(asked).toHaveLength(3); });
    await settle();
    expect(screen.queryByText(/from scratch/)).toBeNull();
    expect(screen.getByText('Average cost')).toBeInTheDocument();
    cleanup();
    localStorage.clear();
    asked.length = 0;
    held = answer(0);
    await solveHeld();
    await settle();
    expect(asked.map((r) => r.kind)).toEqual(['item']);
  });

  it('never shows one craft’s comparison beside another’s answer', async () => {
    const user = await solveHeld();
    await screen.findByText('cheaper from scratch: 419 ex');
    scratch = () => new Promise(() => undefined); // still working
    held = answer(300);
    await find(user);
    await waitFor(() => { expect(screen.getByText('Average cost').nextElementSibling).toHaveTextContent('300 ex'); });
    await settle();
    expect(screen.queryByText(/from scratch/)).toBeNull();
  });
});

describe('a held item, when other modifiers may stay', () => {
  const offer = () => screen.queryByRole('button', { name: /if other modifiers are fine$/ });

  it('asks for the same item with every unnamed place free, on a short clock, and is not counted as a craft', async () => {
    setEffort('exhaustive');
    await solveHeld();
    await screen.findByText('cheaper from scratch: 419 ex');
    const [first, second] = asked as Extract<SolveRequest, { kind: 'item' }>[];
    expect(first!.spare).toBeUndefined();
    expect(second!.spare).toEqual({ prefixes: 2, suffixes: 3 });
    const same = (r: SolveRequest) => JSON.stringify({ ...r, spare: undefined, effort: undefined });
    expect(same(second!)).toBe(same(first!));
    expect(first!.effort!.maxMillis).toBeGreaterThan(15_000);
    expect(second!.effort!.maxMillis).toBeLessThanOrEqual(15_000);
    expect(notes).toHaveLength(1);
    expect(offer()).toBeNull();
  });

  it('offers it with the saving, and one press ticks the box and solves the item again', async () => {
    looser = () => Promise.resolve(answer(80));
    const user = await solveHeld();
    const wide = await screen.findByRole('button', { name: '98% cheaper 80 ex if other modifiers are fine' });
    await user.click(screen.getByRole('button', { name: 'About the cheaper cost' }));
    expect(screen.getByRole('note', { name: 'About the cheaper cost' })).toHaveTextContent('To be sure one stays, press Keep on it');
    await user.click(wide);
    expect(screen.getByRole('checkbox', { name: 'Other modifiers are fine' })).toBeChecked();
    await waitFor(() => { expect(screen.getByText('Average cost').nextElementSibling).toHaveTextContent('80 ex'); });
    await settle();
    expect(offer()).toBeNull();
    expect(screen.queryByText('for your previous choices')).toBeNull();
    // Already free: only the from-scratch comparison is left to ask for, on the same terms.
    expect(asked.slice(3).map((r) => [r.kind, 'spare' in r ? r.spare : undefined]))
      .toEqual([['item', { prefixes: 2, suffixes: 3 }], ['lab', { prefixes: 2, suffixes: 3 }]]);
  });

  it('says so when the item already has everything asked for', async () => {
    looser = () => Promise.resolve(answer(0));
    await solveHeld();
    expect(await screen.findByRole('button', { name: '100% cheaper 0 ex if other modifiers are fine' })).toBeInTheDocument();
  });

  it.each([
    ['only a lower limit', () => Promise.resolve(answer(20, { bound: 'lower' }))],
    ['no answer', () => Promise.resolve({ applicable: true, feasible: false })],
    ['a failure', () => Promise.reject(new Error('no'))],
  ])('offers nothing on %s, and still compares with a craft from scratch', async (_name, other) => {
    looser = other;
    await solveHeld();
    expect(await screen.findByText('cheaper from scratch: 419 ex')).toBeInTheDocument();
    expect(offer()).toBeNull();
  });
});
