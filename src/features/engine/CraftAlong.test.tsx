import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../../packages/engine/src/loadPatch.ts';
import type { ItemBase, Mod, PatchData } from '../../../packages/engine/src/index.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import { markovFromItem } from '../../../packages/optimizer/src/markovFromItem.ts';
import type { Prices } from '../../../packages/optimizer/src/cost.ts';
import { runSolve } from '../../lib/solve';
import { limitsFor } from '../../lib/searchEffort';
import { stepFor, type EngineMarkovResult } from '../../lib/engine';
import { mapMarkov } from '../../lib/engineMap';
import { readSession, startSession, writeSession } from '../../lib/craftAlong';
import { START_OVER, outcomeWords } from '../../lib/stateWords';
import CraftAlong from './CraftAlong';
import { STARTER_RECIPES, targetsAt } from '../../lib/starterRecipes';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

/** The button whose own words are exactly `label` (the odds sit beside them in the same button). */
const button = (label: string): HTMLElement => {
  const hit = screen.getAllByRole('button').find((b) => (b.querySelector('span')?.textContent ?? b.textContent) === label);
  if (!hit) throw new Error(`no button reads "${label}"`);
  return hit;
};

// The real data as the browser gets it, and the frozen sheet: every number below is compared with the
// same solve's own, so only the plan's shape matters.
const data = loadShippedPatch('data/patches/0.5.0');
const engine = { data, prices: loadFrozenPrices() };
const anyTier = (modId: string) => ({ modId, tierDisplay: data.mods.get(modId)!.tiers.length });
const solved = runSolve(engine, {
  kind: 'lab', from: { baseId: 'Wands', level: 82 },
  targets: [anyTier('Wands/WeaponSpellDamage'), anyTier('Wands/IncreasedCastSpeed')],
});
const markov = (solved as { markov: EngineMarkovResult }).markov;

describe('Craft along on a real craft', () => {
  it('has the plan for every state to follow', () => {
    expect(markov.bound).toBe('exact');
    expect(markov.routes).toBeDefined();
  });

  it('walks the plan to the finish one picked outcome at a time, counting each move at its price', () => {
    render(<CraftAlong engine={engine} markov={markov} tab="lab" sig="craft" rates={undefined} plain="A white base" />);
    fireEvent.click(screen.getByRole('button', { name: /Craft along/ }));
    expect(screen.getByText('A white base')).toBeInTheDocument();
    const t = markov.routes!;
    let key: string = t.keys[t.restartIdx]!;
    let spent = 0;
    for (let move = 0; move < 60; move++) {
      const step = stepFor(engine, markov, key)!;
      const here = step.nodes[0]!;
      if (here.isGoal) break;
      // The outcome closest to done — a lucky player, so the walk ends.
      const byKey = new Map(step.nodes.map((n) => [n.key, n]));
      const worth = (to: string): number => byKey.get(to)?.expectedCost ?? here.expectedCost;
      const best = [...step.edges].sort((a, b) => worth(a.to) - worth(b.to))[0]!;
      fireEvent.click(button(here.action === START_OVER ? 'Done — I have a new base' : outcomeWords(here, byKey.get(best.to), best)));
      spent += here.actionCost ?? 0;
      key = best.to;
    }
    expect(screen.getByText('Finished')).toBeInTheDocument();
    const saved = readSession('lab', 'craft')!;
    expect(saved.key).toBe(key);
    expect(saved.spent).toBeCloseTo(spent, 9);
    expect(saved.history.length).toBeGreaterThan(0);
  });

  it('takes a move back on Undo, and picks up where it was after the panel is closed', () => {
    const view = () => render(<CraftAlong engine={engine} markov={markov} tab="lab" sig="craft" rates={undefined} plain="A white base" />);
    view();
    fireEvent.click(screen.getByRole('button', { name: /Craft along/ }));
    const t = markov.routes!;
    const first = stepFor(engine, markov, t.keys[t.restartIdx]!)!;
    const here = first.nodes[0]!;
    const e = first.edges[0]!;
    fireEvent.click(button(outcomeWords(here, first.nodes.find((n) => n.key === e.to), e)));
    expect(readSession('lab', 'craft')?.history).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(readSession('lab', 'craft')).toMatchObject({ key: t.keys[t.restartIdx], spent: 0, history: [] });

    fireEvent.click(button(outcomeWords(here, first.nodes.find((n) => n.key === e.to), e)));
    cleanup();
    view();
    fireEvent.click(screen.getByRole('button', { name: /Craft along/ }));
    expect(screen.getByText(/Picked up where you left off/)).toBeInTheDocument();
    // Another craft does not resume this one's place.
    cleanup();
    render(<CraftAlong engine={engine} markov={markov} tab="lab" sig="another craft" rates={undefined} plain="A white base" />);
    fireEvent.click(screen.getByRole('button', { name: /Craft along/ }));
    expect(screen.queryByText(/Picked up where you left off/)).toBeNull();
    expect(screen.getByText('A white base')).toBeInTheDocument();
  });
});

