import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import type { SolveRequest } from '../../lib/solve';
import { forgetCounting, newVisit } from '../../lib/craftCounts';

// The comparison is a solve nobody asked for: what it asks, when, and what it must never do to the answer.
const mocks = vi.hoisted(() => ({ solve: vi.fn(), loadEngine: vi.fn(), solving: vi.fn() }));
vi.mock('../../lib/engineClient', async (orig) => ({
  ...(await orig<typeof import('../../lib/engineClient')>()), solve: mocks.solve, solving: mocks.solving, prewarm: () => undefined,
}));
vi.mock('../../lib/engine', async (orig) => ({ ...(await orig<typeof import('../../lib/engine')>()), loadEngine: mocks.loadEngine }));

import { DEFAULT_EFFORT, setEffort } from '../../lib/searchEffort';
import { openPicker } from '../../test/lab';
import { ItemActions, LabWithTabs } from '../../test/shells';
import { getWorkspace, setWorkspace } from '../../lib/workspace';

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
  mocks.solving.mockReturnValue(false);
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
const whiteSide = () => screen.getByRole('group', { name: 'Start from white' });
const fromWhite = (cost: string) => waitFor(() => { expect(whiteSide()).toHaveTextContent(cost); return whiteSide(); });
const settle = () => new Promise((done) => setTimeout(done, 50));

