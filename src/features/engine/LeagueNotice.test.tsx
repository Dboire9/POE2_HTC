import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LeagueNotice, { DISMISSED_KEY } from './LeagueNotice';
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
