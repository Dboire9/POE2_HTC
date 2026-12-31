import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CurrencyAction, EngineMod, EngineResult } from '../../lib/engine';
import type { ImportedItem } from '../../lib/engineTypes';
import { addButton, openChoices, openOptions } from '../../test/lab';

// ItemActions ("I have an item") holds the item builder + quick-check + full-plan target rules. Driven
// against a MOCKED facade with a tiny controlled mod set; the facade logic (currencyActions, optimizeItem)
// is tested in engine.test.ts, so here we verify the COMPONENT's wiring and rules.

const tier = (display: number) => ({ display, name: `t${display}`, ilvl: 1, label: `T${display}`, range: '10–20', values: ['10–20'] });
const mod = (
  id: string, text: string, type: 'prefix' | 'suffix', source: EngineMod['source'], family: string, tiers = 3,
): EngineMod => ({ id, text, type, family, source, tiers: Array.from({ length: tiers }, (_, i) => tier(i + 1)) });

const NP = mod('np', 'Normal Prefix', 'prefix', 'normal', 'FamA');
const NS = mod('ns', 'Normal Suffix', 'suffix', 'normal', 'FamS');
// Distinct, non-prefix-colliding names (the "desecrated" badge is part of the button's accessible name).
const DS = mod('ds', 'Carved Cast Speed', 'suffix', 'desecrated', 'FamD', 1);
const DS2 = mod('ds2', 'Carved Armour Break', 'suffix', 'desecrated', 'FamD2', 1);
const PE = mod('pe', 'Abyssal Mark', 'prefix', 'perfect', 'FamP', 1);

const okFrontier: EngineResult = {
  frontier: [{ probability: 0.5, expected: 2, perAttempt: 1, expectedAttempts: 2, steps: [] }],
  plansEvaluated: 1, assumedOdds: false,
};
// Two Annulment actions (plain + Omen of Light) — the component must render BOTH (keyed by label, not
// currency, or React would collide the two 'annul' entries).
const annulActions: CurrencyAction[] = [
  { currency: 'annul', label: 'Orb of Annulment', detail: 'removes one random mod', prob: 0.5, cost: 1.5, feasible: true },
  { currency: 'annul', label: 'Orb of Annulment + Omen of Light', detail: 'removes the desecrated mod for certain', prob: 1, cost: 11.5, feasible: true },
];

// `optimizeItemMarkov` was NOT mocked, so the in-process solve shim ran the real one against the
// `{} as never` data object above, it threw, and every from-item compute in this file ended in the
// error branch with `markov` left null. Nothing asserted on markov, so nothing noticed — and that is
// exactly why the missing true-cost explanation shipped.
const mocks = vi.hoisted(() => ({
  currencyActions: vi.fn(), optimizeItem: vi.fn(), optimizeItemMarkov: vi.fn(),
}));

// The paste box is stubbed to ONE button that runs the REAL `importToItem`: what is under test is
// what the Item tab does with an imported item, not how the paste box read it. The streamer tab
// reaches this same helper, so both routes are covered by it.
vi.mock('./PasteItem', () => ({
  default: ({ onApply }: { onApply: (it: ImportedItem) => void }) => (
    <button onClick={() => onApply({
      baseId: 'Staves', level: 77, rarity: 'rare',
      prefixes: [{ modId: 'np', tierDisplay: 1 }], suffixes: [{ modId: 'ns', tierDisplay: 2 }],
    })}>apply a test import</button>
  ),
}));

// Stubbed for the same reason: what it shows is `ReforgeOdds.test.tsx`'s, on real data; here, that the tab has it.
vi.mock('./ReforgeOdds', () => ({ default: ({ item }: { item: { baseId: string } }) => <p>Reforge odds for {item.baseId}</p> }));

vi.mock('../../lib/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/engine')>();
  return {
    ...actual,
    // `Staves` carries the data's own tag for estimated weights, so the note about them has something to read;
    // `Wands`, the default base, is not in the map and so is nothing the data tags.
    loadEngine: () => Promise.resolve({
      data: {
        patch: '9.9.9', mods: new Map([['np', { type: 'prefix', tiers: [] }], ['ns', { type: 'suffix', tiers: [] }]]),
        bases: new Map([['Staves', {
          id: 'Staves', weightsAssumed: true,
          pools: { normal: { prefixes: [], suffixes: [] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
        }]]),
      } as never,
      prices: { currency: {}, omens: {} } as never,
    }),
    listBases: () => [
      { id: 'Wands', name: 'Wands', category: 'weapon' },
      { id: 'Staves', name: 'Staves', category: 'weapon' },
    ],
    listMods: () => ({ prefixes: [NP], suffixes: [NS] }),
    listDesecrated: () => [DS, DS2],
    listPerfectEssences: () => [PE],
    currencyActions: mocks.currencyActions,
    optimizeItem: mocks.optimizeItem,
    optimizeItemMarkov: mocks.optimizeItemMarkov,
  };
});

import { ItemWorth } from './ItemWorth';
import { ItemActions } from '../../test/shells';
import { getEffort, limitsFor, setEffort } from '../../lib/searchEffort';

/** An item tab, ready: the base and the two pickers that build the item by hand are open from the start. */
async function loaded() {
  const view = render(<ItemActions />);
  await screen.findByRole('heading', { name: 'Or build it by hand' });
  return view;
}
const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The row of the ITEM's picker for a modifier, opening whichever side holds it. */
const builderButton = (text: string): HTMLElement => {
  const name = new RegExp(`^Add ${escape(text)}($|,)`);
  for (const side of ['Prefix', 'Suffix']) {
    if (screen.queryByRole('button', { name })) break;
    const toggle = screen.getByRole('button', { name: new RegExp(`^${side} \\d+ of \\d+ on your item$`) });
    if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
  }
  return screen.getByRole('button', { name });
};
/** A target picked in the picker under "What it should become". */
const addTargetMod = (text: string) => fireEvent.click(addButton(text));
/** The item row's ⋯ box, by its words. */
const itemBox = (modifier: string, label: string): HTMLElement => {
  const more = screen.getByRole('button', { name: `More choices for ${modifier} on your item` });
  if (more.getAttribute('aria-expanded') !== 'true') fireEvent.click(more);
  return screen.getByRole('checkbox', { name: `${label}: ${modifier}` });
};

const okMarkov = {
  applicable: true, feasible: true, expectedCost: 5, converged: true, bound: 'exact', assumedOdds: false,
  nodes: [], edges: [],
};
/**
 * How the MDP declines a craft it cannot model. Two different shapes reach the UI and only one was
 * handled: the facade sets `applicable: false` BEFORE running the model (a regular-essence target),
 * while the model's own refusals — a Magic item, which it has no rarity axis to represent — come back
 * through `mapMarkov`, which hardcodes `applicable: true` and reports `feasible: false`.
 */
