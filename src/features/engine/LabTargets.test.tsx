import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import LabTargets from './LabTargets';
import type { EngineMod } from '../../lib/engine';
import type { LabCraft } from './useLabCraft';

/**
 * The marks on the target rows are explained by ⓘs on the rows and in their ⋯ (the text rule, 2026-12-15). What the player must act on stays a visible line; the boss omen's
 * 1-in-N is an approximation, a disclosure, so it is a chip on screen and not only an ⓘ.
 */
const mod = (id: string, source: EngineMod['source'], type: EngineMod['type'] = 'suffix'): EngineMod => ({
  id, text: `Text of ${id}`, type, family: id, source, tiers: [{ display: 1, label: 'T1', name: 't', ilvl: 1, values: [] }],
} as unknown as EngineMod);

const labOf = (over: Partial<Record<keyof LabCraft, unknown>> = {}): LabCraft => {
  const ds = mod('ds', 'desecrated');
  return {
    targets: [{ modId: 'ds', tierDisplay: 1 }], freeSlots: 0, slots: [{ members: [0] }], engine: undefined,
    baseId: 'Wands', addingTo: null, setAddingTo: vi.fn(), modById: new Map([['ds', ds]]),
    fractured: new Set<string>(), pinned: new Set<string>(), regularEssenceUsed: false, patchTarget: vi.fn(),
    toggleFractured: vi.fn(), togglePinned: vi.fn(), pinEffect: 'the budget search will never relax it',
    removeTarget: vi.fn(), startAlternative: vi.fn(), spare: { prefixes: 0, suffixes: 0 }, setSpare: vi.fn(),
    essenceFractureConflict: false, desecratedUsed: true, bossTargetable: true, normalTargets: 0, craftFound: false,
    level: 82, budget: '', askTimes: vi.fn(), spareBlock: () => null,
    ...over,
  } as unknown as LabCraft;
};
const tip = (name: string): string => {
  fireEvent.click(screen.getByRole('button', { name }));
  const text = (screen.getByRole('note', { name }).textContent ?? '').replace(/\s+/g, ' ');
  fireEvent.click(screen.getByRole('button', { name }));
  return text;
};

describe('LabTargets — the legend under the targets', () => {
  it('marks the boss omen’s odds as approximate, with the reason behind its ⓘ', () => {
    render(<LabTargets lab={labOf()} />);
    expect(screen.getByText('approximate')).toBeInTheDocument();
    expect(tip('Why approximate')).toMatch(/the weights are unknown, so this is an approximation/);
    expect(tip('About desecrated mods')).toMatch(/A bone offers three modifiers and you keep one/);
  });

  it('claims no approximation where no boss omen can narrow the draw, and says why in the ⓘ', () => {
    render(<LabTargets lab={labOf({ bossTargetable: false })} />);
    expect(screen.queryByText('approximate')).toBeNull();
    expect(tip('About desecrated mods')).toMatch(/Weapon or Jewellery only/);
  });

  it('says on screen what a from-scratch desecrated target needs, because the search is empty without it', () => {
    render(<LabTargets lab={labOf()} />);
    expect(screen.getByText(/from scratch, a Desecration needs a Rare first/)).toBeInTheDocument();
    expect(tip('Why three rollable mods')).toMatch(/comes back empty/);
  });

  it('does not ask for three rollable mods once there are three', () => {
    render(<LabTargets lab={labOf({ normalTargets: 3 })} />);
    expect(screen.queryByText(/a Desecration needs a Rare first/)).toBeNull();
  });

  it('offers what “Must have” means, one tap away, once there is a Budget', () => {
    const plain = mod('ds', 'normal');
    render(<LabTargets lab={labOf({ budget: '5', modById: new Map([['ds', plain]]) })} />);
    fireEvent.click(screen.getByRole('button', { name: 'More choices for Text of ds' }));
    expect(tip('About must have')).toMatch(/Mark them all and there’s nothing left for it to search/);
    expect(screen.queryByRole('button', { name: 'About desecrated mods' })).toBeNull();
  });

  // The tier list offers what the item level can roll; a tier chosen before the level dropped stays, marked.
  it('offers only the tiers the item level can roll, and keeps a chosen one that it cannot', () => {
    const tiers = [{ display: 1, label: 'T1', name: 'a', ilvl: 80, values: ['9'] }, { display: 2, label: 'T2', name: 'b', ilvl: 40, values: ['5'] }, { display: 3, label: 'T3', name: 'c', ilvl: 1, values: ['1'] }];
    const m = { ...mod('ds', 'normal'), tiers } as unknown as EngineMod;
    const lab = (tierDisplay: number) => labOf({ level: 50, desecratedUsed: false, modById: new Map([['ds', m]]), targets: [{ modId: 'ds', tierDisplay }] });
    const options = () => screen.getAllByRole('option').map((o) => o.textContent);
    const { rerender } = render(<LabTargets lab={lab(2)} />);
    expect(options()).toEqual(['tier 2 or better · 5', 'tier 3 or better · 1']);
    expect(screen.queryByText(/needs item level/)).toBeNull();
    rerender(<LabTargets lab={lab(1)} />);
    expect(options()).toEqual(['best tier · 9', 'tier 2 or better · 5', 'tier 3 or better · 1']);
    expect(screen.getByText('needs item level 80')).toBeInTheDocument();
  });

  it('keeps the essence-and-fracture conflict on screen, since the craft cannot be planned until it is fixed', () => {
    render(<LabTargets lab={labOf({ essenceFractureConflict: true })} />);
    expect(screen.getByText(/Can’t be planned: a regular/)).toHaveTextContent(/Untick “Already fractured on my base” under ⋯, or remove the essence-only modifier\./);
    expect(tip('How to end up fractured')).toMatch(/craft the item from white first, then fracture it/);
  });
});

