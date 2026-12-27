import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OUTCOMES, parseNote, parseUses } from '../../api/craft';
import {
  COUNTING_STORAGE_KEY, countCraft, countUse, forgetCounting, getCounting, newVisit, outcomeOf, setCounting, type CraftOutcome,
} from './craftCounts';
import type { SolveRequest, SolveResult } from './solve';

const REQ = {
  kind: 'lab', from: { baseId: 'Wands', level: 82 }, baseCost: 12.345, ownPrices: { exalt: 9.876 },
  targets: [{ modId: 'Wands/A', tierDisplay: 2 }, { modId: 'Wands/B', tierDisplay: 1, slot: 4 }, { modId: 'Wands/C', tierDisplay: 3, slot: 4 }],
} as unknown as SolveRequest;
const SOLVED = { outcome: 'solved', cost: 412.7 } as const;
const settle = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

let send: ReturnType<typeof vi.fn<(url: string, init: RequestInit) => Promise<Response>>>;
const bodies = (): Record<string, unknown>[] => send.mock.calls.map(([, init]) => JSON.parse(init.body as string) as Record<string, unknown>);
beforeEach(() => {
  localStorage.clear();
  newVisit();
  forgetCounting();
  send = vi.fn(() => Promise.resolve(new Response('{}')));
  vi.stubGlobal('fetch', send);
  vi.stubEnv('VITE_CRAFT_COUNTS', 'on');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'globalPrivacyControl');
});

