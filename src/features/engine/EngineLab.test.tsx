import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EngineMod, EngineResult } from '../../lib/engine';

// EngineLab holds all the target-picker RULES (family / one-essence / one-desecrated locks, the
// fracture toggle, the essence↔fracture conflict, reset, compute routing). Those live only in the
// component, so we drive the real component against a MOCKED facade with a tiny controlled mod set —
// the facade itself is tested separately in engine.test.ts. This isolates the interaction logic.

const tier = (display: number) => ({ display, name: `t${display}`, ilvl: 1, label: `T${display}`, range: '10–20', values: ['10–20'] });
const mod = (
  id: string, text: string, type: 'prefix' | 'suffix', source: EngineMod['source'], family: string, tiers = 3,
): EngineMod => ({ id, text, type, family, source, tiers: Array.from({ length: tiers }, (_, i) => tier(i + 1)) });

// Two normal prefixes SHARING a family (siblings), two essence prefixes, a normal suffix, two desecrated
// suffixes — enough to exercise every "at most one / family exclusion" rule.
const NP = mod('np', 'Normal Prefix', 'prefix', 'normal', 'FamA');
const NP2 = mod('np2', 'Sibling Prefix', 'prefix', 'normal', 'FamA'); // same family as NP
const EP = mod('ep', 'Essence Prefix', 'prefix', 'essence', 'FamE');
const EP2 = mod('ep2', 'Essence Prefix Two', 'prefix', 'essence', 'FamE2');
const NS = mod('ns', 'Normal Suffix', 'suffix', 'normal', 'FamS');
const DS = mod('ds', 'Desecrated Suffix', 'suffix', 'desecrated', 'FamD', 1);
const DS2 = mod('ds2', 'Desecrated Suffix Two', 'suffix', 'desecrated', 'FamD2', 1);

const okFrontier: EngineResult = {
  frontier: [{ probability: 0.5, expected: 2, perAttempt: 1, expectedAttempts: 2, steps: [] }],
  plansEvaluated: 1, assumedOdds: false,
};

const mocks = vi.hoisted(() => ({
  optimize: vi.fn(),
  optimizeItem: vi.fn(),
  alternatives: vi.fn(),
  alternativesForItem: vi.fn(),
  // Unmocked, this ran the REAL model against the `{} as never` data below, threw, and (until the
  // solve was made resilient) took the whole lab result down with it — the frontier included.
  optimizeItemMarkov: vi.fn(),
}));

vi.mock('../../lib/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/engine')>();
  return {
    ...actual,
    loadEngine: () => Promise.resolve({ data: { mods: new Map(), bases: new Map() } as never, prices: { currency: {}, omens: {} } as never }),
    listBases: () => [{ id: 'Wands', name: 'Wands', category: 'weapon' }],
    listMods: () => ({ prefixes: [NP, NP2, EP, EP2], suffixes: [NS] }),
    listDesecrated: () => [DS, DS2],
    // Needed once ItemActions renders here (see the tab-switch regression below): it calls these on
    // mount, and the stub `data` above has no real pools for the actual implementations to read.
    listPerfectEssences: () => [],
    currencyActions: () => [],
    optimize: mocks.optimize,
    optimizeItem: mocks.optimizeItem,
    alternatives: mocks.alternatives,
    alternativesForItem: mocks.alternativesForItem,
    optimizeItemMarkov: mocks.optimizeItemMarkov,
  };
});

import { LabWithTabs as EngineLab } from '../../test/shells';
import { addButton, fractureBox, openChoices, openOptions, openPicker, slotsOn } from '../../test/lab';
import { AUTO_SPREAD_MS, spreadsItself } from './useLabCraft';
import { DEFAULT_EFFORT, EFFORT_PRESETS, getEffort, limitsFor, lowerEffort, nextEffort, setEffort } from '../../lib/searchEffort';
import { EXAMPLE_CATEGORIES, EXAMPLE_CRAFTS, type ExampleCategory } from '../../lib/exampleCrafts';

/**
 * The solves of the craft itself. "Other modifiers are fine" is priced by itself after an answer (otherMods.test.tsx),
 * and is the only solve these tests see that names free places.
 */
const ofTheCraft = (planner: { readonly mock: { readonly calls: unknown[][] } }): unknown[][] =>
  planner.mock.calls.filter((c) => !c.some((a) => typeof a === 'object' && a !== null && 'spare' in a));

async function loaded() {
  render(<EngineLab />);
  // Wait for loadEngine().then to resolve and the picker to appear.
  await screen.findByRole('heading', { name: 'Modifiers you want' });
}

/** A true-cost answer for a lab craft: two steps from a white base to the target. */
const labMarkov = {
  applicable: true, feasible: true, expectedCost: 43.2, converged: true, bound: 'exact', assumedOdds: false,
  nodes: [
    { key: 'w', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'normal' as const,
      isStart: true, isGoal: false, depth: 4, expectedCost: 43.2, visitRate: 1, action: 'Transmute (Greater)' },
    { key: 'm', present: [{ text: 'Normal Prefix', type: 'prefix' as const }], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'magic' as const,
      isStart: false, isGoal: false, depth: 3, expectedCost: 40, visitRate: 1, action: 'Regal' },
    { key: 'g', present: [{ text: 'Normal Prefix', type: 'prefix' as const }, { text: 'Normal Suffix', type: 'suffix' as const }], blocked: [], junkPrefixes: 0, junkSuffixes: 0,
      rarity: 'rare' as const, isStart: false, isGoal: true, depth: 0, expectedCost: 0 },
  ],
  edges: [
    { from: 'w', to: 'm', action: 'Transmute (Greater)', prob: 0.06, regress: false },
    { from: 'm', to: 'g', action: 'Regal', prob: 0.04, regress: false },
  ],
};

beforeEach(() => {
  // RESET, not just re-stub: `mockReturnValue` leaves the call history intact, so `optimize` and
  // `optimizeItem` were accumulating calls across tests. The routing test below counts calls, and
  // passed only while it was the only test that computed — any new test that computes broke it.
  mocks.optimize.mockReset().mockReturnValue(okFrontier);
  mocks.optimizeItem.mockReset().mockReturnValue(okFrontier);
  mocks.alternatives.mockReset();
  mocks.alternativesForItem.mockReset();
  mocks.optimizeItemMarkov.mockReset().mockReturnValue(labMarkov);
  // The effort preset lives in a module-level store backed by localStorage, so a test that changes it
  // leaks into every test after it — and the one that does change it turns off the "raise Search
  // effort" advice the tests above assert on. Standard, not the default: nothing is above the default.
  setEffort('standard');
});

describe('EngineLab — loads and lists', () => {
  it('renders the base and its mods once the engine resolves', async () => {
    await loaded();
    expect(addButton('Normal Prefix')).toBeInTheDocument();
    expect(addButton('Desecrated Suffix')).toBeInTheDocument();
  });
});

