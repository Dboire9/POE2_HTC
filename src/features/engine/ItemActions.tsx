import React from 'react';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Segmented } from '../../components/ui/segmented';
import { Spinner } from '../../components/ui/spinner';
import { Workbench } from '../../components/ui/workbench';
import QuickCurrencyCheck from './QuickCurrencyCheck';
import QuickPick from './QuickPick';
import ReforgeOdds from './ReforgeOdds';
import YourItemCard from './YourItemCard';
import { WantedItemsCard } from './WantedItems';
import ItemFullPlan from './ItemFullPlan';
import ItemResults from './ItemResults';
import UserGuide from './UserGuide';
import SolveProgress from './SolveProgress';
import { CancelledNote } from './CancelledNote';
import { answerSummary } from './answerSummary';
import type { ItemCraft } from './useItemCraft';
import type { WhiteCraft } from './useLabCraft';

/**
 * The "I have an item" tab: the item you hold and what it should become, and the answer beside them — a plan
 * to finish it, or the odds of one orb. Its state is `EngineLab`'s (`useItemCraft`), so it outlives the tab.
 */
const ItemActions: React.FC<{
  it: ItemCraft;
  /** Open a craft on the Plan tab, which `EngineLab` holds too. */
  onStartOver?: ((craft: WhiteCraft) => void) | undefined;
}> = ({ it, onStartOver }) => {
  const { engine, loadErr, retry, subMode, setSubMode, item, rates } = it;

  if (loadErr) {
    return (
      <Card className="p-6">
        <p className="text-destructive font-medium">The game data did not load</p>
        <p className="text-sm text-muted-foreground mt-1">{loadErr}</p>
        <Button className="mt-3" onClick={retry}>Try again</Button>
      </Card>
    );
  }
  if (!engine) {
    // Same wrap, same reason as EngineLab's loading state — see the note there.
    return (
      <div className="flex items-center gap-3 p-8 text-muted-foreground">
        <Spinner /><span>Loading patch data…</span>
      </div>
    );
  }

  const finish = subMode === 'plan';
  const answered = it.plan !== null || it.planErr !== null || it.stale;
  return (
    <Workbench
      setup={<>
        <YourItemCard it={it} />
        <Segmented
          label="What to work out"
          value={subMode}
          options={[{ value: 'plan', label: 'Finish this item' }, { value: 'check', label: 'Odds of one orb' }]}
          onChange={setSubMode}
        />
        {finish ? <ItemFullPlan it={it} /> : <QuickPick it={it} />}
        {/* Last, so the main button stays where it was: a drop is held against the list in the paste box itself. */}
        <WantedItemsCard it={it} />
      </>}
      answer={<>
        {!finish && <QuickCurrencyCheck engine={engine} item={item} addModId={it.addModId} removeModId={it.removeModId} rates={rates} />}
        {!finish && <ReforgeOdds engine={engine} item={item} rates={rates} />}
        {finish && !answered && !it.computing && (
          <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
            The cost, the first orb and every step will show here.
          </p>
        )}
        {(!finish || !answered) && <UserGuide />}
        {finish && <ItemResults it={it} onStartOver={onStartOver} />}
      </>}
      answerKey={it.solvedFor}
      outdated={finish && it.outdated}
      bar={{
        runLabel: 'Find the cheapest craft',
        onRun: it.compute,
        canRun: it.blockedBy === null && !it.computing,
        idle: !finish || it.target.length === 0,
        ...(it.computing ? {
          progress: <SolveProgress progress={it.progress} startedAt={it.startedAt} onCancel={it.cancel} />,
        } : it.cancelled ? { progress: <CancelledNote {...it.cancelled} /> } : {}),
        summary: finish && it.plan ? answerSummary(it.markov, engine) : undefined,
      }}
    />
  );
};

export default ItemActions;
