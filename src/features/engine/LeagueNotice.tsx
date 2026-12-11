import React, { useState } from 'react';
import notices from '../../../data/notice.json';

/**
 * The site-wide notice shown at the top of every tab while a new league is launching: how fresh the
 * prices are in the first hours.
 *
 * WHAT TURNS IT ON AND OFF is `data/notice.json` (`leagueLaunch.enabled`), not code: the maintainer
 * flips the flag when the league has settled, and the wording is data beside it. Nothing else reads it.
 *
 * DISMISSIBLE, and remembered per wording. It is a courtesy about timing, not a warning, and it sits at
 * the top of every tab for days, so a player who has read it can put it away. The dismissal is stored
 * against the text itself, so a changed notice appears again rather than staying hidden by an old click.
 * `localStorage` may be blocked, so every access is in try/catch and the notice simply shows each visit.
 *
 * `role="status"`, not `alert`: it is polite information present on load, nothing a screen reader
 * should interrupt for.
 */
export interface LeagueNoticeData { readonly enabled: boolean; readonly text: string }

export const DISMISSED_KEY = 'poe2htc.leagueNotice.dismissed';

const wasDismissed = (text: string): boolean => {
  try { return window.localStorage.getItem(DISMISSED_KEY) === text; } catch { return false; }
};

const LeagueNotice: React.FC<{ readonly notice?: LeagueNoticeData }> = ({ notice = notices.leagueLaunch }) => {
  const [hidden, setHidden] = useState(() => wasDismissed(notice.text));
  if (!notice.enabled || !notice.text || hidden) return null;
  const dismiss = () => {
    try { window.localStorage.setItem(DISMISSED_KEY, notice.text); } catch { /* blocked: hide for this visit only */ }
    setHidden(true);
  };
  return (
    <div role="status" className="flex items-start justify-between gap-3 rounded-md border border-sky-500/40 bg-sky-500/5 px-3 py-2 text-sm">
      <p>{notice.text}</p>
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
