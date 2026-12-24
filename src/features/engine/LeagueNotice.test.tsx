import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LeagueNotice, { DISMISSED_KEY, dismissedKey } from './LeagueNotice';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import notices from '../../../data/notice.json';

const TEXT = 'New league: prices will be updated about 8 hours after launch, then every hour.';

beforeEach(() => { window.localStorage.clear(); });

describe('LeagueNotice', () => {
  it('shows the exact sentence when the flag is on', () => {
    render(<LeagueNotice notice={{ enabled: true, text: TEXT }} />);
    expect(screen.getByRole('status')).toHaveTextContent(TEXT);
  });

  it('shows nothing when the flag is off', () => {
    render(<LeagueNotice notice={{ enabled: false, text: TEXT }} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText(/prices will be updated/)).not.toBeInTheDocument();
  });

  it('goes away when dismissed, and stays away for the same wording', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<LeagueNotice notice={{ enabled: true, text: TEXT }} />);
    await user.click(screen.getByRole('button', { name: /dismiss this notice/i }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    unmount();
    render(<LeagueNotice notice={{ enabled: true, text: TEXT }} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('comes back when the wording changes', () => {
    window.localStorage.setItem(DISMISSED_KEY, 'an older notice');
    render(<LeagueNotice notice={{ enabled: true, text: TEXT }} />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  // The shipped file is what the maintainer edits: the sentence the site promises is the one in it.
  it('carries the promised sentence in data/notice.json', () => {
    expect(notices.leagueLaunch.text).toBe(TEXT);
  });
});

describe('the update notice', () => {
  const UPDATE = { enabled: true, id: 'patch-x', badge: 'New', text: 'The game data is now patch X.' };

  it('leads with its badge', () => {
    render(<LeagueNotice notice={UPDATE} />);
    expect(screen.getByRole('status')).toHaveTextContent(/^NewThe game data is now patch X\.×$/);
  });

  // Two notices can be up at once; putting one away must not hide, or bring back, the other.
  it('is dismissed on its own, and leaves the league notice and its old key alone', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(DISMISSED_KEY, TEXT); // the league notice, dismissed before ids existed
    render(<><LeagueNotice notice={{ enabled: true, text: TEXT }} /><LeagueNotice notice={UPDATE} /></>);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: /dismiss this notice/i }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(window.localStorage.getItem(dismissedKey(UPDATE))).toBe(UPDATE.text);
    expect(window.localStorage.getItem(DISMISSED_KEY)).toBe(TEXT);
  });

  // The categories marked "new" in the Base menu are checked against the data, not trusted: each came with the shipped
  // patch, and the notice names it, so the marks and the sentence cannot drift apart. None is marked once the
  // notice is about something else.
  it('marks, in data/notice.json, only categories the shipped patch added and the text names', () => {
    const cats = (dir: string) => new Set((JSON.parse(readFileSync(join(dir, 'base_items.json'), 'utf8')) as {
      items: { category: string }[] }).items.map((b) => b.category));
    const shipped = cats(SHIPPED_PATCH_DIR);
    const before = cats(join(SHIPPED_PATCH_DIR, '..', '0.5.0'));
    for (const c of notices.update.newCategories as readonly string[]) {
      expect(shipped.has(c) && !before.has(c), c).toBe(true);
      expect(notices.update.text).toContain(c.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'));
    }
  });

  // What the notice names is what a player will look for: a label in quotes has to be on a screen under those very words
  // (none today), and the tablets it calls new have to be the shipped ones it did not have before.
  it('names only what the app has', () => {
    const { text } = notices.update;
    expect([...text.matchAll(/“([^”]+)”/g)].map((m) => m[1]!)).toEqual([]);
    const { items } = JSON.parse(readFileSync(join(SHIPPED_PATCH_DIR, 'base_items.json'), 'utf8')) as { items: { name: string; category: string }[] };
    const tablets = items.filter((b) => b.category === 'Tablets').map((b) => b.name.replace(' Tablet', ''));
    expect(tablets).toHaveLength(8);
    expect(text).toContain('all eight Precursor Tablets');
    expect(tablets.filter((t) => text.includes(t)).sort()).toEqual(['Abyss', 'Breach', 'Delirium', 'Expedition', 'Irradiated']);
  });
});