const declinedMarkov = {
  applicable: true, feasible: false, expectedCost: Infinity, converged: true, bound: 'exact', assumedOdds: false,
  nodes: [], edges: [],
  reason: 'the true-cost model only handles Rare items so far — a Magic item needs a Regal first.',
};

beforeEach(() => {
  mocks.currencyActions.mockReturnValue([]);
  mocks.optimizeItem.mockReturnValue(okFrontier);
  mocks.optimizeItemMarkov.mockReturnValue(okMarkov);
  setEffort('standard'); // below the default, so there is something to raise it to
});

describe('ItemActions — item builder', () => {
  it('lists rollable AND desecrated mods, badging the desecrated ones', async () => {
    await loaded();
    expect(builderButton('Normal Prefix')).toBeInTheDocument();
    const desBtn = builderButton('Carved Cast Speed');
    expect(within(desBtn).getByText('Desecrated')).toBeInTheDocument();
  });

  it('adds a desecrated mod to the item and explains the Omen of Light lever', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(builderButton('Carved Cast Speed'));
    // A chip on the row, the rule behind its ⓘ.
    expect(screen.getByText('desecrated')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'About desecrated modifiers' }));
    const note = screen.getByRole('note', { name: 'About desecrated modifiers' });
    expect(note).toHaveTextContent(/takes a slot and a family/i);
    expect(note).toHaveTextContent(/Orb of Annulment \+ Omen of Light, which removes it for certain/);
    expect(note).toHaveTextContent(/a plain Annulment only hits it 1-in-N at random/);
  });
});

describe('ItemActions — quick check renders every currency action', () => {
  it('renders both Annulment cards (plain + Omen of Light) without a key collision', async () => {
    const user = userEvent.setup();
    mocks.currencyActions.mockReturnValue(annulActions);
    await loaded();
    await user.click(screen.getByRole('button', { name: 'Odds of one orb' }));
    // Put the desecrated mod on the item, then pick it as the sacrifice → currencyActions fires.
    await user.click(builderButton('Carved Cast Speed'));
    await user.selectOptions(screen.getByLabelText(/Modifier to remove/i), 'ds');
    expect(screen.getByText('Orb of Annulment')).toBeInTheDocument();
    expect(screen.getByText('Orb of Annulment + Omen of Light')).toBeInTheDocument();
    expect(screen.getByText('always')).toBeInTheDocument(); // P=1 phrasing
  });

  /**
   * A selection cannot outlive the mod it points at.
   *
   * The parent used to clear the two picks imperatively — from `dropItemMod` and from the base-change
   * reset — but NOT from the rarity trim, which silently drops mods when a Rare becomes Magic. A pick
   * left pointing at a trimmed mod then asked the engine about a mod that was no longer on the item,
   * which does not throw: it returns a blocked "can't apply" row. So the panel rendered a refusal
   * underneath a dropdown reading "— none —", because a `<select>` whose value matches no option
   * displays the first one.
   *
   * The panel now clamps both picks against the lists it is handed, which cannot have that bug.
   */
  it('drops a sacrifice selection when the rarity trim takes that mod off the item', async () => {
    const user = userEvent.setup();
    mocks.currencyActions.mockReturnValue(annulActions);
    await loaded();
    await user.click(screen.getByRole('button', { name: 'Odds of one orb' }));
    await user.click(builderButton('Carved Cast Speed'));
    await user.selectOptions(screen.getByLabelText(/Modifier to remove/i), 'ds');
    expect(screen.getByText('Orb of Annulment')).toBeInTheDocument();

    // Rare (3+3) → Magic (1+1). One suffix survives, and here it is the one that was selected — so
    // add a second first, and drop to Magic: the trim keeps the FIRST, discarding the selected one.
    await user.click(builderButton('Carved Armour Break'));
    await user.selectOptions(screen.getByLabelText(/Modifier to remove/i), 'ds2');
    await user.selectOptions(screen.getByLabelText(/Rarity/i), 'magic');

    // Asserted on the DOM, not on the mock: the trim is an effect, so there is one intermediate render
    // where the rarity is already Magic and the suffix list has not been cut yet. What matters is what
    // the user is left looking at, and that has to be one thing, not a refusal under an empty select.
    expect(screen.getByLabelText(/Modifier to remove/i)).toHaveValue('');
    expect(screen.queryByText('Orb of Annulment')).toBeNull();
    expect(screen.getByText(/Pick a modifier to add or one to remove/)).toBeInTheDocument();
  });
});

describe('ItemActions — full plan target', () => {
  async function toPlanMode(user: ReturnType<typeof userEvent.setup>) {
    await loaded();
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
  }

  it('offers perfect-essence and desecrated targets, and enforces one desecrated mod', async () => {
    await toPlanMode(userEvent.setup());
    // The picker's rows name the special sources.
    expect(addButton('Carved Cast Speed')).toHaveAccessibleName('Add Carved Cast Speed, Desecrated');
    expect(addButton('Abyssal Mark')).toHaveAccessibleName('Add Abyssal Mark, Perfect Essence');
    /*
     * Pick a desecrated target and the other is refused — but it stays LISTED, disabled, with the reason
     * said: a mod that simply vanished told the player nothing.
     */
    addTargetMod('Carved Cast Speed');
    const other = addButton('Carved Armour Break');
    expect(other).toBeDisabled();
    // The limit is on the finished ITEM, so the reason names what is actually unsatisfiable: two slots
    // that can ONLY be filled by a carved mod. Offering either one as an alternative to something
    // normal is fine, and the message says so rather than just refusing.
    expect(other).toHaveAccessibleDescription(/an item holds one/i);
    expect(other).toHaveAccessibleDescription(/non-desecrated alternative/i);
  });

  it('computes through optimizeItem for a Rare item', async () => {
    const user = userEvent.setup();
    await toPlanMode(user);
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    // Asynchronous now — the solve runs in a Worker. See the note in EngineLab.test.tsx.
    await waitFor(() => expect(mocks.optimizeItem).toHaveBeenCalledTimes(1));
  });
});

describe('ItemActions — reforge odds', () => {
  it('sit beside the odds of one orb, for the item on the page', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole('button', { name: 'apply a test import' }));
    await user.click(screen.getByRole('button', { name: /Odds of one orb/ }));
    expect(await screen.findByText('Reforge odds for Staves')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Finish this item/ }));
    expect(screen.queryByText(/Reforge odds/)).toBeNull();
  });
});

