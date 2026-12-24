import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { indexPrices } from '../../../packages/optimizer/src/cost.ts';
import type { EngineMarkovResult } from '../../lib/engineTypes';
import TabletsTab from './TabletsTab';
import { formatIn } from '../../lib/currency';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const prices = indexPrices(JSON.parse(readFileSync(`${SHIPPED_PATCH_DIR}/prices.json`, 'utf8')));
// The trade search is pointed at the league the sheet priced, so it is spelled from the sheet: a
// literal league name here failed this file on every sheet from before the 2026-09-05 rollover, and would
// fail the price bot on the next one.
const LEAGUE_PATH = `/trade2/search/poe2/${encodeURIComponent(prices.meta!.league!)}`;

// The tab loads the engine over the network and solves in a Worker; jsdom has neither. The DATA is real
// — the picker's odds, families and names all come from the shipped files — and only the two edges are
// stubbed.
vi.mock('../../lib/engine', async () => ({
  ...(await vi.importActual<typeof import('../../lib/engine')>('../../lib/engine')),
  loadEngine: vi.fn(),
}));
vi.mock('../../lib/engineClient', async () => ({
  ...(await vi.importActual<typeof import('../../lib/engineClient')>('../../lib/engineClient')),
  prewarm: vi.fn(),
  solve: vi.fn(),
}));
vi.mock('../../lib/tablets', async () => ({
  ...(await vi.importActual<typeof import('../../lib/tablets')>('../../lib/tablets')),
  watchList: vi.fn(),
}));
const { loadEngine } = await import('../../lib/engine');
const { solve } = await import('../../lib/engineClient');
const { watchList } = await import('../../lib/tablets');

const markov = (over: Partial<EngineMarkovResult> = {}): EngineMarkovResult => ({
  applicable: true, feasible: true, expectedCost: 1587.3, converged: true, bound: 'exact',
  assumedOdds: false, nodes: [], edges: [], ...over,
});
const solved = (res: EngineMarkovResult = markov()) => {
  vi.mocked(solve).mockReturnValue({
    promise: Promise.resolve({ kind: 'lab' as const, result: { frontier: [], plansEvaluated: 0, assumedOdds: false }, alts: null, markov: res }),
    cancel: vi.fn(),
  });
};

beforeEach(() => {
  localStorage.clear();
  // These cases read their figures in exalts, the solver's own unit; the chaos default has its own below.
  localStorage.setItem('poe2htc.tablets.unit', 'exalt');
  vi.mocked(loadEngine).mockResolvedValue({ data, prices });
  vi.mocked(watchList).mockReturnValue([]);
  solved();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

type User = ReturnType<typeof userEvent.setup>;
/** Open one of the folded lines, by the words on it. */
const openFold = async (user: User, title: RegExp): Promise<void> => {
  const line = await screen.findByRole('button', { name: title });
  if (line.getAttribute('aria-expanded') !== 'true') await user.click(line);
};
const options = (user: User) => openFold(user, /^Options/);
const list = (user: User) => openFold(user, /^Choose modifiers/);
const landing = (user: User) => openFold(user, /^What else can land/);
const money = (user: User) => openFold(user, /^Where the money goes/);
/** The average cost, once there is one: the figure and the chips beside it. */
const costLine = async (): Promise<HTMLElement> => {
  await screen.findByRole('heading', { name: 'Average cost' });
  return document.querySelector<HTMLElement>('[data-cost]')!.parentElement!;
};

/** Render the tab and wait for the shipped data to arrive. */
async function open() {
  const user = userEvent.setup();
  render(<TabletsTab />);
  await screen.findByRole('button', { name: 'Ritual Tablet' });
  return user;
}

describe('the Tablets tab — picking what you want', () => {
  it('offers the eight tablets, and lists what the chosen one rolls, with the odds', async () => {
    await open();
    for (const name of ['Ritual Tablet', 'Overseer Tablet', 'Temple Tablet', 'Irradiated Tablet', 'Breach Tablet', 'Delirium Tablet', 'Abyss Tablet', 'Expedition Tablet']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    // Bountiful is weight 1000 of a 7,150 prefix pool — about one roll in seven.
    const gold = screen.getByText(/increased Gold found in Map/);
    expect(gold.parentElement?.textContent).toMatch(/1 in 7 rolls on this side/);
  });

  it('marks the odds of a tablet nobody counted before anything is solved, and says so on its answer', async () => {
    const user = await open();
    const chip = (which: string) => document.querySelector<HTMLElement>(`[data-chip="${which}"]`);
    expect(chip('uncounted')).toBeNull(); // Ritual was counted
    await user.click(screen.getByRole('button', { name: 'Irradiated Tablet' }));
    expect(chip('uncounted')).toHaveTextContent('odds estimated');
    // Weight 750 of its 2,691 suffix pool: 1 in 4, where a Ritual tablet has 1 in 10.
    expect(screen.getByText(/increased Quantity of Waystones/).parentElement?.textContent).toMatch(/1 in 4 rolls on this side/);

    await user.click(screen.getByRole('button', { name: /Add .*increased Quantity of Waystones/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
    await costLine();
    await user.click(within(chip('estimated')!).getByRole('button', { name: 'About these odds' }));
    expect(await screen.findByText(/no recorded rolls of the Irradiated Tablet/)).toBeInTheDocument();
  });

  it('marks a modifier read off trade listings, and never says it was seen 0 times', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: 'Breach Tablet' }));
    // Weight 1,070 of its 7,981 suffix pool.
    const own = screen.getByText(/increased Quantity of Hiveblood/).parentElement!.textContent;
    expect(own).toMatch(/1 in 7 rolls on this side · estimated/);
    expect(own).not.toMatch(/seen/);
    expect(screen.getByText(/increased Quantity of Waystones/).parentElement!.textContent).not.toMatch(/estimated/);
  });

  it('warns that a modifier read from few sightings is a rough estimate', async () => {
    await open();
    // 54 sightings across the three sheets — the one weight the data moved off Morce Faster's ladder.
    const undertaking = screen.getByText(/additional random Modifier/);
    expect(undertaking.parentElement?.textContent).toMatch(/seen 54 times/);
  });

  it('rules out the same family on the other side, and says why', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*Map contains an additional Essence/ }));
    const essenceChance = screen.getByRole('button', { name: /Add .*increased chance to contain Essences/ });
    expect(essenceChance).toBeDisabled();
    expect(essenceChance.textContent).toMatch(/one of these at a time/); // on the row itself
  });

  it('stops at two a side', async () => {
    const user = await open();
    const prefixes = ['increased Gold found in Map', 'increased Experience gain in Map'];
    for (const text of prefixes) await user.click(screen.getByRole('button', { name: new RegExp(`Add .*${text}`) }));
    const third = screen.getByRole('button', { name: /Add .*increased Pack Size in Map/ });
    expect(third).toBeDisabled();
    expect(third.textContent).toMatch(/this side is full/);
    // The two picked stay clickable, so one can come off.
    expect(screen.getByRole('button', { name: /Remove .*Gold found in Map from the tablet/ })).toBeEnabled();
    // …and a suffix is still free.
    expect(screen.getByRole('button', { name: /Add .*increased Quantity of Waystones/ })).toBeEnabled();
  });

  it('highlights what you picked where it is, and a second click takes it off', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    // Still in the list, in the same place — now pressed, and naming what the next click does.
    const row = screen.getByRole('button', { name: /Remove .*increased Gold found in Map from the tablet/ });
    expect(row).toHaveAttribute('aria-pressed', 'true');
    expect(row).toBeEnabled();
    // …and summed up at the top.
    expect(screen.getByRole('button', { name: /^Remove #% increased Gold found in Map$/ })).toBeInTheDocument();
    await user.click(row);
    expect(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /Find the cheapest craft/ })).toBeDisabled();
  });

  it('takes a pick off from the summary too', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /^Remove #% increased Gold found in Map$/ }));
    expect(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/Click a modifier below to add it/)).toBeInTheDocument();
  });

  it('narrows both lists to what you type', async () => {
    const user = await open();
    await user.type(screen.getByRole('textbox', { name: /Search tablet modifiers/ }), 'waystones');
    const adds = screen.getAllByRole('button', { name: /^Add / }).map((b) => b.getAttribute('aria-label'));
    expect(adds).toEqual([expect.stringMatching(/Quantity of Waystones found in Map/)]);
    expect(screen.getByText('No matches')).toBeInTheDocument(); // the prefix side has none
  });
});

