import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import FrontierView from './FrontierView';
import type { EnginePriceBasis, EngineResult } from '../../lib/engine';

/** The text behind an ⓘ, opened as a tap would. */
const tip = (name: string): string => {
  fireEvent.click(screen.getByRole('button', { name }));
  return (screen.getByRole('note', { name }).textContent ?? '').replace(/\s+/g, ' ');
};

const empty: EngineResult = {
  frontier: [], plansEvaluated: 1, assumedOdds: false,
};

// An empty frontier means THIS SEARCH found nothing. It does not mean the craft is impossible: a legal
// route the planner doesn't explore lands here too — the desecration filler route (roll junk, annul it
// off, Desecrate) is one, and it cost a user real time when this panel blamed the item level instead.
// See docs/copy-audit.md row 4.
describe('FrontierView — the empty state does not overclaim', () => {
  it('never tells the player the target is impossible', () => {
    const { container } = render(<FrontierView result={empty} />);
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/is impossible/i);
    expect(text).not.toMatch(/cannot be crafted|can’t be crafted/i);
  });

  it('still names the likely cause, so it is not merely vague', () => {
    render(<FrontierView result={empty} />);
    // What to try is on screen; the cause it guesses at is behind the ⓘ.
    expect(screen.getByText('Try a lower target tier or a higher item level.')).toBeInTheDocument();
    expect(tip('Why no plan')).toMatch(/tier gated above the item level/i);
  });

  it('admits the search may simply not cover the route', () => {
    render(<FrontierView result={empty} />);
    expect(tip('Why no plan')).toMatch(/possible in a way this search doesn’t try/i);
  });

  // The caller's own reason must still win — it is always more specific than the fallback, and showing
  // both would hand the player two competing explanations.
  it('defers to a caller-supplied hint entirely', () => {
    render(<FrontierView result={empty} emptyHint={<p>Because of the thing.</p>} />);
    expect(screen.getByText('Because of the thing.')).toBeInTheDocument();
    expect(screen.queryByText(/tier gated above the item/i)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Why no plan' })).toBeNull();
  });

  /**
   * …but a planner that DECLINED outranks the caller, because the caller's hint explains a search.
   *
   * Reported on the Item tab, which passes a hint on every render: a Magic Sceptre holding two of its
   * five targets, the other three including two Alloys. The model answered (1,733 div); the step
   * planner declined — every route draws an Alloy's removal from a mod already on the item, and this
   * one had none to spare. The player saw neither fact. The heading said every path had scored 0%,
   * which no path had, and the tab's "needs more mods than fit, or a tier gated above the item
   * level" sat where the planner's own sentence belonged.
   */
  it('lets a declined planner’s own reason outrank the caller’s hint', () => {
    const declined: EngineResult = {
      ...empty, plansEvaluated: 0, reason: 'the step planner can’t lay out this craft: because of its shape',
    };
    render(<FrontierView result={declined} emptyHint={<p>Because of the thing.</p>} />);
    expect(screen.getByText(/because of its shape/)).toBeInTheDocument();
    expect(screen.queryByText('Because of the thing.')).toBeNull();
    // It declined: it did not search and score everything at zero, and must not say it did.
    expect(screen.getByText('No fixed step list for this craft.')).toBeInTheDocument();
    expect(screen.queryByText(/every path scored/i)).toBeNull();
    // …and it sends the reader to the model, which is not limited to fixed routes.
    expect(screen.getByText(/above shows a number, the craft is reachable/i)).toBeInTheDocument();
    expect(tip('Why the average cost can differ')).toMatch(/isn’t limited to fixed lists/);
  });

  // TODO 49: with the only source of a modifier ruled out, both answers have the one reason.
  it('does not repeat the reason the average cost has already given', () => {
    const reason = '“Mark” only comes from a Perfect Essence';
    render(<FrontierView result={{ ...empty, reason }} saidAbove={reason} emptyHint={<p>Because of the thing.</p>} />);
    expect(screen.getByText('No fixed step list for this craft.')).toBeInTheDocument();
    expect(screen.queryByText(reason)).toBeNull();
    expect(screen.queryByText('Because of the thing.')).toBeNull();
    expect(screen.queryByText(/above shows a number/i)).toBeNull();
  });

  // Regression from the same sweep: "1 plans evaluated".
  // textContent has NO separators between elements, so this phrase is flanked by word characters on
  // both sides ("…orb strengthchecked 1 planNo step list found…"). Neither a leading nor a trailing
  // \b can match; the plural is ruled out by the negative assertion instead.
  it('counts plans in grammatical English', () => {
    const { container } = render(<FrontierView result={empty} />);
    expect(container.textContent).toMatch(/checked 1 plan/);
    expect(container.textContent).not.toMatch(/checked 1 plans/);
    const many = render(<FrontierView result={{ ...empty, plansEvaluated: 2 }} />);
    expect(many.container.textContent).toMatch(/checked 2 plans/);
  });

  /**
   * A planner that DECLINED must not be badged with which orbs it tried.
   *
   * `frontierOrReason` (solve.ts) turns a step-planner refusal into an empty result carrying the
   * planner's own sentence. Saying "every orb strength" beside that would describe a search that never
   * ran — the planner declined before looking at a single orb.
   *
   * The claim is therefore gated on the plan count, which is the one field that can say a search
   * happened. It used to be a `currencyDepth` badge with four possible values and the same gate; the
   * field is gone (every craft searches every strength, so it had one), and the gate outlived it.
   */
  it('makes no claim about orb strengths when no search ran', () => {
    const declined = render(<FrontierView result={{ ...empty, plansEvaluated: 0 }} />);
    expect(declined.container.textContent).not.toMatch(/orb strength/i);
    expect(declined.container.textContent).toMatch(/checked 0 plans/);
    // …and it still says so when one did.
    const ran = render(<FrontierView result={{ ...empty, plansEvaluated: 1 }} />);
    expect(ran.container.textContent).toMatch(/every orb strength/i);
  });
});

