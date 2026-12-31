// The route through the policy graph, as opposed to the whole graph.
//
// `markovFromItem` returns every state reachable under the optimal policy — a BFS closure with no cap.
// On a five-target craft that is 262 squares, most of them sharing a label ("1 mod · 1 blocked · +1
// junk" occurs a dozen times over) and, because their expected costs sit within a fraction of a
// percent of each other, all rounding to the same displayed figure. The picture is honest and
// unreadable: it answers "what states exist?" when the question is "what do I do?".
//
// This walks the one line most SUCCESSFUL crafts follow: from the start, keep taking the outcome that
// carries the most of the crafts that go on to finish. Everything else — the bricks, the recoveries —
// is summarised per step as the risk of NOT getting it, which is the part worth knowing at that moment.
//
// Pure and free of React so it can be unit-tested without jsdom (same reasoning as currency.ts).

import { solveChain } from '../../packages/optimizer/src/markovChain.ts';
import type { EngineMarkovResult, EnginePlace, EnginePolicyEdge, EnginePolicyNode, PolicyMod } from './engineTypes.ts';

/** The label of the move that bins the item for a fresh base (engineMap's `actionLabel`). */
export const START_OVER = 'Start over with a new base';

/** The label of a Fracturing Orb, whose outcomes are worded apart (stateWords.ts): it locks what is there. */
export const FRACTURING_ORB = 'Fracturing Orb';

export interface MainLineStep {
  /** The state you are in when you take this action. */
  readonly node: EnginePolicyNode;
  /** Human label of the currency the policy plays here, e.g. "Exalt (Dextral, Perfect)". */
  readonly action: string;
  /** The outcome this step is played FOR, and its probability. */
  readonly next: EnginePolicyNode;
  readonly advance: number;
  /**
   * Total probability of an OTHER outcome that moves you further from the goal — the brick risk. The
   * line's own outcome is never counted, though on a craft that fishes it can add junk too. Note
   * `advance + lands + repeats + brick` need not reach 1: the remainder is a different state no
   * further away (a slam landing a target you wanted, just not the one this line follows).
   */
  readonly brick: number;
  /** Outcomes as good as `next`, counted in `advance`: another choice of the same place landed, and the plan goes on the same way. */
  readonly alike: ReadonlySet<string>;
  /** What this step moves, as the difference between `node` and `next`. See `StepChanges`. */
  readonly changes: StepChanges;
  /** The chance this step finishes the item outright, when the line itself goes on elsewhere. */
  readonly lands: number;
  /** The chance this step changes nothing — the policy then plays it again. */
  readonly repeats: number;
}

/**
 * What a step actually does to the item, recovered by diffing the two states it joins.
 *
 * IMPORTANT for anything that renders this: these are the mods on the outcome the main line follows —
 * the way most crafts that finish go, often not the step's likeliest outcome — never mods the player
 * selects. An Exalt is a slam: the policy chooses the orb, never the result. Copy must therefore read
 * "aims for X", never "add X" (nor "most likely lands X", which the step's own odds can contradict).
 */
export interface StepChanges {
  /** Target mods present after this step that weren't before. */
  readonly gained: readonly string[];
  /** Target mods lost — a Chaos or a Perfect Essence can take one back off. */
  readonly lost: readonly string[];
  /** Targets whose family this step fills with a below-tier roll, blocking them until annulled. */
  readonly blocked: readonly string[];
  /** What stood in a wanted modifier's way and came off: `low`, its own roll below the tier asked. Absent when nothing did. */
  readonly cleared?: readonly { readonly text: string; readonly low: boolean }[];
  /** A modifier nobody asked for that lands in the way of a wanted one (`EnginePolicyNode.obstacles`). */
  readonly inTheWay?: readonly string[];
  /**
   * Change in the junk count on each side: negative clears junk, positive adds it. Per side, because a
   * Chaos that swaps a junk suffix for a junk prefix leaves the TOTAL alone — summed, that read as "no
   * change" beside the roll that really changed nothing. Zero into the goal: see `changesBetween`.
   */
  readonly junk: JunkChange;
  /**
   * A step into the goal whose finished items differ in where the junk sits — a Regal finishing a
   * tablet puts its new modifier on either side: each, as a change from here, with its share of the
   * step. Absent when there is one way to finish; `junk` then says it.
   */
  readonly finishes?: readonly { readonly junk: JunkChange; readonly share: number }[];
  /** Wanted modifiers the item already had that this step fractured: what a Fracturing Orb is used for. */
  readonly locked?: readonly string[];
  /** The step puts the Mark of the Abyssal Lord on, or takes it off. The Mark is not counted in `junk`. */
  readonly mark?: 'on' | 'off';
}

