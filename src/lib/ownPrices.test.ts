import { beforeEach, describe, expect, it } from 'vitest';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { stepCost } from '../../packages/optimizer/src/cost.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { listingOf, priceOfListing, withOwnPrices } from '../../packages/optimizer/src/ownPrices.ts';
import { craftSig } from './craftAlong';
import { listMods, optimize, pricedWith } from './engine.ts';
import { listingName } from './listingNames';
import { emptyMethod, methodCraftInfo, methodRequest, type LabRequest } from './methodRules';
import { clearOwnPrices, getOwnPrices, MAX_PRICE, ownPricesIn, setOwnPrice } from './ownPrices';
import { sheetAge } from './sheetAge';
import { runSolve } from './solve.ts';

const data = loadPatch('data/patches/0.5.0');
const eng = { data, prices: loadFrozenPrices() };
const wand = listMods(data, 'Wands');
const targets = [wand.prefixes[0]!, wand.suffixes[0]!].map((m) => ({ modId: m.id, tierDisplay: 99 }));
const lab: LabRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets, uses: true, baseCost: 5 };
const solve = (req: LabRequest) => {
  const res = runSolve(eng, req);
  if (res.kind !== 'lab') throw new Error('wrong kind');
  return res;
};

describe('the player’s own prices', () => {
  it('reach the average cost, the counts and the step lists of one solve, and the figure still adds up', () => {
    const market = solve(lab);
    const orb = market.markov.uses!.find((u) => u.kind === 'orb' && u.price > 0)!;
    const own = { [orb.key]: orb.price * 50 };
    const mine = solve({ ...lab, ownPrices: own });
    expect(mine.markov.expectedCost).toBeGreaterThan(market.markov.expectedCost);
    for (const u of mine.markov.uses!) if (u.key === orb.key) expect(u.price).toBeCloseTo(orb.price * 50, 9);
    const sum = mine.markov.uses!.reduce((s, u) => s + u.price * u.count, 0) + mine.markov.restartCost! * mine.markov.restarts!;
    expect(sum / mine.markov.expectedCost).toBeCloseTo(1, 3);
    const spent = mine.result.frontier.flatMap((p) => p.steps.flatMap((s) => s.spends!)).filter((p) => p.key === orb.key);
    expect(spent.length).toBeGreaterThan(0);
    for (const p of spent) expect(p.price).toBeCloseTo(orb.price * 50, 9);
    // The same as a sheet that had always said so.
    const sheet = runSolve({ data, prices: withOwnPrices(eng.prices, own) }, lab);
    expect(sheet.kind === 'lab' && sheet.markov.expectedCost).toBe(mine.markov.expectedCost);
  });

  it('a currency counted as free still gives a plan that finishes, at a cost no higher', () => {
    const market = solve(lab).markov.expectedCost;
    for (const key of ['transmute', 'augment', 'regal', 'chaos', 'annul']) {
      const m = solve({ ...lab, ownPrices: { [key]: 0 } }).markov;
      expect(m.bound, key).toBe('exact');
      expect(m.expectedCost, key).toBeLessThanOrEqual(market * (1 + 1e-6));
      expect(m.nodes.some((n) => n.isGoal), key).toBe(true);
    }
  });

  it('are ignored by a starter recipe, whose sheet holds no prices', () => {
    const { baseCost: _base, ...rest } = lab;
    const found: LabRequest = { ...rest, priceBasis: 'found' };
    expect(solve({ ...found, ownPrices: { transmute: 900 } }).markov.expectedCost).toBe(solve(found).markov.expectedCost);
  });

  it('follow the plan into Check my method, and leave a saved Craft along session its place', () => {
    const req = { ...lab, ownPrices: { regal: 40 } };
    const info = methodCraftInfo(data, req, undefined);
    expect(methodRequest(req, emptyMethod(info), solve(lab).markov).ownPrices).toEqual({ regal: 40 });
    const { uses: _uses, ...old } = lab;
    expect(craftSig('lab', req)).toBe(craftSig('lab', old));
  });
});