/**
 * A solve that stopped early answers as a ceiling, and its plan — checked to finish (markovFromItem) —
 * can be followed too, as long as the panel says it is not proven cheapest and its figures carry "≤".
 */
describe('Craft along on a ceiling', () => {
  const wands = data.bases.get('Wands')!;
  const targets = [
    { modId: 'Wands/WeaponSpellDamage', minTierIndex: 0 }, { modId: 'Wands/IncreasedCastSpeed', minTierIndex: 0 },
  ];
  const ceiling = markovFromItem(data, engine.prices, { base: wands, level: 82, rarity: 'normal', prefixes: [], suffixes: [] },
    targets, { restartCost: 0, solver: 'policy', keepRoutes: true, maxRounds: 1 });

  it('follows the plan, marked not proven cheapest with ceiling costs, the sentence behind its ⓘ', async () => {
    expect(ceiling.bound).toBe('upper');
    const user = userEvent.setup();
    render(<CraftAlong engine={engine} markov={mapMarkov(data, ceiling)} tab="lab" sig="ceiling" rates={undefined} plain="A white base" />);
    await user.click(screen.getByRole('button', { name: /Craft along/ }));
    expect(screen.getByText('not proven cheapest · costs: at most')).toBeInTheDocument();
    expect(screen.queryByText(/stopped before proving this plan the cheapest/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'About this plan' }));
    expect(screen.getByRole('note', { name: 'About this plan' })).toHaveTextContent(
      'The solver stopped before proving this plan the cheapest. It is a plan that finishes, and every cost to finish here is at most what is shown.');
    expect(screen.getByRole('status').textContent).toMatch(/still to spend ≤ /);
  });

  it('names the plan without Desecration when that is what answered', async () => {
    const user = userEvent.setup();
    render(<CraftAlong engine={engine} markov={{ ...mapMarkov(data, ceiling), withoutBones: true }} tab="lab" sig="ceiling" rates={undefined} plain="A white base" />);
    await user.click(screen.getByRole('button', { name: /Craft along/ }));
    expect(screen.getByText('without Desecration · costs: at most')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'About this plan' }));
    expect(screen.getByRole('note', { name: 'About this plan' })).toHaveTextContent(/ran out of time before the craft settled with bones/);
  });

  it('says nothing of the kind on an exact plan', () => {
    render(<CraftAlong engine={engine} markov={markov} tab="lab" sig="craft" rates={undefined} plain="A white base" />);
    fireEvent.click(screen.getByRole('button', { name: /Craft along/ }));
    expect(screen.queryByText(/not proven|without Desecration/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'About this plan' })).toBeNull();
    expect(screen.getByRole('status').textContent).not.toMatch(/≤/);
  });

  it('says every figure is counted at the plan’s average prices, behind an ⓘ', async () => {
    const user = userEvent.setup();
    render(<CraftAlong engine={engine} markov={markov} tab="lab" sig="craft" rates={undefined} plain="A white base" />);
    await user.click(screen.getByRole('button', { name: /Craft along/ }));
    expect(screen.getByText('averages')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'How spend is counted' }));
    expect(screen.getByRole('note', { name: 'How spend is counted' })).toHaveTextContent(
      'Each move is counted at the plan’s average price for it');
  });
});

/**
 * Lost your place: paste the item from the game and Craft along picks up from it (markovLocate.ts).
 * The move it shows is the plan's move for that item, exactly as a click would have reached it.
 */
