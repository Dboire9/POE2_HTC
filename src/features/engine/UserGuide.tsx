import React, { useState } from 'react';
import { DISCORD_URL } from './ReportProblem.tsx';
import { openGuide } from '../../lib/guideRoute.ts';
import { useMode } from '../../lib/workspace';
import { Fold } from '../../components/ui/fold';

/**
 * The short orientation panel on an empty gear tab: collapsed by default, and the app's in-place way to the
 * full guide (the header's "Guide" opens the same page).
 *
 * WRITTEN TO BE READ IN TWO MINUTES, by somebody who has never used the app: the four things to do, then how
 * to read the answer. Everything else is one fold a line.
 *
 * IT FOLLOWS THE TAB. The two tabs are different jobs with different controls, and showing both sets of
 * steps at once was a wall a beginner had to filter before starting. `useMode` is the same store the tab bar
 * writes to, so the steps are always the ones for the screen underneath. The other tab is named at the end of
 * the steps rather than hidden, or the panel would teach that it does not exist.
 *
 * IT NAMES THE CHOICES BEHIND ⋯ before they are used: they are not on screen until a row's menu is opened.
 *
 * IT QUOTES THE UI, so a rename can falsify it. `QUOTED_UI` is the list of strings it lifts verbatim and
 * `UserGuide.test.tsx` checks each against the component that renders it.
 */

/** Every user-visible string this panel quotes from elsewhere in the app. Pinned by a test. */
export const QUOTED_UI = [
  'Plan from scratch',
  'I have an item',
  'Change',
  'Variant',
  'Item level',
  'Rarity',
  'Find the cheapest craft',
  'Next move',
  'Craft along',
  'Average cost',
  'Show the spread',
  'The steps',
  'On a miss',
  'Finish this item',
  'Odds of one orb',
  'Keep',
  'Fractured (locked on the item)',
  'Placed by a Desecration',
  'What to buy instead',
  'How far along your item is',
  'Already fractured on my base',
  'Must have (for the budget)',
  'Or another modifier…',
  'Options',
  'Must end as a Rare',
  'More about this craft',
  'Buy a head start',
  'Sell it',
  'Check my method',
  'Every situation',
  'Fixed step lists',
  'Best plan',
  'Search effort',
  'Quick',
  'Standard',
  'Exhaustive',
  'Feedback and links',
  'Report a problem',
] as const;

const P = 'text-sm leading-relaxed text-muted-foreground';
const HEADING = 'text-base font-semibold';
const LINK = 'underline underline-offset-2 hover:text-foreground';
const LIST = `${P} ml-5 space-y-1 marker:text-muted-foreground`;
const RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** A control named in the copy. Bold, so the words a reader hunts for on screen stand out. */
const UI: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <strong className="text-foreground">{children}</strong>
);

const PlanSteps: React.FC = () => (
  <ol className={`${LIST} list-decimal`}>
    <li>
      Pick your base. The top line names it; <UI>Change</UI> picks another, with its <UI>Item level</UI> (and
      a <UI>Variant</UI> where there is one: a cold wand cannot roll fire modifiers).
    </li>
    <li>
      Press <UI>+ Prefix</UI> or <UI>+ Suffix</UI> and pick the modifiers you want.
    </li>
    <li>
      Press <UI>Find the cheapest craft</UI>.
    </li>
    <li>
      Use the orb under <UI>Next move</UI>. <UI>Craft along</UI> then follows you: you say what happened,
      it names the next orb.
    </li>
  </ol>
);

const ItemSteps: React.FC = () => (
  <ol className={`${LIST} list-decimal`}>
    <li>
      Copy your item in game (Ctrl+Alt+C) and paste it, or build it by hand. Check each modifier’s tier;{' '}
      <UI>Change</UI> fixes its item level and <UI>Rarity</UI>.
    </li>
    <li>
      Choose <UI>Finish this item</UI>, or <UI>Odds of one orb</UI> for “what would one orb do?”.
    </li>
    <li>
      To finish it, press <UI>Keep</UI> on what it has, add the rest with <UI>+ Prefix</UI> or{' '}
      <UI>+ Suffix</UI>, then press <UI>Find the cheapest craft</UI>.
    </li>
    <li>
      Use the orb under <UI>Next move</UI>. <UI>Craft along</UI> then follows you.
    </li>
  </ol>
);

const Reading: React.FC = () => (
  <ul className={`${LIST} list-disc`}>
    <li>
      <UI>Average cost</UI>: what the craft costs on average if you follow the plan. A tag beside it, such as
      “odds estimated” or “at most”, says what to be careful about.
    </li>
    <li>
      One craft can cost far more than the average. Under it, pick how often you want to finish to see what to have
      ready, or type what you have to see your odds. <UI>Show the spread</UI> draws it.
    </li>
    <li>
      <UI>The steps</UI>: each orb, how often it does what you use it for, and what it aims for. No orb lets
      you choose the result.
    </li>
    <li>
      <UI>On a miss</UI>: what to do when the roll is not the one you wanted.
    </li>
  </ul>
);

