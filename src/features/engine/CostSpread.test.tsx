import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Engine, EngineMarkovResult } from '../../lib/engine';
import CostSpread, { spreadOf } from './CostSpread';
import CraftToSell, { spendLines } from './CraftToSell';
import { FINISH_SHARE_KEY, setFinishShare, setPurse } from '../../lib/riskChoice';

beforeEach(() => { setFinishShare('80'); setPurse(undefined); localStorage.clear(); });
afterEach(cleanup);

/** A settled craft of 499 ex on average; played out, the p-th percentile of rolling it costs 10p ex. */
const settled = {
  applicable: true, feasible: true, expectedCost: 499, converged: true, bound: 'exact', assumedOdds: false,
  nodes: [], edges: [],
} as unknown as EngineMarkovResult;
const replay = {
  runs: 300, seen: [], meanCost: 500, stdErr: 5, movesPerCraft: {},
  costPercentiles: Array.from({ length: 101 }, (_, p) => p * 10),
  spendByMove: [
    { label: 'Exalt', count: 40, spent: 400 },
    { label: 'Start over with a new base', count: 20, spent: 20 },
    { label: 'Exalt (Perfect)', count: 0.004, spent: 80 },
  ],
};
const engine: Engine = { data: {} as never, prices: { currency: {}, omens: {} } };

