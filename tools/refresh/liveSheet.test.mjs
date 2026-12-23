import { describe, it, expect } from 'vitest';
import { liveIsNewer, planFor } from './liveSheet.mjs';

const sheet = (updatedAt, more = {}) => ({ patch: '1.0.0', updated: updatedAt.slice(0, 10), updatedAt, ...more });
const text = (s) => JSON.stringify(s);

describe('which sheet a run goes on from', () => {
  const main = sheet('2026-12-23T00:10:00.000Z');

  it('takes the live one when it is newer', () => {
    expect(liveIsNewer(sheet('2026-12-23T15:00:00.000Z'), main)).toBe(true);
  });

  // A sheet put on main by hand is how a bad live one is overruled.
  it('keeps main’s when that is newer, or the same', () => {
    expect(liveIsNewer(sheet('2026-12-22T15:00:00.000Z'), main)).toBe(false);
    expect(liveIsNewer(main, main)).toBe(false);
  });

  it('never carries another patch’s prices over, nor a missing or undated sheet', () => {
    expect(liveIsNewer(sheet('2026-12-23T15:00:00.000Z', { patch: '1.1.0' }), main)).toBe(false);
    expect(liveIsNewer(null, main)).toBe(false);
    expect(liveIsNewer({ patch: '1.0.0' }, main)).toBe(false);
  });
});

describe('where a run’s sheet goes', () => {
  const today = '2026-12-23';
  const main = text(sheet('2026-12-23T00:10:00.000Z'));
  const live = text(sheet('2026-12-23T14:00:00.000Z'));
  const now = text(sheet('2026-12-23T15:00:00.000Z'));

  it('publishes a moved price, and leaves main alone for the rest of the day', () => {
    expect(planFor({ sheet: now, start: live, main, live, today })).toEqual({ moved: true, publish: true, toMain: false });
  });

  it('does nothing when no price moved', () => {
    expect(planFor({ sheet: live, start: live, main, live, today })).toEqual({ moved: false, publish: false, toMain: false });
  });

  it('gives main its daily copy on the first run of a day, even in an hour when nothing moved', () => {
    expect(planFor({ sheet: live, start: live, main, live, today: '2026-12-24' })).toEqual({ moved: false, publish: false, toMain: true });
  });

  it('sends main nothing it already has', () => {
    expect(planFor({ sheet: main, start: main, main, live: main, today: '2026-12-30' })).toEqual({ moved: false, publish: false, toMain: false });
  });

  // A held pull request would otherwise stay open after the hold ends.
  it('also goes to main while a held pull request is open', () => {
    expect(planFor({ sheet: now, start: live, main, live, today, openPr: true }).toMain).toBe(true);
  });

  it('publishes when there is no branch yet, and when a held sheet was merged into main by hand', () => {
    expect(planFor({ sheet: main, start: main, main, live: undefined, today }).publish).toBe(true);
    expect(planFor({ sheet: now, start: now, main: now, live, today })).toEqual({ moved: false, publish: true, toMain: false });
  });
});