const PlanChoices: React.FC = () => (
  <ul className={`${LIST} list-disc`}>
    <li>
      <UI>Already fractured on my base</UI>: the base has it locked on. It is never removed or rerolled.
    </li>
    <li>
      <UI>Must have (for the budget)</UI>: shown once you type a Budget. The search never swaps or drops it.
    </li>
    <li>
      <UI>Or another modifier…</UI>: any one of them will do. This is often a big saving.
    </li>
    <li>
      “Any prefix will do” (or suffix), at the end of the list: you do not care what takes that place.
    </li>
  </ul>
);

const ItemMarks: React.FC = () => (
  <ul className={`${LIST} list-disc`}>
    <li>
      <UI>Fractured (locked on the item)</UI>: nothing removes or rerolls it.
    </li>
    <li>
      <UI>Placed by a Desecration</UI>: an item carries one such modifier at a time, and while it does,
      another bone will not touch the item.
    </li>
  </ul>
);

const UserGuide: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [mode] = useMode();
  const onItem = mode === 'item';

  return (
    <div className="rounded-md border border-border">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium ${RING}`}
        aria-expanded={open}
      >
        <span aria-hidden="true" className="text-muted-foreground">{open ? '▾' : '▸'}</span>
        <span>How to use this</span>
      </button>

      {open && (
        <div className="space-y-3 border-t border-border px-3 pb-3 pt-3">
          <div className="space-y-1">
            <h3 className={HEADING}>
              {onItem ? 'I have an item — start to finish' : 'Plan from scratch — start to finish'}
            </h3>
            {onItem ? <ItemSteps /> : <PlanSteps />}
            <p className={`${P} pt-1`}>
              {onItem
                ? <><span>Starting from a white base instead? Switch to </span><UI>Plan from scratch</UI><span>.</span></>
                : <><span>Already holding a part-crafted item? Switch to </span><UI>I have an item</UI><span>.</span></>}
            </p>
          </div>

          <div className="space-y-1">
            <h3 className={HEADING}>Reading the answer</h3>
            <Reading />
          </div>

          <div className="space-y-2">
            {onItem ? (
              <Fold title="Fractured and desecrated modifiers (⋯)">
                <ItemMarks />
              </Fold>
            ) : (
              <Fold title="More choices for a modifier (⋯)">
                <PlanChoices />
              </Fold>
            )}
            <Fold title="Settings and extras">
              <ul className={`${LIST} list-disc`}>
                <li>
                  <UI>Options</UI>:{' '}
                  {onItem
                    ? <span>runes, currency you don’t have and </span>
                    : <span>Budget, Base cost, runes, currency you don’t have and </span>}
                  <UI>Search effort</UI>. <UI>Must end as a Rare</UI> appears there when everything you want
                  fits on a Magic item{onItem ? ' and yours is Magic' : ''}.
                </li>
                <li>
                  The answer has three tabs. <UI>Best plan</UI>: the cheapest on average.{' '}
                  <UI>Fixed step lists</UI>: set sequences, with the chance of a clean run.{' '}
                  <UI>Every situation</UI>: the whole plan drawn.
                </li>
                <li>
                  <UI>More about this craft</UI>, under them:{' '}
                  {onItem
                    ? <><UI>What to buy instead</UI> and <UI>How far along your item is</UI>.</>
                    : <><UI>Buy a head start</UI>, <UI>Sell it</UI> and <UI>Check my method</UI>.</>}
                </li>
                <li>Precursor Tablets have their own tab.</li>
              </ul>
            </Fold>
            <Fold title="If the answer looks unfinished">
              <p className={P}>
                <UI>Search effort</UI> is how long the app may look: <UI>Quick</UI> is seconds,{' '}
                <UI>Standard</UI> about a minute, <UI>Exhaustive</UI>, the default, as long as it takes. It does <em>not</em> change
                the maths: every probability is exact at every setting. It changes whether the search
                finishes. A cost marked <UI>at most</UI> (≤) or <UI>at least</UI> (≥), or “No steps to show
                yet”, means it ran out of time: raise it and run again.
              </p>
            </Fold>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              onClick={openGuide}
              className={`min-h-10 rounded-sm text-sm font-medium text-primary ${LINK} ${RING}`}
            >
              Read the full guide →
            </button>
            <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer" className={`text-sm text-muted-foreground ${LINK}`}>
              Ask on Discord
            </a>
            <span className="text-sm text-muted-foreground">
              <span>Something wrong? </span><UI>Report a problem</UI><span> is under </span><UI>Feedback and links</UI><span>, up top.</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export default UserGuide;
