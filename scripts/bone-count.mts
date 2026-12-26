// Does a count of real bones fit the rule the app uses (packages/engine/src/bone.ts)?
//
// Use bones with no boss omen on a side that has desecrated modifiers to give, and note for each how many of the
// three offers were desecrated ("carved by the Abyss"). Then give how many bones showed 0, 1, 2 and 3:
//
//   npx tsx scripts/bone-count.mts 0 170 30 0      # Krakenbul's 200 bones on a bow, 2026-12-26
//
// It prints what the rule expects beside what was seen, and the chance per other offer that fits best. One bone with none
// disproves "one for certain"; that is worth more than any average. Where the sides are both open, only the bones
// that landed on a side with desecrated modifiers count.
import { BONE_CARVED_CHANCE, carvedCounts } from '../packages/engine/src/bone.ts';

const seen = process.argv.slice(2).map(Number);
if (seen.length !== 4 || seen.some((n) => !Number.isInteger(n) || n < 0) || seen.every((n) => n === 0)) {
  console.error('usage: npx tsx scripts/bone-count.mts <bones with 0> <with 1> <with 2> <with 3 desecrated>');
  process.exit(2);
}
const bones = seen.reduce((s, n) => s + n, 0);
const rule = carvedCounts(3); // three or more to give
console.log(`${bones} bones\n\ndesecrated  seen  the rule expects`);
seen.forEach((n, k) => console.log(`${String(k).padStart(10)}${String(n).padStart(6)}${(bones * rule[k]!).toFixed(1).padStart(18)}`));

const [none, one, two, three] = seen as [number, number, number, number];
if (none > 0) console.log(`\n${none} with none: "one for certain" does not hold on this side.`);
const others = 2 * (one + two + three);
if (others > 0) {
  // Two tries a bone at the same chance: its likelihood, on a grid, and the range within 1.92 of the best (95%).
  const hits = two + 2 * three;
  const fit = (c: number): number => (hits === 0 ? 0 : hits * Math.log(c)) + (others - hits) * Math.log(1 - c);
  const grid = Array.from({ length: 9999 }, (_, i) => (i + 1) / 10000);
  const best = Math.max(...grid.map(fit));
  const within = grid.filter((c) => fit(c) >= best - 1.92);
  const pc = (c: number): string => `${(100 * c).toFixed(1)}%`;
  console.log(`\neach other offer: ${pc(hits / others)} seen (95%: ${pc(within[0]!)} to ${pc(within.at(-1)!)}), the app uses ${pc(BONE_CARVED_CHANCE)}`);
}
