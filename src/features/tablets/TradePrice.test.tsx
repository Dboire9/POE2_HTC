import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { TradePrice } from './TradePrice';
import { priceUnits } from '../../lib/currency';

afterEach(cleanup);
const units = priceUnits({ chaos: 10, divine: 300 });

describe('TradePrice', () => {
  it('links the search, marks a loose one, and has a named price box', () => {
    render(<TradePrice url="https://example.test/s" loose unit={units[0]!} units={units} price={undefined} onPrice={() => {}} label="Price of it" />);
    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://example.test/s');
    expect(screen.getByRole('link').textContent).toBe('Search on trade≈');
    expect(screen.getByLabelText('Price of it')).toHaveValue('');
    expect(screen.getByLabelText('Price of it: unit')).toBeInTheDocument();
    expect(screen.queryByText('not every modifier')).toBeNull();
  });

  it('says when the search leaves a modifier out: a price read off it would be another tablet’s', () => {
    render(<TradePrice url="https://example.test/s" leavesOut unit={units[0]!} units={units} price={undefined} onPrice={() => {}} label="Price of it" />);
    expect(screen.getByText('not every modifier')).toBeInTheDocument();
  });
});
