import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import UserGuide, { QUOTED_UI } from './UserGuide';
import { getWorkspace, setWorkspace } from '../../lib/workspace';

const onTab = (mode: 'plan' | 'item') => { setWorkspace({ ...getWorkspace(), mode }); };

/** Open the panel and every fold in it, and hand back everything it says, as one string. */
async function openPanel(): Promise<string> {
  const user = userEvent.setup();
  const { container } = render(<UserGuide />);
  await user.click(screen.getByRole('button', { name: /How to use this/i }));
  for (const fold of screen.getAllByRole('button', { expanded: false })) await user.click(fold);
  return container.textContent ?? '';
}

const SRC = resolve(__dirname, '../..');

describe('the guide disclosure', () => {
  it('is collapsed on arrival, so it costs a first-time visitor one line', () => {
    render(<UserGuide />);
    const toggle = screen.getByRole('button', { name: /How to use this/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // None of the body copy is on the page until asked for.
    expect(screen.queryByText(/start to finish/i)).not.toBeInTheDocument();
  });

  it('opens on click and closes again', async () => {
    const user = userEvent.setup();
    render(<UserGuide />);
    const toggle = screen.getByRole('button', { name: /How to use this/i });

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/start to finish/i)).toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/start to finish/i)).not.toBeInTheDocument();
  });

  it('offers a way through to the full guide', async () => {
    const user = userEvent.setup();
    render(<UserGuide />);
    await user.click(screen.getByRole('button', { name: /How to use this/i }));
    expect(screen.getByRole('button', { name: /Read the full guide/i })).toBeInTheDocument();
  });
});

/**
 * The panel QUOTES the app: it names tabs and figures by their on-screen labels so a reader can match
 * what it says to what they see. That makes it the one piece of copy here that a rename can falsify —
 * change a tab's label and this panel starts describing a screen that no longer exists, silently.
 *
 * `docs/copy-audit.md` exists because a plausible-but-wrong explanation is worse than none. This is
 * that idea enforced by a test rather than by an inventory someone has to remember to re-read.
 */
describe('every string the panel quotes is still on screen somewhere', () => {
  // Where each quoted label is actually rendered. A rename moves the string out of this file and the
  // assertion fails, naming the label that drifted.
  // `find` overrides what to search for, and exists because a bare word is a weak guard: `Quick`
  // appears four times in searchEffort.ts and only ONE of them is the label a player reads. Renaming
  // that label would leave the comments matching and the test green, which is the failure this map
  // is supposed to catch.
  const RENDERED_IN: Record<(typeof QUOTED_UI)[number], { file: string; find?: string }> = {
    'Plan from scratch': { file: 'features/engine/ModeTabs.tsx' },
    'I have an item': { file: 'features/engine/ModeTabs.tsx' },
    'Change': { file: 'features/engine/LabSetup.tsx', find: '>\n            Change\n' },
    'Variant': { file: 'features/engine/BaseSelect.tsx' },
    'Item level': { file: 'features/engine/LevelInput.tsx' },
    'Rarity': { file: 'features/engine/YourItemCard.tsx' },
    'Find the cheapest craft': { file: 'features/engine/LabSetup.tsx' },
    'Next move': { file: 'features/engine/RouteSteps.tsx', find: 'aria-label="Next move"' },
    'Craft along': { file: 'features/engine/CraftAlong.tsx', find: '>Craft along</Button>' },
    'Average cost': { file: 'features/engine/TrueCostCard.tsx' },
    'Show the spread': { file: 'features/engine/CostSpread.tsx' },
    'The steps': { file: 'features/engine/RouteSteps.tsx', find: '>The steps</h4>' },
    'On a miss': { file: 'features/engine/RouteSteps.tsx', find: '`On a miss: ' },
    'Finish this item': { file: 'features/engine/ItemActions.tsx' },
    'Odds of one orb': { file: 'features/engine/ItemActions.tsx' },
    'Keep': { file: 'features/engine/ItemFullPlan.tsx', find: '>Keep</span>' },
    'Fractured (locked on the item)': { file: 'features/engine/YourItemCard.tsx', find: '<span>Fractured (locked on the item)</span>' },
    'Placed by a Desecration': { file: 'features/engine/YourItemCard.tsx', find: '<span>Placed by a Desecration</span>' },
    'What to buy instead': { file: 'features/engine/ItemResults.tsx', find: 'title="What to buy instead"' },
    'How far along your item is': { file: 'features/engine/ItemResults.tsx', find: 'title="How far along your item is"' },
    'Already fractured on my base': { file: 'features/engine/LabTargets.tsx', find: '<span>Already fractured on my base</span>' },
    'Must have (for the budget)': { file: 'features/engine/LabTargets.tsx', find: '<span>Must have (for the budget)</span>' },
    'Or another modifier…': { file: 'features/engine/LabTargets.tsx' },
    'Options': { file: 'features/engine/LabOptions.tsx', find: 'title="Options"' },
    'Must end as a Rare': { file: 'features/engine/RareOnlyBox.tsx', find: '>Must end as a Rare</label>' },
    'More about this craft': { file: 'features/engine/TrueCostCard.tsx', find: '>More about this craft</h4>' },
    'Buy a head start': { file: 'features/engine/LabResults.tsx', find: 'title="Buy a head start"' },
    'Sell it': { file: 'features/engine/LabResults.tsx', find: 'title="Sell it"' },
    'Check my method': { file: 'features/engine/LabResults.tsx', find: 'title="Check my method"' },
    'Every situation': { file: 'features/engine/TrueCostCard.tsx', find: "name: 'Every situation'" },
    'Fixed step lists': { file: 'features/engine/TrueCostCard.tsx', find: "name: 'Fixed step lists'" },
    'Best plan': { file: 'features/engine/TrueCostCard.tsx', find: "name: 'Best plan'" },
    'Search effort': { file: 'features/engine/SearchEffort.tsx' },
    'Quick': { file: 'lib/searchEffort.ts', find: "label: 'Quick'" },
    'Standard': { file: 'lib/searchEffort.ts', find: "label: 'Standard'" },
    'Exhaustive': { file: 'lib/searchEffort.ts', find: "label: 'Exhaustive'" },
    'Feedback and links': { file: 'components/HeaderMenu.tsx', find: 'aria-label="Feedback and links"' },
    'Report a problem': { file: 'App.tsx', find: "text: 'Report a problem'" },
  };

  it.each(QUOTED_UI)('"%s" still appears in the component that renders it', (label) => {
    const { file, find } = RENDERED_IN[label];
    expect(readFileSync(join(SRC, file), 'utf8')).toContain(find ?? label);
  });

  // ACROSS BOTH TABS, because the walkthrough follows the tab: `Odds of one orb` is only ever on the item
  // side and `Variant` only on the lab side. Asserting against one tab would quietly stop
  // covering half the list.
  it('quotes each of those labels somewhere in its own copy', async () => {
    onTab('plan');
    const fromScratch = await openPanel();
    cleanup();
    onTab('item');
    const fromItem = await openPanel();
    onTab('plan');

    // Read the text as one string: the copy splits labels across <strong> elements, so a
    // per-element query would miss them.
    const both = fromScratch + fromItem;
    for (const label of QUOTED_UI) expect(both).toContain(label);
  });
});

