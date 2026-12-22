import React from 'react';
import { cn } from '../../lib/utils';
import { InfoTip } from '../../components/ui/info-tip';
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

/**
 * "What do I do with THIS one?" — every tablet the plan can leave in your hands, and its next move.
 *
 * The route above follows the crafts that go well, so it never said what to do with the rest (asked
 * 2026-09-23: "what do I do with the ones that have only 1 prefix and are magic, and the rare with 1 prefix
 * 1 suffix?"). The solved policy has an answer for every state it reaches; this is that, as a lookup: the
 * tablet, the next orb — or stop, when the plan would start a fresh one — and what finishing still costs.
 * A tablet the plan stops on is not worthless: it can still be run or sold; the plan just counts it at nothing.
 */
export const TabletMoves: React.FC<{
  markov: EngineMarkovResult;
  startName: string;
  fmt: (ex: number) => string;
}> = ({ markov, startName, fmt }) => {
  const seen = new Set<string>();
  const rows = markov.nodes
    .filter((n) => !n.isGoal && !n.isRestart && n.action)
    .map((n) => ({ n, tablet: tabletOf(n) }))
    .filter(({ n, tablet }) => {
      const row = `${tablet}|${n.action}`;
      return seen.has(row) ? false : (seen.add(row), true);
    })
    .sort((a, b) => RANK[a.n.rarity] - RANK[b.n.rarity] || b.n.present.length - a.n.present.length
      || (a.n.junkPrefixes + a.n.junkSuffixes) - (b.n.junkPrefixes + b.n.junkSuffixes) || a.tablet.localeCompare(b.tablet));
  if (rows.length === 0) return null;
  return (
    <details open className="rounded-md border border-border/60 bg-muted/20 p-3 text-sm">
      <summary className="cursor-pointer select-none text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        What to do with each tablet
      </summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="pb-1 font-normal">You hold</th>
              <th className="pb-1 font-normal">
                <span className="inline-flex items-center gap-1.5">
                  Next
                  <InfoTip label="What Stop means">
                    Whatever a roll leaves you holding, the plan’s next move for it. <strong>Stop</strong> means the plan
                    starts a fresh tablet instead — this one can still be run or sold; the plan simply counts it at nothing.
                  </InfoTip>
                </span>
              </th>
              <th className="pb-1 text-right font-normal" title="What finishing from here still costs, on average">Still to spend</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ n, tablet }) => {
              const stop = n.action === START_OVER;
              return (
                <tr key={n.key} className="border-t border-border/60">
                  <td className="py-1 pr-3">{tablet}</td>
                  <td className={cn('py-1 pr-3 font-medium', stop ? 'text-amber-300' : 'text-primary')}>
                    {stop ? `Stop — run or sell it, start a new ${startName.toLowerCase()}` : n.action}
                  </td>
                  <td className="py-1 text-right tabular-nums text-muted-foreground">{stop ? '—' : fmt(n.expectedCost)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
};