describe('EngineLab — target picker rules', () => {
  it('adds a mod to the target and updates the count', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    expect(screen.getByRole('button', { name: 'Remove Normal Prefix from the target' })).toBeInTheDocument();
    expect(slotsOn('prefix')).toBe('1 of 3');
  });

  it('family exclusion: adding a mod disables its same-family sibling in the picker', async () => {
    const user = userEvent.setup();
    await loaded();
    expect(addButton('Sibling Prefix')).not.toBeDisabled();
    await user.click(addButton('Normal Prefix'));
    expect(addButton('Sibling Prefix')).toBeDisabled(); // FamA already claimed
  });

  it('at most one essence-only mod: a second essence disables in the picker', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Essence Prefix'));
    expect(addButton('Essence Prefix Two')).toBeDisabled();
  });

  /**
   * …unless Astrid's Creativity is socketed, which is the whole point of the control: "Can have 1
   * additional Crafted Modifier" is what lets the Spirit Star Sceptre hold two Alloys. The picker has
   * to agree with the planners about how much the item can hold, so the tick has to reach it.
   */
  it('a socketed Astrid’s Creativity lets a second crafted mod in', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Essence Prefix'));
    expect(addButton('Essence Prefix Two')).toBeDisabled();
    openOptions();
    await user.click(screen.getByRole('checkbox', { name: /Astrid/i }));
    expect(addButton('Essence Prefix Two')).toBeEnabled();
    // Untick and it closes again — the rule is the rune's, not a one-way door.
    openOptions();
    await user.click(screen.getByRole('checkbox', { name: /Astrid/i }));
    expect(addButton('Essence Prefix Two')).toBeDisabled();
  });

  it('at most one desecrated mod: a second desecrated disables in the picker', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Desecrated Suffix'));
    expect(addButton('Desecrated Suffix Two')).toBeDisabled();
  });
});

describe('EngineLab — fracture toggle', () => {
  it('marks a normal target fractured and shows the badge', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    // The row's ⋯ holds the box.
    await user.click(fractureBox('Normal Prefix'));
    expect(screen.getByText('fractured')).toBeInTheDocument();
  });
});

describe('EngineLab — essence ↔ fracture are mutually exclusive', () => {
  it('a fractured mod present blocks adding an essence in the picker', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(fractureBox('Normal Prefix'));
    // Now fractured ⇒ essence mods can't be added.
    expect(addButton('Essence Prefix')).toBeDisabled();
  });

  it('an essence present disables the fracture lock on a normal target', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(addButton('Essence Prefix'));
    // The box is disabled, and the row says why.
    expect(fractureBox('Normal Prefix')).toBeDisabled();
    expect(screen.getByText(/Can’t fracture with an essence/i)).toBeInTheDocument();
  });
});

// REGRESSION. `EngineLab` renders the item tab as `mode === 'item' ? <ItemActions/> : (…)`, so
// switching tabs UNMOUNTS a component — and while each tab kept its work in local `useState`, that
// work was destroyed. For a 6-mod item that is roughly 15 searches and clicks, gone by accident. The
// state now lives in the shared workspace store, so unmounting costs nothing.
// A desecrated target from scratch can't be planned with fewer than three rollable mods: a Desecration
// needs a Rare, and the item only gets there via transmute → augment → regal, which the planner can
// only spend on mods you asked for. The generic empty-state blamed "a target tier gated above the item
// level" instead, which is a plausible but WRONG explanation — worse than no explanation, because it
// sends you to change the tier.
// The hint must ALSO not claim the craft is impossible in game: rolling throwaway mods, annulling them
// off (rarity survives an annul) and then Desecrating is a legal route the planner simply doesn't
// search. Saying otherwise would send a player away from a craft that works.
/**
 * The step lists have a tab of their own beside the best plan, as on the Item tab (`AnswerTabs`).
 *
 * Open, a "1 in 54,612 · 295 ex" card sat beneath "151 chaos" with nothing saying they answer different
 * questions (found 2026-11-10). They stay on the page where they are the only answer.
 */
describe('EngineLab — the step lists are a tab beside the best plan', () => {
  async function solve() {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    return user;
  }

  it('opens on the best plan, with the likeliest list’s chance on the tab, and swaps views on demand', async () => {
    const user = await solve();
    const tabs = await screen.findByRole('group', { name: 'Answers' });
    const fold = within(tabs).getByRole('button', { name: /^Fixed step lists .+ per run$/ });
    const plan = within(tabs).getByRole('button', { name: /^Best plan .+ average$/ });
    expect(plan).toHaveAttribute('aria-pressed', 'true');
    // A chance, never a price that could read as the cost of the craft.
    expect(fold.textContent).not.toMatch(/\b(ex|chaos|div)\b/);
    expect(screen.queryByText(/chance per run/i)).toBeNull();
    await user.click(fold);
    expect(screen.getByText(/chance per run/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Average cost' })).toBeNull(); // hidden with its view
    // The tab names the lists: no second heading inside it, and the orbs by their full names.
    expect(screen.queryByRole('heading', { name: /step lists/i })).toBeNull();
    await user.click(plan);
    expect(screen.getByRole('heading', { name: 'Average cost' })).toBeVisible();
    expect(screen.queryByText(/chance per run/i)).toBeNull();
  });

  it('leaves them open when the true cost did not answer — they are the only view then', async () => {
    mocks.optimizeItemMarkov.mockReturnValue({ ...labMarkov, feasible: false, expectedCost: Infinity, reason: 'no route' });
    await solve();
    expect(await screen.findByText(/chance per run/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Fixed step lists/i })).toBeNull();
  });
});

describe('EngineLab — the empty state gives the real reason', () => {
  it('explains the Rare prerequisite for a lone desecrated target', async () => {
    const user = userEvent.setup();
    mocks.optimize.mockReturnValue({ ...okFrontier, frontier: [] });
    await loaded();
    await user.click(addButton('Desecrated Suffix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));

    await user.click(await screen.findByRole('button', { name: 'Fixed step lists none found' }));
    // A phrase unique to the empty state: "a Desecration needs a Rare" also appears in the picker's
    // line above, so matching that would pass before the solve had even finished.
    expect(await screen.findByText(/or start from a Rare you hold/i)).toBeInTheDocument();
    // …and must NOT offer the misleading tier/ilvl advice for this case.
    expect(screen.queryByText(/gated above the item level/i)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Why no plan' })).toBeNull();
    // …and must own this as a planner limit, not tell the player the craft can't be done: a chip on
    // screen, the reason and the in-game route behind its ⓘ.
    expect(screen.getByText('possible in game')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Why a Rare' }));
    const why = screen.getByRole('note', { name: 'Why a Rare' });
    expect(why).toHaveTextContent(/nothing to spend those three on/i);
    expect(why).toHaveTextContent(/In game you can still do this/i);
  });

  // A planner that DECLINED scored nothing. The live region used to announce every such craft as
  // "every route scored zero" — the claim the screen stopped making, still made to a screen reader.
  it('announces a declined planner as declined, not as a search that scored zero', async () => {
    mocks.optimize.mockImplementation(() => { throw new Error('because of its shape'); });
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    const said = await screen.findByText('No fixed step list for this craft.', { selector: '[role="status"]' });
    expect(said).not.toHaveTextContent(/scored zero/);
    await user.click(await screen.findByRole('button', { name: 'Fixed step lists none found' }));
    expect(screen.getByText(/because of its shape/)).toBeInTheDocument(); // the planner's sentence, on screen
  });
});

describe('EngineLab — work survives a tab switch', () => {
  // It is ITEMACTIONS that gets unmounted — EngineLab stays mounted the whole time, rendering the
  // tabs — so the item you built is what used to die, not the Lab's target list. (Verified by
  // mutation: putting the Lab's `targets` back on local useState does NOT fail this suite, because
  // that state was never at risk.)
  it('keeps the item you built when you leave the item tab and come back', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole('button', { name: /I have an item/i }));
    await screen.findByRole('heading', { name: 'Or build it by hand' });

    // Put a mod on the item, and confirm it landed.
    await user.click(screen.getByRole('button', { name: /^Prefix \d+ of \d+ on your item$/ }));
    await user.click(screen.getByRole('button', { name: 'Add Normal Prefix' }));
    const onItem = () => screen.getByRole('button', { name: 'More choices for Normal Prefix on your item' });
    expect(onItem()).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Plan from scratch/i }));
    expect(screen.queryByRole('heading', { name: 'Your item' })).toBeNull(); // unmounted

    await user.click(screen.getByRole('button', { name: /I have an item/i }));
    expect(onItem()).toBeInTheDocument();
  });

  it('remembers which tab you were on across a remount', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole('button', { name: /I have an item/i }));
    await screen.findByRole('heading', { name: 'Your item' });

    // A fresh mount reads the store, which is exactly what a page reload does.
    cleanup();
    render(<EngineLab />);
    expect(await screen.findByRole('heading', { name: 'Your item' })).toBeInTheDocument();
  });
});

