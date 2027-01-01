import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import { SolveCancelled } from '../../lib/engineClient';
import type { EngineMarkovResult, EngineMethodResult, EngineWholePlan, Method, MethodRule, TargetInput } from '../../lib/engineTypes';
import { methodRequest, methodSig, readMethod, type LabRequest, type MethodCraftInfo } from '../../lib/methodRules';
import { runSolve, type SolveProgress, type SolveRequest, type SolveResult } from '../../lib/solve';
import MethodRuleRow, { MoveEditor } from './MethodRuleRow';
import CheckMyMethod, { FIRST_MOVES_NEXT, FIRST_MOVES_SAID } from './CheckMyMethod';

// The panel against a real solve on the frozen sheet; only the worker is stood in for, so each test says
// when its check answers and with what. What a check FINDS is methodCheck.test.ts's.

const mocks = vi.hoisted(() => ({ solve: vi.fn() }));
vi.mock('../../lib/engineClient', async (orig) => ({
  ...(await orig<typeof import('../../lib/engineClient')>()),
  solve: mocks.solve,
}));

const data = loadShippedPatch('data/patches/0.5.0');
const engine = { data, prices: loadFrozenPrices() };
const anyTier = (modId: string): TargetInput => ({ modId, tierDisplay: data.mods.get(modId)!.tiers.length });
const targets = [anyTier('Wands/IncreasedMana'), anyTier('Wands/WeaponSpellDamage'), anyTier('Wands/Intelligence')];
const req: LabRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, baseCost: 1 };
const markov = (runSolve(engine, req) as { markov: EngineMarkovResult }).markov;
/**
 * The same craft with Spell Damage or Gained as Fire in the second slot: which of the two it is, no rule can
 * ask, so two of its plan's items read alike and "Start from the best plan" answers with its first moves
 * only, unchecked (methodCheck.test.ts).
 */
const eitherReq: LabRequest = {
  ...req,
  targets: [...targets.map((t, slot) => ({ ...t, slot })), { ...anyTier('Wands/DamageGainedAsFire'), slot: 1 }],
};
const eitherMarkov = (runSolve(engine, eitherReq) as { markov: EngineMarkovResult }).markov;
const fromBest = runSolve(engine, methodRequest(eitherReq, 'best', eitherMarkov));

/** The next check the panel sends: answer it, fail it, or watch it be cancelled. */
function nextCheck() {
  let answer!: (r: SolveResult) => void;
  let fail!: (e: unknown) => void;
  const promise = new Promise<SolveResult>((res, rej) => { answer = res; fail = rej; });
  const cancel = vi.fn(() => fail(new SolveCancelled()));
  mocks.solve.mockReturnValueOnce({ promise, cancel });
  return {
    answer: (method: EngineMethodResult, prefilled?: EngineWholePlan) =>
      answer({ kind: 'method', method, ...(prefilled ? { prefilled } : {}) }),
    /** The worker's own answer, as it came. */
    raw: (r: SolveResult) => answer(r),
    fail, cancel,
  };
}
const sent = (): SolveRequest => mocks.solve.mock.calls.at(-1)![0] as SolveRequest;

const ok: EngineMethodResult = {
  ok: true, cost: 120, best: { cost: 100, bound: 'exact' }, gap: 20,
  where: [{
    rule: 'Rule 2', where: 'Magic · +# to maximum Mana', node: markov.nodes[0]!, yourMove: 'Chaos', bestMove: 'Regal',
    visits: 0.042, costsYou: 15,
  }],
  elsewhere: { states: 3, costsYou: 5 },
  replay: {
    runs: 1000, seen: [], meanCost: 121, stdErr: 1, movesPerCraft: {}, spendByMove: [],
    costPercentiles: Array.from({ length: 101 }, (_, p) => p * 2),
  },
  keepsOffers: true,
  notes: ['Where your method plays a Desecration, it is costed keeping the offered modifier the best plan would keep.'],
};

const props = { engine, markov, req, run: 1, busy: false, rates: undefined };
const eitherProps = { ...props, markov: eitherMarkov, req: eitherReq };
/** The comparison as read: each term with its figure. */
const compared = (): string => [...document.querySelectorAll('[data-compare] dt')]
  .map((dt) => `${dt.textContent} ${dt.nextElementSibling!.textContent}`).join(' | ');
