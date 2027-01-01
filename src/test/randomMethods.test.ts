import { describe, expect, it } from 'vitest';
import { loadPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { mulberry32 } from '../../packages/optimizer/src/simulate.ts';
import type { McAction } from '../../packages/optimizer/src/markovActions.ts';
import type { Method } from '../../packages/optimizer/src/markovMethod.ts';
import type { EngineMethodResult, EngineMethodRow } from '../lib/engineTypes.ts';
import { methodCraftInfo, moveAllowed, type LabRequest } from '../lib/methodRules.ts';
import { checkNight, loosened, methodFault, randomRule, sharedName } from './randomMethods.ts';

const eng = { data: loadPatch(SHIPPED_PATCH_DIR), prices: loadFrozenPrices() };
const row = (costsYou: number): EngineMethodRow => ({ costsYou }) as EngineMethodRow;
const played = (meanCost: number, stdErr: number) => ({ replay: { runs: 1e4, meanCost, stdErr } }) as Pick<Extract<EngineMethodResult, { ok: true }>, 'replay'>;
const checked = (over: Partial<Extract<EngineMethodResult, { ok: true }>> = {}): EngineMethodResult => ({
  ok: true, cost: 120, best: { cost: 100, bound: 'exact' }, gap: 20, where: [row(12), row(5)], elsewhere: { states: 2, costsYou: 3 }, keepsOffers: false, notes: [], ...over,
});

describe('what is wrong with a checked method', () => {
  it('nothing, where its rows add up to the gap and it plays at its cost', () => {
    expect(methodFault(checked(), 100, false)).toBeUndefined();
    expect(methodFault(checked(played(121, 1)), 100, false)).toBeUndefined();
    expect(methodFault(checked({ cost: 100, gap: 0, where: [], elsewhere: undefined }), 100, true)).toBeUndefined();
  });

  it('a loss that is on no row, as a catalyst’s was', () => {
    expect(methodFault(checked({ where: [row(12)] }), 100, false)).toMatch(/rows add up to 15/);
    expect(methodFault(checked({ elsewhere: undefined }), 100, false)).toMatch(/rows add up to 17/);
  });

  it('a method under the best plan, or compared with another', () => {
    expect(methodFault(checked({ cost: 90, gap: -10, where: [row(-10)], elsewhere: undefined }), 100, false)).toMatch(/less than the best/);
    expect(methodFault(checked(), 101, false)).toMatch(/compared with/);
    expect(methodFault(checked({ gap: undefined }), 100, false)).toMatch(/no gap/);
  });

  it('the best plan’s own rules costing more than it, or not playable', () => {
    expect(methodFault(checked(), 100, true)).toMatch(/is the best plan/);
    const stop = (kind: 'not-possible' | 'unavailable'): EngineMethodResult => ({ ok: false, stop: { kind, message: 'no' } });
    expect(methodFault(stop('not-possible'), 100, true)).toMatch(/cannot be played/);
    expect(methodFault(stop('not-possible'), 100, false)).toBeUndefined();
    expect(methodFault(stop('unavailable'), 100, false)).toMatch(/cannot be played/);
  });

  it('a play further from the cost than the dice explain, and not a rough one', () => {
    expect(methodFault(checked(played(132, 1)), 100, false)).toMatch(/plays at 132/);
    expect(methodFault(checked(played(132, 2.5)), 100, false)).toBeUndefined();
  });
});

describe('two moves that share a name', () => {
  it('is none for moves that differ, nor for one move met twice', () => {
    expect(sharedName([
      { currency: 'exalt', strength: 'greater' }, { currency: 'exalt', strength: 'greater', catalyst: 'life' }, { strength: 'greater', currency: 'exalt' },
      { currency: 'exalt', strength: 'greater', side: undefined },
    ])).toBeUndefined();
  });

  it('is found by any detail the name leaves out', () => {
    const odd = { currency: 'exalt', strength: 'greater', anew: true } as unknown as McAction;
    expect(sharedName([{ currency: 'exalt', strength: 'greater' }, odd])).toMatch(/share a name/);
  });
});

describe('a craft of the night', () => {
  const ring: LabRequest = {
    kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 4 }], effort: { maxMillis: 15_000, maxNodes: 100 },
  };

  it('is given rules its own editor offers, catalysts and orbs among them', () => {
    const info = { ...methodCraftInfo(eng.data, ring, undefined), desecration: true };
    const rng = mulberry32(5);
    const rules = Array.from({ length: 300 }, () => randomRule(rng, info));
    for (const r of rules) expect(moveAllowed(r.move, info), JSON.stringify(r)).toBe(true);
    const moves = new Set(rules.map((r) => r.move.currency));
    for (const c of ['exalt', 'chaos', 'annul', 'augment', 'regal', 'desecrate', 'fracture']) expect([...moves]).toContain(c);
    expect(rules.some((r) => r.move.currency === 'exalt' && r.move.catalyst)).toBe(true);
  });

  it('is given its best plan with one detail left out', () => {
    const info = methodCraftInfo(eng.data, ring, undefined);
    const rng = mulberry32(1);
    const method: Method = {
      rules: [{ when: [], move: { currency: 'annul' } }, { when: [], move: { currency: 'exalt', strength: 'greater', catalyst: 'life', side: 'prefix' } }], otherwise: { currency: 'restart' },
    };
    const moves = new Set(Array.from({ length: 60 }, () => loosened(rng, method, info)!).map((m) => {
      expect(m.rules[0]).toEqual(method.rules[0]);
      return JSON.stringify(m.rules[1]!.move);
    }));
    expect(moves).toEqual(new Set([
      '{"currency":"exalt","catalyst":"life","side":"prefix","strength":"base"}', '{"currency":"exalt","strength":"greater","side":"prefix"}',
      '{"currency":"exalt","strength":"greater","catalyst":"life"}',
    ]));
    const bare: Method = { ...method, rules: [method.rules[0]!, { when: [], move: { currency: 'exalt', strength: 'base' } }] };
    expect(loosened(rng, bare, info)).toBeUndefined();
  });

  it('has its best plan and altered ones checked, and passes', () => {
    const methods: Method[] = [];
    expect(checkNight(eng, { ...ring, playOut: true }, 3, (m) => { methods.push(m); })).toMatchObject({ kind: 'agrees' });
    expect(methods.length).toBeGreaterThan(2);
  });
});
