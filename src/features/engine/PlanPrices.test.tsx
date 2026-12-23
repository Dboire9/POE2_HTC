import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { loadPatch } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import { listMods, pricedWith } from '../../lib/engine';
import { ownPricesIn, setOwnPrice, useOwnPrices } from '../../lib/ownPrices';
import { runSolve, type SolveRequest } from '../../lib/solve';
import PlanPrices from './PlanPrices';
import RouteSteps, { movesUnit } from './RouteSteps';
import ListSteps from './ListSteps';

const data = loadPatch('data/patches/0.5.0');
const eng = { data, prices: loadFrozenPrices() };
const { prefixes, suffixes } = listMods(data, 'Wands');
const req: SolveRequest = {
  kind: 'lab', from: { baseId: 'Wands', level: 82 }, uses: true,
  targets: [prefixes[0]!, suffixes[0]!].map((m) => ({ modId: m.id, tierDisplay: 99 })),
};
const solved = runSolve(eng, req);
if (solved.kind !== 'lab') throw new Error('wrong kind');
const { markov, result } = solved;

const Panel: React.FC = () => {
  const engine = pricedWith(eng, ownPricesIn(useOwnPrices()).ownPrices);
  return <PlanPrices engine={engine} baseId="Wands" markov={markov} lists={result} rates={{ chaos: 33 }} />;
};
const rowOf = (name: string): HTMLElement => {
  const row = screen.getAllByRole('listitem').find((li) => li.textContent.startsWith(name));
  if (!row) throw new Error(`no row for ${name}`);
  return row;
};
const boxIn = (row: HTMLElement): HTMLInputElement => within(row).getByRole('textbox');

describe('PlanPrices', () => {
  it('lists every currency the plan uses, with how many and what one costs', () => {
    render(<Panel />);
    const uses = markov.uses!.filter((u) => u.count > 0);
    expect(screen.getAllByRole('listitem').length).toBeGreaterThanOrEqual(uses.length);
    for (const row of screen.getAllByRole('listitem')) expect(row.textContent).toMatch(/\d ex/);
    expect(rowOf(markov.uses![0]!.key === 'transmute' ? 'Orb of Transmutation' : '').textContent).toContain('about');
  });

  it('a typed price is kept on leaving the box or on Enter, in the unit picked, beside the market’s', async () => {
    render(<Panel />);
    const row = rowOf('Orb of Transmutation');
    const box = boxIn(row);
    fireEvent.change(box, { target: { value: '2,5' } });
    box.focus();
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(within(row).getByText(/ ex$/).className).toContain('line-through'));
    fireEvent.change(within(row).getByRole('combobox'), { target: { value: 'chaos' } });
    await waitFor(() => expect(JSON.parse(localStorage.getItem('poe2htc.own-prices.v1')!)).toMatchObject({ transmute: { ex: 82.5, unit: 'chaos' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Use market prices' }));
    await waitFor(() => expect(boxIn(rowOf('Orb of Transmutation')).value).toBe(''));
    expect(screen.queryByRole('button', { name: 'Use market prices' })).toBeNull();
  });

  it('a price typed for another craft stays in reach: it still counts', () => {
    setOwnPrice('OmenofLight', { ex: 12, unit: 'exalt' });
    render(<Panel />);
    const row = rowOf('Omen of Light');
    expect(row.textContent).toContain('not in this plan');
    expect(boxIn(row).value).toBe('12');
  });
});

describe('the unit prices are read in', () => {
  it('ex, Chaos or Divine: the market’s prices, the price beside each orb and an empty box all follow', async () => {
    render(<><Panel /><div data-testid="steps"><ListSteps steps={result.frontier[0]!.steps} rates={{ chaos: 33 }} /></div></>);
    const list = screen.getByRole('region', { name: 'Prices' });
    const exalts = within(rowOf('Orb of Transmutation')).getByText(/ ex$/).textContent;
    fireEvent.click(within(list).getByRole('button', { name: 'chaos' }));
    await waitFor(() => expect(within(rowOf('Orb of Transmutation')).getByText(/ chaos$/, { selector: '.tabular-nums' })).toBeInTheDocument());
    for (const li of within(list).getAllByRole('listitem')) expect(li.querySelector('.tabular-nums')!.textContent).toMatch(/ chaos$/);
    for (const li of within(screen.getByTestId('steps')).getAllByRole('listitem')) expect(li.textContent).toMatch(/[\d.]+ chaos · /);
    // A box typed into next reads its number in the unit on show, a Chaos Orb's own excepted.
    expect(within(rowOf('Orb of Transmutation')).getByRole<HTMLSelectElement>('combobox').value).toBe('chaos');
    expect(localStorage.getItem('poe2htc.price-unit.v1')).toBe('chaos');
    fireEvent.click(within(list).getByRole('button', { name: 'ex' }));
    await waitFor(() => expect(within(rowOf('Orb of Transmutation')).getByText(/ ex$/).textContent).toBe(exalts));
  });

  it('a price typed before the switch keeps its amount and its unit', async () => {
    setOwnPrice('transmute', { ex: 12, unit: 'exalt' });
    render(<Panel />);
    fireEvent.click(screen.getByRole('button', { name: 'chaos' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'chaos' })).toHaveAttribute('aria-pressed', 'true'));
    const row = rowOf('Orb of Transmutation');
    expect(boxIn(row).value).toBe('12');
    expect(within(row).getByRole<HTMLSelectElement>('combobox').value).toBe('exalt');
  });
});

describe('a price beside each orb', () => {
  it('the steps and the fixed lists say what each move costs; without a unit no price is drawn', () => {
    const steps = render(<RouteSteps result={markov} priceUnit={movesUnit(markov, undefined)} />);
    const first = within(steps.container).getAllByRole('listitem')[0]!;
    expect(first.textContent).toMatch(/[\d.]+ ex · /);
    steps.unmount();
    const bare = render(<RouteSteps result={markov} />);
    expect(bare.container.textContent).not.toMatch(/\d ex\b/);
    bare.unmount();
    render(<ListSteps steps={result.frontier[0]!.steps} />);
    for (const li of screen.getAllByRole('listitem')) expect(li.textContent).toMatch(/[\d.]+ ex · /);
  });
});
