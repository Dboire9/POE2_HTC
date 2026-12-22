/**
 * A modifier's name without its number slots, for a sentence: "+# to Intelligence" is "Intelligence", "Adds # to #
 * Fire Damage" is "Adds Fire Damage". A hybrid is ONE modifier printed over two lines, so its halves are joined.
 * For naming what a step aims at; where the roll matters, show the tier's real values instead.
 */
export const modWords = (text: string): string => text.split('\n')
  .map((line) => line.replace(/[+-]?#%? to # /g, '').replace(/[+-]?#%? (to |of )?/g, '').replace(/\s+/g, ' ').trim())
  .join(' and ');
