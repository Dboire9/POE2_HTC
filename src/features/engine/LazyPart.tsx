import React, { Suspense } from 'react';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { servesNewerBuild } from '../../lib/engineClient';
import { reportError } from '../../lib/sentry';
import AppUpdatedNotice from './AppUpdatedNotice';

/**
 * A part of the page that arrives in its own file: the guide, the Tablets tab.
 *
 * The site redeploys at least daily and every deploy renames the files, so a tab left open asks for one that is
 * gone. Unguarded, that reached the boundary around the whole app and replaced it, a running solve included,
 * with "Something went wrong". Here only this part gives way, and it says to reload when the site has moved on
 * (`servesNewerBuild`, the test the worker's failures go through); any other error is reported.
 */
class LazyPart extends React.Component<
  { readonly name: string; readonly loading: React.ReactNode; readonly children: React.ReactNode },
  { readonly failed: 'no' | 'asking' | 'updated' | 'broken' }
> {
  override state = { failed: 'no' as const } as { failed: 'no' | 'asking' | 'updated' | 'broken' };

  static getDerivedStateFromError() {
    return { failed: 'asking' };
  }

  override componentDidCatch(error: Error) {
    void servesNewerBuild().then((newer) => {
      if (!newer) reportError(error, { tags: { origin: 'lazy-part' } });
      this.setState({ failed: newer ? 'updated' : 'broken' });
    });
  }

  override render() {
    const { failed } = this.state;
    if (failed === 'no') return <Suspense fallback={this.props.loading}>{this.props.children}</Suspense>;
    if (failed === 'asking') return this.props.loading;
    if (failed === 'updated') return <AppUpdatedNotice />;
    return (
      <Card className="p-4 space-y-2" role="alert">
        <p className="text-sm font-medium">Could not open {this.props.name}</p>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </Card>
    );
  }
}

export default LazyPart;
