import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EngineMod, EngineResult } from '../../lib/engine';
import { SearchEffort } from './SearchEffort';

// Testing Library resolves `getByRole(role, { name })` through the real accessibility tree, so
// querying a control BY ITS ACCESSIBLE NAME is the accessibility assertion — no axe dependency
// needed to prove the tree is right. (What a screen reader then *says* is a separate question; this
// pins the semantics it reads from.)
//
// The controls under test carry the app's crafting semantics — fracture, pin, remove, add — and every
// one of them used to announce as an emoji, because emoji text content outranks `title` when a name
// is computed.

const tier = (display: number) => ({ display, name: `t${display}`, ilvl: 1, label: `T${display}`, range: '10–20', values: ['10–20'] });
const mod = (
  id: string, text: string, type: 'prefix' | 'suffix', source: EngineMod['source'], family: string, tiers = 3,
): EngineMod => ({ id, text, type, family, source, tiers: Array.from({ length: tiers }, (_, i) => tier(i + 1)) });

const NP = mod('np', 'Normal Prefix', 'prefix', 'normal', 'FamA');
const NP2 = mod('np2', 'Sibling Prefix', 'prefix', 'normal', 'FamA'); // same family as NP
const NS = mod('ns', 'Normal Suffix', 'suffix', 'normal', 'FamS');

const okFrontier: EngineResult = {
  frontier: [{ probability: 0.5, expected: 2, perAttempt: 1, expectedAttempts: 2, steps: [] }],
  plansEvaluated: 1, assumedOdds: false,
};

const mocks = vi.hoisted(() => ({ optimize: vi.fn(), optimizeItem: vi.fn() }));

vi.mock('../../lib/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/engine')>();
  return {
    ...actual,
    loadEngine: () => Promise.resolve({ data: { mods: new Map(), bases: new Map() } as never, prices: { currency: {}, omens: {} } as never }),
    listBases: () => [{ id: 'Wands', name: 'Wands', category: 'weapon' }],
    listMods: () => ({ prefixes: [NP, NP2], suffixes: [NS] }),
    listDesecrated: () => [],
    listPerfectEssences: () => [],
    currencyActions: () => [],
    optimize: mocks.optimize,
    optimizeItem: mocks.optimizeItem,
  };
});

import { LabWithTabs as EngineLab } from '../../test/shells';
import { addButton, fractureBox, openChoices, openOptions } from '../../test/lab';

async function lab() {
  render(<EngineLab />);
  await screen.findByRole('heading', { name: 'Modifiers you want' });
}
const addTarget = async (user: ReturnType<typeof userEvent.setup>, text: string) =>
  user.click(addButton(text));

describe('controls are named by what they do, not by their icon', () => {
  it('the target-row controls have real names', async () => {
    const user = userEvent.setup();
    await lab();
    await addTarget(user, 'Normal Prefix');

    expect(screen.getByRole('button', { name: 'More choices for Normal Prefix' })).toHaveAttribute('aria-expanded', 'false');
    expect(fractureBox('Normal Prefix')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Remove Normal Prefix from the target/i })).toBeInTheDocument();
    // A symbol must not be the name.
    expect(screen.queryByRole('button', { name: '⋯' })).toBeNull();
    expect(screen.queryByRole('button', { name: '✕' })).toBeNull();
  });

  it('the tier select is named after its mod, since "T1" alone means nothing', async () => {
    const user = userEvent.setup();
    await lab();
    await addTarget(user, 'Normal Prefix');
    expect(screen.getByRole('combobox', { name: /Target tier for Normal Prefix/i })).toBeInTheDocument();
  });

  it('the search box has a name that survives typing, unlike a placeholder', async () => {
    await lab();
    addButton('Normal Prefix'); // opens the picker
    expect(screen.getByRole('textbox', { name: 'Search modifiers' })).toBeInTheDocument();
  });
});