describe('ItemActions — another item like it', () => {
  const box = () => screen.getByRole('textbox', { name: /Another like it costs/ });
  const computeButton = () => screen.getByRole('button', { name: /Find the cheapest craft/i });
  /** What the solver was told a start over costs, solve by solve (a quick answer is solved again to play it out). Not the
   *  same modifiers from a white base, which may always start over (itemFromScratch.test.tsx). */
  const restarts = (): unknown[] => mocks.optimizeItemMarkov.mock.calls
    .filter((c) => (c[1] as { rarity: string }).rarity !== 'normal').map((c) => c[3].restartCost);

  it('is left out when empty, and is what starting over costs once typed', async () => {
    const user = userEvent.setup();
    await loaded();
    addTargetMod('Normal Prefix');
    await user.click(computeButton());
    await waitFor(() => expect(restarts().length).toBeGreaterThan(0));
    expect(new Set(restarts())).toEqual(new Set([undefined]));
    await user.type(box(), '12,5');
    mocks.optimizeItemMarkov.mockClear();
    await user.click(computeButton());
    await waitFor(() => expect(restarts().length).toBeGreaterThan(0));
    expect(new Set(restarts())).toEqual(new Set([12.5]));
  });

  it('will not solve on a price it cannot read, and says so', async () => {
    await loaded();
    addTargetMod('Normal Prefix');
    expect(computeButton()).toBeEnabled();
    fireEvent.change(box(), { target: { value: 'cheap' } });
    expect(computeButton()).toBeDisabled();
    expect(screen.getByText(/“Another like it costs” is not a price/)).toBeInTheDocument();
  });

  it('forgets the price with the item it was for', async () => {
    const user = userEvent.setup();
    await loaded();
    fireEvent.change(box(), { target: { value: '40' } });
    await user.click(screen.getByRole('button', { name: 'apply a test import' }));
    expect(box()).toHaveValue('');
  });
});

// The Item tab called `useEffort()` and passed `limitsFor(effort)` into the solver, but rendered no
// control — the picker lived inside EngineLab's *else* branch, i.e. the Lab tab. So a from-item craft
// silently ran under whatever was last chosen on the other tab. A setting that binds here must be
// reachable here.
// A disabled "Find the cheapest craft" must say what it is waiting for, and say it NEXT TO the button. Two
// conditions disable it; one of them (no targets picked) said nothing at all, and the other had its
// explanation pushed below the search-effort paragraph, where it reads as part of that paragraph
// rather than as the reason the button is dead.
describe('ItemActions — why Find the cheapest craft is unavailable', () => {
  const computeButton = () => screen.getByRole('button', { name: /Find the cheapest craft/i });

  async function toPlanMode(user: ReturnType<typeof userEvent.setup>) {
    await loaded();
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
  }

  it('names the missing precondition when no target is picked', async () => {
    await toPlanMode(userEvent.setup());
    expect(computeButton()).toBeDisabled();
    expect(screen.getByText(/Keep or add a modifier first/i)).toBeInTheDocument();
  });

  it('keeps the reason inside the button’s own block, not adrift below it', async () => {
    await toPlanMode(userEvent.setup());
    // The message must be reachable from the button without crossing unrelated copy — same parent.
    const reason = screen.getByText(/Keep or add a modifier first/i);
    expect(computeButton().parentElement).toBe(reason.parentElement);
  });

  it('enables the button once a target is chosen', async () => {
    const user = userEvent.setup();
    await toPlanMode(user);
    addTargetMod('Normal Prefix');
    expect(computeButton()).toBeEnabled();
    expect(screen.queryByText(/Keep or add a modifier first/i)).toBeNull();
  });
});

describe('ItemActions — search effort', () => {
  async function toPlanMode(user: ReturnType<typeof userEvent.setup>) {
    await loaded();
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
  }

  it('renders the effort picker on this tab', async () => {
    await toPlanMode(userEvent.setup());
    openOptions();
    const select = screen.getByLabelText(/How hard the solver should look/i);
    expect(select).toBeInTheDocument();
    // Every preset is offered, not just the current one.
    expect(within(select).getAllByRole('option').length).toBeGreaterThan(1);
  });

  // "I think it was like +15 minutes (didn't see because the timer goes away when finished)" — the
  // live timer lives on the progress bar, which unmounts the instant the solve lands, so the number was
  // unobservable at exactly the moment it mattered.
  it('reports how long the last solve took, after it has finished', async () => {
    const user = userEvent.setup();
    await toPlanMode(user);
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    await waitFor(() => expect(screen.getByText(/Last solve took/i)).toBeInTheDocument());
  });

  it('says how to wait less once the player cancels, and computes again that way in one press', async () => {
    const user = userEvent.setup();
    await toPlanMode(user);
    addTargetMod('Normal Prefix');
    fireEvent.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByRole('button', { name: 'Try at Quick' }));
    await screen.findByText('Average cost');
    expect(getEffort()).toBe('quick');
    const asked = mocks.optimizeItemMarkov.mock.calls.map((c) => (c as unknown[]).find((a) => typeof a === 'object' && a !== null && 'maxMillis' in a) as { maxMillis: number });
    expect(asked[asked.length - 1]!.maxMillis).toBeLessThanOrEqual(limitsFor('quick').maxMillis);
  });

  it('says what the current preset costs you', async () => {
    const user = userEvent.setup();
    await toPlanMode(user);
    // Behind the ⓘ beside the field's name (the text rule, 2026-12-15).
    openOptions();
    await user.click(screen.getByRole('button', { name: 'About search effort' }));
    expect(screen.getByRole('note', { name: 'About search effort' })).toHaveTextContent(/Raise it if a result says the search stopped early/);
  });
});

// The true-cost card is simply not rendered when the model declines, so half the panel vanished with
// no explanation — while the `reason` saying exactly why was computed, carried across the worker
// boundary, and shown to nobody. Reported as "I don't have graph anymore".
/**
 * Marking which mod a Desecration placed.
 *
 * The app cannot infer it: a bone flags whatever it applied, an ordinary mod as much as a carved one,
 * and a flagged ordinary mod looks exactly like an exalted one. It is also what stops the item being
 * desecrated again, so getting it wrong offers a move the game refuses.
 */
describe('ItemActions — the Desecration marker', () => {
  it('marks a mod, and only ever one at a time', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(builderButton('Normal Prefix'));
    await user.click(builderButton('Normal Suffix'));
    const prefix = () => itemBox('Normal Prefix', 'Placed by a Desecration');
    const suffix = () => itemBox('Normal Suffix', 'Placed by a Desecration');
    await user.click(prefix());
    expect(prefix()).toBeChecked();
    expect(suffix()).not.toBeChecked();
    // An item carries at most one, so marking the second must release the first rather than add to it.
    await user.click(suffix());
    expect(suffix()).toBeChecked();
    expect(prefix()).not.toBeChecked();
  });

  it('explains what the flag costs you once something is marked', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(builderButton('Normal Prefix'));
    await user.click(itemBox('Normal Prefix', 'Placed by a Desecration'));
    // A chip on the row, the rule behind its ⓘ (2026-12-15).
    expect(await screen.findByText('desecrated')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'About desecrated modifiers' }));
    expect(screen.getByRole('note', { name: 'About desecrated modifiers' })).toHaveTextContent(/won.t touch it\s+again/i);
  });
});

