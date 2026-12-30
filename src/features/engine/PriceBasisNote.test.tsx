import { describe, it, expect } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PriceBasisNote, { alsoAssumedLine } from './PriceBasisNote';
import { indexPrices } from '../../../packages/optimizer/src/cost.ts';
import { loadPrices } from '../../../packages/optimizer/src/loadPrices.ts';
import { SHIPPED_PATCH, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { priceBasis } from '../../lib/engine';

/** The sentence behind one of the note's ⓘs, opened as a tap would. */
const tip = (name: string): string => {
  fireEvent.click(screen.getByRole('button', { name }));
  return (screen.getByRole('note', { name }).textContent ?? '').replace(/\s+/g, ' ');
};
const PRICES = 'About these prices';
const ODDS = 'About the odds';

// Costs in this app are exact probabilities multiplied by a price sheet. The shipped sheet is now part
// observed (currency and omens from poe.ninja) and part hand-authored (desecration, essence levels),
// so these pin that the UI says which is which — a dropped caveat would put false precision back in
// front of users, and a blanket one would understate numbers that are in fact live.
describe('PriceBasisNote', () => {
  it('calls estimated prices estimates, and names the date so staleness is visible', () => {
    render(<PriceBasisNote basis={{ estimated: true, asOf: '2026-07-05', patch: '0.5.0' }} />);
    // On screen, a chip beside the number; the sentence is behind its ⓘ.
    expect(screen.getByText('prices estimated')).toBeInTheDocument();
    expect(screen.queryByText(/hand-authored/)).toBeNull();
    const said = tip(PRICES);
    expect(said).toMatch(/estimates/i);
    expect(said).toMatch(/2026-07-05/);
    // …and is explicit that the ODDS are not the estimated part, so the caveat isn't over-read.
    expect(said).toMatch(/odds are exact/i);
    expect(screen.queryByRole('button', { name: ODDS })).toBeNull();
  });

  it('does not cry wolf when a sheet is real market data', () => {
    render(<PriceBasisNote basis={{ estimated: false, asOf: '2026-07-05', unit: 'exalt-equivalent' }} />);
    expect(screen.getByText('prices 2026-07-05')).toBeInTheDocument();
    expect(screen.queryByText(/estimated/i)).toBeNull();
    const said = tip(PRICES);
    expect(said).not.toMatch(/estimate/i);
    expect(said).toMatch(/prices as of 2026-07-05/i);
  });

  // A part-observed sheet must not be described as wholly hand-authored: that understates the numbers
  // just as badly as the old no-caveat version overstated them, and it would train users to ignore the
  // warning on the keys that genuinely ARE guesses.
  it('names what is actually estimated rather than condemning the whole sheet', () => {
    render(<PriceBasisNote basis={{ estimated: true, caveat: 'Currency and omen prices are live; essence prices are guesses.' }} />);
    expect(screen.getByText('some prices estimated')).toBeInTheDocument();
    const said = tip(PRICES);
    expect(said).toMatch(/essence prices are guesses/i);
    expect(said).not.toMatch(/hand-authored estimates/i);
  });

  it('falls back to the blanket wording when a sheet says nothing more specific', () => {
    render(<PriceBasisNote basis={{ estimated: true }} />);
    expect(tip(PRICES)).toMatch(/hand-authored estimates, not live market data/i);
  });
});

describe('the rendered sentence reads as English', () => {
  // REGRESSION. The caveat used to be spliced mid-sentence after "but", which only worked while it
  // was a lowercase fragment; a sheet describing itself in a full sentence produced
  // "…but All prices are live market data, except ….  (2026-08-22), patch 0.5.0."
  it('never runs a capitalised caveat into the middle of a clause', () => {
    render(
      <PriceBasisNote basis={{ estimated: true, caveat: 'All prices are live market data, except essences.', asOf: '2026-08-22', patch: '0.5.0' }} />,
    );
    const text = tip(PRICES);
    expect(text).not.toMatch(/\bbut [A-Z]/);        // no capital letter mid-clause
    expect(text).not.toMatch(/\)[,;]\s*patch/i);     // the patch belongs INSIDE the parenthetical
    // Each sentence its own paragraph in the ⓘ, so they meet with no space between.
    expect(text).toMatch(/except essences\. \(2026-08-22, patch 0\.5\.0\)The odds are exact/);
  });
});

