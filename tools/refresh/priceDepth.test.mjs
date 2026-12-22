// When the hourly price PR merges by itself (priceDepth.mjs). The ruling of 2026-11-18: poe.ninja is
// the reference and a normal day merges unattended; only a new league or a feed-wide event holds it.

import { describe, it, expect } from 'vitest';
import {
  DEPTH, challengeLeague, depthBlockers, depthIndex, holdJumps, isPermanentLeague, keepPreviousIfThin, leagueAgeHours,
  newLeaguePrevious,
  leagueSinceFor, suspectsIn,
} from './priceDepth.mjs';

/** An ordinary day well into a league: nothing thin, essences churning as usual. */
const normalDay = {
  prevLeague: 'Forbidden Rites',
  league: 'Forbidden Rites',
  leagueSince: '2026-09-05',
  leagueAgeHours: 74 * 24,
  thinCount: 0,
  thinTotal: 25,
  essShare: 0.5,
};

describe('depthBlockers', () => {
  it('merges a normal day', () => {
    expect(depthBlockers(normalDay)).toEqual([]);
  });

  // Every day from 2026-11-11 to 2026-11-18 was held for this alone. The keys kept their previous
  // value, which is correct (a deleted key prices the essence at 0) — and is not a reason to hold the
  // other ~1,500 prices. `depthBlockers` is not even told about them.
  it('merges a day when essence keys had no live quote and kept their previous price', () => {
    const withRestored = { ...normalDay, restoredEssenceKeys: 26 };
    expect(depthBlockers(withRestored)).toEqual([]);
  });

  it('merges a day with one thin-and-moving currency', () => {
    expect(depthBlockers({ ...normalDay, thinCount: 1 })).toEqual([]);
  });

  it('merges at exactly a quarter thin, and holds just past it — the feed breaking, not a market', () => {
    expect(DEPTH.thinShareToBlock).toBe(0.25);
    expect(depthBlockers({ ...normalDay, thinCount: 1, thinTotal: 4 })).toEqual([]);
    const held = depthBlockers({ ...normalDay, thinCount: 7 });
    expect(held).toHaveLength(1);
    expect(held[0]).toMatch(/^7 of 25 currency\/bone lines thin and moving at once/);
  });

  it('holds a league change inside the hold, and names both leagues', () => {
    const held = depthBlockers({ ...normalDay, prevLeague: 'Runes of Aldur', leagueSince: '2026-11-18T06:00:00.000Z', leagueAgeHours: 0 });
    expect(held).toHaveLength(1);
    expect(held[0]).toMatch(/^LEAGUE CHANGED: Runes of Aldur -> Forbidden Rites/);
  });

  // The hold is hours, from when the bot first saw the league (2026-12-11; it was 7 days).
  it('holds for an hour after first sight and lets the run at one hour through', () => {
    expect(DEPTH.leagueHoldHours).toBe(1);
    const first = depthBlockers({ ...normalDay, leagueSince: '2026-12-12T07:00:00.000Z', leagueAgeHours: 0.5 });
    expect(first).toHaveLength(1);
    expect(first[0]).toMatch(/first seen 2026-12-12T07:00:00.000Z; held for the first 1 hour/);
    expect(depthBlockers({ ...normalDay, leagueAgeHours: 1 })).toEqual([]);
  });

  // The hold must end even though main's sheet is still on the OLD league: the clock is carried, so
  // the age is the true one and the league change alone no longer holds forever.
  it('lets a league change through once it is past the hold', () => {
    expect(depthBlockers({ ...normalDay, prevLeague: 'Forbidden Rites', league: 'Next League', leagueAgeHours: 1.2 })).toEqual([]);
  });

  it('holds when essentially every essence line moves at once', () => {
    const held = depthBlockers({ ...normalDay, essShare: DEPTH.essenceShareToBlock });
    expect(held).toHaveLength(1);
    expect(held[0]).toMatch(/^90% of essence lines moved over 50%/);
  });
});