describe('ItemActions — when there is no average cost', () => {
  async function computeWith(markov: unknown) {
    mocks.optimizeItemMarkov.mockReturnValue(markov);
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
  }

  it('explains itself when the model declines the craft (feasible: false)', async () => {
    await computeWith(declinedMarkov);
    await waitFor(() => expect(screen.getByText(/No average cost for this craft/i)).toBeInTheDocument());
    expect(screen.getByText(/only handles Rare items/i)).toBeInTheDocument();
  });

  it('explains itself when the facade declines it first (applicable: false)', async () => {
    // The other shape. Keying the card on `!applicable` alone caught this one and missed the case it
    // was actually written for.
    await computeWith({ ...declinedMarkov, applicable: false, reason: 'a regular essence needs a Magic item' });
    await waitFor(() => expect(screen.getByText(/No average cost for this craft/i)).toBeInTheDocument());
  });

  it('says nothing extra when the model DID answer', async () => {
    await computeWith(okMarkov);
    await waitFor(() => expect(screen.getByText(/Last solve took/i)).toBeInTheDocument());
    expect(screen.queryByText(/No average cost/i)).toBeNull();
  });

  /**
   * A craft on the item in your stash never restarts, so it is solved push-forward only: value
   * iteration starts at 0 and CLIMBS, and stopping early leaves a floor. The Lab's from-white solve
   * leans the other way, so this side reads `bound` too rather than assuming its own direction.
   */
  it('renders an unfinished solve as “at least”', async () => {
    await computeWith({ ...okMarkov, converged: false, bound: 'lower' });
    expect(await screen.findByText(/^≥\s/, { selector: 'h3 ~ span' })).toBeInTheDocument();
    expect(screen.getByText('at least')).toBeInTheDocument();
  });

  it('renders one cut short with a whole plan in hand as “at most”, and never says it can be several times more', async () => {
    await computeWith({ ...okMarkov, converged: false, bound: 'upper' });
    expect(await screen.findByText(/^≤\s/, { selector: 'h3 ~ span' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Why at most' }));
    expect(screen.getByRole('note', { name: 'Why at most' })).toHaveTextContent('the real cost is at most this');
    expect(document.querySelector('[data-note="ceiling"]')).toHaveTextContent(/Raise Search effort/);
    expect(document.body).not.toHaveTextContent(/several times/);
  });
});

// Reported as: "I have always the most costly here that are in billions div, and the one true expected
// cost is one i could very much do." Measured on that craft the step routes read ~5,000,000x above the
// true cost, and handing them Perfect orbs (worth 1,116x) still leaves ~68,000x — the remainder is the
// model, not a gap. So once the policy has answered, they stop competing with it for attention.
describe('ItemActions — step routes defer to the true cost', () => {
  async function computeWith(markov: unknown) {
    mocks.optimizeItemMarkov.mockReturnValue(markov);
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    return user;
  }

  it('puts them on their own tab when the policy answered', async () => {
    await computeWith(okMarkov);
    await waitFor(() => expect(screen.getByRole('button', { name: /Fixed step lists/i })).toBeInTheDocument());
    // The best plan is on screen first.
    expect(screen.queryByText(/chance per run/i)).toBeNull();
  });

  it('opens them on demand, and goes back to the plan', async () => {
    const user = await computeWith(okMarkov);
    await waitFor(() => expect(screen.getByRole('button', { name: /Fixed step lists/i })).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Fixed step lists/i }));
    expect(screen.getByText(/chance per run/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Best plan/ }));
    expect(screen.queryByText(/chance per run/i)).toBeNull();
  });

  it('says why they read so much higher, rather than just hiding them', async () => {
    const user = await computeWith(okMarkov);
    await waitFor(() => expect(screen.getByRole('button', { name: /Fixed step lists/i })).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Fixed step lists/i }));
    const summary = screen.getByText(/takes whatever lands/).textContent ?? '';
    expect(summary).toMatch(/named/);
    expect(summary).toMatch(/takes whatever lands/);
    // …and it must not simply restate the paragraph above it.
    expect(summary).not.toMatch(/free replacement item/);
  });

  it('leaves them open when the policy did NOT answer — they are the only view then', async () => {
    // A Magic item or an essence target. Collapsing here would leave the panel with nothing in it.
    await computeWith(declinedMarkov);
    await waitFor(() => expect(screen.getByText(/chance per run/i)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Fixed step lists/i })).toBeNull();
  });
});

/**
 * SLOT ALTERNATIVES on the "I have an item" tab.
 *
 * This tab had its own copy of the target rules, worded differently and — in the dropdown — enforcing
 * only two of them. Both tabs now share `whyNotAdd`, so a mod refused here is refused there, for the
 * same stated reason.
 */
describe('ItemActions — a slot with alternatives', () => {
  async function toPlanMode(user: ReturnType<typeof userEvent.setup>) {
    await loaded();
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
  }
  const orAnother = async (user: ReturnType<typeof userEvent.setup>) => {
    openChoices('Normal Prefix');
    await user.click(screen.getByRole('button', { name: 'Or another modifier…' }));
  };

  it('offers "or" on a target, so the tab has the feature at all', async () => {
    const user = userEvent.setup();
    await toPlanMode(user);
    expect(screen.queryByRole('button', { name: /More choices for/i })).toBeNull();
    addTargetMod('Normal Prefix');
    openChoices('Normal Prefix');
    expect(screen.getByRole('button', { name: 'Or another modifier…' })).toBeInTheDocument();
  });

  it('groups the next pick into the slot, and says so while it waits', async () => {
    const user = userEvent.setup();
    await toPlanMode(user);
    addTargetMod('Normal Prefix');
    await orAnother(user);
    expect(screen.getByText('Pick one that would do as well as Normal Prefix.')).toBeInTheDocument();

    // A suffix cannot be an alternative to a prefix — the slot would be a prefix on one route and a
    // suffix on another, which makes the 3-per-side count meaningless. So none is offered.
    expect(screen.queryByRole('button', { name: /^Add Normal Suffix/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: /^Add Abyssal Mark/ })); // a prefix, different family
    expect(screen.getByText(/Any one of/i)).toBeInTheDocument();
    expect(screen.queryByText(/Pick one that would do as well/)).toBeNull();
  });

  it('ungroups when a slot drops back to one candidate', async () => {
    const user = userEvent.setup();
    await toPlanMode(user);
    addTargetMod('Normal Prefix');
    await orAnother(user);
    await user.click(screen.getByRole('button', { name: /^Add Abyssal Mark/ }));
    expect(screen.getByText(/Any one of/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Remove Abyssal Mark from the target/i }));
    expect(screen.queryByText(/Any one of/i)).toBeNull();
  });
});

