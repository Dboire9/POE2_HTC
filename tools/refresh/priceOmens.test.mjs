import { describe, expect, it } from 'vitest';
import { priceOmens } from './priceOmens.mjs';
import { priceProvenance } from './priceProvenance.mjs';

const KEY = 'OmenofAbyssalEchoes';
const line = (units, price = 700) => [{ id: 'omen-of-abyssal-echoes', primaryValue: price, volumePrimaryValue: price * units }];
const base = { quotes: { [KEY]: { price: 1, quantity: 1, unit: 'chaos' } }, exalt: 1, rates: { exalt: 1, chaos: 7.4, divine: 100 } };
const only = (r) => ({ price: r.omens[KEY], kept: r.kept, fallback: r.fallback });

describe('priceOmens', () => {
  it('takes a live quote with a market behind it', () => {
    expect(only(priceOmens(line(1000), { ...base, previous: { [KEY]: 650 } }))).toEqual({ price: 700, kept: [], fallback: [] });
  });

  it('keeps the previous price on a thin day, or when the feed drops the omen', () => {
    for (const feed of [line(1), []]) {
      expect(only(priceOmens(feed, { ...base, previous: { [KEY]: 650 } }))).toEqual({ price: 650, kept: [KEY], fallback: [] });
    }
  });

  it('uses the saved quote only with no previous price', () => {
    expect(only(priceOmens(line(1), { ...base, previous: undefined }))).toEqual({ price: 7.4, kept: [], fallback: [KEY] });
  });

  it('on a new league takes the thin line of the right market', () => {
    expect(only(priceOmens(line(1), { ...base, previous: undefined, newLeague: true }))).toEqual({ price: 700, kept: [], fallback: [] });
  });
});

describe('the sheet says which omens are not live', () => {
  it('names a kept omen', () => {
    expect(priceProvenance({ inferredEssences: 0, fallbackOmens: [], keptOmens: [KEY] })).toEqual({
      estimated: true,
      caveat: 'All prices are live market data, except the Omen of Abyssal Echoes (too thinly traded to price live, so kept at the previous price).',
    });
  });
});