describe('keepPreviousIfThin', () => {
  it('keeps the previous price for a thin key and takes every other quote', () => {
    const r = keepPreviousIfThin(
      { chaos: 42.26, regal_greater: 99.87, divine: 445.8 },
      { chaos: 66.07, regal_greater: 14.99, divine: 660.1 },
      new Set(['regal_greater']),
    );
    expect(r.prices).toEqual({ chaos: 42.26, regal_greater: 14.99, divine: 445.8 });
    expect(r.kept).toEqual(['regal_greater']);
    expect(r.unbacked).toEqual([]);
  });

  // Never 0, never deleted: `stepCost` reads either as a free orb.
  it('takes the thin quote, and names it, when there is no previous price to keep', () => {
    const r = keepPreviousIfThin(
      { chaos: 42.26, rib_ancient: 2448 },
      { chaos: 66.07, rib_ancient: 0 },
      new Set(['chaos', 'rib_ancient']),
    );
    expect(r.prices).toEqual({ chaos: 66.07, rib_ancient: 2448 });
    expect(r.unbacked).toEqual(['rib_ancient']);
    expect(keepPreviousIfThin({ jawbone: 6.045 }, undefined, new Set(['jawbone'])).prices).toEqual({ jawbone: 6.045 });
  });
});

describe('suspectsIn', () => {
  it('flags a line only when it is thin AND moving, reading depth as units traded', () => {
    const index = depthIndex([
      // 0.02 divine of volume at 0.001 divine each is 20 units: thin, and it moved.
      { id: 'greater-regal-orb', primaryValue: 0.001, volumePrimaryValue: 0.02, sparkline: { totalChange: 566 } },
      // Thin but flat: a quiet market, not a suspect.
      { id: 'perfect-regal-orb', primaryValue: 0.05, volumePrimaryValue: 1, sparkline: { totalChange: 10 } },
      // Moving but deep.
      { id: 'chaos', primaryValue: 0.1, volumePrimaryValue: 900, sparkline: { totalChange: -60 } },
      // Thin and crashing: a fall is as unreliable as a spike.
      { id: 'greater-exalted', primaryValue: 0.01, volumePrimaryValue: 0.2, sparkline: { totalChange: -70 } },
    ]);
    const ids = [['regal_greater', 'greater-regal-orb'], ['regal_perfect', 'perfect-regal-orb'], ['chaos', 'chaos'], ['vaal', 'vaal'], ['exalt_greater', 'greater-exalted']];
    expect(suspectsIn(index, ids, 'currency').map((x) => x.name)).toEqual(['regal_greater', 'exalt_greater']);
  });
});

describe('leagueAgeHours', () => {
  const now = Date.parse('2026-12-12T08:00:00.000Z');
  it('reads an ISO timestamp in hours', () => {
    expect(leagueAgeHours('2026-12-12T07:30:00.000Z', now)).toBe(0.5);
    expect(leagueAgeHours('2026-12-12T07:00:00.000Z', now)).toBe(1);
  });
  it('still reads an old date-only value, as midnight UTC', () => {
    expect(leagueAgeHours('2026-09-05', Date.parse('2026-09-06T00:00:00.000Z'))).toBe(24);
    expect(leagueAgeHours('2026-12-12', now)).toBe(8);
  });
  it('treats an unreadable value as just seen, which holds', () => {
    expect(leagueAgeHours('', now)).toBe(0);
    expect(leagueAgeHours(undefined, now)).toBe(0);
  });
});

describe('leagueSinceFor', () => {
  const now = '2026-12-12T09:00:00.000Z';
  const prev = { league: 'Forbidden Rites', leagueSince: '2026-09-05' };
  it('keeps main\'s own record while the league is unchanged', () => {
    expect(leagueSinceFor({ league: 'Forbidden Rites', prev, carry: undefined, now })).toBe('2026-09-05');
  });
  it('starts the clock now on first sight of a league', () => {
    expect(leagueSinceFor({ league: 'Next League', prev, carry: undefined, now })).toBe(now);
  });
  // Main is still on the old league because the held PR never merged: without the carry every run would
  // read "first sight" and the hold would never end.
  it('carries the clock from the bot PR branch when it saw this league first', () => {
    const carry = { league: 'Next League', leagueSince: '2026-12-12T07:00:00.000Z' };
    expect(leagueSinceFor({ league: 'Next League', prev, carry, now })).toBe('2026-12-12T07:00:00.000Z');
  });
  it('ignores a carried sheet for a different league', () => {
    const carry = { league: 'Standard', leagueSince: '2026-12-09T07:00:00.000Z' };
    expect(leagueSinceFor({ league: 'Next League', prev, carry, now })).toBe(now);
  });
});

