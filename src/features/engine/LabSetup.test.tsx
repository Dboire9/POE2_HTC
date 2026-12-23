// The Plan tab's left half, on the real hook: what is open on an empty craft, what folds away once a
// modifier is chosen, and what the screen says while the main button waits.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EngineMod } from '../../lib/engine';
import { addButton, openOptions, sideToggle } from '../../test/lab';

const mocks = vi.hoisted(() => ({
  mod: {
    id: 'np', text: 'Normal Prefix', type: 'prefix' as const, family: 'A', source: 'normal' as const,
    tiers: [{ display: 1, name: 't', ilvl: 1, label: 'T1', range: '', values: [] }],
  },
}));
vi.mock('../../lib/engine', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../lib/engine')>(),
  loadEngine: () => Promise.resolve({ data: { mods: new Map(), bases: new Map() } as never, prices: { currency: {}, omens: {} } as never }),
  listBases: () => [{ id: 'Wands', name: 'Wands', category: 'Wands' }],
  listMods: () => ({ prefixes: [mocks.mod as EngineMod], suffixes: [] }),
  listDesecrated: () => [],
  listPerfectEssences: () => [],
  currencyActions: () => [],
}));

import { LabWithTabs } from '../../test/shells';

const go = () => screen.getByRole('button', { name: 'Find the cheapest craft' });
const change = () => screen.getByRole('button', { name: 'Change the base or item level' });
async function lab() {
  render(<LabWithTabs />);
  await screen.findByRole('heading', { name: 'Modifiers you want' });
}

describe('the Plan tab’s setup', () => {
  it('has the base open while the craft is empty, and one line once a modifier is chosen', async () => {
    const user = userEvent.setup();
    await lab();
    expect(screen.getByText('Wand, item level 82')).toBeInTheDocument();
    expect(change()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('spinbutton', { name: 'Item level' })).toBeInTheDocument();

    await user.click(addButton('Normal Prefix'));
    expect(change()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('spinbutton', { name: 'Item level' })).toBeNull();
    await user.click(change());
    expect(screen.getByRole('spinbutton', { name: 'Item level' })).toBeInTheDocument();
  });

  it('closes the picker on a pick and gives the focus back to its button', async () => {
    const user = userEvent.setup();
    await lab();
    expect(screen.queryByRole('textbox', { name: 'Search modifiers' })).toBeNull();
    await user.click(addButton('Normal Prefix'));
    expect(screen.queryByRole('textbox', { name: 'Search modifiers' })).toBeNull();
    expect(sideToggle('prefix')).toHaveFocus();
  });

  it('says why the main button waits', async () => {
    const user = userEvent.setup();
    await lab();
    expect(go()).toBeDisabled();
    expect(screen.getByText('Add a modifier first.')).toBeInTheDocument();
    await user.click(addButton('Normal Prefix'));
    expect(go()).toBeEnabled();
    expect(screen.queryByText('Add a modifier first.')).toBeNull();
    openOptions();
    await user.type(screen.getByRole('textbox', { name: /Budget/ }), '5 div');
    expect(screen.getByText('Budget under Options is not a price.')).toBeInTheDocument();
  });

  it('shows the options with no press, below the main button', async () => {
    await lab();
    expect(screen.getByRole('button', { name: /^Options/ })).toHaveAttribute('aria-expanded', 'true');
    const budget = screen.getByRole('textbox', { name: /Budget/ });
    expect(budget).toBeVisible();
    expect(go().compareDocumentPosition(budget) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lists on the Options line what is set', async () => {
    const user = userEvent.setup();
    await lab();
    const line = () => screen.getByRole('button', { name: /^Options/ });
    expect(line()).toHaveTextContent('none set');
    openOptions();
    await user.type(screen.getByRole('textbox', { name: /Budget/ }), '40');
    expect(line()).toHaveTextContent('Budget 40 ex');
  });
});
