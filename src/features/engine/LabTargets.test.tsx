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
    level: 82, budget: '',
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
