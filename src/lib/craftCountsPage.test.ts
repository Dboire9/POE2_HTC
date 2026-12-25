import { describe, expect, it } from 'vitest';
import { COSTS, fieldsOf, OUTCOMES, TIMES, type CraftNote } from '../../api/craft';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { countsPage, datesBetween, topOf } from './craftCountsPage';
import { addDays, type DayTotals } from './craftCountsReport';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const note = (over: Partial<CraftNote> = {}): CraftNote => ({
  tab: 'plan', base: 'Wands', level: 82, slots: [[['Wands/IncreasedCastSpeed', 1]]],
  outcome: 'solved', cost: '10 to 100', time: 'under 1 s', ready: false, ...over,
});
const day = (...notes: CraftNote[]): DayTotals => addDays(notes.map((n) => {
  const { fixed, open } = fieldsOf(n);
  return Object.fromEntries([...fixed, ...open].map((f) => [f, 1]));
}));
const today = '2026-12-25';
const show = (days: Record<string, DayTotals>): Document =>
  new DOMParser().parseFromString(countsPage(data, { days, today, readAt: 'now', beta: false }), 'text/html');
const tiles = (doc: Document, range: string): string[] => [...doc.querySelectorAll(`.${range} .tile strong`)].map((e) => e.textContent ?? '');

describe('the craft counts page', () => {
  it('counts each range by itself, today in all of them', () => {
    const doc = show({ '2026-10-01': day(note()), '2026-12-10': day(note()), '2026-12-19': day(note()), '2026-12-18': day(note()), [today]: day(note({ outcome: 'ranout' }), note({ ready: true })) });
    expect(tiles(doc, 'today')).toEqual(['1', '0%', '1']);
    expect(tiles(doc, 'week')).toEqual(['2', '50%', '1']); // the 19th is the seventh day back, the 18th the eighth
    expect(tiles(doc, 'month')).toEqual(['4', '75%', '1']);
    expect(tiles(doc, 'all')).toEqual(['5', '80%', '1']);
  });

  it('draws one column a day, the empty ones too, each with its figure in words and in the table', () => {
    const doc = show({ '2026-12-20': day(note(), note()) });
    const cols = [...doc.querySelectorAll('.week .col')].map((c) => c.getAttribute('aria-label'));
    expect(cols).toHaveLength(7);
    expect(cols[1]).toBe('20 Dec: 2 crafts');
    expect(cols[6]).toBe('25 Dec, so far: 0 crafts');
    expect(doc.querySelectorAll('.week table tr')).toHaveLength(8);
    expect(doc.querySelectorAll('.today .col')).toHaveLength(0);
  });

  it('says every word the server can send in ours, costs and times lowest first', () => {
    const notes = [...OUTCOMES.map((outcome) => note({ outcome })), ...[...COSTS].reverse().map((cost) => note({ cost })), ...[...TIMES].reverse().map((time) => note({ time }))];
    const doc = show({ [today]: day(...notes) });
    const list = (title: string): string[] => [...doc.querySelectorAll('.today .card')]
      .filter((c) => c.querySelector('h2')?.textContent === title).flatMap((c) => [...c.querySelectorAll('.name')].map((e) => e.textContent ?? ''));
    expect(list('How they ended')).toHaveLength(OUTCOMES.length);
    for (const o of OUTCOMES) expect(list('How they ended')).not.toContain(o);
    expect(list('Average cost, in Exalted Orbs')).toEqual(['No cost shown', ...COSTS.slice(1)]);
    expect(list('Time to an answer')).toEqual([...TIMES]);
    expect(list('Without an exact cost').some((n) => n.includes('Stopped before an answer'))).toBe(true);
  });

  // Anybody can post to `/api/craft`, so the totals are not trusted: nothing in them may run, and nothing leaves.
  it('runs nothing and asks nothing of the network, whatever the totals hold', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const html = countsPage(data, { days: { [today]: { ...day(note()), [`end:${evil}:${evil}`]: 1, [`size:${evil}:${evil}`]: 1, [`mod:${evil}@1`]: 1 } }, today, readAt: 'now', beta: true });
    expect(html).toContain("default-src 'none'; style-src 'unsafe-inline'");
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('script, img, iframe, link, a, form')).toHaveLength(0);
    expect(doc.body.textContent).toContain(evil); // said as text
  });

  it('with nothing counted yet, says so', () => {
    const doc = show({});
    expect(doc.querySelector('.week')!.textContent).toContain('No craft yet');
    expect(doc.body.textContent).not.toMatch(/NaN|undefined|Infinity/);
  });
});

describe('its dates and axis', () => {
  it('lists every day, over a month and a year', () => {
    expect(datesBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });

  it('tops the axis with a round number that holds the most and halves whole', () => {
    expect([0, 1, 2, 3, 5, 9, 17, 42, 51, 180, 999].map(topOf)).toEqual([2, 2, 2, 6, 6, 10, 20, 50, 100, 200, 1000]);
    for (let n = 0; n < 3000; n++) { expect(topOf(n)).toBeGreaterThanOrEqual(n); expect(topOf(n) % 2).toBe(0); }
  });
});
