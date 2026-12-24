import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COUNTING_STORAGE_KEY, forgetCounting, getCounting } from '../lib/craftCounts';
import CraftCounts from './CraftCounts';

beforeEach(() => { localStorage.clear(); act(() => { forgetCounting(); }); vi.stubEnv('VITE_CRAFT_COUNTS', 'on'); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('the switch at the foot of the page', () => {
  it('says crafts are counted, and stops at one click, for good', () => {
    render(<CraftCounts />);
    expect(screen.getByText('Crafts are counted, never who makes them')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Don’t count mine' }));
    expect(screen.getByText('Your crafts are not counted')).toBeVisible();
    expect(getCounting()).toBe(false);
    expect(localStorage.getItem(COUNTING_STORAGE_KEY)).toBe('off');
    fireEvent.click(screen.getByRole('button', { name: 'Count mine' }));
    expect(getCounting()).toBe(true);
  });

  it('is not there in a build that counts nothing', () => {
    vi.stubEnv('VITE_CRAFT_COUNTS', '');
    const { container } = render(<CraftCounts />);
    expect(container).toBeEmptyDOMElement();
  });
});