describe('Craft along picks up from a pasted item', () => {
  const MAGIC_WAND = `Item Class: Wands
Rarity: Magic
Runic Acrid Wand
--------
Item Level: 82
--------
110% increased Spell Damage`;

  async function pasteInto(text: string) {
    const user = userEvent.setup();
    render(<CraftAlong engine={engine} markov={markov} tab="lab" sig="craft" rates={undefined} plain="A white base" />);
    await user.click(screen.getByRole('button', { name: /Craft along/ }));
    await user.click(screen.getByRole('button', { name: /Paste your item/i }));
    await user.click(screen.getByLabelText(/Paste your item’s text/i));
    await user.paste(text);
    return user;
  }

  it('moves to the pasted item and shows the plan\'s move for it, spend untouched', async () => {
    const user = await pasteInto(MAGIC_WAND);
    await user.click(screen.getByRole('button', { name: 'This is my item now' }));
    const saved = readSession('lab', 'craft')!;
    const t = markov.routes!;
    expect(saved.key).not.toBe(t.keys[t.restartIdx]);
    expect(saved).toMatchObject({ spent: 0 });
    const here = stepFor(engine, markov, saved.key)!.nodes[0]!;
    // Spell Damage is position 0 and present; the item is Magic (rarity code 1); nothing else on it.
    const [present, blocked, jp, js, , rarity] = saved.key.split(':').map(Number);
    expect([present! & 1, blocked, jp, js, rarity]).toEqual([1, 0, 0, 0, 1]);
    expect(screen.getByText(/Moved to the item you pasted/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'About the pasted item' }));
    expect(screen.getByRole('note', { name: 'About the pasted item' }))
      .toHaveTextContent('What happened since your last click is not in what you have spent.');
    // A paste is not a move: the count stays at what was clicked.
    expect(screen.getAllByRole('status').map((n) => n.textContent).join(' ')).toMatch(/over 0 moves/);
    if (here.action) expect(screen.getAllByText(here.action).length).toBeGreaterThan(0);
    // Undo goes back to where it was.
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(readSession('lab', 'craft')!.key).toBe(t.keys[t.restartIdx]);
  });

  it('marks a pasted item of another level: its odds may differ', async () => {
    // 95% rolls from item level 70, so the same state, read at another level.
    const user = await pasteInto(MAGIC_WAND.replace('Item Level: 82', 'Item Level: 70').replace('110%', '95%'));
    await user.click(screen.getByRole('button', { name: 'This is my item now' }));
    expect(screen.getByText('item level 70: odds may differ')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'About the item level' }));
    expect(screen.getByRole('note', { name: 'About the item level' }))
      .toHaveTextContent('It is item level 70; this plan was worked out for another, so its odds may differ.');
  });

  it('says why it cannot place another kind of item, and stays where it was', async () => {
    const user = await pasteInto(`Item Class: Rings
Rarity: Magic
Healthy Ruby Ring
--------
Item Level: 82
--------
+110 to maximum Life`);
    await user.click(screen.getByRole('button', { name: 'This is my item now' }));
    expect(screen.getByText(/different kind of base/)).toBeInTheDocument();
    const t = markov.routes!;
    expect(readSession('lab', 'craft')!.key).toBe(t.keys[t.restartIdx]);
  });
});

/**
 * A Desecration, where the player chooses: the hand-computed craft of markovEssenceDesecrate.test.ts —
 * a Rare with NP1 fractured, wanting the desecrated DP1, an Omen of Abyssal Echoes at 0.1. Kept: the
 * target whenever it is offered, and three prefixes without it the plan throws back once.
 */