describe('listings', () => {
  it('a bone’s and a Forgemark’s price belong to their own listing, never to another base’s', () => {
    const at = (base: string) => data.bases.get(base)!.category;
    const jaw = listingOf('desecrate', at('Wands'));
    const collar = listingOf('desecrate', at('Rings'));
    expect(jaw).toBe('bone:jawbone');
    expect(listingOf('desecrate_ancient', at('Wands'))).toBe('bone:jawbone_ancient');
    const p = withOwnPrices(eng.prices, { [jaw]: 777 });
    expect(priceOfListing(p, jaw)).toBe(777);
    expect(priceOfListing(p, collar)).toBe(priceOfListing(eng.prices, collar));
  });

  it('nothing typed is the sheet itself; the Exalted Orb, a negative and a non-number are never laid on it', () => {
    expect(withOwnPrices(eng.prices, undefined)).toBe(eng.prices);
    expect(withOwnPrices(eng.prices, { exalt: 3, regal: -1, chaos: NaN })).toBe(eng.prices);
    expect(pricedWith(eng, {})).toBe(eng);
    // Typing one after another never loses the market's own sheet.
    const twice = pricedWith(pricedWith(eng, { regal: 9 }), { chaos: 9 });
    expect(twice.market).toBe(eng.prices);
    expect(twice.prices.currency.regal).toBe(eng.prices.currency.regal);
  });

  it('are named as the game names them', () => {
    const essence = [...data.mods.values()].find((m) => m.tiers.some((t) => /^Greater Essence/.test(t.name ?? '')))!;
    const greater = essence.tiers.find((t) => /^Greater Essence/.test(t.name ?? ''))!.name;
    expect(listingName(data, `essence:greater:${essence.id}`)).toBe(greater);
    expect(listingName(data, 'exalt_perfect')).toBe('Perfect Exalted Orb');
    expect(listingName(data, 'annul')).toBe('Orb of Annulment');
    expect(listingName(data, 'catalyst_cold')).toBe('Tul’s Catalyst');
    expect(listingName(data, 'OmenofCatalysingExaltation')).toBe('Omen of Catalysing Exaltation');
    expect(listingName(data, 'bone:jawbone')).toBe('Preserved Jawbone');
    expect(listingName(data, 'bone:rib_ancient')).toBe('Ancient Rib');
    expect(listingName(data, 'OmenofSinistralExaltation')).toBe('Omen of Sinistral Exaltation');
  });
});

describe('a step’s parts', () => {
  it('sum to what one run of the list costs', () => {
    const { frontier } = optimize(eng, 'Wands', 82, targets);
    expect(frontier.length).toBeGreaterThan(0);
    for (const plan of frontier) {
      const total = plan.steps.flatMap((s) => s.spends!).reduce((n, p) => n + p.price, 0);
      expect(total).toBeCloseTo(plan.perAttempt, 6);
    }
    expect(stepCost(eng.prices, { currency: 'exalt', constrainTo: 'prefix' })).toBeGreaterThan(1);
  });
});

describe('the store', () => {
  beforeEach(clearOwnPrices);

  it('keeps a price in the browser, forgets a cleared one, and refuses what no currency costs', () => {
    setOwnPrice('regal', { ex: 4, unit: 'exalt' });
    setOwnPrice('annul', { ex: 200, unit: 'divine' });
    expect(ownPricesIn(getOwnPrices())).toEqual({ ownPrices: { annul: 200, regal: 4 } });
    expect(Object.values(localStorage).join('')).toContain('regal');
    setOwnPrice('regal', undefined);
    setOwnPrice('chaos', { ex: MAX_PRICE * 2, unit: 'exalt' });
    expect(ownPricesIn(getOwnPrices())).toEqual({ ownPrices: { annul: 200 } });
    clearOwnPrices();
    expect(ownPricesIn(getOwnPrices())).toEqual({});
  });
});

describe('how old the sheet is', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  it.each([
    ['2026-12-23T11:20:00Z', 'under an hour ago'],
    ['2026-12-23T12:03:00Z', 'under an hour ago'],
    ['2026-12-23T08:59:00Z', '3 h ago'],
    ['2026-12-21T08:59:00Z', '2026-12-21'],
    [undefined, '2026-12-21'],
    ['not a time', '2026-12-21'],
  ])('%s reads %s', (at, said) => {
    expect(sheetAge({ asOf: '2026-12-21', ...(at === undefined ? {} : { at }) }, now)).toBe(said);
  });
});
