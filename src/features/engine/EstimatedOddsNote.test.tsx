import { describe, it, expect } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { assumedWeightsFor } from '../../../packages/engine/src/assumedWeights.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import type { ItemBase, Mod, PatchData } from '../../../packages/engine/src/types.ts';
import EstimatedOddsNote from './EstimatedOddsNote';
import FrontierView from './FrontierView';
import PriceBasisNote from './PriceBasisNote';
import QuickCurrencyCheck from './QuickCurrencyCheck';
import { listBases, listMods, type EnginePriceBasis, type EngineResult } from '../../lib/engine';

// What the screen says when the odds of a craft rest on weights poe2db has not published for the patch. The
// claims are enforced by the data's own tags (`weightSource` on a tier, `weightsAssumed` on a mod and a base),
// read through `assumedWeightsFor` — docs/copy-audit.md rows 124-127.

const NOTE = '[data-note="estimated-odds"]';
const ABOUT = 'About these odds';
/** The sentences behind the chip's ⓘ, opened as a tap would; `scope` picks one chip of several. */
const tipOf = (scope: HTMLElement = document.body): string => {
  fireEvent.click(within(scope).getByRole('button', { name: ABOUT }));
  const text = screen.getByRole('note', { name: ABOUT }).textContent ?? '';
  fireEvent.click(within(scope).getByRole('button', { name: ABOUT })); // closed again
  return text;
};
/** The text behind any ⓘ on the page, by its name. */
const tipNamed = (name: string): string => {
  fireEvent.click(screen.getByRole('button', { name }));
  const text = (screen.getByRole('note', { name }).textContent ?? '').replace(/\s+/g, ' ');
  fireEvent.click(screen.getByRole('button', { name }));
  return text;
};
/** The same, as the paragraphs the ⓘ holds — the stronger one first. */
const linesOf = (scope?: HTMLElement): string[] => {
  fireEvent.click(within(scope ?? document.body).getByRole('button', { name: ABOUT }));
  return [...screen.getByRole('note', { name: ABOUT }).querySelectorAll('p')].map((p) => p.textContent ?? '');
};
const tier = (weight: number, weightSource?: string) => ({
  name: 't', ilvl: 1, weight, ranges: [[1, 2]], ...(weightSource ? { weightSource } : {}),
});
const mod = (id: string, source: string | undefined, extra: Partial<Mod> = {}): Mod => ({
  id, type: 'prefix', family: id, source: 'normal', text: `Text of ${id}`, tags: [], tiers: [tier(1000, source)], ...extra,
});
/** A tiny patch: one base whose pool holds the given mods, so each sentence is exact. */
const synthetic = (mods: Mod[], base: Partial<ItemBase> = {}): PatchData => ({
  patch: '9.9.9',
  mods: new Map(mods.map((m) => [m.id, m])),
  bases: new Map([['B', {
    id: 'B', name: 'B', bases: [], category: 'B', class: 'B',
    pools: { normal: { prefixes: mods.map((m) => m.id), suffixes: [] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
    ...base,
  } as unknown as ItemBase]]),
});

describe('EstimatedOddsNote — what it says', () => {
  it('says a base’s odds are estimated, and from what, when weights came from the previous patch', () => {
    const data = synthetic([mod('a', 'inferred:0.5.0-same-base', { weightsAssumed: true }), mod('b', undefined)]);
    const { container } = render(<EstimatedOddsNote odds={{ data, baseId: 'B', modIds: ['b'] }} />);
    // On screen, a chip; the sentence is behind its ⓘ.
    expect(container.querySelector(NOTE)).toHaveTextContent(/^odds estimated$/);
    const said = tipOf();
    expect(said).toBe(
      'Odds on this base are estimated: poe2db has not published every 9.9.9 weight for it yet, so some are taken from the same modifier’s weight in 0.5.0.',
    );
    expect(said).not.toMatch(/unknown/);
  });

  it('says an Essence of the Infinite picks its attribute at random, only where the base has several', () => {
    const inf = (id: string): Mod => mod(id, undefined, {
      type: 'suffix', source: 'essence', family: id, tiers: [{ ...tier(0), name: 'Lesser Essence of the Infinite' }],
    });
    const on = (ids: string[]): PatchData => {
      const d = synthetic([mod('a', undefined), ...ids.map(inf)]);
      const b = d.bases.get('B')!;
      return { ...d, bases: new Map([['B', { ...b, pools: { ...b.pools,
        normal: { prefixes: ['a'], suffixes: [] }, essence: { prefixes: [], suffixes: ids } } }]]) };
    };
    const two = render(<EstimatedOddsNote odds={{ data: on(['Dexterity', 'Intelligence']), baseId: 'B', modIds: ['a', 'Dexterity'] }} />);
    expect(two.container.querySelector(NOTE)).toHaveTextContent(/^odds estimated$/);
    expect(tipOf()).toBe('An Essence of the Infinite gives one of 2 attributes here, at random. The app counts each as equally likely.');
    cleanup();
    for (const odds of [
      { data: on(['Intelligence']), baseId: 'B', modIds: ['a', 'Intelligence'] }, // one attribute: certain
      { data: on(['Dexterity', 'Intelligence']), baseId: 'B', modIds: ['a'] }, // no attribute asked
    ]) {
      expect(render(<EstimatedOddsNote odds={odds} />).container.querySelector(NOTE)).toBeNull();
      cleanup();
    }
  });

  it('names other weapons as the source when that is the source, and both when both are', () => {
    const others = synthetic([mod('a', 'inferred:other-weapons', { weightsAssumed: true })]);
    render(<EstimatedOddsNote odds={{ data: others, baseId: 'B', modIds: [] }} />);
    expect(tipOf()).toMatch(/so some are taken from the same modifier on other weapons\.$/);
    cleanup();
    const both = synthetic([mod('a', 'inferred:other-weapons', { weightsAssumed: true }), mod('b', 'inferred:0.5.0-shield', { weightsAssumed: true })]);
    render(<EstimatedOddsNote odds={{ data: both, baseId: 'B', modIds: [] }} />);
    expect(tipOf()).toMatch(/taken from the same modifier’s weight in 0\.5\.0 and the same modifier on other weapons\.$/);
  });

  it('names Craft of Exile and the patch notes when a weight came from there', () => {
    const data = synthetic([mod('a', 'craft-of-exile', { weightsAssumed: true }), mod('b', 'patch-notes:9.9.9', { weightsAssumed: true })]);
    render(<EstimatedOddsNote odds={{ data, baseId: 'B', modIds: ['a'] }} />);
    expect(tipOf()).toMatch(/so some are taken from Craft of Exile and the game’s patch notes\.$/);
  });

  it('says a modifier kept at 1 is counted at 1, without claiming a source it does not have', () => {
    const data = synthetic([mod('a', 'placeholder:no-counterpart', { weightsAssumed: true })]);
    render(<EstimatedOddsNote odds={{ data, baseId: 'B', modIds: [] }} />);
    const text = tipOf();
    expect(text).toBe('Odds on this base are estimated: poe2db has not published a 9.9.9 weight for some of its modifiers yet, and the app counts those at 1.');
    expect(text).not.toMatch(/0\.5\.0|other weapons/);
  });

  it('says the cost is not meaningful when a TARGET’s weight is unknown, in the stronger voice', () => {
    const data = synthetic([mod('a', 'placeholder:no-counterpart', { weightsAssumed: true, text: 'Weird Mod' }), mod('b', undefined)]);
    const { container } = render(<EstimatedOddsNote odds={{ data, baseId: 'B', modIds: ['a', 'b'] }} />);
    // The chip says so in its stronger voice, bold, rather than "odds estimated".
    expect(container.querySelector(NOTE)).toHaveTextContent(/^cost not meaningful$/);
    expect(container.querySelector(NOTE)).toHaveClass('font-semibold');
    fireEvent.click(screen.getByRole('button', { name: ABOUT }));
    const note = screen.getByRole('note', { name: ABOUT });
    expect(note.querySelector('strong')).toHaveTextContent('The weight of “Weird Mod” is unknown in 9.9.9, so the cost of this craft is not meaningful yet.');
    // The base-level line is still there under it: both are true.
    expect(note).toHaveTextContent(/Odds on this base are estimated/);
  });

  it('names several unknown targets, a hybrid on one line, and says "odds" where there is no cost', () => {
    const data = synthetic([
      mod('a', 'placeholder:no-counterpart', { text: 'First', weightsAssumed: true }),
      mod('b', 'placeholder:no-counterpart', { text: 'Second\nline two', weightsAssumed: true }),
    ]);
    const { container } = render(<EstimatedOddsNote odds={{ data, baseId: 'B', modIds: ['a', 'b'] }} what="odds" />);
    expect(container.querySelector(NOTE)).toHaveTextContent(/^odds not meaningful$/);
    expect(linesOf()[0]).toBe(
      'The weights of “First” and “Second / line two” are unknown in 9.9.9, so the odds shown here are not meaningful yet.',
    );
  });

  it('does not name a source the data does not tag', () => {
    const data = synthetic([mod('a', undefined)], { weightsAssumed: true } as never);
    render(<EstimatedOddsNote odds={{ data, baseId: 'B', modIds: [] }} />);
    expect(tipOf()).toMatch(/^Odds on this base are estimated: poe2db has not published every 9\.9\.9 weight for it yet\.$/);
  });

  it('says nothing for a base whose weights are all poe2db’s, or one the data does not hold', () => {
    const data = synthetic([mod('a', undefined), mod('b', undefined)]);
    const { container } = render(<EstimatedOddsNote odds={{ data, baseId: 'B', modIds: ['a'] }} />);
    expect(container).toBeEmptyDOMElement();
    const none = render(<EstimatedOddsNote odds={{ data, baseId: 'Nope', modIds: [] }} />);
    expect(none.container).toBeEmptyDOMElement();
  });

  it('goes by itself once the data stops tagging the weights (the refresh after poe2db publishes them)', () => {
    const tagged = synthetic([mod('a', 'inferred:other-weapons', { weightsAssumed: true })], { weightsAssumed: true } as never);
    expect(render(<EstimatedOddsNote odds={{ data: tagged, baseId: 'B', modIds: [] }} />).container).not.toBeEmptyDOMElement();
    const published = synthetic([mod('a', undefined)]);
    expect(render(<EstimatedOddsNote odds={{ data: published, baseId: 'B', modIds: [] }} />).container).toBeEmptyDOMElement();
  });
});

describe('EstimatedOddsNote — on the data the app ships', () => {
  const data = loadShippedPatch(SHIPPED_PATCH_DIR);

  it.each(['OneHand_Swords', 'TwoHand_Swords', 'Rings', 'Wands'])('is shown for %s, which carries estimated weights', (baseId) => {
    expect(assumedWeightsFor(data, baseId).poolAssumed, 'the data tags it').toBe(true);
    const { container } = render(<EstimatedOddsNote odds={{ data, baseId, modIds: [] }} />);
    expect(container.querySelector(NOTE)).toHaveTextContent('odds estimated');
    const said = tipOf();
    expect(said).toMatch(/^Odds on this base are estimated: poe2db has not published/);
    expect(said).toMatch(new RegExp(`${data.patch.replace(/\./g, '\\.')} weight`));
  });

  it('is not shown for a base the data does not tag', () => {
    const clean = [...data.bases.keys()].filter((id) => !assumedWeightsFor(data, id).poolAssumed && !id.startsWith('Tablets'));
    expect(clean.length, 'some base is poe2db’s all the way').toBeGreaterThan(0);
    for (const baseId of clean) expect(render(<EstimatedOddsNote odds={{ data, baseId, modIds: [] }} />).container, baseId).toBeEmptyDOMElement();
  });

  it('turns an unknown target into the stronger note, found in the data rather than named here', () => {
    const found = [...data.bases.keys()].flatMap((baseId) => {
      const targets = Object.values(data.bases.get(baseId)!.pools.normal).flat().filter((id) => assumedWeightsFor(data, baseId, [id]).unknownTargets.length > 0);
      return targets.length > 0 ? [[baseId, targets[0]!] as const] : [];
    });
    expect(found.length, 'the data has a modifier with no weight to estimate').toBeGreaterThan(0);
    const [baseId, modId] = found[0]!;
    const { container } = render(<EstimatedOddsNote odds={{ data, baseId, modIds: [modId] }} />);
    expect(container.querySelector(NOTE)).toHaveTextContent('cost not meaningful');
    expect(linesOf()[0]).toMatch(/is unknown in .*, so the cost of this craft is not meaningful yet\.$/);
  });
});

describe('PriceBasisNote — never says "exact" over an estimated base', () => {
  const sheet: EnginePriceBasis = { estimated: true, caveat: 'All prices are live market data, except essences.', asOf: '2026-12-13', patch: '9.9.9', league: 'L', rates: { chaos: 1, divine: 1 } };

  it('keeps saying the odds are exact where nothing is estimated', () => {
    render(<PriceBasisNote basis={sheet} />);
    expect(tipNamed('About these prices')).toMatch('The odds are exact');
  });

  it('says they are estimates instead, and keeps the other assumptions in view', () => {
    const { rerender } = render(<PriceBasisNote basis={sheet} oddsEstimated />);
    expect(screen.getByText('odds estimated')).toBeInTheDocument();
    expect(tipNamed('About the odds')).toBe('The odds are estimates, not exact — see the note on this base.');
    expect(tipNamed('About these prices')).not.toMatch(/odds are exact/);
    rerender(<PriceBasisNote basis={sheet} oddsEstimated exactOdds={false} assumedFrom="desecration" />);
    const said = tipNamed('About the odds');
    expect(said).toMatch(/A Desecration without a boss omen also rests on an assumed spawn weight/);
    expect(said).not.toMatch(/every other probability here is exact/);
  });

  it('says it on a sheet that is not estimated either', () => {
    render(<PriceBasisNote basis={{ ...sheet, estimated: false }} oddsEstimated />);
    expect(screen.getByText('odds estimated')).toBeInTheDocument();
    expect(tipNamed('About the odds')).toMatch('The odds are estimates, not exact');
  });
});

describe('where it is drawn', () => {
  const data = loadShippedPatch(SHIPPED_PATCH_DIR);
  const empty: EngineResult = { frontier: [], plansEvaluated: 1, assumedOdds: false };
  const basis = { estimated: true, caveat: 'All prices are live market data, except essences.', asOf: '2026-12-13', patch: data.patch } as never as EnginePriceBasis;

  it('sits above the step routes, with the note that would have called the odds exact corrected', () => {
    const { container } = render(<FrontierView result={empty} priceBasis={basis} odds={{ data, baseId: 'TwoHand_Swords', modIds: [] }} />);
    expect(container.querySelector(NOTE)).toHaveTextContent('odds estimated');
    expect(tipOf()).toMatch(/Odds on this base are estimated/);
    // One "odds estimated" chip, not two side by side: the price note's sentence moves into its ⓘ.
    expect(screen.getAllByText('odds estimated')).toHaveLength(1);
    const prices = tipNamed('About these prices');
    expect(prices).toMatch('The odds are estimates, not exact');
    expect(prices).not.toMatch(/odds are exact/);
  });

  it('is not drawn a second time under a true-cost card that already shows it, and the odds are still not called exact', () => {
    const { container } = render(
      <FrontierView result={empty} priceBasis={basis} odds={{ data, baseId: 'TwoHand_Swords', modIds: [] }} oddsNoteAbove />,
    );
    expect(container.querySelector(NOTE)).toBeNull();
    // The price note's own chip says it here, since the estimated-odds chip is up in the card.
    expect(screen.getByText('odds estimated')).toBeInTheDocument();
    expect(tipNamed('About the odds')).toBe('The odds are estimates, not exact — see the note on this base.');
    expect(tipNamed('About these prices')).not.toMatch(/odds are exact/);
  });

  // The base picker's hint reads this flag; it comes from the same tags as the note, base by base.
  it('flags each base in the picker list exactly where the note would show', () => {
    for (const b of listBases(data)) {
      expect(b.oddsEstimated ?? false).toBe(assumedWeightsFor(data, b.id).poolAssumed);
    }
    const flag = new Map(listBases(data).map((b) => [b.id, b.oddsEstimated ?? false]));
    expect(flag.get('TwoHand_Swords')).toBe(true);
    expect(flag.get('Daggers')).toBe(false);
  });

  it('is absent from the step routes of a base poe2db weighs, which still say exact', () => {
    const { container } = render(<FrontierView result={empty} priceBasis={basis} odds={{ data, baseId: 'Daggers', modIds: [] }} />);
    expect(container.querySelector(NOTE)).toBeNull();
    expect(screen.queryByText(/odds estimated|odds assumed/)).toBeNull();
    expect(tipNamed('About these prices')).toMatch(/The odds are exact/);
  });

  it('is on Quick odds once a modifier is picked, for the base the item is on', async () => {
    const engine = { data, prices: loadFrozenPrices() };
    const item = { baseId: 'TwoHand_Swords', level: 82, rarity: 'rare' as const, prefixes: [], suffixes: [] };
    const addable = listMods(data, 'TwoHand_Swords').prefixes.slice(0, 3);
    const view = render(<QuickCurrencyCheck engine={engine} item={item} addModId={null} removeModId={null} />);
    expect(document.querySelector(NOTE)).toBeNull();
    view.rerender(<QuickCurrencyCheck engine={engine} item={item} addModId={addable[0]!.id} removeModId={null} />);
    await waitFor(() => expect(document.querySelector(NOTE)).not.toBeNull());
    expect(document.querySelector(NOTE)).toHaveTextContent('odds estimated');
    expect(tipOf(document.querySelector<HTMLElement>(NOTE)!)).toMatch(/Odds on this base are estimated/);
  });

  it('is not on Quick odds for a base poe2db weighs', async () => {
    const engine = { data, prices: loadFrozenPrices() };
    const item = { baseId: 'Daggers', level: 82, rarity: 'rare' as const, prefixes: [], suffixes: [] };
    const addable = listMods(data, 'Daggers').prefixes.slice(0, 3);
    render(<QuickCurrencyCheck engine={engine} item={item} addModId={addable[0]!.id} removeModId={null} />);
    await screen.findByText('Odds with each orb');
    expect(document.querySelector(NOTE)).toBeNull();
  });
});