// The list's words for a chance. Regression-guarded because the failure is silent and specific: a rounded
// "10 in 10" or "1 in 1" reads as a certainty right beside the percentage that says otherwise (chanceWords
// holds the words themselves, orbNames.test.ts). What a list does with them is held here.
describe('ItemActions — odds of one orb, the list', () => {
  const row = (label: string, prob: number, cost?: number, reason?: string): CurrencyAction => ({
    currency: 'annul', label, detail: 'd', prob, feasible: prob > 0,
    ...(cost === undefined ? {} : { cost }), ...(reason ? { reason } : {}),
  });

  it('says the chance in words and percent, never a certainty below one, and can’t-apply last with why', async () => {
    const user = userEvent.setup();
    mocks.currencyActions.mockReturnValue([row('Blocked orb', 0, 1, 'the suffix side is full'), row('Sure-ish orb', 0.99), row('Priced orb', 0.5, 2)]);
    await loaded();
    await user.click(screen.getByRole('button', { name: 'Odds of one orb' }));
    await user.click(builderButton('Normal Prefix'));
    await user.selectOptions(screen.getByLabelText(/Modifier to remove/i), 'np');
    const items = screen.getAllByRole('listitem').filter((li) => li.hasAttribute('data-orb'));
    expect(items.map((li) => li.getAttribute('data-orb'))).toEqual(['can', 'can', 'cannot']);
    expect(items[0]).toHaveTextContent('almost always');
    expect(items[0]).toHaveTextContent('99.00%');
    expect(items[0]).toHaveTextContent('no price');
    expect(items[0]!.textContent).not.toMatch(/(?<!almost )always/);
    expect(items[1]).toHaveTextContent('about 5 in 10');
    expect(items[1]).toHaveTextContent('2 ex per try');
    expect(items[2]).toHaveTextContent('Blocked orb: can’t apply, the suffix side is full');
  });
});

// ── What the item you hold is actually worth ─────────────────────────────────
// "I have four of the six, I just need two more" reads as two-thirds done. Measured on a 6-target T2
// Wand it is 4.4% (docs/validation.md, 2026-09-03), because cost is back-loaded: the last mod alone is
// 53% of the craft. The panel says it in currency, since counting mods invites the wrong conclusion.
describe('ItemActions — how far along your item really is', () => {
  const startNode = (present: string[], junk = 0) => ({
    key: 's', present, blocked: [], junkPrefixes: junk, junkSuffixes: 0, rarity: 'rare' as const,
    isStart: true, isGoal: false, depth: 2, expectedCost: 0, visitRate: 1,
  });
  /**
   * The panel's HEADING, not the phrase.
   *
   * ItemActions also names "Average cost" in the paragraph explaining why this tab reads
   * differently, so `getByText(/Average cost/i)` matches two elements and throws. It passed when
   * this file ran alone and failed in the full suite, which is the sort of order-dependence a loose
   * query buys you: assert on the role you actually mean.
   */
  const panelHeading = () => screen.getByRole('heading', { name: /Average cost/i });
  const withWorth = (over: Record<string, unknown>) =>
    ({ ...okMarkov, nodes: [startNode(['Normal Prefix'])], ...over });

  async function computeWith(markov: unknown) {
    mocks.optimizeItemMarkov.mockReturnValue(markov);
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
  }

  it('reports progress in currency, and warns that counting mods overstates it', async () => {
    await computeWith(withWorth({ expectedCost: 956, bareCost: 1000 }));
    // A fold, its key number on the line.
    fireEvent.click(await screen.findByRole('button', { name: 'How far along your item is 4.4% of the craft done' }));
    await waitFor(() => expect(screen.getByText(/has done 4\.4% of this craft/i)).toBeInTheDocument());
    expect(screen.getByText(/saves/).textContent).toMatch(/^· saves \S+/);
    // The warning is one tap away, behind the ⓘ beside the figure (2026-12-15).
    await userEvent.setup().click(screen.getByRole('button', { name: 'About how far along your item is' }));
    expect(screen.getByRole('note', { name: 'About how far along your item is' }))
      .toHaveTextContent(/Counting modifiers overstates how far along you are/i);
  });

  // A dirty item is worth LESS than a clean one — the junk has to come off, and an Annulment takes a
  // mod at random. Rendering that as a negative percentage would be nonsense.
  it('says plainly when the item is a liability rather than progress', async () => {
    await computeWith(withWorth({ expectedCost: 1200, bareCost: 1000, nodes: [startNode([], 2)] }));
    await waitFor(() => expect(screen.getByText(/behind a clean start/i)).toBeInTheDocument());
    expect(screen.queryByText(/has done .* of this craft/i)).toBeNull();
    // Worth a line of its own: not folded away.
    expect(screen.queryByRole('button', { name: /How far along your item is/ })).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Why your item is behind' }));
    expect(screen.getByRole('note', { name: 'Why your item is behind' })).toHaveTextContent(/an Annulment takes a modifier at random/);
  });

  // Both figures come from ONE solve. When it ran out of clock they are two floors on values still
  // climbing, so their difference bounds nothing — and a percentage would be pure invention.
  it('claims nothing when the solve did not converge', async () => {
    await computeWith(withWorth({ expectedCost: 956, bareCost: 1000, bound: 'lower', converged: false }));
    await waitFor(() => expect(panelHeading()).toBeInTheDocument());
    expect(screen.queryByText(/of this craft/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /How far along your item is/ })).toBeNull();
  });

  // A bare start IS the baseline. This is also what keeps the row off the Lab tab, where every craft
  // begins with nothing on the item.
  it('says nothing when there is nothing to compare', async () => {
    await computeWith(withWorth({ expectedCost: 1000, bareCost: 1000, nodes: [startNode([])] }));
    await waitFor(() => expect(panelHeading()).toBeInTheDocument());
    expect(screen.queryByText(/of this craft/i)).toBeNull();
    expect(screen.queryByText(/behind a clean start/i)).toBeNull();
  });

  it('says nothing for an item that can be bought again: it is worth its price at most', async () => {
    await computeWith(withWorth({ expectedCost: 956, bareCost: 1000, restartCost: 12, nodes: [startNode(['FamA'])] }));
    await waitFor(() => expect(panelHeading()).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /How far along your item is/ })).toBeNull();
  });

  it('says nothing when the baseline is absent', async () => {
    await computeWith(withWorth({ expectedCost: 956 }));
    await waitFor(() => expect(panelHeading()).toBeInTheDocument());
    expect(screen.queryByText(/of this craft/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /How far along your item is/ })).toBeNull();
  });

  /**
   * In the unit of the Average cost it sits under.
   *
   * The reported Sceptre's own figures: 725,254 ex expected — "1,733 div" at 418.4 — against 886,449.5
   * from an empty Magic base. Formatted alone, the 161,195.5 ex difference fitted under the chaos
   * ceiling and read "saves 3,321 chaos", one line below the div figure.
   */
  it('writes the saving in the unit of the cost above it', () => {
    render(<ItemWorth
      markov={withWorth({ expectedCost: 725_254, bareCost: 886_449.5 }) as never}
      rates={{ chaos: 48.54, divine: 418.4 }}
    />);
    expect(screen.getByText(/has done 18\.2% of this craft/i)).toBeInTheDocument();
    expect(screen.getByText('385 div')).toBeInTheDocument();
    expect(screen.queryByText(/chaos/)).toBeNull();
  });
});