export interface JunkChange { readonly prefixes: number; readonly suffixes: number }

/**
 * `a` minus `b`, by TEXT.
 *
 * Positions carry a side and a tier now, and comparing whole objects would make two spellings of the
 * same position — one mapped with a tier, one without — read as a mod gained and a mod lost. The text
 * is what identifies a position to a reader and it is what these lists hold, so it is what the
 * difference is taken on.
 */
const without = (a: readonly PolicyMod[], b: readonly PolicyMod[]): string[] => {
  // As MULTISETS: two members of one permutation class on one item share a name (`namerFor`,
  // engineMap.ts), so a second one landing is "Fire or Cold lands" — a set difference would lose it.
  const left = new Map<string, number>();
  for (const p of b) left.set(p.text, (left.get(p.text) ?? 0) + 1);
  return a.filter((p) => {
    const n = left.get(p.text) ?? 0;
    if (n > 0) left.set(p.text, n - 1);
    return n === 0;
  }).map((p) => p.text);
};

/**
 * What one step changes, between two states of the same policy.
 *
 * Exported because the GRAPH asks the same question when it describes an edge, and used to ask it with
 * its own copy of this expression. Two copies of a diff are two chances to disagree about what a step
 * did — and they nearly did, the moment a position stopped being a bare string.
 */
export function changesBetween(node: EnginePolicyNode, next: EnginePolicyNode, edge?: EnginePolicyEdge): StepChanges {
  // The Mark of the Abyssal Lord is named for itself: as one more unwanted modifier, a bone that turns it into one would read
  // as no change.
  const [had, has] = [node.abyssalMark, next.abyssalMark];
  const mark = has && !had ? 'on' : had && !has ? 'off' : undefined;
  const off = (side: 'prefix' | 'suffix'): number => (had === side ? 1 : 0) - (has === side ? 1 : 0);
  // Unwanted modifiers a step fractured are still on the item, though its state counts them apart. (The goal is drawn clean.)
  const kept = (side: 'junkPrefixes' | 'junkSuffixes'): number => (next.isGoal ? 0 : (next.fractured?.[side] ?? 0) - (node.fractured?.[side] ?? 0));
  const locked = next.fractured?.mods.filter((m) => !node.fractured?.mods.includes(m) && node.present.some((p) => p.text === m)) ?? [];
  const from = (jp: number, js: number): JunkChange => ({
    prefixes: jp - node.junkPrefixes + off('prefix') + kept('junkPrefixes'), suffixes: js - node.junkSuffixes + off('suffix') + kept('junkSuffixes'),
  });
  // Every finished state is drawn as ONE goal, the clean one (`routeFrom`'s fold), so its junk counts
  // say nothing about the item a step finishes on — which keeps whatever junk the spare slots allow.
  // Compared against them, a Chaos that swaps one junk suffix for the target read "clears 2 junk
  // mods" (reported 2026-09-23: "It only rerolls one mod"). The edge says what it really finishes on.
  const fin = next.isGoal ? edge?.finishes : undefined;
  // The goal is drawn clean, whatever it keeps in a free place: nothing there is said to have come off.
  const cleared = next.isGoal ? [] : [
    ...without(node.blocked, [...next.blocked, ...next.present]).map((text) => ({ text, low: true })),
    ...without(node.obstacles ?? [], next.obstacles ?? []).map((text) => ({ text, low: false })),
  ];
  const inTheWay = next.isGoal ? [] : without(next.obstacles ?? [], node.obstacles ?? []);
  const total = fin?.reduce((a, f) => a + f.prob, 0) ?? 0;
  return {
    gained: without(next.present, node.present),
    lost: without(node.present, next.present),
    blocked: without(next.blocked, node.blocked),
    ...(cleared.length > 0 ? { cleared } : {}),
    ...(inTheWay.length > 0 ? { inTheWay } : {}),
    ...(mark ? { mark } : {}),
    ...(locked.length > 0 ? { locked } : {}),
    // No `finishes` on a goal edge means every item it finishes on is clean — which the goal box is.
    junk: fin?.[0] ? from(fin[0].junkPrefixes, fin[0].junkSuffixes) : from(next.junkPrefixes, next.junkSuffixes),
    ...(fin && fin.length > 1
      ? { finishes: fin.map((f) => ({ junk: from(f.junkPrefixes, f.junkSuffixes), share: f.prob / total })) }
      : {}),
  };
}

