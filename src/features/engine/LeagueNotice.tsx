import React, { useState } from 'react';
import notices from '../../../data/notice.json';

/**
 * A site-wide notice shown at the top of every tab: while a new league is launching, how fresh the prices
 * are in the first hours (`leagueLaunch`); after a game-data update, what is new in it (`update`).
 *
 * WHAT TURNS EACH ON AND OFF is `data/notice.json` (`enabled`), not code: the maintainer flips the flag,
 * and the wording is data beside it. `update.newCategories` is read by BaseSelect too, so the "new" marks
 * in the base picker go away with the notice.
 *
 * DISMISSIBLE, and remembered per wording. It is a courtesy about timing, not a warning, and it sits at
 * the top of every tab for days, so a player who has read it can put it away. The dismissal is stored
 * against the text itself, so a changed notice appears again rather than staying hidden by an old click.
 * `localStorage` may be blocked, so every access is in try/catch and the notice simply shows each visit.
 *
 * `role="status"`, not `alert`: it is polite information present on load, nothing a screen reader
 * should interrupt for.
 */
export interface LeagueNoticeData {
  readonly enabled: boolean;
  readonly text: string;
  /**
   * Set on every notice but the league one, which predates it: each notice is dismissed on its own, so
   * putting away one never hides another. The league notice keeps the bare key, so a dismissal stored
   * before this existed still holds.
   */
  readonly id?: string;
  /** A short word shown as a badge before the text ("New"). */
  readonly badge?: string;
}

export const DISMISSED_KEY = 'poe2htc.leagueNotice.dismissed';

/** Where a notice's dismissal is stored. */
export const dismissedKey = (notice: LeagueNoticeData): string =>
  notice.id ? `${DISMISSED_KEY}.${notice.id}` : DISMISSED_KEY;

const wasDismissed = (notice: LeagueNoticeData): boolean => {
  try { return window.localStorage.getItem(dismissedKey(notice)) === notice.text; } catch { return false; }
};

const LeagueNotice: React.FC<{ readonly notice?: LeagueNoticeData }> = ({ notice: given }) => {
  const notice: LeagueNoticeData = given ?? notices.leagueLaunch;
  const [hidden, setHidden] = useState(() => wasDismissed(notice));
  if (!notice.enabled || !notice.text || hidden) return null;
  const dismiss = () => {
    try { window.localStorage.setItem(dismissedKey(notice), notice.text); } catch { /* blocked: hide for this visit only */ }
    setHidden(true);
  };
  return (
    <div role="status" className="flex items-start justify-between gap-3 rounded-md border border-sky-500/40 bg-sky-500/5 px-3 py-2 text-sm">
      <p>
        {notice.badge && (
          <span className="mr-2 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
            {notice.badge}
          </span>
        )}
        {notice.text}
      </p>
      <button
        type="button"
        onClick={dismiss}
        className="shrink-0 rounded px-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label="Dismiss this notice"
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
};

export default LeagueNotice;