// ── A step planner that declines says why ────────────────────────────────────
describe('ItemActions — a declined step planner says why', () => {
  /**
   * Reported on a Magic Sceptre with two Alloys to add: the model answered, and the routes panel under
   * it — opened by hand — said no route reached the target, "usually … more mods than fit, or a tier
   * gated above the item level". Neither was the cause. This tab passes that hint on every render,
   * and the hint used to outrank the planner's own reason, so a declined craft could never say why here.
   */
  it('shows the planner’s own reason under the routes, not the tab’s generic hint', async () => {
    mocks.optimizeItem.mockImplementation(() => { throw new Error('because of its shape'); });
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    await user.click(await screen.findByRole('button', { name: /Fixed step lists/i }));
    expect(await screen.findByText(/because of its shape/)).toBeInTheDocument();
    expect(screen.queryByText(/No step list reaches this target from your item/)).toBeNull();
    expect(screen.queryByText(/every path scored/i)).toBeNull();
  });
});

// ── What tier your mods are actually rolled at ───────────────────────────────
// Every held mod was recorded at tierDisplay 1 with no control to change it, so the app assumed your
// item carried the BEST roll of everything on it. `classifyStart` has always graded a held mod against
// the tier asked for — `present` at or above it, `blocked` below, and blocked means the mod must come
// OFF before the slot can be re-rolled — so the entire blocked branch was unreachable from the UI.
// Measured on a Wand wanting T1 `#% increased Chaos Damage`: 439,140 ex holding it at T1 against
// 501,850 ex at T8.
describe('ItemActions — the tier a held mod is rolled at', () => {
  const heldTierSelect = () => screen.getByLabelText(/Tier this mod is rolled at: Normal Prefix/i);

  it('is settable, and is what the solver is told', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(builderButton('Normal Prefix'));
    await user.selectOptions(heldTierSelect(), '3');
    // The control must READ from the item, not merely write to it. Pinning its `value` to 1 left this
    // whole test green — `selectOptions` still fires the change, so only the displayed tier was wrong,
    // and the one place a player checks what they told the app is the box itself.
    expect(heldTierSelect()).toHaveValue('3');
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
    addTargetMod('Normal Suffix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    await waitFor(() => expect(mocks.optimizeItem).toHaveBeenCalled());
    const [, item] = mocks.optimizeItem.mock.calls.at(-1)!;
    expect(item.prefixes).toEqual([{ modId: 'np', tierDisplay: 3 }]);
  });

  it('defaults to the best roll, which is what the app already assumed', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(builderButton('Normal Prefix'));
    expect(heldTierSelect()).toHaveValue('1');
  });
});

// ── A target row says which of three things it is, and says it loudly ────────
// The row showed "already have" keyed on the mod id ALONE. A mod held below the tier you want is worse
// than one you do not have — the slot and family are occupied and the bad roll has to be stripped —
// and it rendered green. Reported again once the three states existed but sat in a 10px badge on the
// right edge: "do something that we see more, maybe a separation or make it more visible".
describe('ItemActions — have it, have it too low, or need it', () => {
  const rowState = (container: HTMLElement) => container.querySelector('[data-state]')!.getAttribute('data-state');
  const toTarget = async (user: ReturnType<typeof userEvent.setup>, heldTier?: string) => {
    await loaded();
    await user.click(builderButton('Normal Prefix'));
    if (heldTier) await user.selectOptions(screen.getByLabelText(/Tier this mod is rolled at/i), heldTier);
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
    addTargetMod('Normal Prefix');
  };
  it('says "on your item" only when the roll is good enough', async () => {
    const user = userEvent.setup();
    await toTarget(user, '1'); // held T1, target defaults to T1
    expect(screen.getByText('on your item')).toBeInTheDocument();
    expect(screen.queryByText(/needs a better tier/)).toBeNull();
  });

  it('says the roll must be re-rolled when it is below the tier you asked for', async () => {
    const user = userEvent.setup();
    await toTarget(user, '3'); // held T3, target still T1
    expect(screen.getByText('needs a better tier than yours')).toBeInTheDocument();
    expect(screen.queryByText('on your item')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Why a better tier for Normal Prefix' }));
    expect(screen.getByRole('note', { name: 'Why a better tier for Normal Prefix' })).toHaveTextContent(/Your item has this at tier 3/);
  });

  // A better roll than you asked for still satisfies "this tier or better".
  it('accepts a roll better than the target', async () => {
    const user = userEvent.setup();
    await toTarget(user, '1');
    await user.selectOptions(screen.getByLabelText(/Target tier for Normal Prefix/i), '3');
    expect(screen.getByText('on your item')).toBeInTheDocument();
  });

  // The half the report was actually about: telling a mod you will be ADDING from one already there.
  it('marks a target that is not on the item at all as one to add', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
    addTargetMod('Normal Prefix');
    expect(document.querySelector('[data-state]')).toHaveAttribute('data-state', 'add');
    expect(screen.queryByText('on your item')).toBeNull();
  });

  // The row's tint is the signal that survives a glance, so it has to agree with the chip.
  it('marks the row to match, so the state survives a glance', async () => {
    const user = userEvent.setup();
    const { container } = await loaded();
    await user.click(builderButton('Normal Prefix'));
    await user.selectOptions(screen.getByLabelText(/Tier this mod is rolled at/i), '3');
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
    addTargetMod('Normal Prefix');
    expect(rowState(container)).toBe('reroll');
    // Ask for the tier you actually hold and the same row turns green.
    await user.selectOptions(screen.getByLabelText(/Target tier for Normal Prefix/i), '3');
    expect(rowState(container)).toBe('have');
  });

  // Counted by SLOT, not by target: alternatives are one position on the item, filled by whichever
  // lands, so three candidates for one slot must not read as three mods you need.
  it('tallies the slots above the list so the shape is readable before the rows are', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(builderButton('Normal Prefix'));
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
    addTargetMod('Normal Prefix');
    addTargetMod('Normal Suffix');
    expect(screen.getByText(/2 modifiers:/)).toHaveTextContent('2 modifiers: 1 already on your item · 1 to add');
  });
});

