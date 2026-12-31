import { describe, expect, it } from 'vitest';
import { COSTS, fieldsOf, OUTCOMES, TIMES, type CraftNote } from '../../api/craft';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { topOf } from './craftCountsCharts';
import { countsPage, datesBetween, kindOf } from './craftCountsPage';
import { addDays, type DayTotals } from './craftCountsReport';
import { decodeWorkspace } from './workspace';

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

const cards = (doc: Document, range: string, view: string, title: string): Element =>
  [...doc.querySelectorAll(`.${range} .${view} .card`)].find((c) => c.querySelector('h2')?.textContent === title)!;
/** The rows of a card: name, figure, share. */
const rows = (card: Element): string[][] => [...card.querySelectorAll('.row')].map((r) => ['.name', '.n', '.pc'].map((k) => r.querySelector(k)?.textContent ?? ''));
const ring = [...data.mods.values()].filter((m) => m.id.startsWith('Rings/') && m.source === 'normal').slice(0, 2).map((m) => m.id);

describe('the craft counts page', () => {
  it('counts each range by itself, today in all of them', () => {
    const doc = show({ '2026-10-01': day(note()), '2026-12-10': day(note()), '2026-12-19': day(note()), '2026-12-18': day(note()), [today]: day(note({ outcome: 'ranout' }), note({ ready: true })) });
    const three = (range: string): string[] => { const t = tiles(doc, range); return [t[0]!, t[1]!, t[5]!]; }; // crafts, exact, ready-made
    expect(three('today')).toEqual(['1', '0%', '1']);
    expect(three('week')).toEqual(['2', '50%', '1']); // the 19th is the seventh day back, the 18th the eighth
    expect(three('month')).toEqual(['4', '75%', '1']);
    expect(three('all')).toEqual(['5', '80%', '1']);
  });

  it('compares with the days before only when they were counted from start to end', () => {
    // The week before the last is the 12th to the 18th.
    const about = (first: string): string => show({ [first]: day(note()), '2026-12-18': day(note(), note()), [today]: day(note()) }).querySelector('.week .tile small')!.textContent;
    expect(about('2026-12-12')).toBe('was 3 in the 7 days before');
    expect(about('2026-12-13')).toBe('built by players');
    const doc = show({ '2026-12-01': day(note()), '2026-12-18': day(note(), note()), [today]: day(note(), note({ base: 'Rings', slots: [[[ring[0]!, 1]]] })) });
    const bases = [...cards(doc, 'week', 'v-bases', 'Bases').querySelectorAll('summary .name')].map((e) => e.textContent);
    expect(bases).toEqual(['Rings new', 'Wands was 2']);
  });

  it('draws one column a day, the empty ones too, each with its figures in words and in the table', () => {
    const doc = show({ '2026-12-20': day(note(), note({ outcome: 'bound' }), note({ outcome: 'cancelled' })) });
    const cols = [...doc.querySelectorAll('.week .col')].map((c) => c.getAttribute('aria-label'));
    expect(cols).toHaveLength(7);
    expect(cols[1]).toBe('20 Dec: 3 crafts. Exact cost: 1, “At least” or “at most”: 1, No answer: 1');
    expect(cols[6]).toMatch(/^25 Dec, so far: 0 crafts/);
    expect(doc.querySelectorAll('.week .v-over table tr')).toHaveLength(8);
    expect(doc.querySelectorAll('.today .col')).toHaveLength(0);
  });

  it('says every word the server can send in ours, costs and times lowest first', () => {
    const notes = [...OUTCOMES.map((outcome) => note({ outcome })), ...[...COSTS].reverse().map((cost) => note({ cost })), ...[...TIMES].reverse().map((time) => note({ time }))];
    const doc = show({ [today]: day(...notes) });
    const list = (title: string): string[] => rows(cards(doc, 'today', 'v-ends', title)).map(([name]) => name!);
    expect(list('How they ended')).toHaveLength(OUTCOMES.length);
    for (const o of OUTCOMES) expect(list('How they ended')).not.toContain(o);
    expect(list('Average cost, in Exalted Orbs')).toEqual(['No cost shown', ...COSTS.slice(1)]);
    expect(list('Time to an answer')).toEqual([...TIMES]);
    expect(list('Without an exact cost').some((n) => n.includes('Stopped before an answer'))).toBe(true);
  });

  it('crosses cost, time, base and size, and puts the worst base first', () => {
    const bad = { base: 'Rings', slots: [[[ring[0]!, 1]], [[ring[1]!, 1]]], outcome: 'ranout', cost: 'none', time: 'over 2 min' } as const;
    const doc = show({ [today]: day(...Array.from({ length: 6 }, () => note()), ...Array.from({ length: 5 }, () => note(bad)), note({ base: 'Bows', slots: [[['Bows/Dexterity', 1]]], outcome: 'ranout' })) });
    const grid = (title: string): (string | null)[][] => [...cards(doc, 'today', 'v-ends', title).querySelectorAll('tr')].map((r) => [...r.children].map((c) => c.textContent));
    expect(grid('Cost against time')).toEqual([['Average cost', ...TIMES], ['No cost shown', '0', '0', '0', '0', '5'], ['10 to 100', '7', '0', '0', '0', '0']]);
    expect(grid('Time by number of modifiers').slice(1)).toEqual([['1 modifier', '7', '0', '0', '0', '0'], ['2 modifiers', '0', '0', '0', '0', '5']]);
    expect(grid('Cost by base').slice(1).map((r) => r[0])).toEqual(['Wands', 'Bows']); // the Rings got no cost
    // One Bow of one failed: last, for it says nothing yet.
    expect(rows(cards(doc, 'today', 'v-ends', 'By base, worst first'))).toEqual([['Rings', '0%', 'of 5'], ['Wands', '100%', 'of 6'], ['Bows', '0%', 'of 1']]);
  });

  it('says how much of the older days the crossed figures miss', () => {
    const old = Object.fromEntries(Object.entries(day(note(), note())).flatMap(([f, n]) => (f.startsWith('ask:') ? [[`craft:solved:Wands:IncreasedCastSpeed@1`, n] as const, ['base:Wands:82+', n] as const] : [[f, n] as const])));
    const words = (days: Record<string, DayTotals>): string => show(days).querySelector('.week .v-ends')!.textContent;
    expect(words({ '2026-12-24': old })).toContain('No craft in these days was counted this way');
    expect(words({ '2026-12-24': old, [today]: day(note()) })).toContain('1 of 3 crafts');
    expect(words({ [today]: day(note()) })).not.toMatch(/ of 1 crafts/);
  });

  it('leads with combinations: one row whatever the tier and base, open to both', () => {
    const [a, b] = ring as [string, string];
    const boots = (kind: string, tier: number, over: Partial<CraftNote> = {}): CraftNote => note({ base: `Boots_${kind}`, slots: [[[`Boots_${kind}/FireResistance`, tier]], [[`Boots_${kind}/IncreasedLife`, 1]]], ...over });
    const doc = show({ '2026-12-24': day(boots('str', 1)), [today]: day(boots('str', 2), boots('dex', 1, { cost: '1 to 10' }), note({ base: 'Rings', slots: [[[a, 1]], [[b, 1]]] }), note()) });
    for (const [view, title] of [['v-over', 'Most wanted combinations'], ['v-combos', 'Most wanted combinations']] as const) {
      const [first, second] = rows(cards(doc, 'week', view, title));
      expect(first).toEqual(['Boots maximum Life Fire Resistance mostly 10 to 100 ex', '3', '75%']);
      if (view === 'v-over') expect(second![0]).toMatch(/^Rings /);
    }
    const open = cards(doc, 'week', 'v-combos', 'Most wanted combinations').querySelector('details')!;
    const part = (title: string): string[][] => rows([...open.querySelectorAll('.inside > div')].find((d) => d.querySelector('h3')!.textContent === title)!);
    expect(part('At which tiers')).toEqual([['maximum Life (T1)', '3', '100%'], ['Fire Resistance (T1)', '2', '67%'], ['Fire Resistance (T2)', '1', '33%']]);
    expect(part('On which base').map(([n, k]) => [n, k])).toEqual([['Boots, Armour', '2'], ['Boots, Evasion', '1']]);
    expect(open.textContent).toContain('Asked for on 2 days of 7.');
    expect(cards(doc, 'week', 'v-combos', 'Most wanted combinations').textContent).toContain('1 craft of one modifier is not in here');
  });

  it('says each cost range in chaos and div too, leaving out an orb the whole range is under one of', () => {
    const two = [[[ring[0]!, 1]], [[ring[1]!, 1]]] as const;
    const notes = COSTS.map((cost) => note({ base: 'Rings', slots: two, cost }));
    const html = countsPage(data, { days: { [today]: day(...notes) }, today, readAt: 'now', beta: false, rates: { chaos: 10, divine: 400 } });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(rows(cards(doc, 'today', 'v-ends', 'Average cost, in Exalted Orbs')).map(([name]) => name)).toEqual([
      'No cost shown', 'under 1', '1 to 10 0.1 to 1 chaos', '10 to 100 1 to 10 chaos', '100 to 1k 10 to 100 chaos · 0.25 to 2.5 div',
      '1k to 10k 100 to 1,000 chaos · 2.5 to 25 div', '10k to 100k 1,000 to 10K chaos · 25 to 250 div', 'over 100k over 10K chaos · over 250 div',
    ]);
    const one = countsPage(data, { days: { [today]: day(note({ base: 'Rings', slots: two, cost: '100 to 1k' })) }, today, readAt: 'now', beta: false, rates: { chaos: 10, divine: 400 } });
    for (const view of ['v-over', 'v-combos', 'v-latest']) {
      expect(new DOMParser().parseFromString(one, 'text/html').querySelector(`.today .${view}`)!.textContent).toContain('100 to 1k ex (10 to 100 chaos, 0.25 to 2.5 div)');
    }
  });

  it('says how many visits used a part of the site, in our words', () => {
    const doc = show({ [today]: { ...day(note()), 'use:along': 4, 'use:sell': 1 } });
    expect(rows(cards(doc, 'today', 'v-over', 'Parts of the site used'))).toEqual([['Craft along', '4', ''], ['Sell it', '1', '']]);
  });

  it('keeps ready-made crafts to their own list, even with nothing else counted', () => {
    const doc = show({ [today]: day(note({ ready: true }), note({ ready: true, outcome: 'ranout' })) });
    expect(rows(cards(doc, 'today', 'v-combos', 'Ready-made crafts opened'))).toEqual([['increased Cast Speed (T1) Wands · 1 without an exact cost', '2', '100%']]);
    expect(doc.querySelector('.today .v-over')!.textContent).toContain('No craft yet');
  });

  it('lists the latest crafts, newest day first, one line for the same craft, each open on the site', () => {
    const doc = show({
      '2026-12-24': day(note({ base: 'Bows', slots: [[['Bows/Dexterity', 1]]], outcome: 'ranout', cost: 'none', time: 'over 2 min' })),
      [today]: day(note(), note({ outcome: 'bound' }), note({ tab: 'tablets' }), note({ ready: true })),
    });
    const its = [...doc.querySelectorAll('.week .v-latest .card')].map((c) => [c.querySelector('h2')!.textContent, c.querySelector('.about')!.textContent,
      ...[...c.querySelectorAll('.late')].map((r) => `${r.querySelector('.on')!.firstChild!.textContent!.trim()} | ${r.querySelector('.was')?.textContent ?? 'once'}`)]);
    expect(its).toEqual([
      ['25 Dec, so far', '3 crafts', 'Item level 82+ · 10 to 100 ex, under 1 s · 10 to 100 ex, Only “at least” or “at most”, under 1 s | 2 times',
        'Item level 82+ · 10 to 100 ex, under 1 s · Tablets | once'],
      ['24 Dec', '1 craft', 'Item level 82+ · Stopped before an answer, over 2 min | once'],
    ]);
    const link = doc.querySelector('.week .v-latest a')!;
    expect(link.getAttribute('aria-label')).toBe('Open Wands, increased Cast Speed (T1)');
    expect(decodeWorkspace(new URL(link.getAttribute('href')!).searchParams.get('s')!, data)!.workspace.lab)
      .toMatchObject({ baseId: 'Wands', level: 82, targets: [{ modId: 'Wands/IncreasedCastSpeed', tierDisplay: 1 }] });
  });

  // Anybody can post to `/api/craft`, so the totals are not trusted: nothing in them may run, and nothing leaves.
  it('says what the item held had, and keeps two items for the same craft apart', () => {
    const on = (tier: number): CraftNote => note({ tab: 'item', held: { rarity: 'rare', mods: [['Wands/IncreasedMana', tier, 'f']] } });
    const doc = show({ [today]: day(on(1), on(2)) });
    const text = doc.querySelector('.today')?.textContent;
    expect(text).toMatch(/Held, rare: .*Mana \(T1\), fractured/);
    expect(text).toMatch(/Held, rare: .*Mana \(T2\), fractured/);
  });

  it('runs nothing and asks nothing of the network, whatever the totals hold', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const html = countsPage(data, { days: { [today]: {
      ...day(note()), [`end:${evil}:${evil}`]: 1, 'end:constructor:constructor': 1, [`size:${evil}:${evil}`]: 1, [`mod:${evil}@1`]: 1, [`base:Wands:${evil}`]: 1,
      [`craft:${evil}:Wands:IncreasedCastSpeed@1`]: 1, [`ready-end:${evil}:${evil}`]: 1, [`ask:${evil}:Wands:${evil}:${evil}:${evil}:${evil}:IncreasedCastSpeed@1+Mana@1`]: 1, [`use:${evil}`]: 1,
    } }, today, readAt: 'now', beta: true });
    expect(html).toContain("default-src 'none'; style-src 'unsafe-inline'");
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('script, img, iframe, link, form')).toHaveLength(0);
    // Its only links are the site's own share links, for somebody to press.
    const links = [...doc.querySelectorAll('a')].map((l) => l.getAttribute('href'));
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) expect(l).toMatch(/^https:\/\/poe2htc\.com\/\?s=[A-Za-z0-9_-]+$/);
    expect(doc.body.textContent).toContain(evil); // said as text
  });

  it('with nothing counted yet, says so in every view', () => {
    const doc = show({});
    for (const view of doc.querySelectorAll('.week .view')) expect(view.textContent).toContain('No craft yet');
    expect(doc.body.textContent).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('writes no broken figure with one craft, or with none that can be named', () => {
    for (const d of [day(note()), day(note({ outcome: 'impossible', cost: 'none' })), day(note({ base: 'FakeBase', slots: [[['X/Y', 1]]] }))]) {
      const html = countsPage(data, { days: { [today]: d }, today, readAt: 'now', beta: false });
      expect(html).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});

describe('the kind of an item', () => {
  it('sorts every base, and calls no armour or jewel a weapon', () => {
    const weapons = [...new Set([...data.bases.values()].map((b) => b.category))].filter((c) => kindOf(c) === 'Weapons').sort();
    expect(weapons).toEqual(['Bows', 'Crossbows', 'Daggers', 'OneHand_Maces', 'OneHand_Swords', 'Quarterstaves', 'Sceptres', 'Spears', 'Staves', 'Talismans', 'TwoHand_Maces', 'TwoHand_Swords', 'Wands']);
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