describe('priceBasis — reads the shipped sheet honestly', () => {
  it('flags the shipped prices as estimated, from their own stated provenance', () => {
    const basis = priceBasis({ prices: loadPrices(SHIPPED_PATCH_DIR) });
    // Live poe.ninja data, except what the sheet names: essence variants nobody is trading, and omens too
    // thin to price live, which fall back to a hand-copied quote (tools/refresh/priceProvenance.mjs).
    // WHICH of those applies is the market's business on the day, so this asserts only the promise the
    // code makes: an estimated sheet always says what is estimated, and only such a sheet does. A day when
    // everything trades has neither, and must not hold the price bot.
    if (basis.estimated) expect(basis.caveat).toMatch(/^All prices are live market data, except .+\.$/);
    else expect(basis.caveat).toBeUndefined();
    expect(basis.patch).toBe(SHIPPED_PATCH);
    expect(basis.asOf).toBeTruthy();
  });

  it('assumes estimated when a sheet carries no provenance at all — never overclaims', () => {
    const bare = indexPrices({ prices: { exalt: 1 } });
    expect(priceBasis({ prices: bare }).estimated).toBe(true);
  });

  it('believes a sheet that explicitly declares itself observed', () => {
    const live = indexPrices({ prices: { exalt: 1 }, source: 'poe2scout live snapshot', estimated: false });
    expect(priceBasis({ prices: live }).estimated).toBe(false);
  });
});

// What a Desecration offers is a player's count, with two parts nobody has confirmed (bone.ts). The note says whose
// count, what it found and what is open, and leaves every other odds exact: warning on everything is the
// overclaim in the opposite direction.
describe('PriceBasisNote — what a Desecration offers', () => {
  const basis = { estimated: true, caveat: 'Prices are live.', asOf: '2026-08-23' };

  it('claims exact odds by default, because they normally are', () => {
    render(<PriceBasisNote basis={basis} />);
    expect(screen.queryByText(/assumed/i)).toBeNull();
    const said = tip(PRICES);
    expect(said).toMatch(/odds are exact/i);
    expect(said).not.toMatch(/assumed/i);
  });

  it('drops that claim and names what the odds rest on when a plan desecrates', () => {
    render(<PriceBasisNote basis={basis} exactOdds={false} />);
    // A chip of its own, beside the prices one.
    expect(screen.getByText('odds assumed')).toBeInTheDocument();
    const text = tip(ODDS);
    expect(text).toMatch(/uses a Desecration/);
    expect(text).toMatch(/counted by Krakenbul \(Prohibited Library Discord\) over 200 bones/);
    expect(text).toMatch(/8% for each of the other two/);
    expect(text).toMatch(/With a boss omen all three are that boss’s\. Not confirmed: that both sides are as likely/);
    // It must not simultaneously insist the odds are exact — here or behind the prices chip.
    expect(text).not.toMatch(/odds are exact/i);
    expect(tip(PRICES)).not.toMatch(/odds are exact/i);
    // …and it must not overcorrect into "everything here is a guess".
    expect(text).toMatch(/every other probability here is exact/i);
  });

  it('says so even on a sheet with no price caveat, where the note is otherwise absent', () => {
    render(<PriceBasisNote basis={{ estimated: false, unit: 'exalt-equivalent' }} exactOdds={false} />);
    expect(screen.getByText('odds assumed')).toBeInTheDocument();
    expect(tip(ODDS)).toMatch(/Not confirmed/);
  });
});

/**
 * A SECOND assumed weight arrived with the rune pools, and naming the wrong one is its own false
 * claim. Before `assumedFrom`, a craft with a pool rune socketed and no Desecration anywhere in it was
 * still told "This plan uses a Desecration" — a sentence about a currency the
 * player never touched.
 *
 * The two cases differ in their TAIL as well as their cause, which is the part a shared frame would
 * have got wrong: a Desecration qualifies its own steps and leaves every other probability
 * exact, while a socketed pool rune changes the denominator of every weighted draw, so nothing in the
 * craft stays exact.
 */