// ── Several fractured modifiers on an item ───────────────────────────────────
// A Fracturing Orb locks one, a Forgemark reveal fractures every mark at once: the builder takes as many as
// the item really has. A second mark cleared the first until 2026-12-22, so an essence-cycle item (two on a
// side) could not be entered.
describe('ItemActions — an item can hold several fractured mods', () => {
  const lock = (modifier: string) => itemBox(modifier, 'Fractured (locked on the item)');

  it('marking a second keeps the first', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(builderButton('Normal Prefix'));
    await user.click(builderButton('Normal Suffix'));
    await user.click(lock('Normal Prefix'));
    expect(lock('Normal Prefix')).toBeChecked();

    await user.click(lock('Normal Suffix'));
    expect(lock('Normal Suffix')).toBeChecked();
    expect(lock('Normal Prefix')).toBeChecked();
  });

  it('still lets you unmark the one you have', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(builderButton('Normal Prefix'));
    await user.click(lock('Normal Prefix'));
    await user.click(lock('Normal Prefix'));
    expect(lock('Normal Prefix')).not.toBeChecked();
  });

  it('says to mark every one the item has', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(builderButton('Normal Prefix'));
    await user.click(lock('Normal Prefix'));
    expect(screen.getByText('fractured')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'About fractured mods' }));
    expect(screen.getByRole('note', { name: 'About fractured mods' })).toHaveTextContent(/Mark every one your item has/i);
  });
});

// ── "Copy my current mods" copies the tier too ───────────────────────────────
// It copied every mod at `tiers.length` — the WORST tier, meaning "any tier or better". That was the
// only honest option while a held mod had no tier of its own; now that the builder carries the real
// one, claiming the worst understates the item you are holding.
describe('ItemActions — copying the item to the target', () => {
  it('keeps one at the tier it is actually rolled at', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(builderButton('Normal Prefix'));
    await user.selectOptions(screen.getByLabelText(/Tier this mod is rolled at/i), '2');
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
    await user.click(screen.getByRole('button', { name: 'Keep Normal Prefix' }));
    // T2 held -> T2 wanted, so the row reads as satisfied rather than as something to re-roll.
    expect(screen.getByLabelText(/Target tier for Normal Prefix/i)).toHaveValue('2');
    expect(screen.getByText('on your item')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Keep Normal Prefix' })).toBeNull();
  });

  it('keeps them all in one press while nothing is asked for yet', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(builderButton('Normal Prefix'));
    await user.click(builderButton('Normal Suffix'));
    await user.selectOptions(screen.getByLabelText(/Tier this mod is rolled at: Normal Suffix/i), '3');
    await user.click(screen.getByRole('button', { name: 'Keep all' }));
    expect(screen.getByLabelText(/Target tier for Normal Suffix/i)).toHaveValue('3');
    expect(screen.getAllByText('on your item')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /^Keep/ })).toBeNull();
  });
});

/** The maintainer's call (2026-12-23): both ways to enter an item, and what it should become, with no press. */
describe('an empty tab', () => {
  it('shows the paste box, the by-hand controls and the target at once', async () => {
    render(<ItemActions />);
    expect(await screen.findByRole('heading', { name: 'Or build it by hand' })).toBeVisible();
    expect(screen.getByRole('button', { name: /apply a test import/i })).toBeVisible(); // the paste box, mocked
    expect(screen.getByRole('combobox', { name: 'Rarity' })).toBeVisible();
    expect(screen.getByRole('button', { name: /^Prefix 0 of 3 on your item$/ })).toBeVisible();
    expect(screen.getByRole('heading', { name: /What it should become/ })).toBeVisible();
  });
});

/**
 * An import names a base as well as modifiers, and the base is usually NOT the one on screen.
 *
 * This is a REGRESSION test with a shipped bug behind it: the tab cleared itself from an effect
 * watching `baseId`, so an imported item whose base differed from the one on screen arrived with
 * every modifier stripped — which was nearly every paste, since the tab defaults to Wands.
 */
describe('applying an imported item', () => {
  it('keeps the modifiers when the import also changes the base', async () => {
    const user = userEvent.setup();
    render(<ItemActions />);
    await screen.findByRole('button', { name: /apply a test import/i });
    await user.click(screen.getByRole('button', { name: /apply a test import/i }));

    // Asserted through the REMOVE control, which exists only for a mod that is on the item — the mod's
    // text alone also appears in the "add" columns, so a text query would pass without the import.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Remove Normal Prefix from your item/i })).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /Remove Normal Suffix from your item/i })).toBeInTheDocument();
  });
});

/**
 * The Lab tab has had a Reset since it shipped; this one never did, so starting over meant removing
 * six modifiers one at a time.
 */
describe('Reset', () => {
  const resetBtn = () => screen.getByRole('button', { name: /^Reset$/ });

  it('is offered but inert while there is nothing to clear', async () => {
    await loaded();
    openOptions();
    expect(resetBtn()).toBeDisabled();
  });

  it('clears the item and the target, and keeps the base and item level', async () => {
    const user = userEvent.setup();
    render(<ItemActions />);
    await screen.findByRole('button', { name: /apply a test import/i });
    await user.click(screen.getByRole('button', { name: /apply a test import/i }));
    await screen.findByRole('button', { name: /Remove Normal Prefix from your item/i });
    openOptions();

    await user.click(resetBtn());

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Remove Normal Prefix from your item/i })).toBeNull();
    });
    expect(screen.queryByRole('button', { name: /Remove Normal Suffix from your item/i })).toBeNull();
    // Kept: the base the import chose, and its item level. Clearing those would make Reset a
    // different button from the Lab's, which keeps them too.
    expect(screen.getByRole('combobox', { name: /Variant/i })).toHaveValue('Staves');
    expect(screen.getByDisplayValue('77')).toBeInTheDocument();
  });
});

/**
 * An unsettled floor is not an estimate, and the tab used to say it was.
 *
 * The old copy ended "which is itself the answer: on this target, it isn't close" — presenting a
 * number the solver had not settled as informative, with nothing to do about it. Measured on a
 * four-target Wand craft with three prefixes, Standard's floor is 5.08e6 against a settled 2.33e7,
 * and it settles at ~2.3M sweeps (~262s), which Exhaustive allows and Standard does not.
 */
describe('a true cost that did not settle', () => {
  const lowerBound = {
    applicable: true, feasible: true, expectedCost: 5.08e6, converged: false,
    bound: 'lower' as const, assumedOdds: false, nodes: [], edges: [],
  };

  it('says the floor can be several times the truth, and points at Search effort', async () => {
    const user = userEvent.setup();
    mocks.optimizeItemMarkov.mockReturnValue(lowerBound);
    mocks.optimizeItem.mockReturnValue(okFrontier);
    render(<ItemActions />);
    await screen.findByRole('button', { name: /apply a test import/i });
    await user.click(screen.getByRole('button', { name: /apply a test import/i }));
    await user.click(await screen.findByRole('button', { name: 'Finish this item' }));
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: 'Find the cheapest craft' }));

    await screen.findByRole('button', { name: 'Why at least' });
    const warn = document.querySelector('[data-note="floor"]')!;
    expect(screen.getByText('at least')).toBeInTheDocument();
    expect(warn.textContent).toMatch(/The cost can be several times this/);
    expect(warn.textContent).toMatch(/Raise Search effort/);
    // The claim that was removed: an unsettled number presented as the answer.
    expect(warn.textContent).not.toMatch(/itself the answer/);
    await user.click(screen.getByRole('button', { name: 'Why at least' }));
    expect(screen.getByRole('note', { name: 'Why at least' }))
      .toHaveTextContent('The solver stopped before this number settled, so the real cost is at least this and can be several times it.');
  });

  it('says the craft is too big where it was memory that ran out, and not to look for longer', async () => {
    const user = userEvent.setup();
    mocks.optimizeItemMarkov.mockReturnValue({ ...lowerBound, bound: 'upper' as const, outOfRoom: true });
    mocks.optimizeItem.mockReturnValue(okFrontier);
    render(<ItemActions />);
    await user.click(await screen.findByRole('button', { name: /apply a test import/i }));
    await user.click(await screen.findByRole('button', { name: 'Finish this item' }));
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: 'Find the cheapest craft' }));
    await screen.findByRole('button', { name: 'Why at most' });
    expect(document.querySelector('[data-note="ceiling"]')!.textContent).toBe(
      'This craft needs more memory than the browser gives a page. With one modifier less it may settle.');
  });
});