describe('the Tablets tab — what it costs and what it sells for', () => {
  const pick = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
  };

  it('solves the chosen tablet from a plain one, at the price you say a plain one costs', async () => {
    const user = await open();
    await pick(user);
    await waitFor(() => expect(solve).toHaveBeenCalled());
    expect(vi.mocked(solve).mock.calls[0]![0]).toMatchObject({
      kind: 'lab',
      from: { baseId: 'Tablets_ritual', level: 100 },
      targets: [{ modId: 'Tablets/MapDroppedGoldIncrease' }],
      baseCost: 1,
      // Always run with four modifiers: the three slots not picked take anything, and are filled at the end.
      spare: { prefixes: 1, suffixes: 2 },
      fillOnFinish: true,
      // Solved the sure way, which a tablet's small lattice affords.
      smallLattice: true,
      // The app's Search effort: at the default the rarest pairs solve exactly instead of stopping at a bound.
      effort: { solver: 'policy' },
      watch: [],
      // Never an Annul on a tablet — whatever else the player has ruled out.
      excluded: ['annul'],
    });
    // The plain tablet you start from (1 ex) plus rolling it (1,587.3) — the number once, with its unit
    // once (it once read "1,587 ex ex").
    expect((await costLine()).querySelector('[data-cost]')!.textContent).toBe('1,588 ex');
  });

  it('waits for a starting tablet’s price: one nobody priced is not free', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    const box = screen.getByRole('textbox', { name: 'A plain tablet costs' });
    for (const text of ['', 'abc', '-5', '1e9']) {
      await user.clear(box);
      if (text) await user.type(box, text);
      expect(screen.getByRole('button', { name: /Find the cheapest craft/ })).toBeDisabled();
      expect(screen.getByText('Type what a plain tablet costs.')).toBeInTheDocument();
    }
    await user.clear(box);
    await user.type(box, '0');
    expect(screen.getByRole('button', { name: /Find the cheapest craft/ })).toBeEnabled();
  });

  it('says the sales pay for the craft, never a negative cost', async () => {
    const costPercentiles = Array.from({ length: 101 }, (_, p) => p * 10);
    solved(markov({ replay: { runs: 1_000, seen: [], meanCost: 500, stdErr: 5, costPercentiles, spendByMove: [], movesPerCraft: {},
      sales: { revenue: 5000, perEntry: [], netPercentiles: costPercentiles.map((c) => c - 5000), spentAt: costPercentiles } } }));
    const user = await open();
    await pick(user);
    const box = (await screen.findByText('Selling what lands on the way')).parentElement!.parentElement!;
    expect(box.textContent).toContain('that pays for the craft, with about 4,499 ex over');
    await user.type(await screen.findByRole('textbox', { name: /Price of a Ritual Tablet with .*Gold/ }), '800');
    await user.tab();
    expect(await screen.findByText(/already covers the craft/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/-\d/);
  });

  it('takes a plain tablet’s price in the orb it is listed in', async () => {
    const user = await open();
    const box = screen.getByRole('textbox', { name: 'A plain tablet costs' });
    await user.clear(box);
    await user.type(box, '2');
    await user.selectOptions(screen.getByRole('combobox', { name: 'A plain tablet costs: unit' }), 'div');
    await pick(user);
    await waitFor(() => expect(solve).toHaveBeenCalled());
    // Two Divine Orbs, in the exalts every cost is solved in.
    expect(vi.mocked(solve).mock.calls[0]![0]).toMatchObject({ baseCost: 2 * prices.currency['divine']! });
  });

  it('takes a tablet’s price in Chaos or Divine Orbs, keeps it in exalts, and reads it back as typed', async () => {
    const user = await open();
    await pick(user);
    const field = await screen.findByRole('textbox', { name: /Price of a Ritual Tablet/ });
    await user.type(field, '3');
    await user.selectOptions(screen.getByRole('combobox', { name: /Price of a Ritual Tablet.*: unit/ }), 'chaos');
    const stored = Object.values(JSON.parse(localStorage.getItem('poe2htc.tabletPrices')!) as Record<string, { ex: number; unit?: string }>);
    expect(stored).toEqual([expect.objectContaining({ ex: 3 * prices.currency['chaos']!, unit: 'chaos' })]);
    // Solved again later: the box opens on 3 chaos, not on its exalt figure.
    cleanup();
    const again = await open();
    await pick(again);
    expect(await screen.findByRole('textbox', { name: /Price of a Ritual Tablet/ })).toHaveValue('3');
    expect(screen.getByRole('combobox', { name: /Price of a Ritual Tablet.*: unit/ })).toHaveValue('chaos');
  });

  it('shows its numbers in chaos unless you pick another unit, and remembers the pick', async () => {
    localStorage.removeItem('poe2htc.tablets.unit');
    const user = await open();
    await pick(user);
    // 1 chaos for the plain tablet plus 1,587.3 ex of rolling, in chaos — written by the app's own
    // formatter, which drops a trailing zero: `toFixed(1)` here expected "25.0 chaos" on the 2026-11-10
    // sheet, where the app rightly shows "25 chaos".
    const chaos = prices.currency['chaos']!;
    const inChaos = formatIn({ key: 'chaos', label: 'chaos', perExalt: chaos }, 1 * chaos + 1587.3);
    expect((await costLine()).textContent).toContain(inChaos);
    expect(vi.mocked(solve).mock.calls[0]![0]).toMatchObject({ baseCost: chaos }); // the box starts in chaos too
    await options(user);
    await user.click(screen.getByRole('button', { name: 'div' }));
    expect((await costLine()).textContent).toMatch(/[\d.]+ div/);
    expect(localStorage.getItem('poe2htc.tablets.unit')).toBe('divine');
  });

  it('plans from a Magic tablet holding one prefix, at its own price, bought again on every start over', async () => {
    const user = await open();
    await options(user);
    await user.click(screen.getByRole('button', { name: 'Magic · one prefix' }));
    const box = screen.getByRole('textbox', { name: 'A Magic tablet with one prefix costs' });
    await user.clear(box);
    await user.type(box, '3');
    // Its trade search: Magic, holding only a prefix — at most one empty suffix, as the site answers it.
    const q = (JSON.parse(new URL(screen.getByRole('link', { name: 'Find one on trade' }).getAttribute('href')!).searchParams.get('q')!) as {
      query: { filters: unknown; stats: { filters: { id: string; value: unknown }[] }[] };
    }).query;
    expect(q.filters).toEqual({ type_filters: { filters: { rarity: { option: 'magic' } } } });
    expect(q.stats[0]!.filters[1]).toEqual({ id: 'pseudo.pseudo_number_of_empty_suffix_mods', value: { max: 1 }, disabled: false });
    await pick(user);
    await waitFor(() => expect(solve).toHaveBeenCalled());
    const req = vi.mocked(solve).mock.calls[0]![0] as unknown as { from: { item: { rarity: string; prefixes: { modId: string }[]; suffixes: unknown[] } }; baseCost: number; rebuyable: boolean };
    expect(req.from.item.rarity).toBe('magic');
    expect(req.from.item.prefixes).toHaveLength(1);
    expect(req.from.item.prefixes[0]!.modId).not.toBe('Tablets/MapDroppedGoldIncrease'); // never the modifier asked for
    expect(req.from.item.suffixes).toEqual([]);
    expect(req.baseCost).toBe(3);
    expect(req.rebuyable).toBe(true);
    await costLine();
    await user.click(screen.getByRole('button', { name: 'What the cost includes' }));
    expect(screen.getByRole('note', { name: 'What the cost includes' })).toHaveTextContent(/the Magic tablet with one prefix you start from/);
    // Switching back keeps the plain tablet's own price.
    await user.click(screen.getByRole('button', { name: 'Plain tablet' }));
    expect(screen.getByRole('textbox', { name: 'A plain tablet costs' })).toHaveValue('1');
  });

  it('searches the trade site for a plain tablet of the kind picked, to price the box beside it', async () => {
    const user = await open();
    const plainOf = (): Record<string, unknown> => {
      const url = new URL(screen.getByRole('link', { name: 'Find a plain one on trade' }).getAttribute('href')!);
      expect(url.pathname).toBe(LEAGUE_PATH);
      return (JSON.parse(url.searchParams.get('q')!) as { query: Record<string, unknown> }).query;
    };
    expect(plainOf()).toMatchObject({
      type: 'Ritual Tablet', status: { option: 'securable' },
      filters: { type_filters: { filters: { rarity: { option: 'normal' } } } },
    });
    await user.click(screen.getByRole('button', { name: 'Temple Tablet' }));
    expect(plainOf()['type']).toBe('Temple Tablet');
  });

  it('opens the trade site for the tablet it just costed, in the league the prices are from', async () => {
    const user = await open();
    await pick(user);
    const link = await screen.findByRole('link', { name: /Search on trade/ });
    const url = new URL(link.getAttribute('href')!);
    expect(url.origin + url.pathname).toBe(`https://www.pathofexile.com${LEAGUE_PATH}`);
    expect(decodeURIComponent(url.search)).toContain('"type":"Ritual Tablet"');
  });

  it('compares the price you type against the craft, and remembers it', async () => {
    const user = await open();
    await pick(user);
    const field = await screen.findByRole('textbox', { name: /Price of a Ritual Tablet/ });
    await user.type(field, '2000');
    await user.tab();
    expect(await screen.findByText(/Profit per tablet: about 412 ex on average/)).toBeInTheDocument();
    expect(localStorage.getItem('poe2htc.tabletPrices')).toContain('2000');
  });

  it('says how risky a craft is, not only what it costs on average', async () => {
    // The p-th percentile of rolling it is 10p ex; the 1-ex plain tablet is added to every craft.
    const costPercentiles = Array.from({ length: 101 }, (_, p) => p * 10);
    solved(markov({ replay: { runs: 1_000, seen: [], meanCost: 500, stdErr: 5, costPercentiles, spendByMove: [], movesPerCraft: {} } }));
    const user = await open();
    await pick(user);
    const spreadLine = await screen.findByText(/Half the crafts cost less than/);
    expect(spreadLine).toHaveTextContent('Half the crafts cost less than 501 ex; 1 in 10 more than 901 ex');
    // The count it was measured on is a chip beside it; 1,000 is not a rough read.
    expect(within(spreadLine.parentElement!).getByText('1,000 played out')).toBeInTheDocument();
    await user.type(await screen.findByRole('textbox', { name: /Price of a Ritual Tablet/ }), '501');
    await user.tab();
    // 501 ex covers the crafts up to the 50th percentile — said once, by the chart's own label.
    await openFold(user, /^The spread/);
    expect(await screen.findByText('50% finish within 501 ex')).toBeInTheDocument();
    expect(screen.queryByText(/Spend up to what it sells for/)).toBeNull();
    expect(screen.getByText(/Loss per tablet/)).toHaveTextContent('buying one is cheaper');
  });

  it('plans a run once the tablet has a price: how many to craft, what it makes, what to have on hand', async () => {
    // Each craft costs 1–1,001 ex (the plain tablet included), 501 on average, and sells for 800: one
    // craft is ahead ~80% of the time, so the run it recommends is longer than one.
    const costPercentiles = Array.from({ length: 101 }, (_, p) => p * 10);
    solved(markov({ replay: { runs: 1_000, seen: [], meanCost: 500, stdErr: 5, costPercentiles, spendByMove: [], movesPerCraft: {} } }));
    const user = await open();
    await pick(user);
    await user.type(await screen.findByRole('textbox', { name: /Price of a Ritual Tablet/ }), '800');
    await user.tab();
    await openFold(user, /^A run of tablets/);
    const headline = await screen.findByText(/and you come out ahead/);
    const n = Number(/Craft ([\d,]+) tablets/.exec(headline.textContent)![1]!.replace(/,/g, ''));
    expect(n).toBeGreaterThan(1);
    expect(headline.textContent).toContain(`about ${Math.round(n * 299).toLocaleString('en')} ex over the run`);
    // 1, 10 and 100 beside it, the best row marked.
    const rows = screen.getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(rows.some((t) => t.startsWith(`${n}best`))).toBe(true);
    expect(rows.some((t) => t.startsWith('100'))).toBe(true);
  });

  it('opens to the arithmetic behind the verdict: every orb and tablet, what it sells, the difference', async () => {
    const costPercentiles = Array.from({ length: 101 }, (_, p) => p * 10);
    // 5 plain tablets and 20 Transmutations and Regals a craft, for 500 ex of rolling on average.
    solved(markov({ replay: { runs: 1_000, seen: [], meanCost: 500, stdErr: 5, costPercentiles,
      spendByMove: [{ label: 'Transmute', count: 20, spent: 20 }, { label: 'Regal', count: 20, spent: 50 }], movesPerCraft: { restart: 4, transmute: 20, regal: 20 } } }));
    const user = await open();
    await pick(user);
    await user.type(await screen.findByRole('textbox', { name: /Price of a Ritual Tablet/ }), '800');
    await user.tab();
    await money(user);
    await user.click(await screen.findByText('How is this worked out?'));
    const panel = screen.getByText('How is this worked out?').closest('details')!;
    expect(panel.open).toBe(true);
    const text = panel.textContent;
    expect(text).toMatch(/plain tablets5/);          // the first one and four more
    expect(text).toMatch(/Transmutations20/);
    expect(text).toMatch(/The tablet you asked for1800 ex800 ex/);
    // Nothing sold on the way, so the verdict uses the solver's exact 1 + 1,587.3 = 1,588 ex.
    expect(text).toContain('800 ex − 1,588 ex = −788 ex loss a tablet');
    expect(text).toMatch(/1,000 crafts pin the average spend to within ±9\.8 ex/);
  });

  it('says the dearest plain tablet it still pays at, and the cheapest it can sell for', async () => {
    const costPercentiles = Array.from({ length: 101 }, (_, p) => p * 10);
    // 5 plain tablets a craft at 1 ex, and 496 ex of orbs: against 800 back, (800 − 496) / 5 = 60.8.
    solved(markov({ expectedCost: 500, replay: { runs: 1_000, seen: [], meanCost: 500, stdErr: 5, costPercentiles, spendByMove: [], movesPerCraft: { restart: 4, transmute: 20, regal: 20 } } }));
    const user = await open();
    await pick(user);
    await user.type(await screen.findByRole('textbox', { name: /Price of a Ritual Tablet/ }), '800');
    await user.tab();
    const pays = await screen.findByText(/Pays while a plain tablet costs/);
    expect(pays).toHaveTextContent('60.8 ex or less — you typed 1 ex');
    // A floor, not the exact line: a chip on the line, the reason behind its ⓘ.
    expect(within(pays).getByText('floor')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Why this is a floor' }));
    expect(screen.getByRole('note', { name: 'Why this is a floor' })).toHaveTextContent('the plan adapts, so the real line may sit a little higher');
    // Nothing sold on the way: it needs to sell for what the solver says it costs, 501 ex.
    expect(screen.getByText(/Or while it sells for/)).toHaveTextContent('501 ex or more — you typed 800 ex');
  });

  it('tips the two Magic tablets to buy instead of a plain one, each with its worth and its search', async () => {
    // From a plain tablet at 1 ex the craft costs 1,587.3; from a Magic one holding a prefix 1,587.0 —
    // worth 1.3 ex — and from one holding a suffix 1,588 — worth 0.3 ex, shown too: buy it under that.
    const routes = { keys: ['0:0:1:0:0:1', '0:0:0:1:0:1'], value: Float64Array.from([1587.0, 1588]) };
    solved(markov({ routes: routes as never }));
    const user = await open();
    await pick(user);
    await openFold(user, /^Buy a Magic one instead/);
    const tip = (await screen.findByText('Magic tablets that can stand in')).parentElement!.parentElement!;
    expect(tip.textContent).toMatch(/Magic · one prefix, no suffixworth up to 1\.3 ex · more than a plain one/);
    expect(tip.textContent).toMatch(/Magic · one suffix, no prefixworth up to 0\.3 ex · less than a plain one/);
    // What a stand-in is, and to pay no more than its worth, is one tap away.
    await user.click(within(tip).getByRole('button', { name: 'About buying a Magic one' }));
    expect(screen.getByRole('note', { name: 'About buying a Magic one' })).toHaveTextContent('Pay no more than its worth; a plain tablet is 1 ex.');
    const link = within(tip).getByRole('link', { name: 'Search on trade for Magic · one prefix, no suffix' });
    const q = (JSON.parse(new URL(link.getAttribute('href')!).searchParams.get('q')!) as {
      query: { type: string; filters: unknown; stats: { filters: { id: string; value?: unknown }[] }[] };
    }).query;
    expect(q.type).toBe('Ritual Tablet');
    expect(q.filters).toEqual({ type_filters: { filters: { rarity: { option: 'magic' } } } });
    expect(q.stats[0]!.filters.map((f) => [f.id, f.value])).toEqual([
      ['pseudo.pseudo_number_of_uses_remaining', { min: 10 }],
      ['pseudo.pseudo_number_of_empty_suffix_mods', { max: 1 }],
    ]);
  });

  it('says what to do with every tablet a roll can leave you holding — the ones that went wrong too', async () => {
    // Real run, 2026-09-23: 10 plain tablets, half Magic with a prefix, half with a suffix; Regal'd, one came
    // out Rare with two junk suffixes, four with a prefix and a suffix. The plan has a move for each.
    const node = (key: string, rarity: 'normal' | 'magic' | 'rare', jp: number, js: number, action: string, expectedCost: number, isStart = false) =>
      ({ key, present: [], blocked: [], junkPrefixes: jp, junkSuffixes: js, rarity, isStart, isGoal: false, depth: 1, expectedCost, visitRate: 1, action });
    solved(markov({
      nodes: [
        node('w', 'normal', 0, 0, 'Transmute', 1587, true),
        node('mp', 'magic', 1, 0, 'Regal', 1586), node('ms', 'magic', 0, 1, 'Regal', 1600),
        node('r11', 'rare', 1, 1, 'Exalt', 1600), node('r02', 'rare', 0, 2, 'Start over with a new base', 1610),
      ],
    }));
    const user = await open();
    await pick(user);
    const table = (await screen.findByText('What to do with each tablet')).closest('section')!;
    const rows = within(table).getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(rows).toEqual([
      'A plain tabletOrb of Transmutation1,587 ex still to spend',
      'Magic · one prefix you did not ask forRegal Orb1,586 ex still to spend',
      'Magic · one suffix you did not ask forRegal Orb1,600 ex still to spend',
      'Rare · one prefix + one suffix you did not ask forExalted Orb1,600 ex still to spend',
      'Rare · two suffixes you did not ask forStop, start a new plain tableta fresh one costs less than going on; run or sell this one',
    ]);
  });

  it('lets you hide a set from the list, add one of your own, and recounts the craft each time', async () => {
    const real = await vi.importActual<typeof import('../../lib/tablets')>('../../lib/tablets');
    vi.mocked(watchList).mockImplementation(real.watchList);
    const user = await open();
    await pick(user);
    const watched = (call: number) => (vi.mocked(solve).mock.calls[call]![0] as unknown as { watch: { id: string }[][] }).watch;
    await waitFor(() => expect(solve).toHaveBeenCalledTimes(1));
    expect(watched(0).some((set) => set[0]!.id === 'Tablets/RitualOmenChance')).toBe(true);

    await landing(user);
    await user.click(await screen.findByRole('button', { name: /^Hide Ritual Favours in Map have #% increased chance to be Omens$/ }));
    await waitFor(() => expect(solve).toHaveBeenCalledTimes(2));
    expect(watched(1).some((set) => set[0]!.id === 'Tablets/RitualOmenChance')).toBe(false);
    expect(await screen.findByRole('button', { name: '1 hidden — show it again' })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'A modifier to watch for' }), 'Tablets/MapPackSizeIncrease');
    await user.click(screen.getByRole('button', { name: 'Add to the list' }));
    await waitFor(() => expect(solve).toHaveBeenCalledTimes(3));
    expect(watched(2)[0]).toEqual([{ id: 'Tablets/MapPackSizeIncrease' }]);
    expect(await screen.findByText('Yours')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Remove #% increased Pack Size in Map$/ })).toBeInTheDocument();
    // Kept for next time.
    expect(JSON.parse(localStorage.getItem('poe2htc.tablets.watch')!)).toMatchObject({
      mine: { Tablets_ritual: [[{ id: 'Tablets/MapPackSizeIncrease' }]] },
      hidden: ['Tablets_ritual|Tablets/RitualOmenChance'],
    });
  });

  it('says no run makes a loss pay', async () => {
    const costPercentiles = Array.from({ length: 101 }, (_, p) => p * 10);
    solved(markov({ replay: { runs: 1_000, seen: [], meanCost: 500, stdErr: 5, costPercentiles, spendByMove: [], movesPerCraft: {} } }));
    const user = await open();
    await pick(user);
    await user.type(await screen.findByRole('textbox', { name: /Price of a Ritual Tablet/ }), '300');
    await user.tab();
    await openFold(user, /^A run of tablets/);
    expect(await screen.findByText(/No number of crafts turns this into a profit/)).toHaveTextContent('each loses about 201 ex');
  });

  it('recounts the craft when you price what can land, selling it whenever that pays', async () => {
    vi.mocked(watchList).mockReturnValue([{ mods: [{ id: 'Tablets/MapAdditionalModifier' }], tier: 'veryGood' }]);
    const replay = { runs: 1_000, seen: [0.4], meanCost: 1600, stdErr: 20, costPercentiles: [], spendByMove: [], movesPerCraft: {} };
    const answer = (m: EngineMarkovResult) => ({
      promise: Promise.resolve({ kind: 'lab' as const, result: { frontier: [], plansEvaluated: 0, assumedOdds: false }, alts: null, markov: m }),
      cancel: vi.fn(),
    });
    vi.mocked(solve)
      .mockReturnValueOnce(answer(markov({ replay })))
      // Recounted with the price: half a craft's worth of those tablets sold at 1,000.
      .mockReturnValueOnce(answer(markov({ replay: { ...replay, sales: { revenue: 500, perEntry: [0.5], netPercentiles: [], spentAt: [] } } })));
    const user = await open();
    await pick(user);
    expect(vi.mocked(solve).mock.calls[0]![0]).toMatchObject({ sell: [0] });
    await landing(user);
    expect(await screen.findByText('Type a price to sell one whenever that pays.')).toBeInTheDocument();

    await landing(user);
    const row = (await screen.findByText(/additional random Modifier/, { selector: 'li > span' })).closest('li')!;
    await user.type(within(row).getByRole('textbox'), '1000');
    await user.tab();
    // The same craft, solved again with that price sent along.
    await waitFor(() => expect(solve).toHaveBeenCalledTimes(2));
    expect(vi.mocked(solve).mock.calls[1]![0]).toMatchObject({
      targets: [{ modId: 'Tablets/MapDroppedGoldIncrease' }], sell: [1000], baseCost: 1,
    });
    const box = (await screen.findByText('Selling what lands on the way')).parentElement!.parentElement!;
    // 1 (plain tablet) + 1,600 spent − 500 sold.
    expect(box.textContent).toMatch(/About 500 ex a craft.*costs about 1,101 ex net/);
    expect(screen.getByText(/you'd sell one in 50% of crafts/)).toBeInTheDocument();
    expect(screen.getByText('Your prices are counted.')).toBeInTheDocument();
    await user.click(within(box).getByRole('button', { name: 'How selling on the way works' }));
    expect(screen.getByRole('note', { name: 'How selling on the way works' })).toHaveTextContent(/fill it to four modifiers first.*1,601 ex spent/);

    await user.type(screen.getByRole('textbox', { name: /Price of a Ritual Tablet with .*Gold/ }), '2000');
    await user.tab();
    expect(await screen.findByText(/Profit per tablet: about 899 ex/)).toHaveTextContent('counting what you sell on the way');
    expect(solve).toHaveBeenCalledTimes(2); // the tablet's own price recounts nothing
  });

  it('says why the plan goes the way it does, from what it actually plays', async () => {
    solved(markov({ replay: { runs: 1_000, seen: [], meanCost: 500, stdErr: 5, costPercentiles: [],
      spendByMove: [], movesPerCraft: { restart: 71, transmute: 72, augment: 3.2, regal: 1, exalt: 2 } } }));
    const user = await open();
    await pick(user);
    await money(user);
    const box = (await screen.findByText('Why this plan')).parentElement!.parentElement!;
    expect(box.textContent).toMatch(/Fresh tablets/); // the strategy, as a badge
    // Restarts and no Chaos: a fresh tablet each miss, set against the Chaos Orb it beat — behind its ⓘ.
    expect(box.textContent).not.toMatch(/whenever a roll misses/);
    await user.click(within(box).getByRole('button', { name: 'Why this plan' }));
    expect(screen.getByRole('note', { name: 'Why this plan' }).textContent)
      .toMatch(/starts a fresh tablet whenever a roll misses.*Chaos Orbs: each costs \d.*a new plain tablet costs 1 ex/);
    // One chip per currency, most used first.
    expect([...box.querySelectorAll('strong')].map((c) => c.parentElement!.textContent)).toEqual(
      ['72 plain tablets', '72 Transmutations', '3.2 Augmentations', '2 Exalted Orbs', '1 Regal Orb']);
    expect(within(box).getByText('no Annul')).toBeInTheDocument();
    await user.click(within(box).getByRole('button', { name: 'Why no Annulment Orbs' }));
    expect(screen.getByRole('note', { name: 'Why no Annulment Orbs' })).toHaveTextContent(/No Annulment Orbs \(.+ each\): on a tablet they rarely pay for themselves/);
  });

  it('never carries a price typed for one tablet into the next one’s box', async () => {
    const user = await open();
    await pick(user);
    await user.type(await screen.findByRole('textbox', { name: /Price of a Ritual Tablet/ }), '2000');
    await user.tab();

    await list(user);
    await user.click(screen.getByRole('button', { name: /Add .*increased Experience gain in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
    const next = await screen.findByRole('textbox', { name: /Gold found in Map, .*Experience gain in Map/ });
    // Left holding "2000", leaving the box would have saved it as this tablet's price too.
    expect(next).toHaveValue('');
    await user.click(next);
    await user.tab();
    expect(Object.keys(JSON.parse(localStorage.getItem('poe2htc.tabletPrices')!))).toHaveLength(1);
  });

  it('stops a solve still running when you switch tablet', async () => {
    const cancel = vi.fn();
    vi.mocked(solve).mockReturnValue({ promise: new Promise<never>(() => {}), cancel });
    const user = await open();
    await pick(user);
    await user.click(screen.getByRole('button', { name: 'Overseer Tablet' }));
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('says a craft it cannot reach, rather than a number', async () => {
    solved(markov({ feasible: false, expectedCost: Infinity, reason: 'no policy reaches the target' }));
    const user = await open();
    await pick(user);
    expect(await screen.findByText(/no policy reaches the target/)).toBeInTheDocument();
  });
});

describe('the Tablets tab — what else you might roll', () => {
  it('lists a valuable modifier, how often it turns up, and its own trade search', async () => {
    vi.mocked(watchList).mockReturnValue([{ mods: [{ id: 'Tablets/MapAdditionalModifier' }], tier: 'jackpot', note: 'sells on its own' }]);
    solved(markov({ replay: { runs: 4_000, seen: [0.23], meanCost: 1600, stdErr: 20, costPercentiles: [], spendByMove: [], movesPerCraft: {} } }));
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));

    await landing(user);
    const row = (await screen.findByText(/additional random Modifier/, { selector: 'li > span' })).closest('li')!;
    expect(row.textContent).toMatch(/turns up in 23% of crafts/);
    // Weight 41 of the Ritual suffix pool's 7,491.
    expect(row.textContent).toMatch(/1 in 183 rolls on that side/);
    expect(within(row).getByRole('link', { name: /Search on trade/ })).toBeInTheDocument();
    expect(screen.getByText(/Played out 4,000 times/)).toBeInTheDocument();
    // The tier is the claim; a remembered price would be stale within days, so none is shown.
    // (Outside the price box's unit menu, whose options are the units a price can be typed in.)
    expect(row.textContent.replace(within(row).getByRole('combobox').textContent, '')).not.toMatch(/div|chaos|checked/);
    // It asked the solver for exactly the modifiers it lists.
    expect(vi.mocked(solve).mock.calls[0]![0]).toMatchObject({ watch: [[{ id: 'Tablets/MapAdditionalModifier' }]] });
  });

  it('names the value a row was priced at, searches for exactly that roll, and gives no per-roll odds', async () => {
    vi.mocked(watchList).mockReturnValue([{ mods: [{ id: 'Tablets/RitualAdditionalReroll', min: 3, max: 3 }], tier: 'superJackpot' }]);
    solved(markov({ replay: { runs: 100, seen: [0.02], meanCost: 1600, stdErr: 20, costPercentiles: [], spendByMove: [], movesPerCraft: {} } }));
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
    await landing(user);
    const row = (await screen.findByText(/rerolling Favours 3 additional times/, { selector: 'li > span' })).closest('li')!;
    // "1 in 150 rolls" is the odds of the modifier, not of rolling a 3 on it.
    expect(row.textContent).not.toMatch(/rolls on that side/);
    const q = decodeURIComponent(new URL(within(row).getByRole('link').getAttribute('href')!).search);
    expect(q).toContain('"value":{"min":3,"max":3}');
    expect(vi.mocked(solve).mock.calls[0]![0]).toMatchObject({ watch: [[{ id: 'Tablets/RitualAdditionalReroll', min: 3, max: 3 }]] });
  });

  it('shows each tier apart, each row with its own odds and its own search', async () => {
    // Interleaved on purpose: the replay's odds follow the list the solver was given, not the tiers.
    vi.mocked(watchList).mockReturnValue([
      { mods: [{ id: 'Tablets/MapAdditionalModifier' }], tier: 'jackpot' },
      { mods: [{ id: 'Tablets/MapDroppedItemRarityIncrease' }], tier: 'good' },
      { mods: [{ id: 'Tablets/MapAdditionalUniqueMonsterModifier' }], tier: 'jackpot' },
    ]);
    solved(markov({ replay: { runs: 1_000, seen: [0.04, 0.61, 0.07], meanCost: 1600, stdErr: 20, costPercentiles: [], spendByMove: [], movesPerCraft: {} } }));
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));

    const tier = (title: string): string[] =>
      within(screen.getByText(title).closest('section')!).getAllByRole('listitem').map((li) => li.textContent ?? '');
    await landing(user);
    expect(await screen.findByText('Jackpot')).toBeInTheDocument();
    expect(tier('Jackpot')).toEqual([
      expect.stringMatching(/additional random Modifier.*turns up in 4% of crafts/),
      expect.stringMatching(/Unique Monsters.*turns up in 7% of crafts/),
    ]);
    expect(tier('Good')).toEqual([
      expect.stringMatching(/Rarity of Items found in Map.*turns up in 61% of crafts/),
    ]);
    // Every entry is a specific set, so every row gets a search and a box for today's price.
    const good = within(screen.getByText('Good').closest('section')!).getByRole('listitem');
    expect(within(good).getByRole('link', { name: /Search on trade/ })).toBeInTheDocument();
    expect(within(good).getByRole('textbox')).toBeInTheDocument();
    // Tiers with nothing in them show no heading.
    expect(screen.queryByText('Super jackpot')).toBeNull();
  });

  it('says when a price beats the tablet the player asked for', async () => {
    vi.mocked(watchList).mockReturnValue([{ mods: [{ id: 'Tablets/MapAdditionalModifier' }], tier: 'jackpot' }]);
    solved(markov({ replay: { runs: 100, seen: [0.1], meanCost: 1600, stdErr: 20, costPercentiles: [], spendByMove: [], movesPerCraft: {} } }));
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
    await landing(user);
    const row = (await screen.findByText(/additional random Modifier/, { selector: 'li > span' })).closest('li')!;
    await user.type(within(row).getByRole('textbox'), '5000');
    await user.tab();
    expect(await screen.findByText('worth more than the craft costs')).toBeInTheDocument();
  });

  it('says nothing of a price under what the craft costs', async () => {
    vi.mocked(watchList).mockReturnValue([{ mods: [{ id: 'Tablets/MapAdditionalModifier' }], tier: 'jackpot' }]);
    solved(markov({ replay: { runs: 100, seen: [0.1], meanCost: 1600, stdErr: 20, costPercentiles: [], spendByMove: [], movesPerCraft: {} } }));
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
    await landing(user);
    const row = (await screen.findByText(/additional random Modifier/, { selector: 'li > span' })).closest('li')!;
    await user.type(within(row).getByRole('textbox'), '5');
    await user.tab();
    expect(await within(row).findByDisplayValue('5')).toBeInTheDocument();
    expect(screen.queryByText(/worth more than/)).toBeNull();
  });

  it('compares with what the tablet you asked for sells for, once that is typed', async () => {
    vi.mocked(watchList).mockReturnValue([{ mods: [{ id: 'Tablets/MapAdditionalModifier' }], tier: 'jackpot' }]);
    solved(markov({ replay: { runs: 100, seen: [0.1], meanCost: 1600, stdErr: 20, costPercentiles: [], spendByMove: [], movesPerCraft: {} } }));
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
    await landing(user);
    const row = (await screen.findByText(/additional random Modifier/, { selector: 'li > span' })).closest('li')!;
    await user.type(within(row).getByRole('textbox'), '5000');
    await user.tab();
    expect(await screen.findByText('worth more than the craft costs')).toBeInTheDocument();
    const asked = screen.getByRole('textbox', { name: /^Price of a .*Gold found in Map/ });
    await user.type(asked, '10000');
    await user.tab();
    await waitFor(() => expect(screen.queryByText(/worth more than/)).toBeNull());
    await user.clear(asked);
    await user.type(asked, '2000');
    await user.tab();
    expect(await screen.findByText('worth more than the tablet you asked for')).toBeInTheDocument();
  });

  it('says why there are no odds when the replay declined the route', async () => {
    vi.mocked(watchList).mockReturnValue([{ mods: [{ id: 'Tablets/MapAdditionalModifier' }], tier: 'jackpot' }]);
    solved(markov({ replayReason: 'the route plays a desecrate move the replay does not model' }));
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
    // Said once, under the cost; the row itself says only that it was not played out.
    expect(await screen.findByText(/Not played out: the route plays a desecrate move the replay does not model/)).toBeInTheDocument();
    await landing(user);
    expect(screen.getByText(/odds not played out/)).toBeInTheDocument();
  });

  it('says why there are no odds when the cost is only a bound', async () => {
    // Asking for two jackpots at once is the craft that stops short: "≤ 49,282 ex", and no settled plan.
    vi.mocked(watchList).mockReturnValue([{ mods: [{ id: 'Tablets/MapAdditionalModifier' }], tier: 'jackpot' }]);
    solved(markov({ bound: 'upper', converged: false }));
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
    await landing(user);
    expect(await screen.findByText(/no odds while the cost is only a bound/)).toBeInTheDocument();
    const line = await costLine();
    expect(line.textContent).toContain('1,588 ex');
    expect(within(line).getByText('at most')).toBeInTheDocument();
  });

  it('credits the rolling data the odds come from', async () => {
    await open();
    expect(screen.getByText(/Morce Faster’s rolling data \(19,147 modifiers seen\)/)).toBeInTheDocument();
  });
});

/** The text rule (CLAUDE.md, 2026-12-15): numbers lead, what qualifies them is a chip, the sentence one tap away. */
describe('the Tablets tab — chips and ⓘs in place of sentences', () => {
  const pick = async (user: ReturnType<typeof userEvent.setup>, mod = /Add .*increased Gold found in Map/) => {
    await user.click(screen.getByRole('button', { name: mod }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
  };

  it('says what the cost includes as a chip, with the sentence behind its ⓘ', async () => {
    const user = await open();
    await pick(user);
    const line = await costLine();
    expect(within(line).getByText('tablet included')).toBeInTheDocument();
    expect(line.textContent).not.toMatch(/Exalts that fill it/);
    await user.click(within(line).getByRole('button', { name: 'What the cost includes' }));
    expect(screen.getByRole('note', { name: 'What the cost includes' }))
      .toHaveTextContent('Following the plan below: the plain tablet you start from and the Exalts that fill it to four modifiers included.');
  });

  it('flags a spread read off few crafts as rough', async () => {
    const costPercentiles = Array.from({ length: 101 }, (_, p) => p * 10);
    solved(markov({ replay: { runs: 120, seen: [], meanCost: 500, stdErr: 5, costPercentiles, spendByMove: [], movesPerCraft: {} } }));
    const user = await open();
    await pick(user);
    const line = (await screen.findByText(/Half the crafts cost less than/)).parentElement!;
    expect(within(line).getByText('120 played out · rough')).toBeInTheDocument();
    await user.click(within(line).getByRole('button', { name: 'Why a rough read' }));
    expect(screen.getByRole('note', { name: 'Why a rough read' })).toHaveTextContent('only 120 crafts were played out: a rough read');
  });

  it('marks a search that can list a near-identical modifier, and says why behind an ⓘ', async () => {
    const user = await open();
    // "Map contains an additional Essence" shares its trade wording with another stat (trade-stats.json).
    await pick(user, /Add .*Map contains an additional Essence/);
    await user.click(await screen.findByRole('button', { name: 'Why ≈ on this search' }));
    expect(screen.getByRole('note', { name: 'Why ≈ on this search' }))
      .toHaveTextContent('This modifier shares its wording with a similar one, so the search may list both.');
  });

  it('says what Stop means behind an ⓘ on the moves table', async () => {
    const node = (key: string, action: string) =>
      ({ key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 2, rarity: 'rare' as const, isStart: false, isGoal: false, depth: 1, expectedCost: 1, visitRate: 1, action });
    solved(markov({ nodes: [node('r02', 'Start over with a new base')] }));
    const user = await open();
    await pick(user);
    const table = (await screen.findByText('What to do with each tablet')).closest('section')!;
    expect(table.textContent).not.toMatch(/counts it at nothing/);
    await user.click(within(table).getByRole('button', { name: 'What Stop means' }));
    expect(screen.getByRole('note', { name: 'What Stop means' })).toHaveTextContent('the plan simply counts it at nothing');
  });

  it('keeps the credits on screen and the rest of the footer behind its ⓘ', async () => {
    const user = await open();
    expect(screen.getByText(/trade ids: Exiled Exchange 2/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'About this tab’s data' }));
    expect(screen.getByRole('note', { name: 'About this tab’s data' }))
      .toHaveTextContent('Prices are the ones you type, kept in this browser. Plans never use an Annulment Orb.');
  });
});

describe('the Tablets tab — the answer beside the choices', () => {
  const pick = async (user: User) => {
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
    await costLine();
  };
  const stale = () => screen.queryByText('for your previous choices');

  it('says a price nobody typed is assumed, beside the box and beside the cost', async () => {
    const user = await open();
    expect(screen.getByText('assumed')).toBeInTheDocument();
    await pick(user);
    expect(screen.getByText('tablet price assumed')).toBeInTheDocument();
    const box = screen.getByRole('textbox', { name: 'A plain tablet costs' });
    await user.clear(box);
    await user.type(box, '2');
    expect(screen.queryByText('assumed')).toBeNull();
    // The answer on screen was still worked out on the assumed price, and says so until it is redone.
    expect(screen.getByText('tablet price assumed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(screen.queryByText('tablet price assumed')).toBeNull());
  });

  it('says the odds are estimates: the game publishes none for tablets', async () => {
    const user = await open();
    await pick(user);
    expect(screen.getByText('odds estimated')).toBeInTheDocument();
  });

  it('keeps the old answer, marked, when a pick or a price moves, and unmarks it when they move back', async () => {
    const user = await open();
    await pick(user);
    expect(stale()).toBeNull();
    await list(user);
    await user.click(screen.getByRole('button', { name: /Add .*increased Experience gain in Map/ }));
    expect(stale()).toBeInTheDocument();
    expect(document.querySelector('[data-cost]')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Remove #% increased Experience gain in Map$/ }));
    expect(stale()).toBeNull();
    const box = screen.getByRole('textbox', { name: 'A plain tablet costs' });
    await user.clear(box);
    expect(stale()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update' })).toBeDisabled();
  });

  it('keeps each tablet’s picks, and the answer marked while you look at another', async () => {
    const user = await open();
    await pick(user);
    await user.click(screen.getByRole('button', { name: 'Temple Tablet' }));
    expect(stale()).toBeInTheDocument();
    expect(screen.getByText(/Click a modifier below to add it/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ritual Tablet' }));
    expect(screen.getByRole('button', { name: /^Remove #% increased Gold found in Map$/ })).toBeInTheDocument();
    expect(stale()).toBeNull();
  });

  it('tries the data again when it did not load', async () => {
    vi.mocked(loadEngine).mockRejectedValueOnce(new Error('offline'));
    const user = userEvent.setup();
    render(<TabletsTab />);
    expect(await screen.findByText(/could not be loaded: offline/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Ritual Tablet' })).toBeInTheDocument();
  });

  it('names on the Options line what is set away from the plain case', async () => {
    const user = await open(); // exalts, from this file's setup
    expect(screen.getByRole('button', { name: /^Options prices in ex$/ })).toBeInTheDocument();
    await options(user);
    await user.click(screen.getByRole('button', { name: 'chaos' }));
    await user.click(screen.getByRole('button', { name: 'Magic · one suffix' }));
    expect(screen.getByRole('button', { name: /^Options Magic · one suffix$/ })).toBeInTheDocument();
  });

  it('folds the modifier list once a craft is asked for', async () => {
    const user = await open();
    const line = screen.getByRole('button', { name: /^Choose modifiers/ });
    expect(line).toHaveAttribute('aria-expanded', 'true');
    await pick(user);
    expect(line).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows six tablets of a long table, and the rest on asking', async () => {
    const node = (i: number) => ({ key: `n${i}`, present: [], blocked: [], junkPrefixes: i % 3, junkSuffixes: Math.floor(i / 3),
      rarity: 'rare' as const, isStart: false, isGoal: false, depth: 1, expectedCost: 1, visitRate: 1, action: 'Chaos' });
    solved(markov({ nodes: Array.from({ length: 8 }, (_, i) => node(i)) }));
    const user = await open();
    await pick(user);
    const table = screen.getByText('What to do with each tablet').closest('section')!;
    expect(within(table).getAllByRole('row')).toHaveLength(7); // the heading and six
    await user.click(within(table).getByRole('button', { name: 'Show all 8 tablets' }));
    expect(within(table).getAllByRole('row')).toHaveLength(9);
  });
});

describe('the Tablets tab — a missed tablet that sells', () => {
  const pick = async (user: User) => {
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/ }));
    await costLine();
  };
  const box = () => screen.getByRole('textbox', { name: 'A missed tablet sells for' });
  const asked = () => vi.mocked(solve).mock.calls.at(-1)![0] as { missSells?: number };
  const stale = () => screen.queryByText('for your previous choices');
  const price = async (user: User, text: string) => { await user.clear(box()); if (text) await user.type(box(), text); };

  it('asks for nothing while the box is empty, and marks the answer old once a miss price is typed', async () => {
    const user = await open();
    await pick(user);
    expect(asked()).not.toHaveProperty('missSells');
    expect(screen.queryByText(/misses sell/)).toBeNull();
    await price(user, '0.5');
    expect(stale()).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(asked().missSells).toBe(0.5));
    await waitFor(() => expect(stale()).toBeNull());
    expect(screen.getByText('misses sell 0.5 ex')).toBeInTheDocument();
    await price(user, '');
    expect(stale()).toBeInTheDocument();
  });

  it('counts a miss dearer than a fresh tablet as one, and says so', async () => {
    const user = await open();
    await price(user, '7');
    expect(screen.getByText('counted as 1 ex')).toBeInTheDocument();
    await pick(user);
    expect(asked().missSells).toBe(1);
  });

  it('will not run on a miss price that is not a number', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    await price(user, 'abc');
    expect(screen.getByRole('button', { name: /Find the cheapest craft/ })).toBeDisabled();
  });

  it('keeps the solved miss price when a watch price recounts the craft', async () => {
    vi.mocked(watchList).mockReturnValue([{ tier: 'good', mods: [{ id: 'Tablets/MapAdditionalModifier' }] }]);
    const user = await open();
    await price(user, '0.5');
    await pick(user);
    await price(user, '0.8');
    await landing(user);
    await user.type(screen.getByRole('textbox', { name: /Price of a Ritual Tablet with .*additional random Modifier/ }), '9');
    await user.tab();
    await waitFor(() => expect(solve).toHaveBeenCalledTimes(2));
    expect(asked().missSells).toBe(0.5);
  });

  it('shows what the misses brought back in the breakdown, and says so where the plan stops on one', async () => {
    const costPercentiles = Array.from({ length: 101 }, (_, p) => p * 10);
    solved(markov({ replay: { runs: 1_000, seen: [], meanCost: 500, stdErr: 5, costPercentiles,
      spendByMove: [], movesPerCraft: { restart: 4, transmute: 20 } } }));
    const user = await open();
    await price(user, '0.5');
    await pick(user);
    await user.type(await screen.findByRole('textbox', { name: /Price of a Ritual Tablet with .*Gold/ }), '800');
    await user.tab();
    await money(user);
    await user.click(await screen.findByText('How is this worked out?'));
    expect(screen.getByText('How is this worked out?').closest('details')!.textContent).toContain('Sold back: missed plain tablets4−0.5 ex−2 ex');
  });
});
