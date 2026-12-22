import React, { lazy } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import LazyPart from './LazyPart';

const mocks = vi.hoisted(() => ({ newer: vi.fn(), report: vi.fn() }));
vi.mock('../../lib/engineClient', () => ({ servesNewerBuild: mocks.newer }));
vi.mock('../../lib/sentry', () => ({ reportError: mocks.report }));

const Gone = lazy(() => Promise.reject<{ default: React.FC }>(new TypeError('Failed to fetch dynamically imported module')));
const draw = () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<><p>the rest of the app</p><LazyPart name="the guide" loading="Loading"><Gone /></LazyPart></>);
};

afterEach(() => { vi.restoreAllMocks(); mocks.report.mockClear(); });

describe('a part of the page whose file is gone', () => {
  it('says to reload when the site was updated, reports nothing, and leaves the rest standing', async () => {
    mocks.newer.mockResolvedValue(true);
    draw();
    expect(await screen.findByText('poe2htc was updated since you opened this tab')).toBeInTheDocument();
    expect(screen.getByText('the rest of the app')).toBeInTheDocument();
    expect(mocks.report).not.toHaveBeenCalled();
  });

  it('is reported, and still leaves the rest standing, when it was not', async () => {
    mocks.newer.mockResolvedValue(false);
    draw();
    expect(await screen.findByText('Could not open the guide')).toBeInTheDocument();
    expect(screen.getByText('the rest of the app')).toBeInTheDocument();
    expect(mocks.report).toHaveBeenCalledOnce();
  });
});
