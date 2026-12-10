// The omen list the price bot reads from poe.ninja's Ritual feed, and the slug it asks for each by.

import { describe, it, expect } from 'vitest';
import { OMEN_KEYS, omenId } from './omenKeys.mjs';
import { omenName } from './priceProvenance.mjs';

describe('omenId', () => {
  it('slugs a key the way poe.ninja files it', () => {
    expect(omenId('OmenofSinistralAnnulment')).toBe('omen-of-sinistral-annulment');
    expect(omenId('OmenoftheBlackblooded')).toBe('omen-of-the-blackblooded');
    expect(omenId('OmenofWhittling')).toBe('omen-of-whittling');
  });

  // Checked against the live Ritual feed 2026-12-10 (Standard): both lines exist under these ids.
  it('slugs the two Erasure omens to the ids the feed carries', () => {
    expect(omenId('OmenofSinistralErasure')).toBe('omen-of-sinistral-erasure');
    expect(omenId('OmenofDextralErasure')).toBe('omen-of-dextral-erasure');
  });
});

describe('OMEN_KEYS', () => {
  it('prices the Erasure omens, once each', () => {
    expect(OMEN_KEYS).toContain('OmenofSinistralErasure');
    expect(OMEN_KEYS).toContain('OmenofDextralErasure');
    expect(new Set(OMEN_KEYS).size).toBe(OMEN_KEYS.length);
  });

  it('names the Erasure omens for a player when one falls back to a quote', () => {
    expect(omenName('OmenofSinistralErasure')).toBe('Omen of Sinistral Erasure');
    expect(omenName('OmenofDextralErasure')).toBe('Omen of Dextral Erasure');
  });
});
