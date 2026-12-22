import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { PriceInput } from './PriceInput';
import { priceUnits } from '../../lib/currency';

afterEach(cleanup);

describe('PriceInput', () => {
  it('is a text box naming both fields, and reports the unit picked', () => {
    const units = priceUnits({ chaos: 10 });
    const onUnit = vi.fn();
    render(<PriceInput text="1" onText={() => {}} unit={units[0]!} units={units} onUnit={onUnit} label="P" />);
    expect(screen.getByLabelText('P')).toHaveAttribute('type', 'text');
    fireEvent.change(screen.getByLabelText('P: unit'), { target: { value: 'chaos' } });
    expect(onUnit).toHaveBeenCalledWith(units[1]);
  });
});