describe('the note', () => {
  it('names the craft and the ranges it fell in, and no typed price', () => {
    countCraft(REQ, { tab: 'plan' }, SOLVED, 2300);
    expect(send.mock.calls[0]![0]).toBe('/api/craft');
    expect(bodies()).toEqual([{
      tab: 'plan', base: 'Wands', level: 82, slots: [[['Wands/A', 2]], [['Wands/B', 1], ['Wands/C', 3]]], ready: false,
      outcome: 'solved', cost: '100 to 1k', time: '1 to 5 s',
    }]);
    expect(JSON.stringify(bodies())).not.toMatch(/412|12\.345|9\.876|2300/);
  });

  it('is one the server takes', () => {
    countCraft(REQ, { tab: 'plan', ready: true }, { outcome: 'cancelled', cost: null }, 200_000);
    expect(parseNote(bodies()[0])).toMatchObject({ outcome: 'cancelled', cost: 'none', time: 'over 2 min', ready: true });
  });

  const held = (prefixes: unknown[], suffixes: unknown[] = []): SolveRequest => ({
    kind: 'item', item: { baseId: 'Rings', level: 70, rarity: 'rare', prefixes, suffixes }, another: 7.77, targets: [{ modId: 'Rings/Want', tierDisplay: 1 }],
  }) as unknown as SolveRequest;

  it('of a held item says its modifiers, their tiers and what is locked or from a bone, and nothing else of it', () => {
    countCraft(held([{ modId: 'Rings/Life', tierDisplay: 3, fractured: true, roll: 'Storm Loop 129' }],
      [{ modId: 'Rings/Fire', tierDisplay: 2, desecrated: true }, { modId: 'Rings/Cold', tierDisplay: 1 }]), { tab: 'item' }, SOLVED, 10);
    expect(bodies()[0]).toEqual({
      tab: 'item', base: 'Rings', level: 70, slots: [[['Rings/Want', 1]]], ready: false, outcome: 'solved', cost: '100 to 1k', time: 'under 1 s',
      held: { rarity: 'rare', mods: [['Rings/Life', 3, 'f'], ['Rings/Fire', 2, 'd'], ['Rings/Cold', 1, '']] },
    });
    expect(parseNote(bodies()[0])).toEqual(bodies()[0]);
  });

  it('counts an item pasted again after each orb as the one craft', () => {
    countCraft(held([]), { tab: 'item' }, SOLVED, 10);
    countCraft(held([{ modId: 'Rings/Life', tierDisplay: 3 }]), { tab: 'item' }, SOLVED, 10);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('when it is sent', () => {
  it('once a visit for each craft, however often it is solved again', () => {
    countCraft(REQ, { tab: 'plan' }, { outcome: 'ranout', cost: null }, 10);
    countCraft({ ...REQ, playOut: true, effort: { maxMillis: 1, maxNodes: 1 } }, { tab: 'plan' }, SOLVED, 10);
    expect(send).toHaveBeenCalledTimes(1);
    countCraft({ ...REQ, from: { baseId: 'Wands', level: 81 } } as SolveRequest, { tab: 'plan' }, SOLVED, 10);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('never by a build that does not count', () => {
    for (const v of [undefined, '', 'off']) {
      vi.stubEnv('VITE_CRAFT_COUNTS', v);
      countCraft(REQ, { tab: 'plan' }, SOLVED, 10);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('never for a player who switched it off, on this visit or the next', () => {
    setCounting(false);
    countCraft(REQ, { tab: 'plan' }, SOLVED, 10);
    forgetCounting(); // a new page, reading what was stored
    countCraft(REQ, { tab: 'plan' }, SOLVED, 10);
    expect(send).not.toHaveBeenCalled();
    setCounting(true);
    countCraft(REQ, { tab: 'plan' }, SOLVED, 10);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('never where the browser asks sites not to share, until the player says otherwise', () => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true });
    expect(getCounting()).toBe(false);
    localStorage.setItem(COUNTING_STORAGE_KEY, 'on');
    forgetCounting();
    expect(getCounting()).toBe(true);
  });

  it('never where the choice cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(getCounting()).toBe(false);
  });

  it('no more this visit once the server is not counting; a limit is only a pause', async () => {
    const other = (level: number): SolveRequest => ({ ...REQ, from: { baseId: 'Wands', level } }) as SolveRequest;
    send.mockResolvedValueOnce(new Response('{}', { status: 429 }));
    countCraft(other(1), { tab: 'plan' }, SOLVED, 10);
    await settle();
    send.mockResolvedValueOnce(new Response('{}', { status: 503 }));
    countCraft(other(2), { tab: 'plan' }, SOLVED, 10);
    await settle();
    countCraft(other(3), { tab: 'plan' }, SOLVED, 10);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('never breaks a craft: offline, or with no way to send at all', async () => {
    send.mockRejectedValueOnce(new Error('offline'));
    expect(() => { countCraft(REQ, { tab: 'plan' }, SOLVED, 10); }).not.toThrow();
    await settle();
    newVisit();
    vi.stubGlobal('fetch', () => { throw new Error('no fetch'); });
    expect(() => { countCraft(REQ, { tab: 'plan' }, SOLVED, 10); }).not.toThrow();
  });
});

describe('how a craft ended', () => {
  const lab = (markov: object, basis?: object): SolveResult => ({
    kind: 'lab', result: {}, alts: null, markov: { applicable: true, feasible: true, expectedCost: 50, bound: 'exact', ...markov }, ...(basis ? { basis } : {}),
  }) as unknown as SolveResult;

  it('tells an exact answer from a limit, a solve that ran out and a craft with none', () => {
    expect(outcomeOf(lab({}))).toEqual({ outcome: 'solved', cost: 50 });
    expect(outcomeOf(lab({ bound: 'upper' }))).toEqual({ outcome: 'bound', cost: 50 });
    expect(outcomeOf(lab({ feasible: false, stoppedEarly: true, expectedCost: Infinity }))).toEqual({ outcome: 'ranout', cost: null });
    expect(outcomeOf(lab({ feasible: false, tooMany: true, expectedCost: Infinity }))).toEqual({ outcome: 'toomany', cost: null });
    expect(outcomeOf(lab({ feasible: false, expectedCost: Infinity }))).toEqual({ outcome: 'impossible', cost: null });
  });

  it('uses only endings the server takes: it drops a note with any other', () => {
    const all: Record<CraftOutcome, true> = { solved: true, bound: true, ranout: true, toomany: true, impossible: true, failed: true, cancelled: true };
    expect(Object.keys(all).sort()).toEqual([...OUTCOMES].sort());
  });

  it('gives no cost where the numbers are not prices', () => {
    expect(outcomeOf(lab({}, { found: true }))).toEqual({ outcome: 'solved', cost: null });
  });
});

describe('which parts of the site a visit used', () => {
  const see = (state: 'hidden' | 'visible'): void => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  };

  it('says each once, in one note, when the page is hidden and not before', () => {
    countUse('sell'); countUse('along'); countUse('sell');
    see('visible');
    expect(send).not.toHaveBeenCalled();
    see('hidden');
    expect(bodies()).toEqual([{ used: ['along', 'sell'] }]);
    expect(parseUses(bodies()[0])).toEqual(['along', 'sell']);
    see('visible'); countUse('along'); see('hidden');
    expect(send).toHaveBeenCalledTimes(1);
    countUse('trade'); see('hidden');
    expect(bodies()[1]).toEqual({ used: ['trade'] });
  });

  it('sends nothing for a visit that used none, or a player who switched counting off since', () => {
    see('hidden');
    countUse('along');
    setCounting(false);
    see('hidden');
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing in a build that does not count, nor once the server has refused', async () => {
    vi.stubEnv('VITE_CRAFT_COUNTS', '');
    countUse('along'); see('hidden');
    vi.stubEnv('VITE_CRAFT_COUNTS', 'on');
    see('hidden');
    expect(send).not.toHaveBeenCalled();
    send.mockResolvedValue(new Response('{}', { status: 503 }));
    countUse('along'); see('hidden');
    await settle();
    countUse('sell'); see('hidden');
    expect(send).toHaveBeenCalledTimes(1);
  });
});