describe('EngineLab — reset and compute routing', () => {
  it('reset clears the target list', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    expect(screen.getByRole('button', { name: /^Remove / })).toBeInTheDocument();
    openOptions();
    await user.click(screen.getByRole('button', { name: /^Reset$/ }));
    expect(screen.queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument();
  });

  // Reset cleared the step routes and left the true-cost card standing: a number, a route and — once
  // the panel beside it existed — a table of items to buy, all for a craft no longer on the screen.
  it('has the Tablets tab beside the other two', async () => {
    await loaded();
    expect(screen.getByRole('button', { name: 'Tablets' })).toBeInTheDocument();
  });

  it('reset clears the true cost of the craft it removed', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    expect(await screen.findByText(/Average cost/i)).toBeInTheDocument();
    openOptions();
    await user.click(screen.getByRole('button', { name: /^Reset$/ }));
    expect(screen.queryByText(/Average cost/i)).not.toBeInTheDocument();
  });

  /**
   * The panel of items to buy instead reads ONE solve's rows, keyed by that solve's states — so what the
   * player typed against them must not carry over onto the next craft's rows, which reuse the keys.
   */
  it('offers items to buy instead, and forgets the prices typed for them on the next solve', async () => {
    const withStarts = {
      ...labMarkov, restartCost: 0, routes: {},
      holdings: [
        { present: [], positions: [], cost: 50, rarity: 'rare', key: 'e' },
        { present: ['Normal Prefix'], positions: [['np']], cost: 30, rarity: 'rare', key: 'p' },
        { present: ['Normal Suffix'], positions: [['ns']], cost: 35, rarity: 'rare', key: 's' },
        { present: ['Normal Prefix', 'Normal Suffix'], positions: [['np'], ['ns']], cost: 0, rarity: 'rare', key: 'g' },
      ],
    };
    mocks.optimizeItemMarkov.mockReturnValue(withStarts);
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    await user.click(await screen.findByRole('button', { name: /^Buy a head start/ }));
    expect(screen.getByRole('list', { name: 'Items to buy' })).toBeInTheDocument();
    const price = () => screen.getByRole('textbox', { name: /Trade price for Rare · Normal Prefix,/ });
    await user.type(price(), '12');
    expect(price()).toHaveValue('12');
    // The play-out that follows an answer by itself is the same craft: it leaves what was typed alone.
    await waitFor(() => expect(ofTheCraft(mocks.optimizeItemMarkov)).toHaveLength(2));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(price()).toHaveValue('12');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    await waitFor(() => expect(price()).toHaveValue(''));
  });

  it('routes a plain craft through optimize, and a fractured craft through optimizeItem', async () => {
    const user = userEvent.setup();
    await loaded();

    // Plain: add a normal mod and compute → optimize (from white).
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    // `waitFor`, because computing crosses a Worker boundary and is genuinely asynchronous. It used to
    // be a `setTimeout(…, 0)` that `user.click` happened to flush, so a bare assertion passed by luck —
    // then failed on CI once the extra hops didn't fit in the same tick.
    await waitFor(() => expect(ofTheCraft(mocks.optimize)).toHaveLength(1));
    expect(mocks.optimizeItem).not.toHaveBeenCalled();

    // Fracture it and recompute → optimizeItem (from the carved Rare).
    await user.click(fractureBox('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    await waitFor(() => expect(ofTheCraft(mocks.optimizeItem)).toHaveLength(1));
  });
});

// The Lab is the app's PRIMARY mode and had no true-cost model at all: `markovFromItem` required a
// Rare start, and a white base is Normal with nothing on it.
describe('EngineLab — the true cost of a craft from scratch', () => {
  it('shows the average cost and the route, not just the step frontier', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    expect(await screen.findByText(/Average cost/i)).toBeInTheDocument();
    // The route names the add-chain, which is what a from-scratch craft actually is. (It appears in
    // both the visible route and the screen-reader copy of it, hence getAllBy.)
    expect((await screen.findAllByText('Greater Orb of Transmutation')).length).toBeGreaterThan(0);
  });

  /**
   * A from-white solve seeds from a policy that never restarts — a real, if expensive, way to finish —
   * and works DOWN from it, so stopping early leaves a CEILING. The from-item solve on the other tab
   * starts at zero and climbs, leaving a floor. Both arrive at this panel through the same props, so
   * the sign has to come from `bound`; inferring it from `converged` prints the wrong inequality on
   * one of the two screens, which is the most precise-looking wrong figure the app can show.
   */
  it('renders an unfinished from-white solve as “at most”, not “at least”', async () => {
    mocks.optimizeItemMarkov.mockReturnValue({ ...labMarkov, converged: false, bound: 'upper' });
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    expect(await screen.findByText(/^≤\s/, { selector: 'h3 ~ span' })).toBeInTheDocument();
    expect(screen.getByText('at most')).toBeInTheDocument();
    expect(screen.queryByText('at least')).toBeNull();
  });

  /**
   * With bones in play the solve ran out, and the answer is the plan WITHOUT them (markovBoneFree.ts): a
   * ceiling too, but a different plan — the note has to say both.
   */
  it('says when “at most” is the plan without Desecration', async () => {
    mocks.optimizeItemMarkov.mockReturnValue({ ...labMarkov, converged: false, bound: 'upper', withoutBones: true });
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    expect(await screen.findByText(/^≤\s/, { selector: 'h3 ~ span' })).toBeInTheDocument();
    // An "at most" chip, what to do under it, and the whole sentence behind its ⓘ.
    expect(screen.getByText('at most')).toBeInTheDocument();
    expect(screen.getByText(/^Plan without Desecration/)).toHaveTextContent(
      'Plan without Desecration — raise Search effort to find out how much cheaper.');
    await user.click(screen.getByRole('button', { name: 'Why at most' }));
    expect(screen.getByRole('note', { name: 'Why at most' })).toHaveTextContent(
      'Even starting from the best plan without Desecration, the solver stopped before this craft '
      + 'settled with it. This is that plan’s exact cost, so the real cost is at most this: bones can only make the craft cheaper. '
      + 'The steps below use none.');
    expect(screen.queryByText(/stopped before this number settled/)).toBeNull();
    // The solve was asked to go without bones first, on a clock of its own.
    expect(mocks.optimizeItemMarkov.mock.calls.at(-1)![4]).toMatchObject({ maxMillis: expect.any(Number) });
  });

  /** More time would stop at the same place, so no line may send the player there (`outOfRoom`). */
  it.each([
    ['an upper bound', { feasible: true, bound: 'upper' as const }],
    ['the plan without bones', { feasible: true, bound: 'upper' as const, withoutBones: true as const }],
    ['no number', { feasible: false, bound: 'exact' as const, stoppedEarly: true as const, reason: 'this craft needs more memory than the browser gives a page' }],
  ])('says the craft is too big for the browser, not to look for longer: %s', async (_name, over) => {
    mocks.optimizeItemMarkov.mockReturnValue({ ...labMarkov, converged: false, ...over, outOfRoom: true });
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    expect((await screen.findAllByText(/needs more memory than the browser gives a page/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/raise search effort/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Compute again/ })).toBeNull();
  });

  it('renders an unfinished push-forward solve as a floor', async () => {
    mocks.optimizeItemMarkov.mockReturnValue({ ...labMarkov, converged: false, bound: 'lower' });
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    expect(await screen.findByText(/^≥\s/, { selector: 'h3 ~ span' })).toBeInTheDocument();
    expect(screen.getByText('at least')).toBeInTheDocument();
    expect(screen.queryByText('at most')).toBeNull();
  });

  // The default looks for as long as it takes, so a cancel most often means "too long" (2026-12-30).
  it('says how to wait less once the player cancels, and computes again that way in one press', async () => {
    setEffort(DEFAULT_EFFORT);
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    fireEvent.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect((await screen.findByText(/^Cancelled\./)).textContent).toBe('Cancelled. A lower Search effort takes less time.');
    const before = ofTheCraft(mocks.optimizeItemMarkov).length;
    const lower = lowerEffort(DEFAULT_EFFORT)!;
    await user.click(screen.getByRole('button', { name: `Try at ${lower.label}` }));
    await screen.findByText('Average cost');
    expect(screen.queryByText(/^Cancelled\./)).toBeNull();
    expect(getEffort()).toBe(lower.id);
    const clock = (ofTheCraft(mocks.optimizeItemMarkov)[before]![3] as { maxMillis: number }).maxMillis;
    expect(clock).toBeLessThanOrEqual(lower.limits.maxMillis);
  });

  it('closes that note, and says nothing at the lowest setting', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    const cancelOne = () => {
      fireEvent.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    };
    cancelOne();
    await user.click(await screen.findByRole('button', { name: 'Dismiss this note' }));
    expect(screen.queryByText(/^Cancelled\./)).toBeNull();
    act(() => setEffort('quick'));
    cancelOne();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull());
    expect(screen.queryByText(/^Cancelled\./)).toBeNull();
  });

  /** The start panel answers a solve that stopped early with the next Search effort, in one click. */
  it('computes the craft again one effort up from the start panel', async () => {
    mocks.optimizeItemMarkov.mockReturnValue({ ...labMarkov, converged: false, bound: 'upper' });
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    const next = nextEffort('standard')!;
    const head = await screen.findByRole('button', { name: /^Buy a head start/ });
    expect(head).toHaveTextContent('needs a settled cost');
    await user.click(head);
    await user.click(await screen.findByRole('button', { name: `Compute again at ${next.label}` }));
    await waitFor(() => expect(ofTheCraft(mocks.optimizeItemMarkov)).toHaveLength(2));
    expect(getEffort()).toBe(next.id);
    // The second solve ran under the NEW preset's clock, not the one the click was made under — a
    // `compute` that read the effort from its closure would still pass Standard's here.
    expect((ofTheCraft(mocks.optimizeItemMarkov)[1]![3] as { maxMillis: number }).maxMillis).toBeGreaterThan(limitsFor('standard').maxMillis);
  });

  /**
   * "Raise Search effort" is the right advice at four of the five presets and a dead end at the fifth.
   *
   * Reported from the live app: a six-mod craft came back as a ceiling while the user was ALREADY on
   * the highest setting the app offered, and was told to raise it. Telling someone to turn a dial that
   * is against its stop reads as the app not knowing its own state.
   */
  it('stops telling you to raise the effort once you are at the top of it', async () => {
    setEffort(EFFORT_PRESETS[EFFORT_PRESETS.length - 1]!.id);
    mocks.optimizeItemMarkov.mockReturnValue({ ...labMarkov, converged: false, bound: 'upper' });
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    // The preset's name is inside a <strong>, so assert on the whole paragraph.
    const warning = (await screen.findByText(/as tight as the solver gets/i)).closest('p')!;
    expect(warning.textContent).not.toMatch(/raise/i);
    expect(warning.textContent).toMatch(/as tight as the solver gets/i);
    // It must NAME the top preset, not a word. This said "Maximum", which matched no rung on the
    // ladder — it was Patient, and is now Exhaustive — so the app sent people looking for a setting
    // that did not exist. Derived from the list, so renaming or adding a rung cannot re-break it.
    expect(warning.textContent).toContain(EFFORT_PRESETS[EFFORT_PRESETS.length - 1]!.label);
    // …and the control's own ⓘ stops saying it too, or the advice just moves.
    openOptions();
    await user.click(screen.getByRole('button', { name: 'About search effort' }));
    const about = screen.getByRole('note', { name: 'About search effort' });
    expect(about).not.toHaveTextContent(/Raise it if a result says/i);
    expect(about).toHaveTextContent(/highest setting/i);
  });

  /**
   * The announcement quotes the same odds the panel shows, at the same scale.
   *
   * It had its own `toFixed(1)` and read "Best value: 0.0% per attempt" for a plan whose card, three
   * lines below, said 0.0000063% — a craft the app had just called achievable, announced to a screen
   * reader as impossible. Both now call `formatChance`, so the two cannot drift apart again.
   */
  it('announces a long-shot chance at its real scale, not rounded to zero', async () => {
    mocks.optimize.mockReturnValue({
      ...okFrontier,
      frontier: [{ probability: 6.3e-8, expected: 2, perAttempt: 1, expectedAttempts: 1.6e7, steps: [] }],
    });
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    const said = await screen.findByText(/per attempt\./);
    // The exact string FrontierView puts on the card for this probability — same scale, same idiom.
    // It read "0.0000063%" until `formatChance` started reciprocating below a hundredth of a percent:
    // a screen reader voices that as seven zeros, which is worse aloud than it is on screen.
    expect(said).toHaveTextContent('1 in 15.9 million per attempt');
    expect(said).not.toHaveTextContent(/0\.0% per attempt/);
    expect(said).not.toHaveTextContent(/e[+-]/); // …and never an exponent, which is unvoiceable.
    // …and it makes no claim the cards have stopped making. It announced "Best value: …" while that
    // badge sat on the dearest plan on screen; both are gone, and this is the one channel a
    // screen-reader user cannot check against the cards.
    expect(said).not.toHaveTextContent(/Best value/);
    expect(said).not.toHaveTextContent(/cheapest/i);
  });

  it('names the same plan the cards lead with', async () => {
    const user = userEvent.setup();
    await loaded(); // okFrontier is a 2-attempt plan
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    expect(await screen.findByText(/Likeliest: 50\.00% per attempt/)).toBeInTheDocument();
  });

  it('says a white base may simply be binned and rerolled', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    await user.click(await screen.findByRole('button', { name: 'About the average cost' }));
    expect(screen.getByRole('note', { name: 'About the average cost' })).toHaveTextContent(/bin what you have and start again/i);
  });

  // The frontier is what the user asked for and is already computed by the time the model runs. A
  // model that cannot represent some craft must say so in its own card, not delete the answer beside
  // it — which is exactly what happened while `optimizeItemMarkov` was unmocked here.
  it('explains a missing true cost rather than dropping the panel in silence', async () => {
    // The Lab reaches the same decline paths the Item tab does — an essence target, a shape the model
    // has no action for. Rendering the card only on success loses half the panel with no reason given,
    // which is the exact bug this repo already had to fix once on the other tab.
    mocks.optimizeItemMarkov.mockReturnValue({
      applicable: true, feasible: false, expectedCost: Infinity, converged: true, bound: 'exact', assumedOdds: false,
      nodes: [], edges: [], reason: 'this model has no Essence action yet',
    });
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    expect(await screen.findByText(/No average cost for this craft/i)).toBeInTheDocument();
    expect(screen.getByText(/no Essence action yet/i)).toBeInTheDocument();
  });

  it('still returns the frontier when the true-cost model blows up', async () => {
    mocks.optimizeItemMarkov.mockImplementation(() => { throw new Error('no action for that'); });
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    expect(await screen.findByText(/chance per run/i)).toBeInTheDocument();
    // Exact match: the DECLINE card reads "No average cost for this craft", which a loose
    // /average cost/i would match and quietly invert this assertion.
    expect(screen.queryByText('Average cost')).toBeNull();
    // …and the throw is reported rather than swallowed.
    expect(screen.getByText(/couldn’t handle this craft/i)).toBeInTheDocument();
  });
});