describe('LabTargets — any elemental resistance', () => {
  const res = (el: string): EngineMod => ({
    ...mod(el, 'normal'), text: `+#% to ${el} Resistance`, family: `${el}Resistance`,
    tiers: [90, 40, 1].map((ilvl, i) => ({ display: i + 1, label: '', name: 't', ilvl, range: '', values: [`${30 - i * 10}%`] })),
  });
  const three = ['Fire', 'Cold', 'Lightning'].map(res);
  const lab = (over: Partial<Record<keyof LabCraft, unknown>> = {}) => labOf({
    targets: three.map((m) => ({ modId: m.id, tierDisplay: 2, slot: 0 })), slots: [{ id: 0, type: 'suffix', members: [0, 1, 2] }],
    modById: new Map(three.map((m) => [m.id, m])), desecratedUsed: false, ...over,
  });
  const NAME = 'Any elemental resistance';
  const tiers = () => screen.getAllByRole('combobox', { name: /^Target tier for / });

  it('is one row with one tier, which it asks of all three', () => {
    const l = lab();
    render(<LabTargets lab={l} />);
    expect(screen.queryByText('Any one of')).toBeNull();
    const tier = screen.getByRole('combobox', { name: `Target tier for ${NAME}` });
    // Tier 1 needs item level 90, and this item is 82: not on offer.
    expect([...tier.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['tier 2 or better · 20%', 'tier 3 or better · 10%']);
    fireEvent.change(tier, { target: { value: '3' } });
    expect((l.patchTarget as ReturnType<typeof vi.fn>).mock.calls).toEqual(['Fire', 'Cold', 'Lightning'].map((id) => [id, { tierDisplay: 3 }]));
  });

  it('goes in one press, all three together', () => {
    const l = lab();
    render(<LabTargets lab={l} />);
    fireEvent.click(screen.getByRole('button', { name: `Remove ${NAME} from the target` }));
    expect((l.removeTarget as ReturnType<typeof vi.fn>).mock.calls).toEqual([['Fire', 'Cold', 'Lightning']]);
  });

  it('opens into its three modifiers, where one alone can be marked', () => {
    render(<LabTargets lab={lab()} />);
    fireEvent.click(screen.getByRole('button', { name: `More choices for ${NAME}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Set each on its own' }));
    expect(screen.getByText('Any one of')).toBeInTheDocument();
    expect(tiers()).toHaveLength(3);
  });

  it('is drawn one by one when one of the three is fractured, a must have, or at a tier of its own', () => {
    const apart = lab();
    for (const l of [
      lab({ fractured: new Set(['Cold']) }), lab({ pinned: new Set(['Fire']) }),
      { ...apart, targets: apart.targets.map((t, i) => (i === 0 ? { ...t, tierDisplay: 3 } : t)) },
    ]) {
      const { unmount } = render(<LabTargets lab={l} />);
      expect(tiers()).toHaveLength(3);
      unmount();
    }
  });

  const two = () => lab({
    targets: [0, 1].flatMap((slot) => three.map((m) => ({ modId: m.id, tierDisplay: 2, slot }))),
    slots: [0, 1].map((id) => ({ id, type: 'suffix', members: [0, 1, 2].map((i) => i + 3 * id) })),
  });
  const many = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'How many of them' });

  it('asks for any one or any two, and says why two cannot be picked', () => {
    const l = lab();
    const { unmount } = render(<LabTargets lab={l} />);
    expect(many().value).toBe('1');
    fireEvent.change(many(), { target: { value: '2' } });
    expect((l.askTimes as ReturnType<typeof vi.fn>).mock.calls).toEqual([[0, 2]]);
    unmount();
    render(<LabTargets lab={lab({ spareBlock: () => 'This side is full (max 3)' })} />);
    expect(screen.getByRole('option', { name: 'any two: this side is full' })).toBeDisabled();
  });

  it('draws two of them as one row, which can always go back to one', () => {
    const l = { ...two(), spareBlock: () => 'This side is full (max 3)' };
    render(<LabTargets lab={l} />);
    expect(screen.getAllByRole('button', { name: 'Remove Any two elemental resistances from the target' })).toHaveLength(1);
    expect(many().value).toBe('2');
    expect(screen.getByRole('option', { name: 'any two' })).toBeEnabled();
    fireEvent.change(many(), { target: { value: '1' } });
    expect((l.askTimes as ReturnType<typeof vi.fn>).mock.calls).toEqual([[0, 1]]);
    fireEvent.click(screen.getByRole('button', { name: 'More choices for Any two elemental resistances' }));
    fireEvent.click(screen.getByRole('button', { name: 'Set each on its own' }));
    expect(many().selectedOptions[0]).toHaveTextContent('Any two of');
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(3);
  });
});
