// One modifier line in two languages: which number is which. For paste_languages.mjs.

/** `[Critical|Critical Hit]` and `[Physical]`: what is printed. */
export const squareBrackets = (text) => text.replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2').replace(/\[([^\]]*)\]/g, '$1');

const NUM = String.raw`\d+(?:\.\d+)?`;
/** A range `(10-19)` or `(-20--15)`, or a number that never varies. */
const TOKEN = new RegExp(String.raw`\((-?)${NUM}-(-?)${NUM}\)|${NUM}`, 'g');

/** A line of the dump as an item prints it: every range one number. A range below zero keeps its sign, which the item prints. */
export const templateOf = (line) => line.replace(TOKEN, (_, below) => (below ? '-1' : '1'));

const numbersOf = (line) => (line.match(TOKEN) ?? []).sort().join(' ');
/** Whether two texts of one modifier break at the same places: as many lines, with the same numbers on each. */
export const sameBreaks = (en, other) => en.length === other.length && en.every((l, i) => numbersOf(l) === numbersOf(other[i]));

/**
 * The English of a line, `{0}` standing for the other language's first number. `pairs` are the same two lines from every modifier
 * that prints them: a number is followed by its range, and where two ranges are alike in one modifier another tells them
 * apart. Told apart by none, they are taken in order. A number only English prints stays as it is.
 *
 * More than one answer where the same print stands for two English lines, which "+1 Cooldown Use" and "+2 Cooldown Uses"
 * are not: `resolveMods` reads both.
 */
const shapeOf = (line) => templateOf(line).replace(/\s+/g, ' ').toLowerCase().replace(/s$/, '');
export function pairLines(pairs) {
  const byEnglish = new Map();
  for (const [en, other] of pairs) {
    const shape = shapeOf(en);
    byEnglish.set(shape, [...(byEnglish.get(shape) ?? []), [en, other]]);
  }
  return [...byEnglish.values()].map((same) => {
    const en = same.map(([e]) => e.match(TOKEN) ?? []);
    const other = same.map(([, o]) => o.match(TOKEN) ?? []);
    const taken = new Set();
    const slot = en[0].map((_, i) => {
      const fits = other[0].map((__, j) => j).filter((j) => !taken.has(j) && same.every((___, k) => en[k][i] === other[k][j]));
      if (fits.length === 0) return undefined;
      const j = fits.includes(i) ? i : fits[0];
      taken.add(j);
      return j;
    });
    let i = -1;
    return same[0][0].replace(TOKEN, (token, below) => { i++; return slot[i] === undefined ? token : `${below ? '-' : ''}{${slot[i]}}`; });
  });
}
