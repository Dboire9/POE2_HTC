import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProfitVerdict } from './ProfitVerdict';
import { RiskChart } from './RiskChart';
import { ProfitBreakdown } from './ProfitBreakdown';
import { RunPlanView } from './RunPlan';

afterEach(cleanup);
const fmt = (ex: number): string => `${Math.round(ex)} ex`;

describe('the profit verdict', () => {
  it('sets what you spend against what you get, on one scale, and says the difference', () => {
    render(<ProfitVerdict spend={100} salePrice={150} salesOnWay={20} fmt={fmt} />);
    const verdict = screen.getByRole('img');
    expect(verdict).toHaveAttribute('aria-label', 'You spend about 100 ex and get about 170 ex: a profit of 70 ex per tablet.');
    expect(verdict.textContent).toMatch(/Profit per tablet: about 70 ex.*counting what you sell on the way/);
    // The larger of the two fills the track; the other is drawn to the same scale.
    const fills = [...verdict.querySelectorAll<HTMLElement>('[style]')].map((e) => e.style.width);
    expect(fills).toEqual([`${(100 * 100) / 170}%`, `${(100 * 150) / 170}%`, `${(100 * 20) / 170}%`]);
  });

  it('says a loss as a loss, and asks for a price before it has one', () => {
    render(<ProfitVerdict spend={1000} salePrice={200} salesOnWay={0} fmt={fmt} />);
    expect(screen.getByText(/Loss per tablet: about 800 ex/)).toHaveTextContent('buying one is cheaper');
    cleanup();
    render(<ProfitVerdict spend={1000} salePrice={undefined} salesOnWay={0} fmt={fmt} />);
    expect(screen.getByText(/Type what it sells for/)).toBeInTheDocument();
  });
});

describe('the risk chart', () => {
  const pct = Array.from({ length: 101 }, (_, p) => 10 * p); // the p-th percentile craft costs 10p

  it('marks how often a craft finishes within what it sells for', () => {
    render(<RiskChart percentiles={pct} mean={400} salePrice={505} fmt={fmt} />);
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', '50% of crafts finish within the 505 ex it sells for.');
    expect(screen.getByText('50% finish within 505 ex')).toBeInTheDocument();
    expect(screen.getByText('average 400 ex')).toBeInTheDocument();
  });

  it('reads the spread before a price is typed, and draws nothing without one', () => {
    render(<RiskChart percentiles={pct} mean={400} salePrice={undefined} fmt={fmt} />);
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', 'Half the crafts finish within 500 ex, nine in ten within 900 ex.');
    cleanup();
    const { container } = render(<RiskChart percentiles={[]} mean={400} salePrice={undefined} fmt={fmt} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('the breakdown — how sure the profit is', () => {
  const line = (name: string, total: number) => ({ name, count: 1, each: total, total });
  const show = (get: number) => render(
    <ProfitBreakdown spend={[line('Orbs', 100)]} get={[line('The tablet you asked for', get)]} runs={1000} stdErr={5} fmt={fmt} />);

  // ±1.96 × 5 = ±9.8: a 5 ex profit sits inside it, a 50 ex one clears it.
  it('flags a profit inside the margin as possibly noise, with the reason behind its ⓘ', async () => {
    show(105);
    const user = userEvent.setup();
    await user.click(screen.getByText('How is this worked out?'));
    const sure = screen.getByText(/How sure:/).parentElement!;
    expect(within(sure).getByText('could be noise')).toBeInTheDocument();
    await user.click(within(sure).getByRole('button', { name: 'Is it the dice' }));
    expect(screen.getByRole('note', { name: 'Is it the dice' })).toHaveTextContent('it could as well be a small loss');
  });

  it('says a profit beyond the margin is not the dice', () => {
    show(150);
    const sure = screen.getByText(/How sure:/).parentElement!;
    expect(within(sure).getByText('beyond the noise')).toBeInTheDocument();
    expect(within(sure).queryByText('could be noise')).toBeNull();
  });

  it('says which crafts the average is over, behind an ⓘ', async () => {
    show(150);
    const user = userEvent.setup();
    expect(screen.getByText('One craft: the average of 1,000 played out')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Which crafts are counted' }));
    expect(screen.getByRole('note', { name: 'Which crafts are counted' }))
      .toHaveTextContent('1,000 crafts played out following the plan below, each starting from a plain tablet');
  });
});

describe('the run plan', () => {
  it('leads with the run, and keeps what "on hand" means behind an ⓘ', async () => {
    const plan = { best: 10, rows: [{ crafts: 10, ahead: 0.92, profit: 500, bankroll: 300 }] };
    render(<RunPlanView plan={plan as never} perCraft={50} fmt={fmt} />);
    const user = userEvent.setup();
    expect(screen.getByText(/and you come out ahead/)).toHaveTextContent('Craft 10 tablets and you come out ahead 92% of the time — about 500 ex over the run. Have about 300 ex on hand');
    await user.click(screen.getByRole('button', { name: 'Why that much on hand' }));
    expect(screen.getByRole('note', { name: 'Why that much on hand' })).toHaveTextContent('9 times in 10');
    expect(screen.queryByText(/never bigger per tablet/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'How a run is played out' }));
    expect(screen.getByRole('note', { name: 'How a run is played out' })).toHaveTextContent('never bigger per tablet');
  });
});