/**
 * SLOT ALTERNATIVES in the lab — "this slot can be X or Y, I don't care which".
 *
 * The fixture is built for it: NP and NP2 share family FamA, so before slots they were mutually
 * exclusive targets and the picker locked the second out. As ALTERNATIVES they are the ordinary case —
 * only one ever lands on the item, which is exactly what makes them interchangeable.
 */
describe('EngineLab — a slot with alternatives', () => {
  const orButton = (): HTMLElement => {
    openChoices('Normal Prefix');
    return screen.getByRole('button', { name: 'Or another modifier…' });
  };

  it('offers "or" on an ordinary target, so the feature can be found at all', async () => {
    const user = userEvent.setup();
    await loaded();
    expect(screen.queryByRole('button', { name: /More choices/ })).toBeNull(); // nothing to group yet
    await user.click(addButton('Normal Prefix'));
    expect(orButton()).toBeInTheDocument();
  });

  /**
   * The family lock is the whole point of the exemption. NP2 shares FamA with NP, so the picker
   * disables it as an ordinary target — and must UN-disable it the moment you say "or", because
   * siblings are the commonest alternative there is.
   */
  it('unlocks a same-family sibling once you ask for an alternative', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    expect(addButton('Sibling Prefix')).toBeDisabled();

    await user.click(orButton());
    expect(screen.getByText(/Pick one that would do as well as Normal Prefix/)).toBeInTheDocument();
    expect(addButton('Sibling Prefix')).not.toBeDisabled();

    await user.click(addButton('Sibling Prefix'));
    expect(screen.getByText(/Any one of/i)).toBeInTheDocument();
    // One position on the item, two mods that can fill it — and the screen has to say both.
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(2);
    expect(slotsOn('prefix')).toBe('1 of 3');
  });

  // Only someone who has made a slot mean something meets the grouping words.
  it('groups nothing until asked', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    expect(screen.queryByText(/Any one of/i)).toBeNull();
  });

  it('takes one pick per invitation, then returns to adding ordinary targets', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(orButton());
    await user.click(addButton('Sibling Prefix'));
    expect(screen.queryByText(/Pick one that would do as well as Normal Prefix/)).toBeNull();
  });

  it('can be cancelled without adding anything', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(orButton());
    await user.click(screen.getByRole('button', { name: /^Close$/i }));
    expect(screen.queryByText(/Pick one that would do as well as Normal Prefix/)).toBeNull();
    expect(addButton('Sibling Prefix')).toBeDisabled(); // the family lock is back
  });

  /**
   * Removing a slot's second-to-last candidate leaves a position with one way to fill it — which is
   * an ordinary target, not a choice. Leaving the slot id on it would render a one-item "any one of"
   * box, which reads as a bug rather than as a setting.
   */
  it('ungroups a slot when it drops back to a single candidate', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(orButton());
    await user.click(addButton('Sibling Prefix'));
    expect(screen.getByText(/Any one of/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Remove Sibling Prefix from the target/i }));
    expect(screen.queryByText(/Any one of/i)).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(1);
  });

  // The saving depends on how many slots the target has, and that is worth saying before someone
  // concludes from a full six-mod craft that alternatives do very little.
  it('says an alternative eases one slot, once one exists', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    expect(screen.queryByRole('button', { name: 'About alternatives' })).toBeNull();
    await user.click(orButton());
    await user.click(addButton('Sibling Prefix'));
    await user.click(screen.getByRole('button', { name: 'About alternatives' }));
    expect(screen.getByRole('note', { name: 'About alternatives' })).toHaveTextContent(/It eases one slot/i);
  });
});

