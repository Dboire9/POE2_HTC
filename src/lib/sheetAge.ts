import type { EnginePriceBasis } from './engineTypes';

/**
 * How old the price sheet is, in words: "under an hour ago", "3 h ago", or its date once it is a day old or
 * carries no time. The bot looks every hour and rewrites the sheet only when a price moved, so this is when a
 * price last moved.
 */
export function sheetAge(basis: Pick<EnginePriceBasis, 'at' | 'asOf'>, now = Date.now()): string | undefined {
  const at = basis.at === undefined ? NaN : Date.parse(basis.at);
  const hours = (now - at) / 3_600_000;
  // A clock behind the sheet's reads as fresh, never as "-1 h ago".
  if (hours < 1) return 'under an hour ago';
  if (hours < 24) return `${Math.floor(hours)} h ago`;
  return basis.asOf;
}