describe('Craft along on a Desecration', () => {
  const mk = (id: string, type: 'prefix' | 'suffix', family: string, source: Mod['source']): Mod => ({
    id, source, type, family, tags: source === 'desecrated' ? ['kurgal_mod'] : [], text: id,
    tiers: [{ name: 't1', ilvl: 1, weight: source === 'normal' ? 100 : 1, ranges: [] }],
  });
  const MORE = ['K2', 'K3', 'K4'];
  const base: ItemBase = {
    id: 'S', name: 'S', category: 'Wands',
    pools: {
      normal: { prefixes: ['NP1'], suffixes: [] },
      desecrated: { prefixes: ['DP1', 'DP2', ...MORE.map((k) => `P${k}`)], suffixes: ['DS1', ...MORE.map((k) => `S${k}`)] },
      essence: { prefixes: [], suffixes: [] },
    },
  };
  const synthetic: PatchData = {
    patch: 't',
    mods: new Map([
      ['NP1', mk('NP1', 'prefix', 'Fp1', 'normal')],
      ['DP1', mk('DP1', 'prefix', 'FdP', 'desecrated')],
      ['DP2', { ...mk('DP2', 'prefix', 'FdP2', 'desecrated'), tags: ['amanamu_mod'] }],
      ['DS1', mk('DS1', 'suffix', 'FdS', 'desecrated')],
      ...MORE.flatMap((k): [string, Mod][] => [[`P${k}`, mk(`P${k}`, 'prefix', `FP${k}`, 'desecrated')], [`S${k}`, mk(`S${k}`, 'suffix', `FS${k}`, 'desecrated')]]),
    ]),
    bases: new Map([['S', base]]),
  };
  /** The panel's words, with a boss omen that costs this. */
  const panelAt = (boss: number, sameLine = false): string => {
    const prices: Prices = {
      currency: { exalt: 1, annul: 1, chaos: 99, desecrate: 1 }, omens: { OmenofAbyssalEchoes: 0.1, OmenoftheBlackblooded: boss },
    };
    const res = markovFromItem(synthetic, prices,
      { base, level: 100, rarity: 'rare', prefixes: [{ modId: 'NP1', tierName: 't1', fractured: true }], suffixes: [] },
      [{ modId: 'NP1' }, { modId: 'DP1' }], { tolerance: 1e-12, keepRoutes: true });
    const lines = res.routes!.rerollAbove; // two per state: three prefixes, three suffixes
    if (sameLine) for (let i = 0; i < lines.length; i += 2) lines[i + 1] = lines[i]!;
    render(<CraftAlong engine={{ data: synthetic, prices }} markov={mapMarkov(synthetic, res)} tab="item" sig="bone" rates={undefined} plain="x" />);
    fireEvent.click(screen.getByRole('button', { name: /Craft along/ }));
    return screen.getByRole('region', { name: 'Craft along' }).textContent;
  };

  it('lists what to keep best first, with the line to reroll below: one line where it is the same for both sides', () => {
    const panel = panelAt(0, true);
    expect(panel).toContain('Keep the first of these on offer, then pick it:');
    const keep = panel.indexOf('DP1 lands — finished');
    const line = panel.indexOf('All three below this line?');
    const junk = panel.indexOf('you did not ask for lands');
    expect(keep).toBeGreaterThan(-1);
    expect(line).toBeGreaterThan(keep);
    expect(junk).toBeGreaterThan(line);
  });

  // The bone has settled its side: three suffixes thrown back come back as suffixes, never as DP1.
  it('says to throw back three prefixes, where only those can come back better', () => {
    for (const boss of [0, 99]) {
      const panel = panelAt(boss);
      expect(panel).toContain('Three prefixes, all below this line?');
      expect(panel).not.toContain('Three suffixes');
      expect(panel).not.toContain('All three below');
      cleanup();
    }
  });
});

/**
 * A starter recipe counted in what drops (`found`): its plan's numbers are weights, not an amount of any
 * currency, so the panel shows moves and odds and never a cost — not beside a move, not as a total.
 */