export interface MainLine {
  readonly steps: readonly MainLineStep[];
  /** The goal state, present only when the walk actually arrived. */
  readonly goal?: EnginePolicyNode;
}

/**
 * The route from the start state to the goal: the way most crafts that finish go.
 *
 * On a craft that can START OVER, each state's outcomes are tried by how much of the finishing crafts
 * they carry: probability times the chance of finishing from where they land without starting over
 * (`toGoal`). It used to take only the likeliest outcome that moved strictly CLOSER, and on a craft
 * that fishes — a fresh tablet per try, a Chaos while the item is stuck — the one such outcome from the
 * start is the rare roll that lands the target at once, so the line read "Transmute (0.3%) → Regal →
 * ✓" beside a plan that plays Chaos 28 times a craft (reported 2026-09-23: "we say fresh tablets +
 * chaos, but there we only have trans and regal"). Weighted by success, it reads Transmute → Regal →
 * Chaos, which is where the crafts that finish come from.
 *
 * On an item you HOLD nothing can fail — every state finishes eventually — so that weighting is just
 * probability and the line wandered through 13 likeliest-but-sideways rolls. There it keeps to the
 * likeliest outcome that moves strictly closer and can still finish by doing so, as it always did. Where
 * no such way leads from the start (an Essence that has to take a wanted modifier first), it is the way
 * through whose outcomes are likeliest together (`likeliestWeight`).
 *
 * Either way a state is entered once and a dead end gives way to the next best outcome, so the walk
 * ends: at the goal, or — with no way through — with no steps, and the caller shows the full graph
 * instead of a line that stops mid-air.
 */
export function mainLine(result: EngineMarkovResult): MainLine {
  let line = drawn.get(result);
  if (!line) drawn.set(result, line = lineOf(result));
  return line;
}
/** Worked out once a result: the steps, the graph and the price unit each ask for it. */
const drawn = new WeakMap<EngineMarkovResult, MainLine>();