describe('what a craft can cost', () => {
  it('offers to play the plan out, and waits while a solve runs', async () => {
    const run = vi.fn();
    const { rerender } = render(<CostSpread markov={settled} rates={undefined} playOut={{ run, busy: false }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Play it out' }));
    expect(run).toHaveBeenCalledTimes(1);
    // What it is for is one tap away, not a sentence beside the button.
    expect(screen.queryByText(/The average hides/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'About playing it out' }));
    expect(screen.getByRole('note', { name: 'About playing it out' })).toHaveTextContent(/a few seconds more/);
    rerender(<CostSpread markov={settled} rates={undefined} playOut={{ run, busy: true }} />);
    expect(screen.getByRole('button', { name: 'Play it out' })).toBeDisabled();
  });

  it('says why a plan was not played out, rather than offering it again', () => {
    const declined = { ...settled, replayReason: 'too long a craft to play out — about 270,000 orbs and restarts a craft' };
    render(<CostSpread markov={declined} rates={undefined} playOut={{ run: vi.fn(), busy: false }} />);
    expect(screen.getByText(/Not played out/)).toHaveTextContent(
      'Not played out: too long a craft to play out — about 270,000 orbs and restarts a craft.');
    expect(screen.queryByRole('button', { name: 'Play it out' })).toBeNull();
  });

  it('shows nothing for a cost that is only a bound — its plan is not one to follow', () => {
    const { container } = render(
      <CostSpread markov={{ ...settled, converged: false, bound: 'upper' }} rates={undefined} playOut={{ run: vi.fn(), busy: false }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('calls a spread from a few hundred crafts a rough read, and names the base each one counts', () => {
    render(<CostSpread markov={{ ...settled, restartCost: 1, replay }} rates={undefined} playOut={undefined} />);
    // The sentence is on screen; the curve and the sample size are one tap away.
    expect(screen.queryByRole('figure')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show the spread' }));
    expect(screen.getByText(/crafts played out/)).toHaveTextContent(
      '300 crafts played out, following the plan below — a long craft, so a rough read; each counts the 1 ex base it starts from.');
    expect(screen.getByRole('figure')).toBeInTheDocument();
  });

  it('counts no first base for an item already in hand, whatever another one costs', () => {
    const bought = { ...settled, restartCost: 50, replay };
    expect(spreadOf(bought, true)).toEqual(replay.costPercentiles);
    expect(spreadOf(bought)![0]).toBe(replay.costPercentiles[0]! + 50);
    render(<CostSpread markov={bought} rates={undefined} playOut={undefined} held />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the spread' }));
    expect(screen.getByText(/crafts played out/)).not.toHaveTextContent('base it starts from');
  });

  const ready = () => screen.getByText(/^of the time, have about/);
  const odds = () => screen.getByText(/^you finish/);
  const money = () => screen.getByRole('textbox', { name: 'What you have to spend' });

  it('says what to have ready to finish as often as the player picks, and remembers the pick', async () => {
    render(<CostSpread markov={{ ...settled, restartCost: 1, replay }} rates={undefined} playOut={undefined} />);
    // The 80th percentile, 800 ex, and the first base.
    expect(ready()).toHaveTextContent('of the time, have about 801 ex ready.');
    await userEvent.click(screen.getByRole('button', { name: '50%' }));
    expect(ready()).toHaveTextContent('have about 501 ex ready');
    await userEvent.click(screen.getByRole('button', { name: '90%' }));
    expect(ready()).toHaveTextContent('have about 901 ex ready');
    expect(localStorage.getItem(FINISH_SHARE_KEY)).toBe('90');
  });

  it('says how often a craft finishes with what the player has, in the orb they typed it in', async () => {
    render(<CostSpread markov={{ ...settled, replay }} rates={{ chaos: 10, divine: 400 }} playOut={undefined} />);
    expect(odds()).toHaveTextContent('you finish … of the time.');
    await userEvent.type(money(), '25');
    expect(odds()).toHaveTextContent('you finish about 2% of the time.');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'What you have to spend: unit' }), 'chaos');
    expect(odds()).toHaveTextContent('you finish about 25% of the time.');
    await userEvent.type(money(), 'x');
    expect(screen.queryByText(/^you finish/)).toBeNull();
    expect(screen.getByText('not a number')).toBeInTheDocument();
  });

  it('never says never or always: the crafts played out are a sample', async () => {
    const from5 = { ...replay, costPercentiles: replay.costPercentiles.map((c) => c + 5) };
    render(<CostSpread markov={{ ...settled, replay: from5 }} rates={undefined} playOut={undefined} />);
    await userEvent.type(money(), '1');
    expect(odds()).toHaveTextContent('you finish less than 1% of the time.');
    await userEvent.type(money(), '0000');
    expect(odds()).toHaveTextContent('you finish more than 99% of the time.');
  });

  it('starts from the Budget, until something is typed over it, and again once the Budget changes', async () => {
    const at = (budget: number) => <CostSpread markov={{ ...settled, replay }} rates={undefined} playOut={undefined} budget={budget} />;
    const { rerender } = render(at(500));
    expect(money()).toHaveValue('500');
    expect(odds()).toHaveTextContent('about 50%');
    await userEvent.clear(money());
    await userEvent.type(money(), '300');
    expect(odds()).toHaveTextContent('about 30%');
    rerender(at(700));
    expect(money()).toHaveValue('700');
    expect(odds()).toHaveTextContent('about 70%');
  });

  it('marks figures that rest on a few hundred crafts, and only those', () => {
    const { rerender } = render(<CostSpread markov={{ ...settled, replay }} rates={undefined} playOut={undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Why this is rough' }));
    expect(screen.getByRole('note', { name: 'Why this is rough' })).toHaveTextContent('only 300 were played out');
    rerender(<CostSpread markov={{ ...settled, replay: { ...replay, runs: 500 } }} rates={undefined} playOut={undefined} />);
    expect(screen.queryByRole('button', { name: 'Why this is rough' })).toBeNull();
  });

  it('keeps the median and both ends one tap away', () => {
    render(<CostSpread markov={{ ...settled, replay }} rates={undefined} playOut={undefined} budget={500} />);
    expect(screen.queryByText(/luckiest/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show the spread' }));
    expect(screen.getByText(/luckiest/)).toHaveTextContent(
      'Half the crafts cost less than 500 ex. The luckiest 1 in 10 costs under 100 ex; the unluckiest 1 in 10 more than 900 ex.');
    // The money box above says the share: once is enough.
    expect(screen.queryByText(/Your budget of/)).toBeNull();
  });

  it('shows one muted line, and no button, while the spread is worked out by itself', () => {
    render(<CostSpread markov={settled} rates={undefined} playOut={{ run: vi.fn(), busy: false, quiet: true }} />);
    expect(screen.getByRole('status')).toHaveTextContent('working out the spread…');
    expect(screen.queryByRole('button', { name: 'Play it out' })).toBeNull();
  });
});

describe('crafting to sell', () => {
  const sell = (markov: EngineMarkovResult) => render(
    <CraftToSell
      engine={engine} markov={markov} solvedFor={{ baseId: 'Wands', targets: [{ modId: 'np', tierDisplay: 1 }] }}
      rates={undefined} sale={{ ex: 800, on: '2026-09-24' }} saleKey="Wands|np@1" onSale={vi.fn()}
    />,
  );

  it('asks for the plan played out before it says how often a craft pays', () => {
    sell({ ...settled, restartCost: 1 });
    expect(screen.getByText(/Profit per item/)).toHaveTextContent('Profit per item: about 300 ex on average');
    expect(screen.getByText(/Play it out, above/)).toBeInTheDocument();
    expect(screen.queryByText(/^One craft pays for itself/)).toBeNull();
    expect(screen.queryByText('bound')).toBeNull(); // a settled cost carries no bound chip
  });

  it('counts no white base on a carved craft, and says the carved one is left out', () => {
    sell({ ...settled, replay });
    // 800 − 499: the rolling alone.
    expect(screen.getByText(/Profit per item/)).toHaveTextContent('Profit per item: about 301 ex on average');
    expect(screen.getByText('Carved base not counted — add what it cost you.')).toBeInTheDocument();
    expect(spendLines({ ...settled, replay })!.map((l) => l.name)).not.toContain('The white base you start from');
  });

  it('does not point at Search effort where it was memory that ran out', () => {
    sell({ ...settled, restartCost: 1, converged: false, bound: 'upper', outOfRoom: true });
    expect(screen.getByText('No verdict for a craft this big.')).toBeInTheDocument();
    expect(screen.queryByText(/Search effort/)).toBeNull();
  });

  it('gives no verdict against a cost that is only a bound', () => {
    sell({ ...settled, restartCost: 1, converged: false, bound: 'upper' });
    // A chip says it is a bound; the advice is the line beside it; why there is no verdict is behind the ⓘ.
    expect(screen.getByText('bound')).toBeInTheDocument();
    expect(screen.getByText('No verdict yet — raise Search effort to settle it.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Why no verdict' }));
    expect(screen.getByRole('note', { name: 'Why no verdict' })).toHaveTextContent(
      'The cost above is only a bound, so this cannot say yet whether crafting it pays.');
    expect(screen.queryByText(/Profit per item|Loss per item/)).toBeNull();
  });

  it('bills every move a craft played, a rare one too, adding up to what the crafts spent', () => {
    const lines = spendLines({ ...settled, restartCost: 1, replay })!;
    expect(lines.map((l) => [l.name, l.count, l.each])).toEqual([
      ['Exalt', 40, 10],
      ['Exalt (Perfect)', 0.004, 20_000],
      ['Start over with a new base', 20, 1],
      ['The white base you start from', 1, 1],
    ]);
    expect(lines.reduce((a, l) => a + l.total, 0)).toBe(1 + replay.meanCost);
    sell({ ...settled, restartCost: 1, replay });
    fireEvent.click(screen.getByRole('button', { name: /^Will one craft pay\?/ }));
    const bill = screen.getByText('How is this worked out?').closest('details')!.textContent;
    // Played less than once in 200 crafts, and still a real share of the bill.
    expect(bill).toMatch(/Perfect Exalted Orb< 0\.0120K ex80 ex/);
  });
});
