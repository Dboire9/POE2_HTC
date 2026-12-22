import { PREFS_PREFIX } from './currencyPrefs';

/** Bump to make every browser drop what an older build cached. */
export const CACHE_VERSION = '2.1';

/**
 * Drop stale cached data on an upgrade — once per `CACHE_VERSION`, before anything is drawn.
 *
 * Saved SETTINGS are not cache: this wipe would also silently erase the player's "currencies I don't have"
 * list, and they would have no idea why their plans changed. Those keys are carried across the clear.
 *
 * Guarded whole: storage that is blocked or full threw here, before React drew anything, and the page stayed
 * blank (found 2026-12-22). The app runs without storage.
 */
export function clearStaleCache(): void {
  try {
    if (localStorage.getItem('app_version') === CACHE_VERSION) return;
    const keep = Object.keys(localStorage).filter((k) => k.startsWith(PREFS_PREFIX));
    const saved = keep.map((k) => [k, localStorage.getItem(k)] as const);
    localStorage.clear();
    sessionStorage.clear();
    for (const [k, v] of saved) if (v !== null) localStorage.setItem(k, v);
    localStorage.setItem('app_version', CACHE_VERSION);
  } catch { /* storage blocked or full */ }
}
