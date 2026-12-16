import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import RuneHint from './RuneHint';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import type { Rates } from '../../lib/currency';
import type { TargetInput } from '../../lib/engineTypes';

// The browser's copy of the patch: this hint runs in the app, where `tiers[].stats` is never downloaded.
// Against the full file it passed while the app showed no hint at all.
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const RATES: Rates = { chaos: 15.55, divine: 190 };
const PRICED = { 'rune:passion-of-aldur': 12.13 };
const FIRE = 'Staves/DamageGainedAsFire';
const COLD = 'Staves/DamageGainedAsCold';

afterEach(cleanup);

/** The hint is one sentence built from several interpolations, so React splits it across text nodes
 *  and a per-node query would miss phrases that plainly render. Read what the panel actually says. */
const plain = (modIds: readonly string[]): TargetInput[] => modIds.map((modId) => ({ modId, tierDisplay: 1 }));
const show = (modIds: string[], prices: Record<string, number> | undefined = PRICED): string =>
  render(<RuneHint data={data} baseId="Staves" targets={plain(modIds)} prices={prices} rates={RATES} />)
    .container.textContent ?? '';

describe('the rune hint', () => {
  it('says nothing until two of them are chosen', () => {
    expect(show([FIRE])).toBe('');
  });

  it('says nothing for targets it has no route for', () => {
    expect(show(['Staves/Intelligence', 'Staves/WeaponSpellDamage'])).toBe('');
  });

  it('names the rune, the result and the price once two are chosen', () => {
    const text = show([FIRE, COLD]);
    expect(text).toMatch(/passion-of-aldur/);
    expect(text).toMatch(/2× fire/);
    expect(text).toMatch(/12\.1 ex/);
  });

  /**
   * Both costs beyond the price, stated because neither is in the plan's arithmetic: the rune is
   * SOCKETED rather than spent, and it converts every one of them — so a sibling the player meant to
   * keep does not survive. A price with those omitted would read as the whole cost.
   */
  it('states the socket it spends and the conversion it forces', () => {
    const text = show([FIRE, COLD]);
    // On screen a chip says there is more to pay than the price; the sentence is behind its ⓘ.
    expect(text).toMatch(/spends a socket/);
    fireEvent.click(screen.getByRole('button', { name: 'About the rune' }));
    const said = screen.getByRole('note', { name: 'About the rune' }).textContent ?? '';
    expect(said).toMatch(/rune socket/);
    expect(said).toMatch(/EVERY/);
  });

  /**
   * `stepCost` charges 0 for a key the sheet lacks, so an absent price is a FREE rune everywhere else
   * in this app. Here it must simply go unmentioned — quoting "0 ex" would be the same lie in words.
   */
  it('quotes no price at all when the sheet has none, rather than quoting zero', () => {
    const text = show([FIRE, COLD], {});
    expect(text).toMatch(/passion-of-aldur/);
    expect(text).not.toMatch(/ex\b/);
  });

  it('says nothing on a base that cannot roll them', () => {
    const { container } = render(
      <RuneHint data={data} baseId="Rings" targets={plain(['Rings/AllResistances', 'Rings/ChaosResistance'])}
        prices={PRICED} rates={RATES} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing for a base id that does not exist', () => {
    const { container } = render(
      <RuneHint data={data} baseId="NotABase" targets={plain([FIRE, COLD])} prices={PRICED} rates={RATES} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  /** Alternatives fill ONE place on the item: Extra Fire beside "Cold or Lightning" fuses two, not three. */
  it('counts a slot of alternatives once', () => {
    const targets: TargetInput[] = [
      { modId: FIRE, tierDisplay: 1 },
      { modId: COLD, tierDisplay: 1, slot: 0 },
      { modId: 'Staves/DamageGainedAsLightning', tierDisplay: 1, slot: 0 },
    ];
    const text = render(<RuneHint data={data} baseId="Staves" targets={targets} prices={PRICED} rates={RATES} />)
      .container.textContent ?? '';
    expect(text).toMatch(/2× fire/);
    expect(text).not.toMatch(/3×/);
  });
});
