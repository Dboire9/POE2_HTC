// How poe.ninja names an essence. Pure, so it can be tested: prices.mjs runs on import.

/** Essence level → the prefix poe.ninja puts on the id. NORMAL has none. */
export const ESSENCE_PREFIX = { LESSER: 'lesser-', NORMAL: '', GREATER: 'greater-', PERFECT: 'perfect-' };

/** A name as poe.ninja slugs it: "The Runebinders Alloy" → the-runebinders-alloy. */
export const nameSlug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** poe.ninja's id for an essence: "Essence of the Body" at Greater → greater-essence-of-the-body. One that
 *  carries the word in its own name ("Bloodbound Essence") has a single level, listed under that name. */
export const essenceId = (name, level) => (/ Essence$/.test(name) ? nameSlug(name) : `${ESSENCE_PREFIX[level]}essence-of-${nameSlug(name)}`);
