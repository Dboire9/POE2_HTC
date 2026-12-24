import React from 'react';
import { cn } from '../../lib/utils';
import { InfoTip } from '../../components/ui/info-tip';
import { orbText } from '../../lib/orbNames';
import type { EngineMarkovResult, EnginePolicyNode } from '../../lib/engineTypes';
import { START_OVER, describeItem } from '../../lib/stateWords';

const RANK = { normal: 0, magic: 1, rare: 2 } as const;

/**
 * "Rare · Rituals rerolled # times, and one prefix + one suffix you did not ask for" — and, when one of those
 * keeps a wanted modifier from landing, which: that tablet's next move is another one. Left out, the two read
 * the same and the table showed one tablet's move for the other (found 2026-12-22).
 */
const tabletOf = (n: EnginePolicyNode): string => {
  const inTheWay = [...n.blocked, ...(n.obstacles ?? [])];
  const on = (side: 'prefix' | 'suffix'): number => inTheWay.filter((m) => m.type === side).length;
  const said = describeItem({ ...n, junkPrefixes: n.junkPrefixes + on('prefix'), junkSuffixes: n.junkSuffixes + on('suffix') }, 'A plain tablet', false);
  return [said, ...n.blocked.map((m) => `blocks “${m.text}”`), ...(n.obstacles ?? []).map((m) => `“${m.text}” blocks one you want`)].join(' · ');
};

/** How many rows stand open before "Show all": enough for the way up, short enough to scroll past. */
const SHOWN = 6;

/**
 * "What do I do with THIS one?" — every tablet the plan can leave in your hands, and its next move.
 *
 * The route follows the crafts that go well, so it never said what to do with the rest (asked
 * 2026-09-23: "what do I do with the ones that have only 1 prefix and are magic, and the rare with 1 prefix
 * 1 suffix?"). The solved policy has an answer for every state it reaches; this is that, as a lookup: the
 * tablet, the next orb — or stop, when the plan would start a fresh one — and why: what that orb aims for
 * and what finishing still costs. A tablet the plan stops on is not worthless: it can still be run or sold;
 * the plan just counts it at nothing — or, where the player said what a missed one sells for, at that.
 */
export const TabletMoves: React.FC<{
  markov: EngineMarkovResult;
  startName: string;
  /** What a tablet the plan stops on is counted as selling for; 0 ⇒ nothing. */
  missSells?: number;
  fmt: (ex: number) => string;
}> = ({ markov, startName, missSells = 0, fmt }) => {
  const [all, setAll] = React.useState(false);
  const seen = new Set<string>();
  const rows = markov.nodes
    .filter((n) => !n.isGoal && !n.isRestart && n.action)
    .map((n) => ({ n, tablet: tabletOf(n) }))
    .filter(({ n, tablet }) => {
      const row = `${tablet}|${n.action}`;
      return seen.has(row) ? false : (seen.add(row), true);
    })
    .sort((a, b) => Number(b.n.isStart) - Number(a.n.isStart)
      || RANK[a.n.rarity] - RANK[b.n.rarity] || b.n.present.length - a.n.present.length
      || (a.n.junkPrefixes + a.n.junkSuffixes) - (b.n.junkPrefixes + b.n.junkSuffixes) || a.tablet.localeCompare(b.tablet));
  if (rows.length === 0) return null;
  // What the craft is after, read off the finished tablet: a row aims for whatever of it is not held yet.
  const wanted = markov.nodes.find((n) => n.isGoal)?.present ?? [];
  const bound = markov.bound === 'lower' ? 'at least ' : markov.bound === 'upper' ? 'at most ' : '';
  return (
    <section className="space-y-2 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center gap-1.5">
        <h3 className="text-base font-semibold">What to do with each tablet</h3>
        <InfoTip label="What Stop means">
          Whatever a roll leaves you holding, the plan’s next move for it. <strong>Stop</strong> means the plan
          starts a fresh tablet instead — {missSells > 0
            ? `sell this one: the plan counts ${fmt(missSells)} for it, Magic or Rare.`
            : 'this one can still be run or sold; the plan simply counts it at nothing.'}
        </InfoTip>
      </div>
      <table className="block w-full text-sm sm:table">
        <thead className="hidden sm:table-header-group">
          <tr className="text-left text-muted-foreground">
            <th className="pb-1 font-normal">You hold</th>
            <th className="pb-1 font-normal">Use</th>
            <th className="pb-1 font-normal">Why</th>
          </tr>
        </thead>
        <tbody className="block sm:table-row-group">
          {(all ? rows : rows.slice(0, SHOWN)).map(({ n, tablet }) => {
            const stop = n.action === START_OVER;
            const missing = wanted.filter((w) => !n.present.some((m) => m.text === w.text)).map((w) => `“${w.text}”`);
            return (
              <tr key={n.key} className="block border-t border-border py-2 sm:table-row sm:py-0">
                <td className="block align-top sm:table-cell sm:w-2/5 sm:py-1.5 sm:pr-3">{tablet}</td>
                <td className={cn('block align-top text-base font-semibold sm:table-cell sm:py-1.5 sm:pr-3', stop && 'text-bad')}>
                  {stop ? `Stop, start a new ${startName}` : orbText(n.action!)}
                </td>
                <td className="block align-top text-muted-foreground sm:table-cell sm:py-1.5">
                  {stop ? <span>a fresh one costs less than going on; {missSells > 0 ? `sell this one (counted ${fmt(missSells)})` : 'run or sell this one'}</span> : (
                    <>
                      {missing.length > 0 && <span className="block">aims for {missing.join(' or ')}</span>}
                      {missing.length === 0 && wanted.length > 0 && <span className="block">has what you want; fill the free places</span>}
                      <span className="block tabular-nums">{`${bound}${fmt(n.expectedCost)} still to spend`}</span>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="min-h-10 rounded text-sm underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
        >
          {all ? 'Show fewer' : `Show all ${rows.length} tablets`}
        </button>
      )}
    </section>
  );
};
