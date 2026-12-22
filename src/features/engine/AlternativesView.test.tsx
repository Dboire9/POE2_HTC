import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AlternativesView from './AlternativesView';
import { modWords } from '../../lib/modWords';
import { alternatives } from '../../lib/engine';
import { loadPatch } from '../../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../../packages/optimizer/src/loadPrices.ts';

// Rendered from REAL engine output on the shipped 0.5.0 snapshot rather than a hand-made fixture — a
// stub would happily render a shape the engine never actually produces.
const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const hard = [
  { modId: 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon', tierDisplay: 1 },
  { modId: 'Wands/IncreasedMana', tierDisplay: 1 },
  { modId: 'Wands/WeaponSpellDamage', tierDisplay: 1 },
];
const alts = alternatives(eng, 'Wands', 82, hard, 30);
/** Past the first few rows, the rest wait behind "Show all N". */
const showAll = (): void => { fireEvent.click(screen.getByRole('button', { name: `Show all ${alts.rows.length}` })); };

describe('AlternativesView', () => {
  it('renders a row per alternative, headed by the budget', () => {
    render(<AlternativesView alts={alts} budget={30} />);
    expect(screen.getByText(/Closest crafts for 30 ex/i)).toBeInTheDocument();
    // The first three and the best fit (the last) until asked for.
    expect(screen.getAllByRole('button', { name: 'Show the steps' })).toHaveLength(4);
    expect(screen.getByText('best fit')).toBeInTheDocument();
    showAll();
    expect(screen.getAllByRole('button', { name: 'Show the steps' })).toHaveLength(alts.rows.length);
  });

  it('says the odds are one run\'s on an item that can\'t be bought again, and only there', () => {
    const { rerender } = render(<AlternativesView alts={alts} budget={30} />);
    expect(screen.queryByText('one run')).toBeNull();
    rerender(<AlternativesView alts={alts} budget={30} held />);
    expect(screen.getByText('one run')).toBeInTheDocument();
  });

  it('marks the exact target and the best fit, and shows the odds of each', () => {
    render(<AlternativesView alts={alts} budget={30} />);
    showAll();
    expect(screen.getByText('your target')).toBeInTheDocument();
    expect(screen.getByText('best fit')).toBeInTheDocument();
    // Every row states its chance inside the budget.
    expect(screen.getAllByText('chance within 30 ex')).toHaveLength(alts.rows.length);
  });

  it('shows the mods you keep, with their tier and roll range', () => {
    render(<AlternativesView alts={alts} budget={30} />);
    showAll();
    // Row 0 is the exact target: all three mods at T1, each labelled with its range.
    expect(screen.getAllByText('maximum Mana, best tier (150–164)').length).toBeGreaterThan(0);
  });

  it('says in words what a row gives up, a dropped modifier by name', () => {
    const dropped = alts.rows.find((r) => r.dropped > 0);
    expect(dropped, 'a 30ex budget forces a drop somewhere on this frontier').toBeDefined();
    render(<AlternativesView alts={alts} budget={30} />);
    showAll();
    const name = modWords(dropped!.slots.find((s) => s.kind === 'dropped')!.text);
    expect(screen.getAllByText(/^You give up: /).some((e) => e.textContent.includes(`no ${name}`))).toBe(true);
    // …and the dropped one is not listed among what is on the item.
    const card = screen.getAllByRole('listitem').find((li) => li.textContent.includes(`no ${name}`))!;
    expect(within(card).getByRole('list', { name: 'What is on it' }).textContent).not.toContain(name);
  });

  it('says a swap, a lower tier, and what one run saves against your target', () => {
    const target = {
      ...alts.rows[0]!, isTarget: true, dropped: 0, swapped: 0, plan: { ...alts.rows[0]!.plan, perAttempt: 100 },
      slots: [
        { kind: 'kept' as const, text: '+# to maximum Mana', tierDisplay: 1, tierLabel: 'T1 · 150–164' },
        { kind: 'kept' as const, text: '+# to Intelligence', tierDisplay: 1, tierLabel: 'T1 · 1–2' },
      ],
    };
    const near = {
      ...target, isTarget: false, swapped: 1, plan: { ...target.plan, perAttempt: 60 },
      slots: [
        { kind: 'kept' as const, text: '+# to maximum Mana', tierDisplay: 3, tierLabel: 'T3 · 100–114' },
        { kind: 'swapped' as const, text: '+# to Dexterity', fromText: '+# to Intelligence', tierDisplay: 1, tierLabel: 'T1 · 1–2' },
      ],
    };
    render(<AlternativesView alts={{ ...alts, rows: [target, near] }} budget={30} />);
    expect(screen.getByText('You give up: maximum Mana at tier 3 or better, not best tier; Dexterity instead of Intelligence')).toBeInTheDocument();
    expect(screen.getByText(/40 ex less than your target/)).toBeInTheDocument();
  });

  it('reveals the plan steps on demand', async () => {
    const user = userEvent.setup();
    render(<AlternativesView alts={alts} budget={30} />);
    expect(screen.queryByText(/Transmut/)).not.toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Show the steps' })[0]!);
    expect(screen.getByText(/One clean run lands/)).toBeInTheDocument();
    expect(screen.getAllByText(/Transmut|Exalted|Chaos|Alchemy|Regal|Augment/).length).toBeGreaterThan(0);
  });

  it('flags a capped search instead of implying the list is exhaustive', () => {
    render(<AlternativesView alts={{ ...alts, truncated: true }} budget={30} />);
    expect(screen.getByText('stopped early')).toBeInTheDocument();
    // What it means was a `title` only; it is an ⓘ now, which a tap opens.
    fireEvent.click(screen.getByRole('button', { name: 'Why the search stopped early' }));
    expect(screen.getByRole('note', { name: 'Why the search stopped early' })).toHaveTextContent(/the middle is sampled/);
  });

  it('shows no such chip on a search that ran to the end', () => {
    render(<AlternativesView alts={{ ...alts, truncated: false }} budget={30} />);
    expect(screen.queryByText('stopped early')).toBeNull();
  });

  it('shows a bracket, not a point, when the odds are not exact', () => {
    const row = { ...alts.rows[0]!, exact: false, inBudget: 0.2, inBudgetMax: 0.5 };
    render(<AlternativesView alts={{ ...alts, rows: [row] }} budget={30} />);
    expect(screen.getByText('about 1 in 5 to about 5 in 10')).toBeInTheDocument();
  });

  // (The old test here asserted `toBeEmptyDOMElement()` — it pinned the silent-disappearance bug as if
  // it were intended behaviour. Replaced by the empty-frontier suite below.)
});

// The panel used to `return null` on an empty frontier, so it silently wasn't there — indistinguishable
// from a crash. Two things are pinned: that it renders something, and that what it renders is TRUE.
describe('AlternativesView — the empty frontier', () => {
  const empty = { rows: [], nodesEvaluated: 12, truncated: false };

  it('says something instead of vanishing', () => {
    const { container } = render(<AlternativesView alts={empty} budget={5} />);
    expect(container.textContent?.trim()).not.toBe('');
    expect(screen.getByText(/No craftable alternative found/i)).toBeInTheDocument();
  });

  // The reason matters. Row 0 is the exact target and enters the frontier with bestP = -Infinity, so it
  // survives at ANY odds — verified below at a budget of 0.0001 ex. An empty frontier therefore cannot
  // mean "nothing fits the budget", and saying so would be exactly the plausible-but-wrong explanation
  // this codebase keeps having to delete (docs/copy-audit.md).
  it('does not blame the budget', () => {
    const { container } = render(<AlternativesView alts={empty} budget={5} />);
    const text = (container.textContent ?? '').replace(/\s+/g, ' ');
    expect(text).toMatch(/isn’t about the 5 ex/i);
    expect(text).not.toMatch(/nothing fits|too low|raise your budget|afford/i);
    // …nor behind its ⓘ.
    fireEvent.click(screen.getByRole('button', { name: 'Why no alternative' }));
    expect(screen.getByRole('note', { name: 'Why no alternative' }).textContent).not.toMatch(/nothing fits|too low|raise your budget|afford/i);
  });

  it('and does not claim the craft is impossible', () => {
    const { container } = render(<AlternativesView alts={empty} budget={5} />);
    expect(container.textContent ?? '').not.toMatch(/is impossible/i);
    fireEvent.click(screen.getByRole('button', { name: 'Why no alternative' }));
    const text = (screen.getByRole('note', { name: 'Why no alternative' }).textContent ?? '').replace(/\s+/g, ' ');
    expect(text).not.toMatch(/is impossible/i);
    expect(text).toMatch(/route the planner doesn’t explore/i);
  });

  // The claim the message above rests on, checked against the real engine rather than assumed.
  it('a budget far too small still yields the exact-target row, never an empty frontier', () => {
    const broke = alternatives(eng, 'Wands', 82, hard, 0.0001);
    expect(broke.rows.length).toBeGreaterThan(0);
    expect(broke.rows[0]!.isTarget).toBe(true);
    expect(broke.rows[0]!.inBudget).toBe(0);
  });
});

// ── The rows carry the same two figures as the plan cards ────────────────────
// This footer used to read "≈ N attempts · X expected". Both were retired from the cards for reasons
// that apply here unchanged: `expected` prices binning the item and buying a fresh base after every
// miss (a policy Average cost already beats), and the attempt count was exactly `1/p` — the
// chance beside it, restated.
describe('AlternativesView — what an expanded plan may claim', () => {
  const rates = { chaos: 33.39, divine: 364.2 };

  it('says what one clean run does, and no free-restart total', async () => {
    const user = userEvent.setup();
    render(<AlternativesView alts={alts} budget={30} />);
    await user.click(screen.getAllByRole('button', { name: 'Show the steps' })[0]!);
    expect(screen.getByText(/One clean run lands/)).toBeInTheDocument();
    expect(screen.queryByText(/expected/)).toBeNull();
    expect(screen.queryByText(/attempts/)).toBeNull();
  });

  // "One unit per QUANTITY, not per view" — FrontierView's bug, living on in this panel's `pickUnit`
  // call. A single long-shot row's `expected` (astronomical by construction, it divides by a ~1e-9
  // chance) dragged the whole panel into divine, and the budget the user typed as "500" read back at
  // them as "1.4 div". The max is now over the costs that actually render.
  it('does not re-denominate the budget because some row had an astronomical total', () => {
    const astronomical = {
      ...alts,
      rows: alts.rows.map((r) => ({ ...r, plan: { ...r.plan, expected: 1e12, perAttempt: 12 } })),
    };
    render(<AlternativesView alts={astronomical} budget={500} rates={rates} />);
    expect(screen.getByText(/Closest crafts for 500 ex/i)).toBeInTheDocument();
    expect(screen.queryByText(/Closest crafts for .* div/i)).toBeNull();
  });
});