// ── Several fractured modifiers on a base ────────────────────────────────────
// A Fracturing Orb locks one, a Forgemark reveal fractures every mark at once: the picker takes as many as
// the base really has. A second mark cleared the first until 2026-12-22.
describe('EngineLab — a base can hold several fractured mods', () => {
  const lock = (name: RegExp) => fractureBox(name.source);

  it('marking a second keeps the first', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(addButton('Normal Suffix'));
    await user.click(lock(/Normal Prefix/));
    expect(lock(/Normal Prefix/)).toBeChecked();

    await user.click(lock(/Normal Suffix/));
    expect(lock(/Normal Suffix/)).toBeChecked();
    expect(lock(/Normal Prefix/)).toBeChecked();
  });

  it('still releases the one you have', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(lock(/Normal Prefix/));
    await user.click(lock(/Normal Prefix/));
    expect(lock(/Normal Prefix/)).not.toBeChecked();
  });
});

/**
 * FREE SLOTS — "I don't care what lands here."
 *
 * Offered in the picker, beside the mods, because that is where a player goes to say what the item
 * should end up as and this is one of the things they can say. It is not a mod underneath — no id, no
 * tier, no family, just a count per side — and these pin the places where that difference shows.
 */
describe('EngineLab — a free slot', () => {
  const anyRow = (side: 'prefix' | 'suffix'): HTMLElement => {
    openPicker(side);
    return screen.getByRole('button', { name: `Any ${side} will do` });
  };
  const dropRow = (side: 'prefix' | 'suffix'): HTMLElement =>
    screen.getByRole('button', { name: new RegExp(`Stop leaving a ${side} free`, 'i') });

  it('adds one from the picker and lists it as a position on the item', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(anyRow('suffix'));
    // It takes a SLOT, and is not one of the modifiers asked for.
    expect(slotsOn('suffix')).toBe('1 of 3');
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(1);
    expect(dropRow('suffix')).toBeInTheDocument();
  });

  it('takes it off again', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(anyRow('prefix'));
    await user.click(dropRow('prefix'));
    // The position is given back.
    expect(slotsOn('prefix')).toBe('1 of 3');
  });

  /** It fills a position, so the side runs out one mod sooner — and the picker says so, rather than
   *  leaving the solver to make the slot silently inert. */
  it('uses up a position, so the side fills one mod sooner', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(addButton('Essence Prefix'));
    expect(addButton('Essence Prefix Two')).toBeDisabled(); // one essence per item, not the cap
    expect(slotsOn('prefix')).toBe('2 of 3');
    await user.click(anyRow('prefix'));
    // The side's own tally counts it too, or the side would read as having room it no longer has.
    expect(slotsOn('prefix')).toBe('3 of 3');
    expect(anyRow('prefix')).toBeDisabled(); // 2 named + 1 free = the whole prefix side
  });

  /** Says what it does to the answer, including the half a reader would otherwise infer wrongly: the
   *  step routes below can't use it. */
  it('explains that the routes ignore it and the true cost does not', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(anyRow('suffix'));
    expect(screen.getByText(/don’t use it/i)).toBeInTheDocument();
    expect(screen.getByText(/Exalt/)).toBeInTheDocument();
  });

  /**
   * An empty frontier beside a free slot must not be explained by the generic "try a lower tier" —
   * that sends the reader off adjusting something that was never the problem. Seen for real: a
   * two-prefix craft from white comes back with no route at all (the planner has no filler step) while
   * the model answers 3,603 ex, and the fallback blamed the item level.
   */
  it('says where the answer is when no route can be built and a slot is free', async () => {
    const user = userEvent.setup();
    mocks.optimize.mockReturnValue({ ...okFrontier, frontier: [] });
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(anyRow('suffix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    await user.click(await screen.findByRole('button', { name: 'Fixed step lists none found' }));
    expect(await screen.findByText(/can’t use the slot you left free/i)).toBeInTheDocument();
    expect(screen.queryByText(/gated above the item level/i)).toBeNull();
  });

  /** An alternative answers "which of these would do?"; "anything" is not an answer to that. */
  it('is not offered while you are picking an alternative', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    expect(anyRow('prefix')).toBeInTheDocument();
    openChoices('Normal Prefix');
    await user.click(screen.getByRole('button', { name: 'Or another modifier…' }));
    expect(screen.queryByRole('button', { name: 'Any prefix will do' })).toBeNull();
  });

  /** …nor while a search is on, where it would be the one result that ignored what you typed. */
  it('is not offered while the picker is filtered', async () => {
    const user = userEvent.setup();
    await loaded();
    expect(anyRow('suffix')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Search modifiers' }), 'suffix');
    expect(screen.queryByRole('button', { name: 'Any suffix will do' })).toBeNull();
  });
});

