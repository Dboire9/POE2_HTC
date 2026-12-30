import React, { lazy, useEffect, useState } from 'react';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Spinner } from '../../components/ui/spinner';
import { Workbench } from '../../components/ui/workbench';
import { decodeWorkspace, getWorkspace, renamedNote, setWorkspace, useMode } from '../../lib/workspace';
import { toast } from 'sonner';
import ItemActions from './ItemActions';
import LazyPart from './LazyPart';
import WorkerBlockedNotice from './WorkerBlockedNotice';
// Lazy, like the guide: the Tablets tab brings its own data (weights, trade ids, the curated list) and
// a player who never opens it should not download them.
const TabletsTab = lazy(() => import('../tablets/TabletsTab'));
import UserGuide from './UserGuide';
import LabSetup from './LabSetup';
import ExampleCrafts from './ExampleCrafts';
import LabResults from './LabResults';
import SolveProgress from './SolveProgress';
import { CancelledNote } from './CancelledNote';
import { answerSummary } from './answerSummary';
import { useItemCraft } from './useItemCraft';
import { useDefaultBase, useEngine } from './useEngine';
import { useLabCraft } from './useLabCraft';

/** The main button's words, the same on every tab that finds a craft. */
export const RUN_LABEL = 'Find the cheapest craft';

/**
 * The app's one view: whichever tab is open (the tab bar is in the header, `ModeTabs`).
 *
 * It also owns the state of both gear tabs (`useLabCraft`, `useItemCraft`), because this component never
 * unmounts: a solve, its timer and its answer survive a look at another tab. The Tablets tab keeps its own
 * state, so it stays mounted and hidden once it has been opened.
 */
const EngineLab: React.FC = () => {
  const { engine, loadErr, blocked, retry } = useEngine(useDefaultBase('lab'));
  const blockedNotice = blocked ? <WorkerBlockedNotice message={blocked} /> : null;
  const data = engine?.data ?? null;
  const lab = useLabCraft(engine);
  const item = useItemCraft();
  const [mode] = useMode();
  const [tabletsOpened, setTabletsOpened] = useState(mode === 'tablets');
  if (mode === 'tablets' && !tabletsOpened) setTabletsOpened(true);
  const { forgetStarter } = lab;

  // A shared link wins over whatever was saved locally — you clicked it expecting to see that item —
  // but never silently: the previous workspace is snapshotted so the toast can put it back.
  useEffect(() => {
    if (!data) return; // ids can only be validated once the patch data is loaded
    const payload = new URLSearchParams(window.location.search).get('s');
    if (!payload) return;
    // Drop `?s=` immediately, so a later reload doesn't re-apply a stale link over newer work.
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    const decoded = decodeWorkspace(payload, data);
    if (!decoded) {
      toast.error('That link could not be read', { description: 'It looks truncated or is from a newer version.' });
      return;
    }
    const previous = getWorkspace();
    setWorkspace(decoded.workspace);
    // A link carries no price basis: what it opens is priced on the trade market.
    forgetStarter();
    const missing = decoded.dropped.length;
    const note = renamedNote(decoded.renamed, data);
    toast.success('Loaded from link', {
      description: [
        // "mods" was wrong: `dropped` can also hold a base id this build doesn't have. Counting a base
        // as a mod sends the reader looking for a missing modifier that was never the problem.
        missing > 0 ? `${missing} entr${missing === 1 ? 'y' : 'ies'} in the link aren’t part of this build and were left out.` : '',
        note,
      ].filter(Boolean).join(' ') || undefined,
      action: { label: 'Undo', onClick: () => setWorkspace(previous) },
    });
  }, [data, forgetStarter]);

  if (loadErr) {
    return (
      <>
        {blockedNotice}
        <Card className="p-6">
          <p className="text-destructive font-medium">The game data did not load</p>
          <p className="text-sm text-muted-foreground mt-1">{loadErr}</p>
          <Button className="mt-3" onClick={() => { retry(); item.retry(); }}>Try again</Button>
        </Card>
      </>
    );
  }
  if (!data) {
    return (
      <>
      {blockedNotice}
      <div className="flex items-center gap-3 p-8 text-muted-foreground">
        {/* The label is WRAPPED, and there is no bare text node beside the spinner — `gap-3`
              supplies the space that a literal one used to. Chrome and Edge translate a page by
              REPLACING each text node with a <font> element of their own. React still holds a
              reference to the text node it rendered, so when the data lands and this whole block is
              swapped for the app, `removeChild` is handed a node that is no longer a child and the
              boundary takes the page down. Reported from production 2026-09-04 by an Edge/zh-CN
              reader; the text inside an element gets rewritten in place instead, and the element
              React removes is still there. */}
        <Spinner /><span>Loading patch data…</span>
      </div>
      </>
    );
  }

  const empty = !lab.result && !lab.markov && !lab.runErr && !lab.stale;
  return (
    <div className="space-y-4">
      {blockedNotice}
      {mode === 'item' && <ItemActions it={item} onStartOver={(craft) => { lab.openFromWhite(craft); window.scrollTo(0, 0); }} />}
      {tabletsOpened && (
        <div hidden={mode !== 'tablets'} className={mode === 'tablets' ? undefined : 'hidden'}>
          <LazyPart name="the Tablets tab" loading={<Spinner />}><TabletsTab /></LazyPart>
        </div>
      )}
      {mode === 'plan' && (
        <Workbench
          setup={<LabSetup lab={lab} />}
          answer={<>
            {/* The ready crafts first: a first visit should get an answer in one click before it meets the
                base picker and the modifiers (ExampleCrafts.tsx). Gone once the craft has a target. */}
            <ExampleCrafts lab={lab} />
            {empty && lab.targets.length > 0 && !lab.computing && (
              <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                The cost, the first orb and every step will show here.
              </p>
            )}
            {empty && <UserGuide />}
            <LabResults lab={lab} />
          </>}
          answerFirst={lab.targets.length === 0 && lab.freeSlots === 0}
          answerKey={lab.markovRun}
          outdated={lab.outdated && !empty}
          bar={{
            runLabel: RUN_LABEL,
            onRun: () => lab.compute(),
            canRun: lab.canCompute,
            idle: lab.targets.length === 0,
            ...(lab.computing ? {
              progress: <SolveProgress progress={lab.progress} startedAt={lab.startedAt} onCancel={lab.cancel} />,
            } : lab.cancelled ? { progress: <CancelledNote {...lab.cancelled} /> } : {}),
            summary: answerSummary(lab.markov, engine, lab.foundResult),
          }}
        />
      )}
    </div>
  );
};

export default EngineLab;
