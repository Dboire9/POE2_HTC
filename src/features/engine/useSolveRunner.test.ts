import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SolveRequest, SolveResult } from '../../lib/solve';

const mocks = vi.hoisted(() => ({ solve: vi.fn(), countCraft: vi.fn() }));
vi.mock('../../lib/engineClient', async (orig) => ({ ...(await orig<typeof import('../../lib/engineClient')>()), solve: mocks.solve }));
vi.mock('../../lib/craftCounts', async (orig) => ({ ...(await orig<typeof import('../../lib/craftCounts')>()), countCraft: mocks.countCraft }));

import { AppUpdated, SolveCancelled } from '../../lib/engineClient';
import { useSolveRunner } from './useSolveRunner';

const REQ = { kind: 'lab' } as unknown as SolveRequest;
const RES = { kind: 'lab', markov: { applicable: true, feasible: true, expectedCost: 5, bound: 'exact' } } as unknown as SolveResult;
const AS = { tab: 'plan' } as const;

/** Each solve's promise, in hand; `cancel` rejects it as the real client does. */
let solves: { resolve: (r: SolveResult) => void; reject: (e: unknown) => void }[];
beforeEach(() => {
  solves = [];
  mocks.countCraft.mockReset();
  mocks.solve.mockReset().mockImplementation(() => {
    let hands!: (typeof solves)[number];
    const promise = new Promise<SolveResult>((resolve, reject) => { hands = { resolve, reject }; });
    solves.push(hands);
    return { promise, cancel: () => { hands.reject(new SolveCancelled()); } };
  });
});
const handlers = () => ({ onResult: vi.fn(), onError: vi.fn() });
const outcomes = (): string[] => mocks.countCraft.mock.calls.map((c) => (c[2] as { outcome: string }).outcome);

describe('counting the crafts a player asks for', () => {
  it('counts one when its answer lands', async () => {
    const { result } = renderHook(() => useSolveRunner());
    const h = handlers();
    act(() => { result.current.run(REQ, h, AS); });
    await act(async () => { solves[0]!.resolve(RES); await Promise.resolve(); });
    await waitFor(() => { expect(h.onResult).toHaveBeenCalledWith(RES); });
    expect(mocks.countCraft).toHaveBeenCalledExactlyOnceWith(REQ, AS, { outcome: 'solved', cost: 5 }, expect.any(Number));
  });

  it('counts one the player cancels, and one that fails, each as what it was', async () => {
    const { result } = renderHook(() => useSolveRunner());
    const h = handlers();
    act(() => { result.current.run(REQ, h, AS); });
    act(() => { result.current.cancel(); });
    await waitFor(() => { expect(outcomes()).toEqual(['cancelled']); });
    expect(h.onError).not.toHaveBeenCalled();
    act(() => { result.current.run(REQ, h, AS); });
    act(() => { solves[1]!.reject(new Error('boom')); });
    await waitFor(() => { expect(outcomes()).toEqual(['cancelled', 'failed']); });
    expect(h.onError).toHaveBeenCalledTimes(1);
  });

  it('counts neither a craft another replaced, nor a site that was redeployed, nor a solve nobody asked for', async () => {
    const { result } = renderHook(() => useSolveRunner());
    const h = handlers();
    act(() => { result.current.run(REQ, h, AS); });
    act(() => { result.current.run(REQ, h, AS); });
    act(() => { solves[0]!.reject(new SolveCancelled()); });
    act(() => { solves[1]!.reject(new AppUpdated()); });
    await waitFor(() => { expect(h.onError).toHaveBeenCalledTimes(1); });
    const quiet = vi.fn();
    act(() => { result.current.runQuietly(REQ, quiet); });
    await act(async () => { solves[2]!.resolve(RES); await Promise.resolve(); });
    await waitFor(() => { expect(quiet).toHaveBeenCalled(); });
    act(() => { result.current.run(REQ, h); }); // Check my method's: no `countAs`
    await act(async () => { solves[3]!.resolve(RES); await Promise.resolve(); });
    await waitFor(() => { expect(h.onResult).toHaveBeenCalled(); });
    expect(mocks.countCraft).not.toHaveBeenCalled();
  });
});

describe('a cancel the player pressed', () => {
  it('is said until the next solve, and not where another tab’s solve cut this one short', async () => {
    const { result } = renderHook(() => useSolveRunner());
    act(() => { result.current.cancel(); }); // nothing runs
    expect(result.current.cancelled).toBe(false);
    act(() => { result.current.run(REQ, handlers()); });
    await act(async () => { solves[0]!.reject(new SolveCancelled()); await Promise.resolve(); });
    await waitFor(() => { expect(result.current.computing).toBe(false); });
    expect(result.current.cancelled).toBe(false);
    act(() => { result.current.run(REQ, handlers()); });
    act(() => { result.current.cancel(); });
    await waitFor(() => { expect(result.current.computing).toBe(false); });
    expect(result.current.cancelled).toBe(true);
    act(() => { result.current.run(REQ, handlers()); });
    expect(result.current.cancelled).toBe(false);
  });
});

describe('a solve nobody asked for, and what follows it', () => {
  it('goes on to the next once it is over, answered or failed', async () => {
    const { result } = renderHook(() => useSolveRunner());
    const then = vi.fn();
    act(() => { result.current.runQuietly(REQ, vi.fn(), then); });
    await act(async () => { solves[0]!.resolve(RES); await Promise.resolve(); });
    await waitFor(() => { expect(then).toHaveBeenCalledTimes(1); });
    act(() => { result.current.runQuietly(REQ, vi.fn(), then); });
    await act(async () => { solves[1]!.reject(new Error('boom')); await Promise.resolve(); });
    await waitFor(() => { expect(then).toHaveBeenCalledTimes(2); });
  });

  // Seen in the browser tests: the follow-up cancelled the Tablets solve the player had just started, without a word.
  it('stops there when a solve on another tab cut it short', async () => {
    const { result } = renderHook(() => useSolveRunner());
    const then = vi.fn();
    act(() => { result.current.runQuietly(REQ, vi.fn(), then); });
    act(() => { solves[0]!.reject(new SolveCancelled()); }); // what the client does when another runner starts one
    await waitFor(() => { expect(result.current.quiet).toBe(false); });
    expect(then).not.toHaveBeenCalled();
  });
});