const rules = (): HTMLElement[] => screen.queryAllByText(/^Rule \d+$/);

beforeEach(() => {
  localStorage.clear();
  mocks.solve.mockReset();
});

describe('Check my method', () => {
  // Folding is the answer card's (`TrueCostCard`): the panel itself has no heading button of its own.
  it('opens onto an Otherwise that starts over, and says how rules are read', async () => {
    const user = userEvent.setup();
    render(<CheckMyMethod {...props} />);
    expect(screen.getByRole('combobox', { name: 'Otherwise, use' })).toHaveValue('restart');
    expect(rules()).toHaveLength(0);
    // How rules are read is one line, the rest one tap away.
    expect(screen.getByText('Write how you craft. The first rule that fits the item is used.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'How rules are read' }));
    expect(screen.getByRole('note', { name: 'How rules are read' })).toHaveTextContent(
      /the first rule whose tests all hold says the move, and Otherwise plays where none does.*A test reads a modifier you want as a whole slot.*The check costs your rules exactly on this craft, at the prices above/);
  });

  it('starts from the best plan: the worker writes its rules, they fill in, checked at once on the solve’s craft', async () => {
    const user = userEvent.setup();
    const check = nextCheck();
    render(<CheckMyMethod {...eitherProps} />);
    await user.click(screen.getByRole('button', { name: 'Start from the best plan' }));

    await waitFor(() => expect(mocks.solve).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({
      kind: 'method', from: eitherReq.from, targets: eitherReq.targets, baseCost: 1, method: 'best',
      best: { routes: eitherMarkov.routes, bound: eitherMarkov.bound },
    });
    expect(screen.getByRole('status')).toHaveTextContent('Working…');
    expect(screen.getByRole('button', { name: 'Check my method' })).toBeDisabled();

    const pre = fromBest.prefilled!;
    check.answer(ok, { kind: 'whole', method: pre.method, complete: true });
    await waitFor(() => expect(rules()).toHaveLength(pre.method.rules.length));
    // Saved for this craft as soon as it is written.
    expect(readMethod(methodSig(eitherReq))).toEqual(pre.method);
    expect(screen.getByText('as good as the best plan')).toBeInTheDocument();
    expect(screen.queryByText('not fully shortened')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'About these rules' }));
    expect(screen.getByRole('note', { name: 'About these rules' }))
      .toHaveTextContent(/These rules play a move as good as the best plan’s at every item they reach/);
    expect(screen.queryByText(/Rules changed since this check/)).toBeNull();

    await waitFor(() => expect(compared()).toBe('Your rules 120 ex | The plan 100 ex | Difference 20 ex more (20%)'));
    const where = screen.getByRole('region', { name: 'Where it costs you' });
    expect(within(where).getByText(/^Rule 2:/)).toHaveTextContent('Rule 2: you use Chaos Orb, the plan uses Regal Orb');
    expect(within(where).getByText(/^Costs you/)).toHaveTextContent(
      'Costs you 15 ex per finished item · you get here 0.042 times a craft, on average');
    await user.click(within(where).getByRole('button', { name: 'How these rows add up' }));
    expect(screen.getByRole('note', { name: 'How these rows add up' })).toHaveTextContent(/Together they make up the whole gap\./);
    expect(within(where).getByText(/^Elsewhere/)).toHaveTextContent('Elsewhere: 3 more situations cost you 5 ex together.');
    // The spread counts the white base each craft starts from, as Play it out does: the median play-out
    // cost 100 ex, and the 1 ex base makes it 101.
    expect(screen.getByText(/^Half the crafts cost less than/)).toHaveTextContent(/^Half the crafts cost less than 101 ex\./);
    expect(screen.getByRole('region', { name: 'What a craft can cost with your method' })).toHaveTextContent(
      '1,000 crafts played out, following your method; each counts the 1 ex base it starts from.');
    expect(screen.getByText(/costed keeping the offered modifier the best plan would keep/)).toBeInTheDocument();
  });

  it('a plan too intricate for a short list: its first moves fill in with one sentence, unchecked — then Check works', async () => {
    // The maintainer's call (2026-11-30): first moves alone rarely finish a craft, so no automatic check
    // (and no red "never finishes"); an earlier result is cleared.
    const user = userEvent.setup();
    const before = nextCheck();
    render(<CheckMyMethod {...eitherProps} />);
    await user.click(screen.getByRole('button', { name: 'Check my method' }));
    before.answer(ok);
    await screen.findByText('Your rules');

    const filled = nextCheck();
    await user.click(screen.getByRole('button', { name: 'Start from the best plan' }));
    await waitFor(() => expect(mocks.solve).toHaveBeenCalledTimes(2));
    const pre = fromBest.prefilled!;
    if (pre.kind !== 'first-moves') throw new Error('this craft fills in whole');
    filled.raw({ kind: 'method', prefilled: { ...pre, why: 'long' } });
    await waitFor(() => expect(rules()).toHaveLength(pre.method.rules.length));
    expect(screen.getByText(FIRST_MOVES_NEXT)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Why only its first moves' }));
    expect(screen.getByRole('note', { name: 'Why only its first moves' })).toHaveTextContent(FIRST_MOVES_SAID.long);
    expect(FIRST_MOVES_SAID.long).toBe('The best plan for this craft is too intricate to write as a short list of rules.');
    expect(FIRST_MOVES_NEXT).toBe('Its first moves only: add your own rules, then press Check my method.');
    expect(screen.queryByText('Your rules')).toBeNull();
    expect(screen.queryByText('Your method could not be costed')).toBeNull();
    expect(screen.queryByText('as good as the best plan')).toBeNull();
    expect(readMethod(methodSig(eitherReq))).toEqual(pre.method);

    // The player presses Check: the rules as filled in are what is checked, and the answer shows.
    const check = nextCheck();
    const button = screen.getByRole('button', { name: 'Check my method' });
    expect(button).toBeEnabled();
    await user.click(button);
    await waitFor(() => expect(mocks.solve).toHaveBeenCalledTimes(3));
    expect((sent() as Extract<SolveRequest, { kind: 'method' }>).method).toEqual(pre.method);
    check.answer(ok);
    expect(await screen.findByText('Your rules')).toBeInTheDocument();
    expect(screen.queryByText(/Rules changed since this check/)).toBeNull();
  });

  it('against a best plan that is only a bound, shows the method’s cost alone, marked, and says why behind its ⓘ', async () => {
    const user = userEvent.setup();
    const check = nextCheck();
    render(<CheckMyMethod {...props} />);
    await user.click(screen.getByRole('button', { name: 'Check my method' }));
    const { gap: _g, ...rest } = ok;
    check.answer({ ...rest, best: { cost: 100, bound: 'upper' }, where: [] });
    await waitFor(() => expect(compared()).toBe('Your rules 120 ex | The plan ≤ 100 ex | Difference bound · no difference'));
    expect(screen.queryByText(/only a bound/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Why no difference' }));
    expect(screen.getByRole('note', { name: 'Why no difference' })).toHaveTextContent(
      'The plan here is only a bound (≤ 100 ex), so the difference between the two cannot be measured.');
    expect(screen.queryByRole('region', { name: 'Where it costs you' })).toBeNull();
  });

  it('a stop says where and why, marks the rule, and no cost — until the rules change', async () => {
    const user = userEvent.setup();
    const check = nextCheck();
    render(<CheckMyMethod {...props} />);
    await user.click(screen.getByRole('button', { name: '+ Add a rule' }));
    await user.click(screen.getByRole('button', { name: '+ Add a rule' }));
    await user.click(screen.getByRole('button', { name: 'Check my method' }));
    const message = 'Rule 2 says Regal, but it works on a Magic item, and here the item is already Rare. The item there: Rare · nothing on it.';
    check.answer({ ok: false, stop: { kind: 'not-possible', rule: 'Rule 2', message } });

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByText('Your method could not be costed')).toBeInTheDocument();
    expect(screen.queryByText('Your rules')).toBeNull();
    const flagged = screen.getByText('check stopped here');
    expect(flagged.closest('li')).toHaveTextContent(/^Rule 2/);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Rule 2, use' }), 'exalt');
    await waitFor(() => expect(screen.queryByText('check stopped here')).toBeNull());
    expect(screen.getByText('Rules changed since this check — check again.')).toBeInTheDocument();
  });

  it('the best plan’s rules with a later rule changed to never finish: that rule is marked, not Rule 1', async () => {
    // A player's report (2026-11-26): the mark sat on Rule 1 whatever rule was changed.
    const user = userEvent.setup();
    const filled = nextCheck();
    render(<CheckMyMethod {...eitherProps} />);
    await user.click(screen.getByRole('button', { name: 'Start from the best plan' }));
    const pre = fromBest.prefilled!;
    filled.raw(fromBest);
    await waitFor(() => expect(rules()).toHaveLength(pre.method.rules.length));
    // Its two-modifier slot lets two of the plan's items read alike (methodCheck.test.ts): first moves.
    expect(screen.getByText(FIRST_MOVES_NEXT)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Why only its first moves' }));
    expect(screen.getByRole('note', { name: 'Why only its first moves' })).toHaveTextContent(FIRST_MOVES_SAID['in-part']);
    await user.keyboard('{Escape}');

    const r = pre.method.rules.findIndex((x) => x.move.currency === 'essence');
    expect(r).toBeGreaterThan(0);
    await user.selectOptions(screen.getByRole('combobox', { name: `Rule ${r + 1}, use` }), 'annul');
    const check = nextCheck();
    await user.click(screen.getByRole('button', { name: 'Check my method' }));
    await waitFor(() => expect(mocks.solve).toHaveBeenCalledTimes(2));
    const changed = (sent() as Extract<SolveRequest, { kind: 'method' }>).method as Method;
    expect(changed.rules.map((x) => x.move.currency)).toEqual(pre.method.rules.map((x, k) => (k === r ? 'annul' : x.move.currency)));
    // The worker's own answer to that method.
    check.raw(runSolve(engine, methodRequest(eitherReq, changed, eitherMarkov)));

    expect(await screen.findByText(/^Your method never finishes: Rule \d+ plays Annul/)).toBeInTheDocument();
    const flagged = screen.getByText('check stopped here');
    expect(flagged.closest('li')).toHaveTextContent(new RegExp(`^Rule ${r + 1}`));
    expect(screen.getAllByText('check stopped here')).toHaveLength(1);
  });

  it('waits while the Plan tab’s own solve runs, so it never cuts that solve short', () => {
    render(<CheckMyMethod {...props} busy />);
    expect(screen.getByRole('button', { name: 'Check my method' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Start from the best plan' })).toBeDisabled();
    expect(screen.getByText('Waits for the plan above to finish.')).toBeInTheDocument();
    expect(mocks.solve).not.toHaveBeenCalled();
  });

  it('a check superseded by a new solve says nothing, and its result never lands on the new one', async () => {
    const user = userEvent.setup();
    const first = nextCheck();
    const { rerender } = render(<CheckMyMethod {...props} />);
    await user.click(screen.getByRole('button', { name: 'Check my method' }));
    await waitFor(() => expect(mocks.solve).toHaveBeenCalledTimes(1));
    // The Plan tab computes again: the worker drops the check.
    first.fail(new SolveCancelled());
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(screen.queryByText(/The check failed/)).toBeNull();

    const second = nextCheck();
    await user.click(screen.getByRole('button', { name: 'Check my method' }));
    second.answer(ok);
    expect(await screen.findByText('Your rules')).toBeInTheDocument();
    // A new solve on screen: the check was of the old one.
    rerender(<CheckMyMethod {...props} run={2} />);
    await waitFor(() => expect(screen.queryByText('Your rules')).toBeNull());
  });

  it('leaving mid-check stops that check — and once it has answered, stops nothing', async () => {
    const user = userEvent.setup();
    const check = nextCheck();
    const { unmount } = render(<CheckMyMethod {...props} />);
    await user.click(screen.getByRole('button', { name: 'Check my method' }));
    await waitFor(() => expect(mocks.solve).toHaveBeenCalledTimes(1));
    unmount();
    expect(check.cancel).toHaveBeenCalledTimes(1);

    const done = nextCheck();
    const again = render(<CheckMyMethod {...props} />);
    await user.click(screen.getByRole('button', { name: 'Check my method' }));
    done.answer(ok);
    await screen.findByText('Your rules');
    again.unmount();
    // The worker may be running the Plan tab's next solve by now; a stale cancel would stop it.
    expect(done.cancel).not.toHaveBeenCalled();
  });

  it('says which stage the check is in, and Cancel stops it: the panel is as it was, ready to check again', async () => {
    const user = userEvent.setup();
    const check = nextCheck();
    render(<CheckMyMethod {...props} />);
    await user.click(screen.getByRole('button', { name: 'Start from the best plan' }));
    await waitFor(() => expect(mocks.solve).toHaveBeenCalledTimes(1));
    const report = mocks.solve.mock.calls[0]![1] as (p: SolveProgress) => void;
    report({ phase: 'shorten', fraction: 0.4 });
    expect(await screen.findByText('Shortening the rules…')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/40% ·/);
    report({ phase: 'playMethod', fraction: 0.7 });
    expect(await screen.findByText('Playing your method out…')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(check.cancel).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(screen.getByRole('button', { name: 'Start from the best plan' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Check my method' })).toBeEnabled();
    expect(rules()).toHaveLength(0);
    expect(screen.queryByText(/The check failed/)).toBeNull();
  });

  it('rules whose shortening ran out of time say so, as a chip beside the rules', async () => {
    const user = userEvent.setup();
    const check = nextCheck();
    render(<CheckMyMethod {...eitherProps} />);
    await user.click(screen.getByRole('button', { name: 'Start from the best plan' }));
    const pre = fromBest.prefilled!;
    check.answer(ok, { kind: 'whole', method: pre.method, complete: false });
    await waitFor(() => expect(rules()).toHaveLength(pre.method.rules.length));
    expect(screen.getByText('not fully shortened')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Why not fully shortened' }));
    expect(screen.getByRole('note', { name: 'Why not fully shortened' })).toHaveTextContent(
      'Shortening them took too long and stopped early, so some rules may keep tests they could do without.');
  });

  it('adds, moves and removes rules, and keeps them for this craft only', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<CheckMyMethod {...props} />);
    await user.click(screen.getByRole('button', { name: '+ Add a rule' }));
    await user.click(screen.getByRole('button', { name: '+ Add a rule' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rule 1, use' }), 'annul');
    await user.click(screen.getByRole('button', { name: 'Move rule 1 down' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Rule 2, use' })).toHaveValue('annul'));
    expect(screen.getByRole('combobox', { name: 'Rule 1, use' })).toHaveValue('chaos');
    expect(screen.getByRole('button', { name: 'Move rule 1 up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move rule 2 down' })).toBeDisabled();

    // A test on a slot, named by its target; then a second test, then the first removed.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rule 2, When test 1: what it reads' }), 'slot:1');
    expect(screen.getByRole('combobox', { name: 'Rule 2, When test 1: what it reads' })).toHaveDisplayValue('increased Spell Damage');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rule 2, When test 1: is it on the item' }), 'missing');
    await user.click(screen.getByRole('button', { name: 'Add a test to rule 2' }));
    expect(screen.getByRole('combobox', { name: 'Rule 2, and test 2: what it reads' })).toHaveValue('rarity');
    await user.click(screen.getByRole('button', { name: 'Remove test 1 from rule 2' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Rule 2, When test 1: what it reads' })).toHaveValue('rarity'));

    await user.click(screen.getByRole('button', { name: 'Remove rule 1' }));
    await waitFor(() => expect(rules()).toHaveLength(1));
    expect(screen.getByRole('combobox', { name: 'Rule 1, use' })).toHaveValue('annul');

    // The same craft again — another visit — finds its rules; another craft starts empty.
    unmount();
    const back = render(<CheckMyMethod {...props} />);
    expect(screen.getByRole('combobox', { name: 'Rule 1, use' })).toHaveValue('annul');
    back.unmount();
    render(<CheckMyMethod {...props} req={{ ...req, targets: targets.slice(0, 2) }} />);
    expect(rules()).toHaveLength(0);
  });

  it('offers only moves the player has, and the omens and strengths they have', async () => {
    const user = userEvent.setup();
    const excluded = ['regal', 'regal_greater', 'regal_perfect', 'exalt_perfect', 'OmenofSinistralExaltation'];
    render(<CheckMyMethod {...props} req={{ ...req, excluded }} />);
    await user.click(screen.getByRole('button', { name: '+ Add a rule' }));
    const move = screen.getByRole('combobox', { name: 'Rule 1, use' });
    const offered = within(move).getAllByRole('option').map((o) => o.textContent);
    expect(offered).toContain('Exalted Orb');
    expect(offered).toContain('Essence for increased Spell Damage');
    expect(offered).not.toContain('Regal Orb');
    await user.selectOptions(move, 'exalt');
    const strengths = within(screen.getByRole('combobox', { name: 'Rule 1, use: strength' })).getAllByRole('option');
    expect(strengths.map((o) => o.textContent)).toEqual(['Basic', 'Greater']);
    const omens = within(screen.getByRole('combobox', { name: 'Rule 1, use: omen' })).getAllByRole('option');
    expect(omens.map((o) => o.textContent)).toEqual(['no side omen', 'with Omen of Dextral Exaltation']);
  });

  it('writes a Forgemark: its grade, what it marks, and a second mark once an orb comes before the reveal', async () => {
    const user = userEvent.setup();
    render(<CheckMyMethod {...props} />);
    await user.click(screen.getByRole('button', { name: '+ Add a rule' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rule 1, When test 1: what it reads' }), 'fractured');
    expect(screen.getByRole('combobox', { name: 'Rule 1, When test 1: which' })).toHaveValue('none');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rule 1, use' }), 'forgemark');
    expect(screen.getByRole('combobox', { name: 'Rule 1, use: strength' })).toHaveDisplayValue('Sanguine Iron');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rule 1, use: marks' }), 'what blocks Intelligence');
    expect(screen.queryByRole('combobox', { name: 'Rule 1, use: also marks' })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'with a Fracturing Orb before the reveal' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rule 1, use: also marks' }), 'prefix');
    expect(readMethod(methodSig(req))!.rules).toEqual([{
      when: [{ kind: 'fractured', is: 'none' }], move: { currency: 'forgemark', strength: 'greater', marks: [2, 'prefix'], fracture: true },
    }]);
  });

  it('puts catalysts on an Exalt where one helps, and takes them off', async () => {
    const user = userEvent.setup();
    const info: MethodCraftInfo = { slots: [{ name: 'Life' }], desecration: false, boss: false, canRestart: true, policy: undefined, catalysts: ['life'] };
    const onChange = vi.fn();
    const { rerender } = render(<MoveEditor m={{ currency: 'exalt', strength: 'greater' }} info={info} name="Use" onChange={onChange} />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Use: catalyst' }), 'with Flesh Catalysts');
    expect(onChange).toHaveBeenLastCalledWith({ currency: 'exalt', strength: 'greater', catalyst: 'life' });
    rerender(<MoveEditor m={{ currency: 'exalt', strength: 'greater', catalyst: 'life' }} info={info} name="Use" onChange={onChange} />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Use: catalyst' }), 'no catalyst');
    expect(onChange).toHaveBeenLastCalledWith({ currency: 'exalt', strength: 'greater' });
    rerender(<MoveEditor m={{ currency: 'chaos' }} info={info} name="Use" onChange={onChange} />);
    expect(screen.queryByRole('combobox', { name: 'Use: catalyst' })).toBeNull();
  });

  it('names the Essence of the Abyss, its omen, and the side its Mark is on', async () => {
    const user = userEvent.setup();
    const info: MethodCraftInfo = { slots: [{ name: 'Life' }], desecration: true, boss: false, canRestart: true, policy: undefined, abyss: 'Rings/Mark' };
    const onChange = vi.fn();
    const rule = { when: [{ kind: 'bone', is: 'none' }], move: { currency: 'chaos' } } as const;
    const row = (r: MethodRule) => <MethodRuleRow index={0} count={1} rule={r} info={info} flagged={false} onChange={onChange} onRemove={vi.fn()} onMove={vi.fn()} />;
    const { rerender } = render(row(rule));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rule 1, use' }), 'Essence of the Abyss');
    expect(onChange).toHaveBeenLastCalledWith({ ...rule, move: { currency: 'abyss' } });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rule 1, When test 1: which' }), 'the Mark, as a suffix');
    expect(onChange).toHaveBeenLastCalledWith({ ...rule, when: [{ kind: 'bone', is: 'mark-suffix' }] });
    rerender(row({ ...rule, move: { currency: 'abyss' } }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rule 1, use: omen' }), 'with Omen of Dextral Crystallisation');
    expect(onChange).toHaveBeenLastCalledWith({ ...rule, move: { currency: 'abyss', side: 'suffix' } });
  });
});