describe('EngineLab — what a craft can cost, and whether it pays', () => {
  /** `labMarkov` played out: a 1 ex white base, and the p-th percentile of rolling it at 10p ex. */
  const played = {
    ...labMarkov, expectedCost: 499, restartCost: 1,
    replay: {
      runs: 1_000, seen: [], meanCost: 500, stdErr: 5, movesPerCraft: {},
      costPercentiles: Array.from({ length: 101 }, (_, p) => p * 10),
      spendByMove: [
        { label: 'Transmute (Greater)', count: 30, spent: 300 },
        { label: 'Regal', count: 18, spent: 180 },
        { label: 'Start over with a new base', count: 20, spent: 20 },
      ],
    },
  };
  beforeEach(() => localStorage.removeItem('poe2htc.gearPrices'));

  it('plays out the craft on screen, not the fields as they have changed since', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    const play = await screen.findByRole('button', { name: 'Play it out' });
    // The fields move on; the answer on screen is still the one-prefix craft.
    await user.click(addButton('Normal Suffix'));
    mocks.optimizeItemMarkov.mockReturnValue(played);
    await user.click(play);
    await waitFor(() => expect(ofTheCraft(mocks.optimizeItemMarkov)).toHaveLength(2));
    const [first, again] = ofTheCraft(mocks.optimizeItemMarkov);
    expect(again![2]).toEqual(first![2]);
    expect((first![3] as { replay?: unknown }).replay).toBeUndefined();
    expect((again![3] as { replay?: unknown }).replay).toMatchObject({ watch: [], maxMillis: 4_000 });
    expect(await screen.findByText(/^of the time, have about/)).toHaveTextContent('have about 801 ex ready.');
    await user.click(screen.getByRole('button', { name: 'Show the spread' }));
    expect(screen.getByText(/luckiest/)).toHaveTextContent('The luckiest 1 in 10 costs under 101 ex; the unluckiest 1 in 10 more than 901 ex.');
    expect(screen.queryByRole('button', { name: 'Play it out' })).toBeNull();
  });

  it('reads “0,5” as a half, and holds Find the cheapest craft on a Budget that is not a price', async () => {
    mocks.optimizeItemMarkov.mockReturnValue(played);
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    openOptions();
    const box = screen.getByRole('textbox', { name: /Budget/ });
    await user.type(box, '5 div');
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: /Find the cheapest craft/i })).toBeDisabled();
    await user.clear(box);
    await user.type(box, '0,5');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    expect(await screen.findByRole('textbox', { name: 'What you have to spend' })).toHaveValue('0.5');
  });

  it('reads the Budget against the spread, and a price typed for the item against all of it', async () => {
    mocks.optimizeItemMarkov.mockReturnValue(played);
    const user = userEvent.setup();
    await loaded();
    openOptions();
    await user.type(screen.getByRole('textbox', { name: /Budget/ }), '501');
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    // 501 ex covers the crafts up to the 50th percentile, the base included.
    expect(await screen.findByText(/^you finish/)).toHaveTextContent('you finish about 50% of the time.');
    await user.click(screen.getByRole('button', { name: /^Sell it/ }));

    await user.type(screen.getByRole('textbox', { name: 'What the finished item sells for' }), '800');
    await user.tab();
    // The closed line says the profit too.
    expect(screen.getByRole('button', { name: /^Sell it/ })).toHaveTextContent('about 300 ex profit');
    // The white base and the solver's 499: 800 − 500.
    expect(await screen.findByText(/Profit per item/)).toHaveTextContent('Profit per item: about 300 ex on average');
    await user.click(screen.getByRole('button', { name: /^Will one craft pay\?/ }));
    expect(screen.getByText(/pays for itself/)).toHaveTextContent('One craft pays for itself 79% of the time');
    await user.click(screen.getByRole('button', { name: 'How often one craft pays' }));
    expect(screen.getByRole('note', { name: 'How often one craft pays' })).toHaveTextContent(
      'How often a craft costs less than the 800 ex it sells for.');
    await user.keyboard('{Escape}');
    expect(screen.getByText(/and you come out ahead/)).toBeInTheDocument();
    await user.click(screen.getByText('How is this worked out?'));
    const bill = screen.getByText('How is this worked out?').closest('details')!.textContent;
    expect(bill).toMatch(/Greater Orb of Transmutation30/);
    expect(bill).toMatch(/Start over with a new base20/);
    expect(bill).toMatch(/The white base you start from1/);
    // The moves and the first base: 501, against the solver's exact 500.
    expect(bill).toContain('The crafts played out spent 501 ex on average; the verdict uses the solver’s exact figure, 500 ex');
    expect(bill).toContain('800 ex − 500 ex = 300 ex profit an item');
    // Kept for this item, whatever order its modifiers were picked in.
    expect(JSON.parse(localStorage.getItem('poe2htc.gearPrices')!)).toMatchObject({ 'Wands|np@1': { ex: 800 } });
  });

  it('keeps the prices typed on the start panel when the same craft is played out', async () => {
    const withStarts = {
      ...labMarkov, restartCost: 0, routes: {},
      holdings: [
        { present: [], positions: [], cost: 50, rarity: 'rare', key: 'e' },
        { present: ['Normal Prefix'], positions: [['np']], cost: 30, rarity: 'rare', key: 'p' },
        { present: ['Normal Suffix'], positions: [['ns']], cost: 35, rarity: 'rare', key: 's' },
        { present: ['Normal Prefix', 'Normal Suffix'], positions: [['np'], ['ns']], cost: 0, rarity: 'rare', key: 'g' },
      ],
    };
    mocks.optimizeItemMarkov.mockReturnValue(withStarts);
    const user = userEvent.setup();
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    const price = () => screen.getByRole('textbox', { name: /Trade price for Rare · Normal Prefix,/ });
    // `find`, not `get`: the solve answers across the Worker boundary, and on a slow runner the panel is
    // not there yet the instant the button is clicked (CI, 2026-09-26).
    await user.click(await screen.findByRole('button', { name: /^Buy a head start/ }));
    await user.type(await screen.findByRole('textbox', { name: /Trade price for Rare · Normal Prefix,/ }), '12');
    mocks.optimizeItemMarkov.mockReturnValue({ ...withStarts, replay: played.replay });
    await user.click(screen.getByRole('button', { name: 'Play it out' }));
    expect(await screen.findByText(/^of the time, have about/)).toBeInTheDocument();
    expect(price()).toHaveValue('12');
  });
});

