import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

// Real engineClient: the Worker constructor is what refuses, as in the 2026-12-11 Sentry report.
vi.mock('../../lib/engine', async (orig) => ({
  ...(await orig<typeof import('../../lib/engine')>()),
  loadEngine: () => Promise.resolve({ data: { mods: new Map(), bases: new Map() } as never, prices: { currency: {}, omens: {} } as never }),
  listBases: () => [{ id: 'Wands', name: 'Wands', category: 'weapon' }],
  listMods: () => ({ prefixes: [], suffixes: [] }),
  listDesecrated: () => [],
  listPerfectEssences: () => [],
  currencyActions: () => [],
}));

import EngineLab from './EngineLab';

afterEach(() => { vi.unstubAllGlobals(); });

describe('EngineLab on a page whose worker cannot start', () => {
  it('says so up front, with a link to poe2htc.com that drops the proxy parameters', async () => {
    vi.stubGlobal('Worker', class {
      constructor() { throw new DOMException('cannot be accessed from origin', 'SecurityError'); }
    });
    vi.stubGlobal('location', {
      ...window.location, hostname: 'poe2htc-com.translate.goog', pathname: '/',
      search: '?_x_tr_sl=en&_x_tr_tl=ru&_x_tr_hl=ru', hash: '',
    });
    render(<EngineLab />);
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(alert).toHaveTextContent(/can’t run inside Google’s translated copy/));
    expect(alert).toHaveTextContent(/right-click → Translate/);
    expect(screen.getByRole('link', { name: /Open this page on poe2htc\.com/ })).toHaveAttribute('href', 'https://poe2htc.com/');
  });
});