describe('between leagues', () => {
  const ids = (...xs) => xs.map((id) => ({ id, name: id }));
  it('has no challenge league when only the permanent economies are listed', () => {
    expect(challengeLeague(ids('Standard', 'Hardcore'))).toBeUndefined();
    expect(challengeLeague(ids('Standard', 'Hardcore', 'HC Standard', 'SSF Standard', 'Hardcore SSF', 'Ruthless', 'Early Access'))).toBeUndefined();
    expect(challengeLeague([])).toBeUndefined();
  });
  it('picks the first temporary league, never its hardcore twin or Standard', () => {
    expect(challengeLeague(ids('Forbidden Rites', 'HC Forbidden Rites', 'Standard', 'Hardcore'))).toBe('Forbidden Rites');
    expect(challengeLeague(ids('Standard', 'Next League', 'Hardcore'))).toBe('Next League');
  });
  it('tells a league name from a permanent one by its words', () => {
    expect(isPermanentLeague('HC Early Access')).toBe(true);
    expect(isPermanentLeague('Standard')).toBe(true);
    expect(isPermanentLeague('Conquerors of Wraeclast')).toBe(false);
    expect(isPermanentLeague('HC Conquerors of Wraeclast')).toBe(false);
  });
});

// The maintainer's ruling, 2026-12-11: on the first run of a NEW league a thin line takes the new
// league's quote, because its "previous" price is the old economy's (often 5-50x off).
describe('newLeaguePrevious', () => {
  const prev = { chaos: 30.53, regal: 2.83 };
  const fresh = { chaos: 357.2, regal: 2.767 };
  const thin = new Set(['chaos']);

  it('keeps the previous price for a thin line within the same league', () => {
    const r = keepPreviousIfThin(fresh, newLeaguePrevious(prev, false), thin);
    expect(r.prices).toEqual({ chaos: 30.53, regal: 2.767 });
  });

  it('takes the new league\'s thin quote on a league change, listed as unbacked', () => {
    const r = keepPreviousIfThin(fresh, newLeaguePrevious(prev, true), thin);
    expect(r.prices).toEqual({ chaos: 357.2, regal: 2.767 });
    expect(r.unbacked).toEqual(['chaos']);
  });
});

// One bad quote used to reach every player within the hour (found by the test campaign of 2026-12-22).
describe('holdJumps', () => {
  const prev = { prices: { chaos: 30, regal: 2 }, bones: { rib: 5 } };

  it('keeps the previous price on a tenfold jump, either way, and lets everything else through', () => {
    const r = holdJumps({ prices: { chaos: 3000, regal: 2.6, new: 7 }, bones: { rib: 0.1 } }, prev);
    expect(r.sections).toEqual({ prices: { chaos: 30, regal: 2.6, new: 7 }, bones: { rib: 5 } });
    expect(r.pending).toEqual({ 'prices.chaos': 3000, 'bones.rib': 0.1 });
    expect(r.held).toEqual(['prices.chaos', 'bones.rib']);
  });

  it('takes the jump once the next refresh still says it, however far it went on', () => {
    const r = holdJumps({ prices: { chaos: 420, regal: 2 }, bones: { rib: 5 } }, prev, { 'prices.chaos': 3000 });
    expect(r.sections.prices.chaos).toBe(420);
    expect(r.confirmed).toEqual(['prices.chaos']);
    expect(r.pending).toEqual({});
  });

  it('forgets a jump the next refresh takes back, and does not read a crash as its confirmation', () => {
    expect(holdJumps({ prices: { chaos: 31, regal: 2 } }, prev, { 'prices.chaos': 3000 })).toMatchObject({ pending: {}, held: [], confirmed: [] });
    const down = holdJumps({ prices: { chaos: 1, regal: 2 } }, prev, { 'prices.chaos': 3000 });
    expect(down.sections.prices.chaos).toBe(30);
    expect(down.pending).toEqual({ 'prices.chaos': 1 });
  });

  it('exactly ×10 is not over it, and an unpriced key has nothing to jump from', () => {
    expect(holdJumps({ prices: { chaos: 300 } }, prev).held).toEqual([]);
    expect(holdJumps({ prices: { x: 9000 } }, { prices: { x: 0 } }).held).toEqual([]);
  });
});
