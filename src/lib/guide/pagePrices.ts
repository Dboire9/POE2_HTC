import { formatCost } from '../currency.ts';

/** The parts of `prices.json` a page can quote. */
export interface PageSheet {
  readonly updatedAt?: string;
  readonly updated?: string;
  readonly bones?: Readonly<Record<string, number>>;
  readonly omens?: Readonly<Record<string, number>>;
  readonly forgemarks?: Readonly<Record<string, number>>;
}

const TOKEN = /\{\{([^}]*)\}\}/g;

/** Every `{{…}}` in a page, for the test that holds each to a price the sheet carries. */
export const priceTokens = (markdown: string): string[] => [...markdown.matchAll(TOKEN)].map((m) => m[1]!);

/**
 * `{{omens.OmenofLight}}` → "3,967 ex", `{{date}}` → "23 December 2026": the prices of the build, renewed
 * once a day (the app itself reads the hourly ones, livePrices.ts), so a page always shows its date beside them.
 *
 * A currency with no listing today reads "no price today", never "0 ex", and never fails the build: the bot
 * deploys on its own once a day. A token that names no part of the sheet is a typo in the page, and throws.
 */
export function fillPrices(markdown: string, sheet: PageSheet): string {
  return markdown.replace(TOKEN, (_, token: string) => {
    if (token === 'date') {
      const day = sheet.updatedAt ?? sheet.updated;
      if (day === undefined) throw new Error('the price sheet has no date for the pages to show');
      return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(day));
    }
    const [part, key] = token.split('.');
    if ((part !== 'bones' && part !== 'omens' && part !== 'forgemarks') || !key) throw new Error(`a page asks for "{{${token}}}", which is no price`);
    const price = sheet[part]?.[key];
    return price === undefined ? 'no price today' : formatCost(price);
  });
}
