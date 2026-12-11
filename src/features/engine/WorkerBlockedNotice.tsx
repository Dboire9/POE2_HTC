import React from 'react';
import { Card } from '../../components/ui/card';
import { directUrl, isHome } from '../../lib/workerBlocked';

/**
 * "The planner can't start on this page" — shown up front when the browser refused to construct the
 * solve worker (`WorkerBlocked`, engineClient.ts), which on Google Translate's web proxy is every visit.
 * `message` is the error's own sentence. The link is the same page on poe2htc.com with the proxy's
 * `_x_tr_*` parameters dropped; none when the page already is poe2htc.com.
 */
const WorkerBlockedNotice: React.FC<{ readonly message: string }> = ({ message }) => (
  <Card className="p-4 space-y-2 border-amber-500/50 bg-amber-500/5" role="alert">
    <p className="text-sm">{message}</p>
    {!isHome(window.location.hostname) && (
      <p className="text-sm">
        <a className="underline" href={directUrl(window.location)}>Open this page on poe2htc.com</a>
      </p>
    )}
  </Card>
);

export default WorkerBlockedNotice;