describe('Craft along on a plan counted in what drops', () => {
  const bow = STARTER_RECIPES.find((r) => r.weapon === 'Bow' && r.grade === 'easy')!;
  const at = targetsAt(data, bow, 16)!;
  const found = runSolve(engine, { kind: 'lab', priceBasis: 'found', from: { baseId: 'Bows', level: 16 }, targets: at.targets, spare: at.spare });
  const fm = (found as { markov: EngineMarkovResult }).markov;

  it('counts moves, prices none, and says why it starts over in words', () => {
    render(<CraftAlong engine={engine} markov={fm} tab="lab" sig="found" rates={undefined} plain="A white base" found />);
    // Closed, it is the next move's box: the orb by its full name, and no cost.
    const box = screen.getByRole('group', { name: 'Next move' });
    expect(box).toHaveTextContent('Next move, on a white base');
    expect(box).toHaveTextContent('Orb of Transmutation');
    expect(box.textContent).not.toMatch(/\d\s?(ex|chaos|div)\b/);
    fireEvent.click(screen.getByRole('button', { name: /Craft along/ }));
    const panel = () => screen.getByRole('region', { name: 'Craft along' });
    expect(panel()).toHaveTextContent('0 moves so far.');
    expect(panel()).toHaveTextContent('Next: Orb of Transmutation');
    expect(document.activeElement).toHaveTextContent(/^Next: Orb of Transmutation/);
    const noCost = /\(about|Spent so far|still to spend|\d\s?(ex|chaos|div)\b/;
    expect(panel().textContent).not.toMatch(noCost);
    // A prefix nobody asked for (both recipe modifiers are prefixes), and the plan starts over.
    fireEvent.click(button('A prefix you did not ask for lands'));
    expect(panel()).toHaveTextContent('Next: bin this item and start again on a new base');
    // The button pressed is gone: the keyboard is on the move it led to, not back at the top of the page.
    expect(document.activeElement).toHaveTextContent(/^Next: bin this item/);
    fireEvent.click(screen.getByRole('button', { name: 'Why start over' }));
    expect(screen.getByRole('note', { name: 'Why start over' }))
      .toHaveTextContent('With what drops, starting again is a better bet than finishing this one.');
    expect(panel()).toHaveTextContent('1 move so far.');
    expect(panel().textContent).not.toMatch(noCost);
  });
});

describe('Craft along on a plan with the Omen of Whittling', () => {
  const sheet = { ...engine.prices, omens: { ...engine.prices.omens, OmenofWhittling: 1 } };
  const best = (modId: string) => ({ modId, tierDisplay: 1 });
  const { prefixes, suffixes } = data.bases.get('Wands')!.pools.normal;
  const plan = (runSolve({ data, prices: sheet }, {
    kind: 'lab', from: { baseId: 'Wands', level: 82 }, baseCost: 30, targets: [best(prefixes[0]!), best(prefixes[1]!), best(suffixes[0]!)],
    excluded: ['desecrate', 'desecrate_ancient'], effort: limitsFor('standard'),
  }) as { markov: EngineMarkovResult }).markov;
  const t = plan.routes!;
  /** The states, dearest first, where the plan cannot tell what the omen takes. */
  const unsure = [...(t.others ?? new Map<number, readonly number[]>()).keys()].filter((i) => Number.isFinite(t.value[i]) && t.others!.get(i)!.length > 0);

  /**
   * The odds are the worst they could be, so what happened in game may be none of them. It still has to be on the list, or a
   * player is stuck; and the chances have to say what they are.
   */
  it('lists everything the omen could take, and says the chances are the worst case', () => {
    expect(unsure.length).toBeGreaterThan(0);
    for (const i of unsure.slice(0, 200)) {
      const step = stepFor(engine, plan, t.keys[i]!)!;
      expect(step.nodes[0]!.worst).toBe(true);
      expect(step.nodes[0]!.action).toContain('Omen of Whittling');
      expect(step.edges.reduce((a, e) => a + e.prob, 0)).toBeCloseTo(1, 9);
      expect(new Set(step.edges.map((e) => e.to)).size).toBe(step.edges.length);
      for (const e of step.edges) expect(step.nodes.some((n) => n.key === e.to)).toBe(true);
    }
    const key = t.keys[unsure.find((i) => stepFor(engine, plan, t.keys[i]!)!.edges.some((e) => e.prob === 0))!]!;
    writeSession('lab', startSession('whittled', key));
    render(<CraftAlong engine={engine} markov={plan} tab="lab" sig="whittled" rates={undefined} plain="A white base" />);
    const open = screen.queryByRole('button', { name: /^Craft along/ });
    if (open) fireEvent.click(open);
    expect(screen.getByText('worst case')).toBeInTheDocument();
    expect(screen.getAllByText('possible').length).toBeGreaterThan(0);
    expect(screen.queryByText('never')).toBeNull();
    const here = stepFor(engine, plan, key)!;
    const other = here.edges.find((e) => e.prob === 0)!;
    fireEvent.click(button(outcomeWords(here.nodes[0]!, here.nodes.find((n) => n.key === other.to), other)));
    expect(readSession('lab', 'whittled')!.key).toBe(other.to);
  });
});
