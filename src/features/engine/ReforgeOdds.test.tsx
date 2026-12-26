import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ReforgeOdds from './ReforgeOdds';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../../packages/optimizer/src/frozenPrices.ts';
import type { ExistingItem } from '../../lib/engineTypes';
import { modWords } from '../../lib/modWords';

// The panel on the real shipped data and the frozen sheet, with Forgemark prices of its own (the frozen sheet
// predates them). The odds themselves are tested in the engine.
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const frozen = loadFrozenPrices();
const engine = { data, prices: { ...frozen, forgemarks: { hide: 1, hide_greater: 100 } } };
const id = (m: string) => `Boots_int/${m}`;
const mods = (...names: string[]) => names.map((n) => ({ modId: id(n), tierDisplay: 1 }));
const boots: ExistingItem = {
  baseId: 'Boots_int', level: 82, rarity: 'rare',
  prefixes: mods('IncreasedLife', 'IncreasedMana', 'LocalEnergyShieldAndStunThreshold'),
  suffixes: mods('StunThreshold', 'ReducedShockDuration', 'LocalAttributeRequirements'),
};
const words = (m: string) => modWords(data.mods.get(id(m))!.text!);

async function open(item: ExistingItem = boots) {
  const view = render(<ReforgeOdds engine={engine} item={item} />);
  await userEvent.click(screen.getByRole('button', { name: /reforge odds/i }));
  return view;
}
const markGroup = () => within(screen.getByRole('group', { name: /^mark/i }));
const tickMark = (m: string) => userEvent.click(markGroup().getByRole('checkbox', { name: words(m) }));
const want = (side: 'Prefixes' | 'Suffixes', m: string) =>
  userEvent.click(within(screen.getByRole('group', { name: side })).getByRole('checkbox', { name: words(m) }));

describe('Reforge odds panel', () => {
  it('takes the ticked marks and wants to a headline', async () => {
    await open();
    expect(screen.getByText('Tick a modifier to mark.')).toBeTruthy();
    await tickMark('LocalEnergyShieldAndStunThreshold');
    await tickMark('LocalAttributeRequirements');
    expect(screen.getByText('Tick what you want.')).toBeTruthy();
    await want('Prefixes', 'MovementVelocity');
    await want('Suffixes', 'FireResistance');
    expect(screen.getByText('All marks land on what you want:')).toBeTruthy();
    expect(screen.getByText('At least one does:')).toBeTruthy();
  });

  it('prices a base per hit, as an average, from the base and the marks', async () => {
    await open();
    await tickMark('LocalAttributeRequirements');
    await want('Suffixes', 'FireResistance');
    const chance = Number(within(screen.getByText('The mark lands on what you want:').closest('p')!)
      .getByText(/%$/).textContent.replace('%', '')) / 100;
    fireEvent.change(screen.getByRole('textbox', { name: /a base like this costs/i }), { target: { value: '60,5' } });
    const line = screen.getByText(/until one hits/);
    // Above item level 64 the grade is Greater: 100 a mark, so (60.5 + 100) per base.
    const shown = Number(line.textContent.match(/, ([\d,.]+) ex/)![1]!.replace(/,/g, ''));
    expect(Math.abs(shown / (160.5 / chance) - 1)).toBeLessThan(0.01);
    expect(screen.getByText('average')).toBeTruthy();
  });

  it('a chosen worst tier narrows the odds', async () => {
    await open();
    await tickMark('LocalAttributeRequirements');
    await want('Suffixes', 'FireResistance');
    const chance = () => screen.getByText('The mark lands on what you want:').parentElement!.textContent;
    const any = chance();
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: /worst tier wanted/i });
    fireEvent.change(select, { target: { value: select.options[select.options.length - 1]!.value } });
    expect(chance()).not.toBe(any);
  });

  it('names the rune a modifier comes from, where an ordinary one reads the same', async () => {
    const at = (m: string) => ({ modId: `Gloves_dex/${m}`, tierDisplay: 1 });
    await open({
      baseId: 'Gloves_dex', level: 82, rarity: 'rare', prefixes: [at('IncreasedLife')], suffixes: [], runes: ['kolrs-hunt'],
    });
    await userEvent.click(markGroup().getByRole('checkbox'));
    const suffixes = within(screen.getByRole('group', { name: 'Suffixes' }));
    const crit = suffixes.getAllByRole('checkbox', { name: /increased Critical Hit Chance/ });
    expect(crit).toHaveLength(2);
    expect(crit.filter((c) => /from Kolr’s Hunt/.test(c.closest('label')!.textContent))).toHaveLength(1);
  });

  it('refuses the basic grade above item level 64 and says why', async () => {
    await open();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Scarlet Hide/ }).disabled).toBe(true);
    expect(screen.getByText('Scarlet Hide: up to item level 64')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Incurable Hide · 100 ex/ }).getAttribute('aria-pressed')).toBe('true');
    // The frozen sheet has no Perfect price here: said, never read as 0.
    expect(screen.getByRole('button', { name: /^Undying Hide · no price/ })).toBeTruthy();
  });

  it('drops the mark of a modifier that leaves the item', async () => {
    const view = await open();
    await tickMark('LocalAttributeRequirements');
    view.rerender(<ReforgeOdds engine={engine} item={{ ...boots, suffixes: mods('StunThreshold') }} />);
    expect(screen.getByText('Tick a modifier to mark.')).toBeTruthy();
  });

  it('a desecrated modifier takes a mark like any other', async () => {
    await open({ ...boots, prefixes: [{ modId: id('IncreasedLife'), tierDisplay: 1, desecrated: true }] });
    await tickMark('IncreasedLife');
    expect(markGroup().getByRole<HTMLInputElement>('checkbox', { name: words('IncreasedLife') }).checked).toBe(true);
    expect(screen.queryByText('Tick a modifier to mark.')).toBeNull();
  });

  it('a Magic item takes a mark too', async () => {
    await open({ ...boots, rarity: 'magic' as const, prefixes: mods('IncreasedLife'), suffixes: [] });
    await tickMark('IncreasedLife');
    expect(await screen.findByText('What can come out')).toBeInTheDocument();
  });

  it.each([
    ['a fractured item', { ...boots, prefixes: [{ modId: id('IncreasedLife'), tierDisplay: 1, fractured: true }] }, /can’t be reforged again/],
  ])('says why %s takes no mark', async (_, item, reason) => {
    await open(item);
    expect(screen.getByText(reason)).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
