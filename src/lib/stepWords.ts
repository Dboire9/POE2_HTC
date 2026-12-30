// What one step of a fixed list is played for, in words. `mapFrontier` (engineMap.ts) writes the target as
// the mods' own text with + and − signs; a player reads "aims for" and "removes". "Aims for", never "adds":
// the player picks the orb, not the outcome (CLAUDE.md).
import { modWords } from './modWords.ts';

/** What a step's target adds under an Omen of Abyssal Echoes: when to use its reroll, which is when it is spent. */
export const REROLL_NOTE = ' · reroll the three if it isn’t there';

export function stepAim(target: string): string {
  // A Chaos Orb: what it takes off, then what it is played for.
  const swap = /^−([\s\S]*?) {2}\+([\s\S]*)$/.exec(target);
  if (swap) return `removes ${modWords(swap[1]!)} · aims for ${modWords(swap[2]!)}`;
  // A Perfect Essence or Alloy: what it brings, and the random modifier it takes.
  const traded = /^\+([\s\S]*?) {2}−([\s\S]*?) \(random\)$/.exec(target);
  if (traded) return `aims for ${modWords(traded[1]!)} · removes ${modWords(traded[2]!)} (random)`;
  // The Omen of Greater Exaltation lands two.
  if (target.startsWith('+') && target.includes('  +')) return `aims for ${target.slice(1).split('  +').map(modWords).join(' and ')}`;
  if (target.startsWith('removes ')) return `removes ${modWords(target.slice(8))}`;
  if (target.startsWith('aims for ')) {
    const rerolls = target.endsWith(REROLL_NOTE);
    const [aim = '', replaced] = (rerolls ? target.slice(9, -REROLL_NOTE.length) : target.slice(9)).split(' · replaces ');
    return `aims for ${modWords(aim)}${replaced === undefined ? '' : ` · replaces ${modWords(replaced)}`}${rerolls ? REROLL_NOTE : ''}`;
  }
  // A sentence of its own already: a throwaway, or a Forgemark's marks.
  if (target.startsWith('any ') || target.startsWith('marks ')) return target;
  // An Orb of Alchemy's four, joined by " + ".
  return `aims for ${target.split(' + ').map(modWords).join(', ')}`;
}