function lineOf(result: EngineMarkovResult): MainLine {
  const byKey = new Map(result.nodes.map((n) => [n.key, n]));
  const start = result.nodes.find((n) => n.isStart);
  if (!start || !result.nodes.some((n) => n.isGoal)) return { steps: [] };

  // Group edges by source once: the walk is short but the edge list is not (thousands on a big craft).
  const out = new Map<string, EnginePolicyEdge[]>();
  for (const e of result.edges) {
    const list = out.get(e.from);
    if (list) list.push(e);
    else out.set(e.from, [e]);
  }
  const canStartOver = start.rarity === 'normal' || result.nodes.some((n) => n.isRestart === true);
  const worth = canStartOver ? successWeight(result, byKey, out, start) : closerWeight(result, byKey, start);

  // Depth-first from the start, each state's outcomes tried best first, a state entered at most once
  // — so a branch that only leads back where the line has been gives way to the next best rather than
  // stalling the line, and the search stays linear in the graph.
  const places = result.places ?? [];
  const choices = (n: EnginePolicyNode): { edge: EnginePolicyEdge; to: EnginePolicyNode; w: number }[] => {
    const all = (out.get(n.key) ?? [])
      .map((edge) => ({ edge, to: byKey.get(edge.to)!, w: 0 }))
      .filter((c) => c.to && c.to.key !== n.key && !isRestart(c.to, start))
      .map((c) => ({ ...c, w: worth(n, c.edge, c.to) }))
      .filter((c) => c.w > 0);
    // Any one of three resistances landing is one outcome to the player, so they weigh together.
    const together = places.length === 0 ? all
      : all.map((c) => ({ ...c, w: all.reduce((w, o) => w + (o === c || alike(n, c.to, o.to, places) ? o.w : 0), 0) }));
    return together.sort((a, b) => b.w - a.w || b.edge.prob - a.edge.prob);
  };
  const entered = new Set<string>([start.key]);
  const path: { node: EnginePolicyNode; options: { edge: EnginePolicyEdge; to: EnginePolicyNode }[]; tried: number }[] =
    [{ node: start, options: choices(start), tried: 0 }];
  while (path.length > 0 && !path[path.length - 1]!.node.isGoal) {
    const top = path[path.length - 1]!;
    const next = top.options[top.tried++];
    if (!next) { path.pop(); continue; } // nothing left from here: back up
    if (next.to.isGoal) { path.push({ node: next.to, options: [], tried: 0 }); continue; }
    if (entered.has(next.to.key)) continue;
    entered.add(next.to.key);
    path.push({ node: next.to, options: choices(next.to), tried: 0 });
  }
  if (path.length === 0) return { steps: [] }; // no way through — let the caller fall back to the full graph

  const steps: MainLineStep[] = [];
  for (let k = 0; k + 1 < path.length; k++) {
    const node = path[k]!.node;
    const chosen = path[k]!.options[path[k]!.tried - 1]!;
    let lands = 0;
    let repeats = 0;
    let brick = 0;
    let advance = chosen.edge.prob;
    const same: EnginePolicyNode[] = [];
    for (const e of out.get(node.key) ?? []) {
      const to = byKey.get(e.to);
      if (!to) continue;
      if (e !== chosen.edge && alike(node, chosen.to, to, places)) { same.push(to); advance += e.prob; continue; }
      if (to.isGoal) lands += e.prob;
      else if (to.key === node.key) repeats += e.prob;
      else if (e !== chosen.edge && to.depth > node.depth) brick += e.prob;
    }
    steps.push({
      node, action: node.action ?? chosen.edge.action, next: chosen.to, advance, alike: new Set(same.map((n) => n.key)), brick,
      changes: namingPlaces(changesBetween(node, chosen.to, chosen.edge), node, chosen.to, same, places),
      lands: chosen.to.isGoal ? 0 : lands, repeats,
    });
  }
  return { steps, goal: path[path.length - 1]!.node };
}

/**
 * Whether two outcomes of one step differ only in WHICH choice of a place landed, with the same move to follow: "any
 * elemental resistance" landing as Cold and not as Fire. Where the plan goes on another way they stay two outcomes.
 */
function alike(from: EnginePolicyNode, a: EnginePolicyNode, b: EnginePolicyNode, places: readonly EnginePlace[]): boolean {
  if (places.length === 0 || a.key === b.key || a.isGoal || b.isGoal || a.action !== b.action || a.rarity !== b.rarity
    || a.junkPrefixes !== b.junkPrefixes || a.junkSuffixes !== b.junkSuffixes || a.abyssalMark !== b.abyssalMark) return false;
  const [onlyA, onlyB] = [without(a.present, b.present), without(b.present, a.present)];
  if (onlyA.length !== 1 || onlyB.length !== 1 || without(a.blocked, b.blocked).length + without(b.blocked, a.blocked).length > 0) return false;
  const had = new Set(from.present.map((p) => p.text));
  return !had.has(onlyA[0]!) && !had.has(onlyB[0]!)
    && places.some((p) => p.members.includes(onlyA[0]!) && p.members.includes(onlyB[0]!));
}

/**
 * A step's changes with a place named whole where any of its choices does: on the outcomes counted together, and on a step
 * that finishes, since every finish is drawn as the one goal, which holds one of them. An Essence names its modifier,
 * and a choice whose family a low roll already holds cannot land, so there the one stays named.
 */
