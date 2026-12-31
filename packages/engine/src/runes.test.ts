import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALDUR_RUNE_BY_ELEMENT, RUNES, RUNE_BY_ID, aldurEats, runePriceKey, runesFor, withRunes } from './runes.ts';
import { limitsOf } from './item.ts';
import { loadPatch, SHIPPED_PATCH_DIR } from './loadPatch.ts';

const data = loadPatch('data/patches/0.5.0');
const byCategory = (category: string) => {
  const b = [...data.bases.values()].find((x) => x.category === category);
  if (!b) throw new Error(`no base in category ${category}`);
  return b;
};

describe('the rune table', () => {
  it('names every rune once, under poe.ninja’s own id', () => {
    expect(new Set(RUNES.map((r) => r.id)).size).toBe(RUNES.length);
    for (const r of RUNES) {
      expect(r.id).toMatch(/^[a-z0-9-]+$/);
      expect(r.name.length).toBeGreaterThan(0);
      expect(RUNE_BY_ID.get(r.id)).toBe(r);
    }
  });

  it('prices each one under a key that cannot collide with a currency', () => {
    expect(runePriceKey('astrids-creativity')).toBe('rune:astrids-creativity');
  });

  it('fits each rune to the bases the game gives it', () => {
    const gloves = runesFor(byCategory('Gloves')).map((r) => r.id);
    expect(gloves).toContain('kolrs-hunt');   // Marksman
    expect(gloves).toContain('katlas-gloom'); // Decay
    expect(gloves).not.toContain('uhtreds-sidereus'); // Boots only
    expect(gloves).not.toContain('passion-of-aldur'); // weapons only

    // "All Equipment" in the data — the two that change the limits fit everything.
    for (const category of ['Gloves', 'Boots', 'Wands', 'Rings']) {
      const ids = runesFor(byCategory(category)).map((r) => r.id);
      expect(ids).toContain('astrids-creativity');
      expect(ids).toContain('serles-triumph');
    }

    const wand = runesFor(byCategory('Wands')).map((r) => r.id);
    expect(wand).toContain('thruds-might'); // Destruction, "Martial Or Caster Weapon"
    expect(runesFor(byCategory('Rings')).map((r) => r.id)).not.toContain('thruds-might');
  });

  /**
   * Each element comes from the rune's OWN stat text in the game data — `RuneConvertLightning` reads
   * "Transforms all Fire and Cold modifiers on the item into equivalent Lightning modifiers" — where
   * before the scan only fire was traced and the other three were left out rather than guessed.
   */
  it('names an Aldur rune for each element, and what it eats', () => {
    expect([...ALDUR_RUNE_BY_ELEMENT]).toEqual([
      ['fire', 'passion-of-aldur'],
      ['lightning', 'ire-of-aldur'],
      ['cold', 'breath-of-aldur'],
      ['chaos', 'betrayal-of-aldur'],
    ]);
    expect(aldurEats('passion-of-aldur')).toEqual(['cold', 'lightning']);
    expect(aldurEats('betrayal-of-aldur')).toEqual(['fire', 'cold', 'lightning']);
    expect(aldurEats('kolrs-hunt')).toEqual([]); // not a converting rune
  });
});

describe('withRunes — the base a craft actually runs on', () => {
  const sceptre = byCategory('Sceptres');

  it('leaves the base alone when nothing is socketed', () => {
    expect(withRunes(sceptre, [])).toBe(sceptre);
    expect(limitsOf(withRunes(sceptre, []))).toEqual({ prefixes: 3, suffixes: 3, crafted: 1 });
  });

  it('raises the crafted limit for Astrid’s Creativity, and the suffix one for Serle’s Triumph', () => {
    expect(limitsOf(withRunes(sceptre, ['astrids-creativity'])).crafted).toBe(2);
    expect(limitsOf(withRunes(sceptre, ['serles-triumph'])).suffixes).toBe(4);
    // Both at once, each raising only its own limit.
    expect(limitsOf(withRunes(sceptre, ['astrids-creativity', 'serles-triumph'])))
      .toEqual({ prefixes: 3, suffixes: 4, crafted: 2, change: { prefixes: 0, suffixes: 1 } });
  });

  it('ignores a rune that does not fit the base, and an id it has never heard of', () => {
    // Uhtred's Sidereus is boots-only, so on a Sceptre it changes nothing.
    expect(withRunes(sceptre, ['uhtreds-sidereus'])).toBe(sceptre);
    expect(withRunes(sceptre, ['no-such-rune'])).toBe(sceptre);
    // A share link from a later patch may name both; it must load, not throw.
    expect(limitsOf(withRunes(sceptre, ['no-such-rune', 'astrids-creativity'])).crafted).toBe(2);
  });

  it('keeps the pools it was given', () => {
    expect(withRunes(sceptre, ['astrids-creativity']).pools).toBe(sceptre.pools);
  });
});

