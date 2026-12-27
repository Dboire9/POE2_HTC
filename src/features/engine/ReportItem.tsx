import React, { useState } from 'react';
import { version } from '../../../package.json';
import { Button } from '../../components/ui/button';
import { Chip } from '../../components/ui/chip';
import { BotTrap, MAX_ITEM, SendFailed, sendFeedback, startBotCheck, type SendStatus } from './feedbackForm';

/**
 * "Report this item": the text of an item the app could not read whole, sent to the maintainer's inbox.
 *
 * The craft counts never carry pasted text, so a paste that fails is one nobody hears of. This sends it only when the
 * player presses Send, and what is sent stands on screen first: it is their item, and its text can hold a note or a price.
 */
export const ReportItem: React.FC<{ text: string }> = ({ text }) => {
  // What is shown is what is sent: the text as it was when they opened this, cut where the server cuts it.
  const [item, setItem] = useState<string>();
  const [trap, setTrap] = useState('');
  const [status, setStatus] = useState<SendStatus>({ kind: 'idle' });

  if (item === undefined) {
    return (
      <Button
        type="button" size="sm" variant="outline"
        onClick={() => { void startBotCheck(); setItem([...text.trim()].slice(0, MAX_ITEM).join('')); }}
      >
        Report this item
      </Button>
    );
  }
  if (status.kind === 'sent') return <p role="status" className="text-sm"><strong>Thank you!</strong> We will look at this item.</p>;
  const send = async (): Promise<void> => {
    setStatus({ kind: 'sending' });
    setStatus(await sendFeedback({ topic: 'item', message: item, version, website: trap }));
  };
  return (
    <div className="space-y-2 rounded-md border border-border p-2">
      <p className="text-sm">This is what will be sent:</p>
      <pre
        tabIndex={0} role="region" aria-label="What will be sent"
        className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-background p-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {item}
      </pre>
      <BotTrap value={trap} onChange={setTrap} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={status.kind === 'sending'} onClick={() => { void send(); }}>
          {status.kind === 'sending' ? 'Sending…' : 'Send'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => { setItem(undefined); setStatus({ kind: 'idle' }); }}>Cancel</Button>
        <Chip text="this text + version only" tip="What is sent">
          No email, no name, no account: only the text above and the app version are sent.
        </Chip>
      </div>
      {status.kind === 'failed' && <SendFailed why={status.why} />}
    </div>
  );
};