describe('EngineLab — crafts to try on an empty Plan tab', () => {
  const chips = () => within(screen.getByRole('group', { name: 'Crafts to try' }));
  it('loads an example and solves it in one click, then gives way to the targets card', async () => {
    const { EXAMPLE_CRAFTS } = await import('../../lib/exampleCrafts');
    const wand = EXAMPLE_CRAFTS.find((e) => e.goal.baseId === 'Wands')!;
    const user = userEvent.setup();
    await loaded();
    expect(screen.getByText('New here? Start with a ready craft')).toBeInTheDocument();
    await user.click(chips().getByRole('button', { name: 'Caster' }));
    await user.click(screen.getByRole('button', { name: new RegExp(wand.name) }));
    await waitFor(() => expect(ofTheCraft(mocks.optimize)).toHaveLength(1));
    // From a white Wand at the example's level, with exactly its targets.
    expect(mocks.optimize.mock.calls[0]!.slice(1, 4)).toEqual(['Wands', wand.goal.level, wand.goal.targets]);
    expect(await screen.findByText(/Average cost/)).toBeInTheDocument();
    expect(screen.queryByText('New here? Start with a ready craft')).toBeNull();
  });

  // A first visit meets the ready crafts before the base picker and the wall of modifiers (2026-11-15).
  it('sits above the base picker and the modifiers, on a first visit', async () => {
    await loaded();
    const card = screen.getByRole('heading', { name: 'New here? Start with a ready craft' });
    const wanted = screen.getByRole('heading', { name: 'Modifiers you want' });
    const base = screen.getByText(/^Base$/i);
    for (const below of [wanted, base]) {
      expect(card.compareDocumentPosition(below) & Node.DOCUMENT_POSITION_FOLLOWING, below.textContent ?? '').toBeTruthy();
    }
  });

  // A player who knows the planner puts it away once: folded to one line, kept folded on the next visit.
  it('folds to one line on Hide, stays folded on the next visit, and opens again', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole('button', { name: 'Hide crafts to try' }));
    const line = screen.getByRole('button', { name: /Crafts to try/ });
    expect(line).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading', { name: 'New here? Start with a ready craft' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Crafts to try' })).toBeNull();
    // The next visit: a fresh mount reads the fold back from the browser.
    cleanup();
    await loaded();
    expect(screen.getByRole('button', { name: /Crafts to try/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading', { name: 'New here? Start with a ready craft' })).toBeNull();
    // Opened again, it is the whole card — and it stays open on the visit after.
    await user.click(screen.getByRole('button', { name: /Crafts to try/ }));
    expect(screen.getByRole('heading', { name: 'New here? Start with a ready craft' })).toBeInTheDocument();
    expect(chips().getByRole('button', { name: 'Starter' })).toHaveAttribute('aria-pressed', 'true');
    cleanup();
    await loaded();
    expect(screen.getByRole('heading', { name: 'New here? Start with a ready craft' })).toBeInTheDocument();
  });

  // Read from the list itself, so these hold as crafts are added to it.
  const inCategory = (id: ExampleCategory) => EXAMPLE_CRAFTS.filter((e) => e.category === id);
  const exampleButton = (name: string) => screen.getByText(name).closest('button')!;

  // The card opens on Starter (StarterRecipes.test.tsx); the build types are one click away.
  it('shows only the Caster crafts under the Caster chip', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(chips().getByRole('button', { name: 'Caster' }));
    await waitFor(() => expect(chips().getByRole('button', { name: 'Caster' })).toHaveAttribute('aria-pressed', 'true'));
    expect(inCategory('caster').length).toBeGreaterThan(0);
    for (const e of EXAMPLE_CRAFTS) {
      if (e.category === 'caster') expect(screen.getByText(e.name)).toBeInTheDocument();
      else expect(screen.queryByText(e.name), e.name).toBeNull();
    }
  });

  it('shows a chip only for a category that holds a craft', async () => {
    await loaded();
    for (const c of EXAMPLE_CATEGORIES) {
      const chip = chips().queryByRole('button', { name: c.label });
      if (inCategory(c.id).length > 0) expect(chip, c.label).toBeInTheDocument();
      else expect(chip, c.label).toBeNull();
    }
  });

  it('a chip swaps the grid to its category and says which one is shown', async () => {
    const user = userEvent.setup();
    await loaded();
    expect(inCategory('defence').length).toBeGreaterThan(0);
    await user.click(chips().getByRole('button', { name: 'Defence' }));
    await waitFor(() => expect(chips().getByRole('button', { name: 'Defence' })).toHaveAttribute('aria-pressed', 'true'));
    expect(chips().getByRole('button', { name: 'Caster' })).toHaveAttribute('aria-pressed', 'false');
    expect(chips().getByRole('button', { name: 'Starter' })).toHaveAttribute('aria-pressed', 'false');
    for (const e of inCategory('defence')) expect(screen.getByText(e.name)).toBeInTheDocument();
    for (const e of inCategory('caster')) expect(screen.queryByText(e.name), e.name).toBeNull();
  });

  it('says which class each craft comes from, with the right article', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(chips().getByRole('button', { name: 'Caster' }));
    for (const e of inCategory('caster')) expect(exampleButton(e.name)).toHaveTextContent(new RegExp(`From an? ${e.build} build`));
    // "an" before a vowel, "a" before a consonant — one of each from the list as it stands.
    const invoker = inCategory('caster').find((e) => e.build === 'Invoker')!;
    expect(exampleButton(invoker.name)).toHaveTextContent('From an Invoker build');
    const gemling = inCategory('defence').find((e) => e.build === 'Gemling Legionnaire')!;
    await user.click(chips().getByRole('button', { name: 'Defence' }));
    await waitFor(() => expect(exampleButton(gemling.name)).toHaveTextContent('From a Gemling Legionnaire build'));
  });
});