describe('toggles report their state', () => {
  // The card's chips — Starter first, then the build types — and the Starter panel's level box, named by
  // the words beside it.
  it('the crafts-to-try chips say which is shown, and the level box is named', async () => {
    const user = userEvent.setup();
    await lab();
    const chips = within(screen.getByRole('group', { name: 'Crafts to try' }));
    expect(chips.getByRole('button', { name: 'Starter' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('spinbutton', { name: 'Item level of your base' })).toBeInTheDocument();
    await user.click(chips.getByRole('button', { name: 'Caster' }));
    expect(chips.getByRole('button', { name: 'Starter' })).toHaveAttribute('aria-pressed', 'false');
    expect(chips.getByRole('button', { name: 'Caster' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('spinbutton', { name: 'Item level of your base' })).toBeNull();
  });

  it('the tab switcher says which tab is current', async () => {
    const user = userEvent.setup();
    await lab();
    const plan = screen.getByRole('button', { name: /Plan from scratch/i });
    const item = screen.getByRole('button', { name: /I have an item/i });
    expect(plan).toHaveAttribute('aria-pressed', 'true');
    expect(item).toHaveAttribute('aria-pressed', 'false');

    await user.click(item);
    expect(screen.getByRole('button', { name: /I have an item/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('the fracture box says whether it is ticked, not just its colour', async () => {
    const user = userEvent.setup();
    await lab();
    await addTarget(user, 'Normal Prefix');
    expect(fractureBox('Normal Prefix')).not.toBeChecked();
    await user.click(fractureBox('Normal Prefix'));
    expect(fractureBox('Normal Prefix')).toBeChecked();
  });

  /**
   * "Must have" is offered once there is a Budget, the only thing that reads it, and stays offered while it
   * is on: clearing the Budget must not strand a mark the player can no longer see or undo.
   */
  it('“Must have” shows with a Budget, and stays reachable while it is on', async () => {
    const user = userEvent.setup();
    await lab();
    await addTarget(user, 'Normal Prefix');
    const must = () => screen.queryByRole('checkbox', { name: 'Must have (for the budget): Normal Prefix' });
    openChoices('Normal Prefix');
    expect(must()).toBeNull();

    openOptions();
    await user.type(screen.getByRole('textbox', { name: /Budget/ }), '5');
    await user.click(must()!);
    expect(must()).toBeChecked();
    expect(screen.getByText('must have')).toBeInTheDocument();
    // The trade-off is stated where touch reaches it: an ⓘ, never a `title`.
    await user.click(screen.getByRole('button', { name: 'About must have' }));
    expect(screen.getByRole('note', { name: 'About must have' }))
      .toHaveTextContent(/Mark them all and there’s nothing left for it to search/i);
    await user.keyboard('{Escape}');

    await user.clear(screen.getByRole('textbox', { name: /Budget/ }));
    openChoices('Normal Prefix');
    expect(must()).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'About must have' }));
    // Dormant, not absent: it has to admit it does nothing until a budget is set.
    expect(screen.getByRole('note', { name: 'About must have' })).toHaveTextContent(/when you set a budget/i);
    await user.keyboard('{Escape}');
    await user.click(must()!);
    expect(must()).toBeNull();
  });
});

describe('a disabled control explains itself where it can be reached', () => {
  // A disabled button is not focusable, so a `title` is unreachable by keyboard, screen reader AND
  // touch. The reason has to exist as text the control points at.
  it('says WHY a same-family mod cannot be added', async () => {
    const user = userEvent.setup();
    await lab();
    await addTarget(user, 'Normal Prefix');

    const sibling = addButton('Sibling Prefix');
    expect(sibling).toBeDisabled();
    const describedBy = sibling.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)?.textContent)
      .toBe('Can’t be on one item with “Normal Prefix”');
  });
});

describe('a finished solve is announced', () => {
  it('states the outcome in a live region rather than landing silently', async () => {
    const user = userEvent.setup();
    mocks.optimize.mockReturnValue(okFrontier);
    await lab();
    await addTarget(user, 'Normal Prefix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));

    const status = await screen.findByRole('status');
    expect(status.textContent).toMatch(/1 plan found/i);
    expect(status).toHaveAttribute('aria-live', 'polite');
  });

  it('announces an empty frontier as a failure, not as silence', async () => {
    const user = userEvent.setup();
    mocks.optimize.mockReturnValue({ ...okFrontier, frontier: [] });
    await lab();
    await addTarget(user, 'Normal Prefix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));

    expect((await screen.findByRole('status')).textContent).toMatch(/no step list reaches this craft/i);
  });
});

// The header's actions are how a user reaches Discord or reports a bug. Resolving each BY ITS
// ACCESSIBLE NAME is the assertion: if a name ever collapses to the bare emoji (which is what happens
// when the text is hidden and no aria-label is set), these queries stop finding anything.
describe('header actions are reachable by name', () => {
  it('every action has a real name, not an emoji', async () => {
    const App = (await import('../../App')).default;
    const user = userEvent.setup();
    render(<App />);
    // Discord is always in sight; the rest is behind one button.
    expect(screen.getByRole('button', { name: /Join the Discord community/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Feedback and links/ }));
    for (const name of [/Rate the app/i, /What do you want next/i, /Report a problem/i, /Support the project/i]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    // Nothing is named by an emoji alone.
    for (const btn of screen.getAllByRole('button')) {
      expect((btn.getAttribute('aria-label') ?? btn.textContent ?? '').replace(/[\p{Emoji}\s]/gu, '')).not.toBe('');
    }
  });

  it('the report trigger is a disclosure, and says which panel it controls', async () => {
    const App = (await import('../../App')).default;
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: /Feedback and links/ }));
    const trigger = screen.getByRole('button', { name: /Report a problem/i });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAttribute('aria-controls');
  });

  it('the rating trigger is a disclosure too, and opens the panel it names', async () => {
    const App = (await import('../../App')).default;
    const user = userEvent.setup();
    render(<App />);
    const menu = () => screen.getByRole('button', { name: /Feedback and links/ });
    await user.click(menu());
    const trigger = screen.getByRole('button', { name: /Rate the app/i });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    // A pick closes the menu; the button it was still says its panel is open.
    expect(menu()).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(trigger.getAttribute('aria-controls')!)).toHaveTextContent(/Your rating helps me a lot/);

    await user.click(menu());
    const next = screen.getByRole('button', { name: /What do you want next/i });
    await user.click(next);
    expect(next).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(next.getAttribute('aria-controls')!)).toHaveTextContent(/in your own words/);
  });
});

/**
 * A control's accessible name must CONTAIN the words next to it.
 *
 * `aria-label` replaces the visible label rather than adding to it, so "Search effort" had an
 * accessible name of "How hard the solver should look before giving up" — no overlap with what is on
 * screen. That is WCAG 2.5.3 (Label in Name), and it breaks voice control concretely: a user saying
 * "Search effort" matches nothing. Caught while driving the app, by a selector that should have worked.
 */
describe('visible labels are part of the accessible name', () => {
  it('Search effort', () => {
    render(<SearchEffort />);
    const select = screen.getByRole('combobox', { name: /Search effort/i });
    expect(select).toBeInTheDocument();
    // The explanation survives too — the point is both, not a swap.
    expect(select.getAttribute('aria-label')).toMatch(/how hard the solver should look/i);
  });
});