describe('the sheet and the script', () => {
  const sheet = JSON.parse(readFileSync(`${SHIPPED_PATCH_DIR}/prices.json`, 'utf8')) as {
    prices: Record<string, number>;
  };

  /**
   * `stepCost` charges 0 for a key the sheet lacks, so an unpriced rune reads as FREE and dominates
   * every frontier it can reach. The Aldur four have been priced for months; the Ancient Runes arrive
   * with the next refresh, which is why nothing may CHARGE for one until its key is there.
   */
  it('prices every Aldur rune', () => {
    for (const rune of ALDUR_RUNE_BY_ELEMENT.values()) {
      expect(sheet.prices[runePriceKey(rune)]).toBeGreaterThan(0);
    }
  });

  /**
   * `prices.mjs` runs under plain `node`, which cannot import this table, so it spells the ids out.
   * This is what stops the copy drifting: the script's list and the table are the same set, or the
   * refresh quietly stops pricing a rune the app charges for.
   */
  it('keeps the price script’s list equal to the table', () => {
    const script = readFileSync('tools/refresh/prices.mjs', 'utf8');
    const block = /const MODELLED_RUNES = new Set\(\[([\s\S]*?)\]\)/.exec(script)?.[1];
    expect(block, 'MODELLED_RUNES not found in prices.mjs').toBeDefined();
    const inScript = [...(block ?? '').matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
    expect([...inScript].sort()).toEqual(RUNES.map((r) => r.id).sort());
  });
});

// 1.0.0 added One and Two Hand Swords and Daggers. The 1.0.0.2.8 dump says Thrud's Might goes "in a Weapon" and
// the Aldur runes "in a Rare Weapon", which they are; the shield classes are off-hands, like Bucklers and
// Foci. So the weapon rune pool reaches the weapons and stops short of the shields — and the pool a base
// carries (`apply_runes.mjs`, read off the game's spawn weights) is what a socketed rune adds.
describe('the weapon runes on the classes 1.0.0 added', () => {
  const shipped = loadPatch(SHIPPED_PATCH_DIR);
  const on = (baseId: string) => runesFor(shipped.bases.get(baseId)!).map((r) => r.id);

  it.each(['OneHand_Swords', 'TwoHand_Swords', 'Daggers', 'Talismans'])('fits Thrud’s Might and every Aldur rune to %s', (baseId) => {
    const ids = on(baseId);
    for (const id of ['thruds-might', 'passion-of-aldur', 'ire-of-aldur', 'breath-of-aldur', 'betrayal-of-aldur']) {
      expect(ids, `${id} on ${baseId}`).toContain(id);
    }
  });

  it.each(['Tower_Shields', 'Targes', 'Crest_Shields', 'Bucklers', 'Foci'])('fits no weapon rune to the off-hand %s', (baseId) => {
    const ids = on(baseId);
    for (const id of ['thruds-might', 'passion-of-aldur', 'betrayal-of-aldur']) expect(ids, `${id} on ${baseId}`).not.toContain(id);
  });

  it.each(['OneHand_Swords', 'TwoHand_Swords', 'Daggers', 'Talismans'])('gives %s a destruction pool in the data, and it rolls once the rune is in', (baseId) => {
    const base = shipped.bases.get(baseId)!;
    const pool = base.pools.rune?.['thruds-might'];
    expect(pool, 'the refresh built the pool').toBeDefined();
    const ids = [...pool!.prefixes, ...pool!.suffixes];
    expect(ids.length).toBeGreaterThan(0);
    const withRune = withRunes(base, ['thruds-might']);
    for (const id of ids) expect([...withRune.pools.normal.prefixes, ...withRune.pools.normal.suffixes], id).toContain(id);
    // …and not before: without the rune the base's normal pool does not hold them.
    for (const id of ids) expect([...base.pools.normal.prefixes, ...base.pools.normal.suffixes], id).not.toContain(id);
  });

  it('builds no destruction pool for the shield classes', () => {
    for (const baseId of ['Tower_Shields', 'Targes', 'Crest_Shields']) expect(shipped.bases.get(baseId)!.pools.rune?.['thruds-might'], baseId).toBeUndefined();
  });
});
