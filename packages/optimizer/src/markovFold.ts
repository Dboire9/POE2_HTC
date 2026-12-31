// ONE BOX FOR WHAT READS ALIKE (TODO 51): the graph of a plan that remembers which of the item's own unwanted modifiers are left.
//
// Those states differ in nothing a box shows, and a six-box plan drew 66. Where the plan plays the same move in two of them they are
// drawn as one: its odds and its cost are theirs, each by how often a craft comes by it, so what flows from box to box is exactly
// what flowed between the states. Where the moves differ the boxes stay apart. The table keeps every state: following the plan,
// placing an item and the replay read that.

import type { GoalFinish, PolicyEdge, PolicyNode } from './markovRoute.ts';
import { ownIn } from './markovState.ts';

export function foldAlike(
  nodes: readonly PolicyNode[], edges: readonly PolicyEdge[], visits: ArrayLike<number>,
): { nodes: PolicyNode[]; edges: PolicyEdge[] } {
  // The boxes, each called by its state met the most; the start keeps its own name, and its own cost.
  const boxes = new Map<string, number[]>();
  nodes.forEach((n, j) => {
    const alike = n.isGoal || n.isRestart ? n.key : `${ownIn(n.key).base} ${JSON.stringify(n.action)}`;
    const box = boxes.get(alike);
    if (box) box.push(j); else boxes.set(alike, [j]);
  });
  const boxOf = new Map<string, string>();
  const drawn: PolicyNode[] = [];
  const share = new Map<string, number>();
  for (const box of boxes.values()) {
    const total = box.reduce((s, j) => s + visits[j]!, 0);
    const of = (j: number): number => (total > 0 ? visits[j]! / total : 1 / box.length);
    const lead = box.find((j) => nodes[j]!.isStart) ?? box.reduce((a, j) => (visits[j]! > visits[a]! ? j : a), box[0]!);
    const head = nodes[lead]!;
    for (const j of box) { boxOf.set(nodes[j]!.key, head.key); share.set(nodes[j]!.key, of(j)); }
    const mean = (read: (n: PolicyNode) => number): number => box.reduce((s, j) => s + of(j) * read(nodes[j]!), 0);
    drawn.push(box.length === 1 ? head : {
      ...head, visitRate: box.reduce((s, j) => s + nodes[j]!.visitRate, 0),
      ...(head.isStart ? {} : { expectedCost: mean((n) => n.expectedCost) }),
      ...(head.actionCost === undefined ? {} : { actionCost: mean((n) => n.actionCost!) }),
    });
  }
  const goals = new Set(nodes.filter((n) => n.isGoal).map((n) => n.key));
  const arrows = new Map<string, { edge: PolicyEdge; readonly finishes: GoalFinish[] }>();
  for (const e of edges) {
    const [from, to, q] = [boxOf.get(e.from)!, boxOf.get(e.to)!, share.get(e.from)!];
    const at = `${from} ${to}`;
    const arrow = arrows.get(at) ?? { edge: { ...e, from, to, prob: 0 }, finishes: [] };
    arrow.edge = { ...arrow.edge, prob: arrow.edge.prob + q * e.prob };
    // An arrow into the goal that names no finish is one that always ends clean.
    for (const f of goals.has(to) ? e.finishes ?? [{ junkPrefixes: 0, junkSuffixes: 0, prob: e.prob }] : []) {
      const same = arrow.finishes.findIndex((x) => x.junkPrefixes === f.junkPrefixes && x.junkSuffixes === f.junkSuffixes);
      if (same >= 0) arrow.finishes[same] = { ...f, prob: arrow.finishes[same]!.prob + q * f.prob };
      else arrow.finishes.push({ ...f, prob: q * f.prob });
    }
    arrows.set(at, arrow);
  }
  return {
    nodes: drawn,
    edges: [...arrows.values()].map(({ edge: { finishes: _one, ...edge }, finishes }) => (finishes.some((f) => f.junkPrefixes + f.junkSuffixes > 0)
      ? { ...edge, finishes: finishes.sort((x, y) => y.prob - x.prob) } : edge)),
  };
}