// The reported craft, in miniature. `expected` used to lead these cards, computed under
// restart-on-first-failure: a miss hands you a free replacement of your starting item. That is fiction
// from a held Rare, and it was never much better from white — nobody bins an item six steps in holding
// five of six targets, they annul the bad mod. The ranking it produced inverts: an Annulment costs
// 158.7ex against an Exalt's 1ex, so burying the Annuls behind a 0.1% gate you rarely pass "saves"
// ~65x and the cheapest plan is one no player would run. The total is gone from both tabs; the two
// figures these cards keep survive the assumption intact.
const cheapButSilly = { probability: 1.77e-7, expected: 1.07e7, perAttempt: 340, expectedAttempts: 5.6e6, steps: [] };
const dearButSensible = { probability: 1.36e-6, expected: 1.78e8, perAttempt: 357, expectedAttempts: 7.3e5, steps: [] };
const twoPlans: EngineResult = {
  frontier: [cheapButSilly, dearButSensible], // search order is always cheapest → surest
  plansEvaluated: 56_687_040, assumedOdds: false,
};

const costOf = (card: HTMLElement) => card.textContent ?? '';

describe('FrontierView — what a card is allowed to claim', () => {
  const cards = () => screen.getAllByText(/chance per run/i).map((el) => el.closest('div.rounded-lg') as HTMLElement);

  it('leads with the likeliest route — the one a player reaches for', () => {
    render(<FrontierView result={twoPlans} />);
    expect(costOf(cards()[0]!)).toContain('likeliest');
  });

  // Dividing a real per-run cost by a ~1e-13 chance gives billions of divine. It is arithmetically
  // right and it is not a budget — nobody runs a sequence 1e14 times, they abandon it. Reported first
  // as "i do not like the Fixed step lists, the costs are astronomical", then on the Lab tab as
  // "the prices are so high, I'd rather just keep the average cost".
  it('shows no free-restart total at all', () => {
    render(<FrontierView result={twoPlans} />);
    expect(screen.queryByText(/expected cost/i)).toBeNull();
    expect(screen.queryByText(/cost if restarts were free/i)).toBeNull();
    expect(screen.queryByText(/attempts$/i)).toBeNull();
  });

  it('keeps the two figures you can act on', () => {
    render(<FrontierView result={twoPlans} />);
    expect(screen.getAllByText(/chance per run/i).length).toBe(2);
    expect(screen.getAllByText(/what one run costs/i).length).toBe(2);
  });

  // "cheapest" and "best value" both ranked on the total. With it gone they would be claims about a
  // number the reader cannot see — which is how "best value" came to sit on a 6.1-billion-divine plan
  // with a 190-million-divine one on the same screen.
  it('makes no claim that rests on the hidden total', () => {
    const { container } = render(<FrontierView result={twoPlans} />);
    expect(screen.queryByText('best value')).toBeNull();
    expect(screen.queryByText('cheapest')).toBeNull();
    expect(container.querySelectorAll('.ring-2').length).toBe(0);
    expect(container.textContent).not.toMatch(/No route here lands inside/i);
  });
});

// Real shipped rates, so the ladder actually engages — with no rates `pickUnit` can only choose
// exalts and the assertion below would pass without testing anything.
const basis: EnginePriceBasis = {
  estimated: false, asOf: '2026-08-22', patch: '0.5.0', unit: 'exalt',
  rates: { chaos: 33.39, divine: 364.2 },
};

describe('FrontierView — the per-run figure keeps its own unit', () => {
  it('does not push a 357ex per-attempt figure into divine because another number is astronomical', () => {
    // One unit for the whole card set took the max across BOTH quantities: `expected` (1.78e8 ex)
    // chose divine, and then perAttempt — 357 ex, the number you actually hand over per try — rendered
    // as "0.98 div". Sharing a unit down a column is what makes rows comparable; sharing one ACROSS
    // columns that measure different things does the opposite. `expected` no longer renders at all,
    // which retires that bug rather than fixing it — this pins that it stays retired.
    const { container } = render(<FrontierView result={twoPlans} priceBasis={basis} />);
    expect(container.textContent ?? '').toMatch(/357 ex/);
    expect(container.textContent ?? '').not.toMatch(/div/);
  });
});