function namingPlaces(
  c: StepChanges, node: EnginePolicyNode, next: EnginePolicyNode, same: readonly EnginePolicyNode[], places: readonly EnginePlace[],
): StepChanges {
  if (places.length === 0 || (same.length === 0 && (!next.isGoal || node.named))) return c;
  const stuck = new Set(node.blocked.map((b) => b.text));
  const held = new Set(node.present.map((p) => p.text));
  const landed = new Set([next, ...same].flatMap((n) => without(n.present, node.present)));
  return {
    ...c,
    gained: c.gained.map((text) => {
      const place = places.find((p) => p.members.includes(text));
      if (!place) return text;
      // One already there cannot land again: with two of them wanted, the second is one of the others.
      const others = place.members.filter((m) => !held.has(m));
      const open = others.filter((m) => (next.isGoal ? !stuck.has(m) : landed.has(m)));
      const whole = others.length === place.members.length ? place.name : place.another;
      return open.length === others.length && whole ? whole : open.length > 0 ? open.join(' or ') : text;
    }),
  };
}

/** How much an outcome is worth following: from `node` along `edge` to `to`; 0 to never follow it. */
type Worth = (node: EnginePolicyNode, edge: EnginePolicyEdge, to: EnginePolicyNode) => number;

/** A craft that can start over: the finishing crafts an outcome carries (`toGoal`). */
function successWeight(
  result: EngineMarkovResult, byKey: ReadonlyMap<string, EnginePolicyNode>,
  out: ReadonlyMap<string, readonly EnginePolicyEdge[]>, start: EnginePolicyNode,
): Worth {
  const g = toGoal(result, byKey, out, start);
  return (_node, edge, to) => edge.prob * (g.get(to.key) ?? 0);
}

/**
 * An item you hold: the likeliest outcome that moves strictly closer AND from which the goal can still
 * be reached by moving closer. Without the second half the walk followed the likeliest closer outcome
 * into a state whose own best move is to go BACKWARDS and stalled, and the route disappeared.
 */
function closerWeight(result: EngineMarkovResult, byKey: ReadonlyMap<string, EnginePolicyNode>, start: EnginePolicyNode): Worth {
  // Every finished box: a plan can end on a Magic item in one and on a Rare in another.
  const canFinish = new Set<string>(result.nodes.filter((n) => n.isGoal).map((n) => n.key));
  for (let grew = true; grew;) {
    grew = false;
    for (const e of result.edges) {
      if (canFinish.has(e.from) || !canFinish.has(e.to)) continue;
      const from = byKey.get(e.from);
      const to = byKey.get(e.to);
      if (!from || !to || to.depth >= from.depth) continue;
      canFinish.add(e.from);
      grew = true;
    }
  }
  if (!canFinish.has(start.key)) return likeliestWeight(result);
  return (node, edge, to) => (to.depth < node.depth && canFinish.has(to.key) ? edge.prob : 0);
}

/** The one way to the goal whose outcomes are likeliest together: each step's chance times the rest's. Short, as every step costs. */
function likeliestWeight(result: EngineMarkovResult): Worth {
  const best = new Map<string, number>(result.nodes.map((n) => [n.key, n.isGoal ? 1 : 0]));
  for (let grew = true; grew;) {
    grew = false;
    for (const e of result.edges) {
      const through = e.prob * (best.get(e.to) ?? 0);
      if (e.from === e.to || through <= (best.get(e.from) ?? 0)) continue;
      best.set(e.from, through);
      grew = true;
    }
  }
  return (_node, edge, to) => edge.prob * (best.get(to.key) ?? 0);
}

/** A fresh base: the restart node, or — on a craft from a white base — a step back onto that base. */
const isRestart = (n: EnginePolicyNode, start: EnginePolicyNode): boolean =>
  n.isRestart === true || (n.key === start.key && start.rarity === 'normal');

/**
 * The chance of finishing from each state without starting over: `g(goal) = 1`, `g(s) = Σ P(s→t)·g(t)` over the outcomes that do
 * not start over. Solved outright, as the solver costs a plan (markovChain.ts): sweeping it until it settled froze the page for
 * 50 s when a six-modifier Amulet's answer came in (2026-12-31), its chain being thousands of items that lead back to each other.
 */
