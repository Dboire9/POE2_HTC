import React, { lazy, useState } from 'react';
import { Toaster } from './components/ui/toaster';
import EngineLab from './features/engine/EngineLab';
import ReportProblem, { DISCORD_URL, PANEL_ID } from './features/engine/ReportProblem';
import RateApp, { RATE_PANEL_ID } from './features/engine/RateApp';
import WhatNext, { WHAT_NEXT_PANEL_ID } from './features/engine/WhatNext';
// Read from the manifest rather than restated here, because the two HAVE drifted: for three commits
// around `d866713` the header told users 0.5.9 while the package — which is what the release workflow
// tags and names its artifact from — said 0.9.0. A hardcoded string makes the version a player sees
// the one thing in a release that nothing checks. Vite emits JSON named exports as individual
// bindings, so this inlines the string; the manifest itself is not in the bundle (verified).
import { version } from '../package.json';
import { openGuide, useIsGuide } from './lib/guideRoute';
import CraftCounts from './components/CraftCounts';
import HeaderMenu from './components/HeaderMenu';
import ModeTabs from './features/engine/ModeTabs';
import LeagueNotice from './features/engine/LeagueNotice';
import LazyPart from './features/engine/LazyPart';
import notices from '../data/notice.json';

// The guide is ~30 kB of prose that most visits never open, and the entry chunk is the thing
// `preloadPatchData` exists to keep small — so it loads on demand, like the Sentry SDK.
const GuidePage = lazy(() => import('./features/guide/GuidePage'));

/** One look for the header's links, so they can't drift apart. */
const LINK = 'flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm sm:px-3 hover:bg-accent '
  + 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

// Open a link in a new tab. This used to route through an Electron bridge when one was present; the
// app ships as a web page only now, so there is just the one path.
const openExternalLink = (url: string) => {
  window.open(url, '_blank', 'noopener,noreferrer');
};

export default function App() {
  const [reporting, setReporting] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);
  const [nextOpen, setNextOpen] = useState(false);
  const showGuide = useIsGuide();
  return (
    <div className="min-h-screen text-foreground bg-background">
      <header className="border-b border-border bg-card">
        <div className="container flex flex-wrap items-center gap-x-4 gap-y-2 py-2 px-3 sm:px-4">
          <h1 className="text-xl font-bold tracking-tight">POE2HTC</h1>
          {/* A line of its own on a phone, under the name and the links. */}
          <ModeTabs className="order-last w-full sm:w-auto lg:order-none" />
          {/* The guide and Discord stay in sight at every width: asking for help is the loop the app grows on.
              Everything else is one click away in the menu (the maintainer's call, 2026-12-22). Every action
              names itself in words a screen reader can say; the icons are decoration. */}
          <div className="ml-auto flex flex-wrap items-center justify-end">
            {/* A real link, so a search engine finds the guide's own page and a new tab opens it. A plain click stays
                here: leaving would throw away a solve still running. */}
            <a
              href="/guide" className={LINK} aria-current={showGuide ? 'page' : undefined}
              onClick={(e) => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                openGuide();
              }}
            >
              Guide
            </a>
            <button type="button" onClick={() => openExternalLink(DISCORD_URL)} className={LINK} aria-label="Join the Discord community">
              Discord
            </button>
            <HeaderMenu
              className={LINK}
              items={[
                { label: 'Rate the app', text: 'Rate the app', icon: '💛', onPick: () => setRateOpen((o) => !o), controls: RATE_PANEL_ID, expanded: rateOpen },
                { label: 'What do you want next?', text: 'What do you want next?', icon: '💡', onPick: () => setNextOpen((o) => !o), controls: WHAT_NEXT_PANEL_ID, expanded: nextOpen },
                { label: 'Report a problem', text: 'Report a problem', icon: '🐛', onPick: () => setReporting((r) => !r), controls: PANEL_ID, expanded: reporting },
                { label: 'Support the project', text: 'Support the project', icon: '☕', onPick: () => openExternalLink('https://buymeacoffee.com/dboire') },
                { label: `Version ${version} on GitHub: open the project`, text: `Version ${version} on GitHub`, icon: '⭐', onPick: () => openExternalLink('https://github.com/Dboire9/POE2_HTC') },
                { label: 'Created by Dboire: open the author’s GitHub profile', text: 'Created by Dboire', icon: '👤', onPick: () => openExternalLink('https://github.com/Dboire9') },
              ]}
            />
          </div>
        </div>
      </header>

      <main className="container py-3 sm:py-4 px-3 sm:px-4 space-y-3">
        {/* Above the guide and the lab alike, so it shows on every tab and on the guide page. Turned on
            and off in data/notice.json (LeagueNotice). */}
        <LeagueNotice />
        <LeagueNotice notice={notices.update} />
        {/* Above the guide too: they are opened from the header, which the guide leaves in place. */}
        <RateApp version={version} open={rateOpen} onClose={() => setRateOpen(false)} />
        <WhatNext version={version} open={nextOpen} onClose={() => setNextOpen(false)} />
        <ReportProblem version={version} open={reporting} onClose={() => setReporting(false)} />
        {showGuide && (
          <LazyPart name="the guide" loading={<p className="text-xs text-muted-foreground">Loading the guide…</p>}>
            <GuidePage />
          </LazyPart>
        )}
        {/* HIDDEN, never unmounted. A computed plan and an in-flight Web Worker solve live in
            EngineLab's state, so unmounting it to show the guide would throw away a solve that may
            have been running for minutes — for the sake of reading a paragraph.

            Attribute AND class, saying the same thing twice on purpose: the attribute is what the
            browser's UA stylesheet and jsdom both honour (so `toBeVisible()` means something in the
            tests), and Tailwind's utility is the guard in case a stylesheet ever overrides
            `[hidden]`. Nothing else on this element sets `display`, so they cannot disagree. */}
        <div hidden={showGuide} className={showGuide ? 'hidden' : undefined}>
          <EngineLab />
        </div>
      </main>
      <CraftCounts />

      <Toaster />
    </div>
  );
}