describe('EngineLab — the answer against the choices that made it', () => {
  const MARK = 'for your previous choices';
  const solveOne = async (user: ReturnType<typeof userEvent.setup>) => {
    await loaded();
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    await screen.findByText('Average cost');
  };

  it('marks an answer the fields have moved on from, takes the mark back when they return, and updates it', async () => {
    const user = userEvent.setup();
    await solveOne(user);
    expect(screen.queryByText(MARK)).toBeNull();
    await user.click(addButton('Normal Suffix'));
    // Kept on screen, not dropped: the player may be comparing.
    expect(screen.getByText('Average cost')).toBeInTheDocument();
    expect(screen.getByText(MARK)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Remove Normal Suffix/i }));
    expect(screen.queryByText(MARK)).toBeNull();
    await user.click(addButton('Normal Suffix'));
    await user.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(screen.queryByText(MARK)).toBeNull());
    expect((mocks.optimizeItemMarkov.mock.calls.at(-1) as unknown[])[2]).toHaveLength(2);
  });

  it('does not count Search effort as another craft', async () => {
    const user = userEvent.setup();
    await solveOne(user);
    act(() => setEffort(nextEffort(getEffort())!.id));
    expect(screen.queryByText(MARK)).toBeNull();
  });

  it('a ready craft, loaded and solved in one click, is up to date', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(within(screen.getByRole('group', { name: 'Crafts to try' })).getAllByRole('button')[1]!);
    const first = EXAMPLE_CRAFTS.find((e) => e.category === EXAMPLE_CATEGORIES.find((c) => EXAMPLE_CRAFTS.some((x) => x.category === c.id))!.id)!;
    await user.click(screen.getByRole('button', { name: new RegExp(first.name) }));
    await screen.findByText('Average cost');
    expect(screen.queryByText(MARK)).toBeNull();
  });

  const exact = { ...labMarkov, routes: {} };
  const replay = {
    runs: 1_000, seen: [], meanCost: 43, stdErr: 1, movesPerCraft: {}, spendByMove: [],
    costPercentiles: Array.from({ length: 101 }, (_, p) => p),
  };
  /** Answers with a play-out exactly when the solve asked for one, as the real model does. */
  const real = (over: object = {}) => mocks.optimizeItemMarkov.mockImplementation((...a: unknown[]) => ({
    ...exact, ...over, ...((a[3] as { replay?: unknown }).replay ? { replay } : {}),
  }));

  it('plays an exact, quick answer out by itself, once, without looking busy', async () => {
    real();
    const user = userEvent.setup();
    await solveOne(user);
    expect(await screen.findByText(/^of the time, have about/)).toBeInTheDocument();
    expect(ofTheCraft(mocks.optimizeItemMarkov)).toHaveLength(2);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(ofTheCraft(mocks.optimizeItemMarkov)).toHaveLength(2);
  });

  it('leaves a bound alone: its spread would describe a plan nobody should follow', async () => {
    real({ bound: 'upper', converged: false });
    const user = userEvent.setup();
    await solveOne(user);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(ofTheCraft(mocks.optimizeItemMarkov)).toHaveLength(1);
  });

  it('spreadsItself: only past a quick solve', () => {
    expect(spreadsItself(exact as never, AUTO_SPREAD_MS)).toBe(true);
    expect(spreadsItself(exact as never, AUTO_SPREAD_MS + 1)).toBe(false);
    expect(spreadsItself(labMarkov as never, 10)).toBe(false); // no table to play it on
    expect(spreadsItself({ ...exact, replay } as never, 10)).toBe(false);
  });

  it('keeps the Item tab’s answer while another tab is open', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole('button', { name: 'I have an item' }));
    await screen.findByRole('heading', { name: 'Or build it by hand' });
    await user.click(addButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    await screen.findByText('Average cost');
    await user.click(screen.getByRole('button', { name: 'Plan from scratch' }));
    expect(screen.queryByText('Average cost')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'I have an item' }));
    expect(screen.getByText('Average cost')).toBeInTheDocument();
  });
});
