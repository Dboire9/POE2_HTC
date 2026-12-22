import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { PriceBox } from './PriceBox';
import { priceUnits } from '../../lib/currency';

afterEach(cleanup);
const units = priceUnits({ chaos: 10, divine: 300 });
const type = (text: string): void => {
  fireEvent.change(screen.getByLabelText('P'), { target: { value: text } });
  fireEvent.blur(screen.getByLabelText('P'));
};

describe('PriceBox', () => {
  it.each([['0', 0], ['0,5', 5], ['2', 20]])('reads %s', (text, ex) => {
    const onPrice = vi.fn();
    render(<PriceBox unit={units[1]!} units={units} price={undefined} onPrice={onPrice} label="P" />);
    type(text);
    expect(onPrice).toHaveBeenLastCalledWith({ ex, unit: 'chaos' });
  });

  it.each(['1e9', '-3', 'abc'])('flags %s and saves nothing', (text) => {
    const onPrice = vi.fn();
    render(<PriceBox unit={units[0]!} units={units} price={undefined} onPrice={onPrice} label="P" />);
    type(text);
    expect(onPrice).toHaveBeenLastCalledWith(undefined);
    expect(screen.getByText('not a number')).toBeInTheDocument();
    expect(screen.getByLabelText('P')).toHaveAttribute('aria-invalid', 'true');
  });

  it('reads a price typed in exalts back in exalts, whatever unit the page shows', () => {
    render(<PriceBox unit={units[1]!} units={units} price={{ ex: 5, on: '2026-12-22' }} onPrice={vi.fn()} label="P" />);
    expect(screen.getByLabelText('P')).toHaveValue('5');
    expect(screen.getByLabelText('P: unit')).toHaveValue('exalt');
  });

  it('re-reads the number typed when the unit changes', () => {
    const onPrice = vi.fn();
    render(<PriceBox unit={units[0]!} units={units} price={undefined} onPrice={onPrice} label="P" />);
    type('3');
    fireEvent.change(screen.getByLabelText('P: unit'), { target: { value: 'divine' } });
    expect(onPrice).toHaveBeenLastCalledWith({ ex: 900, unit: 'divine' });
  });
});