function toGoal(
  result: EngineMarkovResult, byKey: ReadonlyMap<string, EnginePolicyNode>,
  out: ReadonlyMap<string, readonly EnginePolicyEdge[]>, start: EnginePolicyNode,
): Map<string, number> {
  const { nodes } = result;
  const at = new Map(nodes.map((n, i) => [n.key, i]));
  const lost = nodes.length; // one more state, for whatever does not go on to finish: a start over
  const isTerm = new Uint8Array(lost + 1);
  const q = new Float64Array(lost + 1);
  isTerm[lost] = 1;
  const to: number[][] = [];
  const prob: Float64Array[] = [];
  nodes.forEach((n, i) => {
    const chances = new Map<number, number>();
    for (const e of n.isGoal ? [] : out.get(n.key) ?? []) {
      const next = byKey.get(e.to);
      const j = !next || isRestart(next, start) ? lost : at.get(next.key)!;
      chances.set(j, (chances.get(j) ?? 0) + e.prob);
    }
    if (n.isGoal) q[i] = 1;
    // A state only ever left for itself has no chance either.
    if (n.isGoal || [...chances].every(([j, p]) => j === i || p <= 0)) isTerm[i] = 1;
    to.push([...chances.keys()]);
    prob.push(Float64Array.from(chances.values()));
  });
  to.push([]);
  prob.push(new Float64Array(0));
  const chain = { n: lost + 1, isTerm, to, prob, cost: new Float64Array(lost + 1) };
  solveChain(chain, new Float64Array(lost + 1), q, { tol: 1e-12, sweeps: 1000, late: () => false });
  return new Map(nodes.map((n, i) => [n.key, Number.isFinite(q[i]!) ? q[i]! : 0]));
}

/**
 * What the plan does after an outcome this step was not played for.
 *
 * `again`: the item is as good as before, or the plan plays the same orb on it. `restart`: it goes in the
 * bin for a new base. `then`: another move first, named by its `actionLabel`. `done`: the item is finished
 * outright, sooner than the line.
 */
export interface Miss {
  readonly kind: 'again' | 'restart' | 'then' | 'done';
  readonly action?: string;
  readonly prob: number;
}

/**
 * Where every other outcome of a step leads, by what the player does next, likeliest first.
 *
 * Read off the plan's own edges, so it says what the plan plays and nothing else. Outcomes that lead to the
 * same next move are one miss: which junk landed is not something the player has to tell apart.
 */
export function missesOf(result: EngineMarkovResult, steps: readonly MainLineStep[]): readonly (readonly Miss[])[] {
  const byKey = new Map(result.nodes.map((n) => [n.key, n]));
  const start = result.nodes.find((n) => n.isStart);
  const out = new Map<string, EnginePolicyEdge[]>();
  for (const e of result.edges) {
    const list = out.get(e.from);
    if (list) list.push(e); else out.set(e.from, [e]);
  }
  return steps.map((s) => {
    const grouped = new Map<string, { kind: Miss['kind']; action?: string; prob: number }>();
    for (const e of out.get(s.node.key) ?? []) {
      const to = byKey.get(e.to);
      if (!to || to.key === s.next.key || s.alike.has(to.key)) continue;
      const miss = missOf(s, to, start);
      const id = `${miss.kind}|${miss.action ?? ''}`;
      const seen = grouped.get(id);
      if (seen) seen.prob += e.prob; else grouped.set(id, { ...miss, prob: e.prob });
    }
    return [...grouped.values()].sort((a, b) => b.prob - a.prob);
  });
}

function missOf(s: MainLineStep, to: EnginePolicyNode, start: EnginePolicyNode | undefined): Omit<Miss, 'prob'> {
  if (to.isGoal) return { kind: 'done' };
  if (to.key === s.node.key) return { kind: 'again' };
  if ((start && isRestart(to, start)) || to.action === START_OVER) return { kind: 'restart' };
  if (to.action === undefined) return { kind: 'again' };
  return to.action === s.action ? { kind: 'again' } : { kind: 'then', action: to.action };
}