describe('PriceBasisNote — which assumption it names', () => {
  const basis = { estimated: true, caveat: 'Prices are live.', asOf: '2026-08-23' };
  const textOf = (node: React.ReactElement): string => {
    render(node);
    return tip(ODDS);
  };

  it('names the rune pool, and does not blame a Desecration the craft never used', () => {
    const text = textOf(<PriceBasisNote basis={basis} exactOdds={false} assumedFrom="rune-pool" />);
    expect(text).toMatch(/rune/i);
    expect(text).not.toMatch(/Desecration/i);
    // The claim that had to go with it: with a pool rune in, the REST are not exact either.
    expect(text).not.toMatch(/every other probability here is exact/i);
    expect(text).toMatch(/every/i); // …it says the opposite — every random step is affected
  });

  it('names both when both apply', () => {
    const text = textOf(<PriceBasisNote basis={basis} exactOdds={false} assumedFrom="both" />);
    expect(text).toMatch(/desecrated/i);
    expect(text).toMatch(/rune/i);
    expect(text).not.toMatch(/every other probability here is exact/i);
  });

  it('says a catalyst’s boost is an estimate, alone or beside a Desecration', () => {
    const alone = textOf(<PriceBasisNote basis={basis} exactOdds={false} assumedFrom="catalyst" catalysed />);
    expect(alone).toMatch(/How much a catalyst helps is published nowhere/);
    expect(alone.match(/catalyst helps/g)).toHaveLength(1);
    expect(alone).toMatch(/4 times likelier/);
    expect(alone).not.toMatch(/Desecration/i);
  });

  it('adds the catalyst to a Desecration’s own sentence', () => {
    const both = textOf(<PriceBasisNote basis={basis} exactOdds={false} assumedFrom="desecration" catalysed />);
    expect(both).toMatch(/uses a Desecration/);
    expect(both).toMatch(/How much a catalyst helps is published nowhere/);
    // The sentence it follows must not have just called everything else exact.
    expect(both).not.toMatch(/every other probability here is exact/i);
  });

  it('says a bone on the Mark of the Abyssal Lord rests on five tests, only where the plan uses one', () => {
    const mark = /leaves out those below 40% of the item’s level, from five tests/;
    expect(textOf(<PriceBasisNote basis={basis} exactOdds={false} assumedFrom="desecration" marked />)).toMatch(mark);
    cleanup();
    expect(textOf(<PriceBasisNote basis={basis} exactOdds={false} assumedFrom="both" marked />)).toMatch(mark);
    cleanup();
    expect(textOf(<PriceBasisNote basis={basis} exactOdds={false} assumedFrom="desecration" />)).not.toMatch(mark);
    expect(alsoAssumedLine('desecration', false, true)).toMatch(mark);
  });

  /** The default is deliberate: it is what every caller meant before a second assumption existed, so
   *  an older result with no `assumedFrom` keeps describing itself correctly. */
  it('falls back to the desecration wording when no reason is given', () => {
    const text = textOf(<PriceBasisNote basis={basis} exactOdds={false} />);
    expect(text).toMatch(/uses a Desecration/);
  });
});

/**
 * The note is chips now (the text rule, 2026-12-15): each disclosure stays on screen as a word or three
 * beside the number, and its sentence is one tap away. These hold that the chip is there in every case.
 */
describe('PriceBasisNote — the chips on screen', () => {
  const basis = { estimated: true, caveat: 'Prices are live.', asOf: '2026-08-23' };

  it('says a found-sheet plan is counted, not priced, and why behind its ⓘ', () => {
    render(<PriceBasisNote basis={{ estimated: true, found: true } as never} />);
    expect(screen.getByText('counted, not priced')).toBeInTheDocument();
    expect(screen.queryByText(/new player finds/)).toBeNull();
    expect(tip('About this plan')).toMatch(/picked by how often a new player finds each orb and Essence/);
  });

  it('shows "odds estimated" on an estimated base, and never "exact" behind any chip', () => {
    render(<PriceBasisNote basis={basis} oddsEstimated />);
    expect(screen.getByText('odds estimated')).toBeInTheDocument();
    expect(tip(ODDS)).toMatch(/odds are estimates, not exact/);
    expect(tip(PRICES)).not.toMatch(/odds are exact/);
  });

  it('draws no second "odds estimated" beside the estimated-odds chip, and keeps the sentence', () => {
    render(<PriceBasisNote basis={basis} oddsEstimated estimatedBeside />);
    expect(screen.queryByText('odds estimated')).toBeNull();
    expect(screen.queryByRole('button', { name: ODDS })).toBeNull();
    expect(tip(PRICES)).toMatch(/odds are estimates, not exact/);
  });

  it('says an assumed weight in its ⓘ, not as a second odds chip beside the estimated one', () => {
    render(<PriceBasisNote basis={basis} oddsEstimated estimatedBeside exactOdds={false} />);
    expect(screen.queryByText('odds assumed')).toBeNull();
    expect(tip(PRICES)).toMatch(/What a Desecration offers was counted by Krakenbul/);
  });
});