/**
 * The two tabs are different jobs with different controls. Showing both walkthroughs at once made a
 * beginner filter the half that did not apply before they could start, so the steps follow the tab —
 * from the same store the tab bar writes to.
 */
describe('the steps follow the tab underneath', () => {
  beforeEach(() => { onTab('plan'); });
  afterEach(() => { cleanup(); onTab('plan'); });

  it('walks through a white base on the Plan from scratch tab', async () => {
    const text = await openPanel();
    expect(text).toContain('Plan from scratch — start to finish');
    expect(text).toContain('Find the cheapest craft');
    // The other tab's controls are not on screen competing for attention.
    expect(text).not.toContain('Finish this item');
    expect(text).not.toContain('Odds of one orb');
  });

  it('walks through a held item on the I have an item tab', async () => {
    onTab('item');
    const text = await openPanel();
    expect(text).toContain('I have an item — start to finish');
    expect(text).toContain('Odds of one orb');
    expect(text).toContain('Finish this item');
    // The other tab's choices are not mixed in.
    expect(text).not.toContain('Must have (for the budget)');
  });

  it('names the other tab either way, so the panel cannot teach that it does not exist', async () => {
    expect(await openPanel()).toContain('I have an item');
    cleanup();
    onTab('item');
    expect(await openPanel()).toContain('Plan from scratch');
  });
});

/**
 * These choices are off screen until a row's ⋯ is opened (or, on the Item tab, until a modifier is marked),
 * so this panel is where somebody who has not found them can read about them.
 */
describe('the modifier choices are explained before you have used them', () => {
  beforeEach(() => { onTab('plan'); });
  afterEach(() => { cleanup(); onTab('plan'); });

  it('covers fractured, alternatives and must-have on the plan tab, by the words the menu uses', async () => {
    const text = await openPanel();
    expect(text).toContain('Already fractured on my base');
    expect(text).toContain('Or another modifier…');
    expect(text).toContain('Must have (for the budget)');
  });

  it('covers fractured and desecrated on the item tab', async () => {
    onTab('item');
    const text = await openPanel();
    expect(text).toContain('Fractured (locked on the item)');
    expect(text).toContain('Placed by a Desecration');
    expect(text).toContain('desecrated');
  });

  it('names no symbol the screens no longer draw, on either tab', async () => {
    const plan = await openPanel();
    cleanup();
    onTab('item');
    const item = await openPanel();
    for (const gone of ['🔒', '💀', '📌', '⊕']) expect(plan + item).not.toContain(gone);
  });
});

describe('the Search effort block', () => {
  beforeEach(() => { onTab('plan'); });
  afterEach(() => { cleanup(); onTab('plan'); });

  // The misconception worth heading off: people read a longer search as a more accurate one and a
  // short one as a rough estimate. Every probability is exact at every setting; what moves is whether
  // the search finishes at all.
  it('says effort changes whether the search finishes, not how accurate it is', async () => {
    const text = await openPanel();
    expect(text).toMatch(/does not change the maths|exact at every setting/i);
  });

  it('names the signal that means "raise it"', async () => {
    const text = await openPanel();
    expect(text).toContain('≥');
    expect(text).toContain('≤');
    expect(text).toContain('at most');
    expect(text).toContain('at least');
    expect(text).toContain('No steps to show yet');
  });

  it('is on both tabs, because the control is', async () => {
    expect(await openPanel()).toContain('Search effort');
    cleanup();
    onTab('item');
    expect(await openPanel()).toContain('Search effort');
  });
});
