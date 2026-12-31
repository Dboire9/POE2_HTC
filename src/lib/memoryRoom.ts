// How much of this browser's memory a solve may fill with a craft's states and moves (`MarkovOptions.room`; TODO 59, 2026-12-31).
//
// Past its limit the browser closes the whole tab, so the limit has to be known beforehand. Chromium says it, to the page and not to
// the worker, and the worker has the same one: with 512 MB to 4 GB given, both ran out at about 85% of the figure. Safari and
// Firefox say nothing. There a phone or a tablet is taken to have what a small Android phone gives, and a computer 2 GB.

/** What a page is taken to have where the browser does not say, in bytes. */
export const UNSAID = { phone: 512e6, computer: 2e9 } as const;

/** The share of the limit the states and moves may fill: the solver's own tables and what the engine has not cleared yet need the rest. */
export const ROOM_SHARE = 0.33;

interface Browser {
  readonly performance?: { readonly memory?: { readonly jsHeapSizeLimit?: number } };
  readonly navigator?: { readonly userAgent?: string; readonly maxTouchPoints?: number };
}

/** An iPad asks for the computer's page and calls itself a Mac, and no Mac has a touch screen. */
const handheld = ({ userAgent = '', maxTouchPoints = 0 }: NonNullable<Browser['navigator']>): boolean =>
  /Mobi|Android|iPhone|iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

export function solverRoom(browser: Browser = globalThis as Browser): number {
  const said = browser.performance?.memory?.jsHeapSizeLimit;
  const limit = said !== undefined && said > 0 ? said : handheld(browser.navigator ?? {}) ? UNSAID.phone : UNSAID.computer;
  return Math.round(limit * ROOM_SHARE);
}
