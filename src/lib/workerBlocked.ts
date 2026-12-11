// What to tell a player whose browser refused to start the solve worker, and where to send them.
//
// First seen 2026-12-11 (Sentry, Chrome 159 / Windows): `SecurityError: Failed to construct 'Worker':
// Script at 'https://poe2htc.com/static/js/engine.worker-….js' cannot be accessed from origin
// 'https://poe2htc-com.translate.goog'`. Google Translate's web proxy serves the page from its own origin
// while the worker script stays on poe2htc.com, and a browser refuses a cross-origin worker. Making it
// run anyway would mean a blob worker whose data fetches also cross the proxy — untestable here — so the
// planner says plainly that it cannot run there and points at the page that works.

const HOME = 'https://poe2htc.com';

/** The Google Translate proxy serves every site from `<host-with-dashes>.translate.goog`. */
export const isTranslateProxy = (hostname: string): boolean => hostname.endsWith('.translate.goog');

type Where = Pick<Location, 'hostname' | 'pathname' | 'search' | 'hash'>;

/**
 * The same page on poe2htc.com. The app's own query (`?s=` share link) is kept; the proxy's `_x_tr_*`
 * parameters are not part of the site and are dropped.
 */
export function directUrl(loc: Where): string {
  const params = new URLSearchParams(loc.search);
  for (const k of [...params.keys()]) if (k.startsWith('_x_tr_')) params.delete(k);
  const q = params.toString();
  return `${HOME}${loc.pathname}${q ? `?${q}` : ''}${loc.hash}`;
}

/** Is this page already on the site itself? Then a link to "poe2htc.com" would lead nowhere new. */
export const isHome = (hostname: string): boolean => hostname === 'poe2htc.com' || hostname === 'www.poe2htc.com';

/** The sentence shown on the page and carried by the `WorkerBlocked` error. No link: the page adds it. */
export function blockedSentence(hostname: string): string {
  return isTranslateProxy(hostname)
    ? 'The planner can’t run inside Google’s translated copy of this page. Open poe2htc.com directly and use your browser’s own Translate option (right-click → Translate) — it works there.'
    : 'Your browser won’t start the planner on this page. Try opening poe2htc.com directly.';
}
