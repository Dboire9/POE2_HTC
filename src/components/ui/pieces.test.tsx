import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Fold } from './fold';
import { Workbench, RunSpot, type WorkbenchBar } from './workbench';

describe('Fold', () => {
  it('shows its key number closed, and keeps what was typed inside when closed again', async () => {
    const user = userEvent.setup();
    render(<Fold title="Sell it" line="about 12 ex profit"><input aria-label="price" /></Fold>);
    const line = screen.getByRole('button', { name: 'Sell it about 12 ex profit' });
    expect(line).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('price')).toBeNull(); // nothing built until asked for
    await user.click(line);
    await user.type(screen.getByLabelText('price'), '40');
    await user.click(line);
    expect(screen.getByLabelText('price')).not.toBeVisible();
    await user.click(line);
    expect(screen.getByLabelText('price')).toHaveValue('40');
  });
});

describe('Workbench', () => {
  // jsdom has no layout: the observer is played by hand, one callback per observed element.
  const seen = new Map<Element, (top: number, here: boolean) => void>();
  const withObserver = () => vi.stubGlobal('IntersectionObserver', class {
    constructor(private cb: (e: { isIntersecting: boolean; boundingClientRect: { top: number } }[]) => void) {}
    observe(el: Element) { seen.set(el, (top, here) => this.cb([{ isIntersecting: here, boundingClientRect: { top } }])); }
    disconnect() {}
  });
  const place = (el: Element, top: number, here: boolean) => act(() => { seen.get(el)!(top, here); });
  afterEach(() => { vi.unstubAllGlobals(); seen.clear(); });

  const bar: WorkbenchBar = { runLabel: 'Find it', onRun: vi.fn(), canRun: true };
  const bench = (props: Partial<React.ComponentProps<typeof Workbench>> = {}) => (
    <Workbench
      setup={<><input aria-label="field" /><RunSpot><button>Find it</button></RunSpot></>}
      answer={<p>the answer</p>} bar={bar} {...props}
    />
  );
  const spots = (c: HTMLElement) => ({ run: screen.getAllByRole('button', { name: 'Find it' })[0]!.parentElement!, top: c.querySelector('[aria-hidden="true"].h-px')! });
  const barOf = (c: HTMLElement) => c.querySelector('[data-bar]');

  it('puts the main button in the bar only while the real one is off screen', () => {
    withObserver();
    const { container } = render(bench());
    const { run } = spots(container);
    place(run, 300, true);
    expect(barOf(container)).toBeNull();
    place(run, 1800, false);
    expect(barOf(container)).toHaveTextContent('Find it');
  });

  it('then the cost and the first orb, until the answer is on screen', () => {
    withObserver();
    const { container } = render(bench({ bar: { ...bar, summary: { cost: '3,985 ex', next: 'Chaos Orb' } } }));
    const { run, top } = spots(container);
    place(run, 1800, false);
    place(top, 2000, false);
    expect(barOf(container)).toHaveTextContent('3,985 exFirst: Chaos OrbSee the plan');
    place(top, 100, true);
    expect(barOf(container)).toBeNull();
  });

  it('keeps an outdated answer, marked, with the button that replaces it — and no cost in the bar', async () => {
    withObserver();
    const onRun = vi.fn();
    const { container } = render(bench({ outdated: true, bar: { ...bar, onRun, summary: { cost: '3,985 ex' } } }));
    const { run, top } = spots(container);
    place(run, 1800, false);
    place(top, 2000, false);
    expect(screen.getByText('the answer')).toBeInTheDocument();
    expect(screen.getByText('for your previous choices')).toBeInTheDocument();
    expect(barOf(container)).not.toHaveTextContent('3,985');
    await userEvent.click(screen.getAllByRole('button', { name: 'Update' })[0]!);
    expect(onRun).toHaveBeenCalledOnce();
  });

  it('swaps the halves without rebuilding them, so a half-typed field survives', async () => {
    const { rerender } = render(bench({ answerFirst: true }));
    const field = screen.getByLabelText('field');
    await userEvent.type(field, 'mana');
    expect(screen.getByText('the answer').compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    rerender(bench());
    expect(screen.getByLabelText('field')).toBe(field);
    expect(field).toHaveFocus();
    expect(field.compareDocumentPosition(screen.getByText('the answer')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