// ── One fact, printed once ───────────────────────────────────────────────────
// `expectedAttempts` is `1 / total` (cost.ts) and `probability` IS that same `total` (optimize.ts,
// "= result.total"), so the card was showing one number twice. It hid because the two rendered as
// "3.9e-10%" and "2.6e+11" — two unreadable strings do not look alike.
describe('FrontierView — numbers a player can read', () => {
  const longShot: EngineResult = {
    frontier: [{ probability: 3.9e-12, expected: 2.46e12, perAttempt: 357, expectedAttempts: 2.56e11, steps: [] }],
    plansEvaluated: 10, assumedOdds: false,
  };

  it('never puts an exponent on screen', () => {
    const { container } = render(<FrontierView result={longShot} priceBasis={basis} />);
    expect(container.textContent).not.toMatch(/e[+-]\d/);
  });

  it('says a long-shot chance as odds rather than a run of zeros', () => {
    render(<FrontierView result={longShot} priceBasis={basis} />);
    expect(screen.getByText('about 1 in 256.4 billion')).toBeInTheDocument();
  });

  // The deletion. Not "an attempt count is unwelcome" — it is the SAME NUMBER as the chance above it
  // (1/p), and a reader given both spends the glance working out whether they differ.
  it('does not restate the chance as an attempt count', () => {
    render(<FrontierView result={longShot} priceBasis={basis} />);
    const card = screen.getByText(/chance per run/i).closest('div.rounded-lg')!;
    expect(card.textContent).not.toMatch(/attempts/);
    // …while the per-run price, which is genuinely a second fact, stays.
    expect(card.textContent).toMatch(/357 ex/);
  });
});

/** A search cut short says so beside its plan count, and what to do is one tap away. */
describe('FrontierView — a search that stopped early', () => {
  it('shows a "stopped early" chip, with Search effort behind its ⓘ', () => {
    render(<FrontierView result={{ ...empty, truncated: true }} />);
    expect(screen.getByText('stopped early')).toBeInTheDocument();
    expect(tip('Why the search stopped early')).toMatch(/Raise Search effort for more/);
  });

  it('shows no such chip on a search that finished', () => {
    render(<FrontierView result={empty} />);
    expect(screen.queryByText('stopped early')).toBeNull();
  });
});

describe('FrontierView — more lists than a first look needs', () => {
  const step = { n: 1, currency: 'exalt' as const, label: 'Exalted (Greater)', target: '+# to Intelligence', prob: 0.1 };
  const five: EngineResult = {
    frontier: [1, 2, 3, 4, 5].map((i) => ({ probability: i / 100, expected: 1, perAttempt: i, expectedAttempts: 1, steps: [step] })),
    plansEvaluated: 5, assumedOdds: false,
  };

  it('shows three, then all of them on demand, orbs by their full names', () => {
    render(<FrontierView result={five} />);
    expect(screen.getAllByText('Greater Exalted Orb')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 5 lists' }));
    expect(screen.getAllByText('Greater Exalted Orb')).toHaveLength(5);
  });

  it('says once what a miss means in a fixed list', () => {
    render(<FrontierView result={five} />);
    expect(screen.getByText('One miss on any step and the run is over.')).toBeInTheDocument();
  });
});

/** A list may spend something more than once, or only sometimes: the row's price and the note count it that way. */
describe('FrontierView — a step with catalysts or an Omen of Abyssal Echoes', () => {
  const step = (label: string, spends: NonNullable<EngineResult['frontier'][number]['steps'][number]['spends']>) =>
    ({ n: 1, currency: 'exalt' as const, label, target: '+# to Intelligence', prob: 0.5, spends });
  const result: EngineResult = {
    plansEvaluated: 1, assumedOdds: true, assumedFrom: 'catalyst', catalysed: true,
    frontier: [{ probability: 0.5, expected: 60, perAttempt: 30, expectedAttempts: 2, steps: [
      step('Exalted + 20% quality from Flesh Catalysts + Omen of Catalysing Exaltation + Dextral', [
        { key: 'exalt', kind: 'orb', price: 1 }, { key: 'OmenofCatalysingExaltation', kind: 'omen', price: 4 }, { key: 'catalyst_life', kind: 'orb', price: 0.5, count: 14 },
      ]),
    ] }],
  };

  it('prices what it spends on average', () => {
    render(<FrontierView result={result} />);
    expect(screen.getByText(/^12 ex · /)).toBeInTheDocument(); // 1 + 4 + 14 × 0.5
    expect(screen.getByText('with 20% quality from Flesh Catalysts, Omen of Catalysing Exaltation and Omen of Dextral Exaltation active')).toBeInTheDocument();
  });

  it('says a catalyst’s boost is an estimate', () => {
    const basis: EnginePriceBasis = { estimated: false };
    render(<FrontierView result={result} priceBasis={basis} />);
    expect(screen.getByText('odds assumed')).toBeInTheDocument();
    expect(tip('About the odds')).toMatch(/How much a catalyst helps is published nowhere/);
  });
});