describe('a held item, compared with the same modifiers from scratch', () => {
  it('asks for them from a white base of the same kind once the answer is in, and is not counted as a craft', async () => {
    await solveHeld();
    expect(await fromWhite('419 ex')).toBeInTheDocument();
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

  it('has no cost to show when it fails, and does not compare an item already finished', async () => {
    scratch = () => Promise.reject(new Error('no'));
    await solveHeld();
    await waitFor(() => { expect(asked).toHaveLength(3); });
    await settle();
    expect(whiteSide()).toHaveTextContent(/^Start from whitenot worked out$/);
    expect(screen.getByText('Average cost')).toBeInTheDocument();
    cleanup();
    localStorage.clear();
    asked.length = 0;
    held = answer(0);
    await solveHeld();
    await settle();
    expect(asked.map((r) => r.kind)).toEqual(['item']);
    expect(screen.queryByText('Start over or keep going?')).toBeNull();
  });

  it('never shows one craft’s comparison beside another’s answer', async () => {
    const user = await solveHeld();
    await fromWhite('419 ex');
    scratch = () => new Promise(() => undefined); // still working
    held = answer(300);
    await find(user);
    await waitFor(() => { expect(screen.getByText('Average cost').nextElementSibling).toHaveTextContent('300 ex'); });
    await settle();
    expect(whiteSide()).toHaveTextContent('working it out…');
    expect(whiteSide()).not.toHaveTextContent('419');
  });

  it('is asked for again after a play-out that cut it short', async () => {
    // No `routes`: not played out by itself, as after a slow solve.
    scratch = () => new Promise(() => undefined); // still working
    const user = await solveHeld();
    await waitFor(() => { expect(asked.at(-1)!.kind).toBe('lab'); });
    scratch = () => Promise.resolve(answer(419));
    await user.click(screen.getByRole('button', { name: /Play it out/i }));
    await fromWhite('419 ex');
    expect(asked.slice(-2).map((r) => ('playOut' in r && r.playOut ? 'play out' : r.kind))).toEqual(['play out', 'lab']);
  });
});

describe('what a white base costs', () => {
  const field = () => screen.getByRole('textbox', { name: /^A white base costs/ });
  const labs = () => asked.filter((r) => r.kind === 'lab');
  beforeEach(() => {
    // 419 ex of orbs with bases free; five bases more at a price, and the first one on top.
    scratch = () => {
      const { baseCost = 0 } = asked.at(-1) as Extract<SolveRequest, { kind: 'lab' }>;
      return Promise.resolve(answer(419 + 5 * baseCost, { restartCost: baseCost }));
    };
  });

  it('is counted in the cost beside it, the first base included, and only the last price typed is worked out', async () => {
    const user = await solveHeld();
    await fromWhite('419 ex');
    await user.type(field(), '100');
    expect(whiteSide()).toHaveTextContent('working it out…');
    expect(whiteSide()).not.toHaveTextContent('419');
    await fromWhite('1,019 ex');
    expect(labs().map((r) => (r as { baseCost?: number }).baseCost)).toEqual([undefined, 100]);
    expect(notes).toHaveLength(1); // still the one craft
    await user.clear(field());
    await fromWhite('419 ex');
  });

  it('waits for a solve that is running, which it would cancel', async () => {
    const user = await solveHeld();
    await fromWhite('419 ex');
    mocks.solving.mockReturnValue(true);
    await user.type(field(), '100');
    await new Promise((done) => setTimeout(done, 1_200));
    expect(labs()).toHaveLength(1);
    expect(whiteSide()).toHaveTextContent('working it out…');
    mocks.solving.mockReturnValue(false);
    await fromWhite('1,019 ex');
  });

  it('works out nothing on what is not a price', async () => {
    const user = await solveHeld();
    await fromWhite('419 ex');
    await user.type(field(), '100');
    await fromWhite('1,019 ex');
    await user.type(field(), 'x');
    await new Promise((done) => setTimeout(done, 800));
    expect(whiteSide()).toHaveTextContent('not a price');
    expect(labs()).toHaveLength(2);
  });

  it('stays for the next answer on that base', async () => {
    const user = await solveHeld();
    await fromWhite('419 ex');
    await user.type(field(), '100');
    await fromWhite('1,019 ex');
    held = answer(300);
    await find(user);
    await waitFor(() => { expect(labs()).toHaveLength(3); });
    expect((labs()[2] as { baseCost?: number }).baseCost).toBe(100);
    await fromWhite('1,019 ex');
  });
});

describe('"Plan it from white"', () => {
  /** The whole lab: the button fills the other tab. */
  const solveInLab = async (tick = false) => {
    const user = userEvent.setup();
    render(<LabWithTabs />);
    await user.click(await screen.findByRole('button', { name: 'I have an item' }));
    await user.click(await screen.findByRole('button', { name: /Finish this item/i }));
    await waitFor(() => { openPicker('prefix'); });
    await user.click((await screen.findAllByRole('button', { name: /^Add / })).find((b) => !b.hasAttribute('disabled'))!);
    if (tick) await user.click(screen.getByRole('checkbox', { name: 'Other modifiers are fine' }));
    await find(user);
    await fromWhite('419 ex');
    return user;
  };
  const press = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Plan it from white' }));
  const lab = (over: object) => { const ws = getWorkspace(); setWorkspace({ ...ws, lab: { ...ws.lab, ...over } }); };
  const scrolled = vi.fn();
  beforeEach(() => { vi.stubGlobal('scrollTo', scrolled); });

  it.each([false, true])('opens Plan from scratch on the craft that was compared, solved (other modifiers fine: %s)', async (tick) => {
    lab({ targets: [], baseCost: '250' });
    const user = await solveInLab(tick);
    const compared = asked.at(-1) as Extract<SolveRequest, { kind: 'lab' }>;
    const before = asked.length;
    await press(user);
    await waitFor(() => { expect(asked.length).toBeGreaterThan(before); });
    const opened = asked[before] as Extract<SolveRequest, { kind: 'lab' }>;
    // The same craft at the same prices, so the same cost: only how long it may take, and what it reports, differ.
    const craft = ({ effort: _e, uses: _u, ...r }: Extract<SolveRequest, { kind: 'lab' }>) => r;
    expect(craft(opened)).toEqual(craft(compared));
    expect(opened.baseCost).toBeUndefined();
    expect(getWorkspace().mode).toBe('plan');
    expect(getWorkspace().lab.targets).toEqual(getWorkspace().item.target);
    expect(getWorkspace().lab.othersOk).toBe(tick);
    await waitFor(() => { expect(screen.getByText('Average cost').nextElementSibling).toHaveTextContent('419 ex'); });
    expect(screen.queryByText('for your previous choices')).toBeNull();
    expect(scrolled).toHaveBeenCalledWith(0, 0);
    // The player asked for it once, on the other tab.
    expect(notes.filter((n) => (n as { ready?: boolean }).ready !== true)).toHaveLength(1);
  });

  it('takes the price of a white base with it', async () => {
    const user = await solveInLab();
    await user.type(screen.getByRole('textbox', { name: /^A white base costs/ }), '7');
    await waitFor(() => { expect((asked.at(-1) as { baseCost?: number }).baseCost).toBe(7); });
    const before = asked.length;
    await press(user);
    expect((asked[before] as { baseCost?: number }).baseCost).toBe(7);
    expect(getWorkspace().lab.baseCost).toBe('7');
    await waitFor(() => { expect(screen.getByText('Average cost').nextElementSibling).toHaveTextContent('419 ex'); });
    expect(screen.queryByText('for your previous choices')).toBeNull();
  });

  it('opens the craft of the answer it stands beside, not of fields changed since', async () => {
    const user = await solveInLab();
    const { target } = getWorkspace().item;
    const ws = getWorkspace();
    act(() => { setWorkspace({ ...ws, item: { ...ws.item, target: [], level: 40 } }); });
    await press(user);
    expect(getWorkspace().lab.targets).toEqual(target);
    expect(getWorkspace().lab.level).toBe(ws.item.level);
  });

  it('says it replaced a craft, and puts that craft back', async () => {
    const user = await solveInLab();
    const mine = [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 3 }];
    act(() => { lab({ targets: mine, baseCost: '250' }); });
    const said = vi.spyOn(toast, 'message').mockReturnValue(1);
    await press(user);
    expect(getWorkspace().lab.targets).not.toEqual(mine);
    expect(said).toHaveBeenCalledTimes(1);
    const { action } = said.mock.calls[0]![1] as { action: { label: string; onClick: () => void } };
    act(() => { action.onClick(); });
    expect(getWorkspace().lab.targets).toEqual(mine);
    expect(getWorkspace().lab.baseCost).toBe('250');
    expect(getWorkspace().mode).toBe('plan');
    said.mockRestore();
  });

  it('says nothing when there was no craft to lose', async () => {
    lab({ targets: [], baseCost: '' });
    const user = await solveInLab();
    const said = vi.spyOn(toast, 'message').mockReturnValue(1);
    await press(user);
    expect(said).not.toHaveBeenCalled();
    said.mockRestore();
  });
});

describe('a held item, when other modifiers may stay', () => {
  const offer = () => screen.queryByRole('button', { name: /if other modifiers are fine$/ });

  it('asks for the same item with every unnamed place free, on a short clock, and is not counted as a craft', async () => {
    setEffort('exhaustive');
    await solveHeld();
    await fromWhite('419 ex');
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
    expect(await fromWhite('419 ex')).toBeInTheDocument();
    expect(offer()).toBeNull();
  });
});