describe('ItemActions — playing the plan out', () => {
  it('solves the item on screen again, played out, and shows what a craft can cost', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole('button', { name: /Finish this item/i }));
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    const play = await screen.findByRole('button', { name: 'Play it out' });
    // The craft from scratch is asked for in the background, after the answer: let it come first.
    await waitFor(() => expect((mocks.optimizeItemMarkov.mock.calls.at(-1)![1] as { rarity: string }).rarity).toBe('normal'));
    const held = mocks.optimizeItemMarkov.mock.calls.filter((c) => (c[1] as { rarity: string }).rarity !== 'normal').at(-1)!;
    const before = mocks.optimizeItemMarkov.mock.calls.length;
    mocks.optimizeItemMarkov.mockReturnValue({
      ...okMarkov,
      replay: {
        runs: 2_000, seen: [], meanCost: 5, stdErr: 0.1, movesPerCraft: {}, spendByMove: [],
        costPercentiles: Array.from({ length: 101 }, (_, p) => p / 10),
      },
    });
    await user.click(play);
    await waitFor(() => expect(mocks.optimizeItemMarkov.mock.calls.length).toBe(before + 1));
    const [, heldItem, wanted, opts] = mocks.optimizeItemMarkov.mock.calls.at(-1) as unknown[];
    expect(opts).toMatchObject({ replay: { watch: [], maxMillis: 4_000 } });
    expect(held.slice(1, 3)).toEqual([heldItem, wanted]);
    // Your item never starts over, so no base is added: the spread is finishing it alone.
    expect(await screen.findByText(/^of the time, have about/)).toHaveTextContent('have about 8 ex ready.');
    await user.click(screen.getByRole('button', { name: 'Show the spread' }));
    expect(screen.getByText(/luckiest/)).toHaveTextContent('The luckiest 1 in 10 costs under 1 ex; the unluckiest 1 in 10 more than 9 ex.');
    mocks.optimizeItemMarkov.mockReturnValue(okMarkov);
  });
});

/**
 * The Item tab under its true cost: when the base's weights are estimates (the data tags them), the card says so.
 * docs/copy-audit.md rows 124-127; the sentences themselves are held in EstimatedOddsNote.test.tsx.
 */
describe('ItemActions — odds on a base whose weights are estimated', () => {
  async function planOn(user: ReturnType<typeof userEvent.setup>, importFirst: boolean) {
    render(<ItemActions />);
    await screen.findByRole('button', { name: /apply a test import/i });
    if (importFirst) await user.click(screen.getByRole('button', { name: /apply a test import/i }));
    await user.click(await screen.findByRole('button', { name: 'Finish this item' }));
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: 'Find the cheapest craft' }));
    await screen.findByRole('heading', { name: /Average cost/i });
  }

  it('says the odds are estimated, in the true-cost card, and not that they are exact', async () => {
    const user = userEvent.setup();
    await planOn(user, true);
    const card = screen.getByRole('heading', { name: /Average cost/i }).closest('.bg-card') as HTMLElement;
    // A chip beside the figure; the sentence is behind its ⓘ.
    expect(card.querySelector('[data-note="estimated-odds"]')).toHaveTextContent('odds estimated');
    await user.click(within(card).getByRole('button', { name: 'About these odds' }));
    expect(screen.getByRole('note', { name: 'About these odds' })).toHaveTextContent(
      'Odds on this base are estimated: poe2db has not published every 9.9.9 weight for it yet.',
    );
  });

  it('says nothing of the kind on a base the data does not tag', async () => {
    const user = userEvent.setup();
    await planOn(user, false);
    expect(document.querySelector('[data-note="estimated-odds"]')).toBeNull();
  });
});

describe('ItemActions — an answer the item has moved on from', () => {
  // Until 2026-12-22 the item level and a target's tier changed under an answer that said nothing.
  it('keeps the answer and marks it, for an edit to the item as for one to the target', async () => {
    const user = userEvent.setup();
    await loaded();
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    await screen.findByText(/Last solve took/);
    const mark = () => screen.queryByText('for your previous choices');
    expect(mark()).toBeNull();
    await user.selectOptions(screen.getByLabelText(/Target tier for Normal Prefix/i), '3');
    expect(mark()).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/Target tier for Normal Prefix/i), '1');
    expect(mark()).toBeNull();
    await user.click(builderButton('Carved Cast Speed'));
    expect(mark()).toBeInTheDocument();
  });
});

describe('ItemActions — what is behind Options and the folds', () => {
  // The hook has had "Must end as a Rare" since the Plan tab got it; this tab never drew the box.
  it('offers "Must end as a Rare" on a Magic item whose target fits one, and says it is on', async () => {
    const user = userEvent.setup();
    await loaded();
    await user.selectOptions(screen.getByRole('combobox', { name: /Rarity/i }), 'magic');
    addTargetMod('Normal Prefix');
    openOptions();
    await user.click(screen.getByRole('checkbox', { name: 'Must end as a Rare' }));
    expect(screen.getByRole('button', { name: /^Options/ })).toHaveTextContent('must be a Rare');
  });

  it('copies a link to the item and what it should become', async () => {
    const user = userEvent.setup();
    await loaded();
    openOptions();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeDisabled();
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(async () => expect(await navigator.clipboard.readText()).toContain('?s='));
  });

  it('keeps buying instead behind one line', async () => {
    const user = userEvent.setup();
    await loaded();
    addTargetMod('Normal Prefix');
    await user.click(screen.getByRole('button', { name: /Find the cheapest craft/i }));
    const fold = await screen.findByRole('button', { name: /^What to buy instead/ });
    expect(screen.queryByText(/Or buy it already made/)).toBeNull();
    await user.click(fold);
    expect(screen.getByText(/Or buy it already made/)).toBeInTheDocument();
  });
});
