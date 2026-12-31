// Plain words for a state of a craft, and for what one move did to it — what a player following the
// plan reads beside the game. Both are read off the plan's own states, so they can only say what the
// plan knows: which wanted mods are on the item, which are stuck below their tier, and how many mods
// nobody asked for sit on each side.

import type { EnginePolicyEdge, EnginePolicyNode } from './engineTypes';
import { modWords } from './modWords';
import { FRACTURING_ORB, changesBetween } from './policyPath';

export { START_OVER } from './policyPath';

/** The modifier the Essence of the Abyss gives, for a bone to replace. */
export const ABYSSAL_MARK = 'the Mark of the Abyssal Lord';

const WORDS = ['no', 'one', 'two', 'three'];
const count = (n: number, one: string): string => `${WORDS[n] ?? n} ${one}${n > 1 ? 'es' : ''}`;

type Range = NonNullable<EnginePolicyNode['levels']>['prefix'][number];

/** "level 75 or higher" — the levels a plan with the Omen of Whittling tells apart, since the omen takes the lowest. */
export const levelWords = (r: Range): string => (r.from === undefined ? r.to === undefined ? '' : `level ${r.to} or lower`
  : r.to === undefined ? `level ${r.from} or higher` : r.from === r.to ? `level ${r.from}` : `level ${r.from} to ${r.to}`);
const inLevels = (r: Range | undefined): string => (r && levelWords(r) ? ` (${levelWords(r)})` : '');

/**
 * The unwanted modifiers of one side a move put on and took off, by level — or undefined where the plan does not say the
 * levels on both ends. A side with nothing unwanted needs no levels to be known.
 */
function levelMoves(node: EnginePolicyNode, next: EnginePolicyNode, side: 'prefix' | 'suffix'): { on: Range[]; off: Range[] } | undefined {
  if (!node.levels && !next.levels) return undefined;
  const of = (n: EnginePolicyNode): readonly Range[] | undefined => n.levels?.[side]
    ?? ((side === 'prefix' ? n.junkPrefixes : n.junkSuffixes) === 0 ? [] : undefined);
  const [a, b] = [of(node), of(next)];
  if (!a || !b) return undefined;
  const more = (xs: readonly Range[], ys: readonly Range[]): Range[] => xs.flatMap((x) => {
    const d = x.count - (ys.find((y) => y.from === x.from && y.to === x.to)?.count ?? 0);
    return d > 0 ? [{ ...x, count: d }] : [];
  });
  return { on: more(b, a), off: more(a, b) };
}

/**
 * The item a state stands for: "Rare · Spell Damage + Cast Speed, and one prefix you did not ask for".
 *
 * `plain` names the start when it is a bare base ("A plain tablet"). `blockers` adds what has to come
 * off before the craft can go on — a wanted mod rolled below its tier, a mod of a wanted one's family,
 * a mod a Desecration placed. The Tablets tab leaves them out: its list has always read without them.
 */
export function describeItem(n: EnginePolicyNode, plain: string, blockers = true): string {
  if (n.isStart && n.rarity === 'normal') return plain;
  const kind = n.rarity === 'magic' ? 'Magic' : n.rarity === 'rare' ? 'Rare' : 'Normal';
  const side = (sd: 'prefix' | 'suffix'): string[] => {
    const all = sd === 'prefix' ? n.junkPrefixes : n.junkSuffixes;
    return n.levels ? n.levels[sd].map((r) => `${count(r.count, sd)}${inLevels(r)}`) : all ? [count(all, sd)] : [];
  };
  const junk = [...side('prefix'), ...side('suffix')].join(' + ');
  const held = n.present.map((m, i) => `${modWords(m.text)}${inLevels(n.levels?.present[i])}`).join(' + ');
  const parts = [held, junk && `${junk} you did not ask for`].filter(Boolean);
  const item = `${kind} · ${parts.join(', and ') || 'nothing on it'}`;
  if (!blockers) return item;
  const stuck = [
    ...n.blocked.map((m, i) => `${modWords(m.text)}${inLevels(n.levels?.blocked[i])} is below the tier you asked${n.isGoal ? ', in a free slot' : ''}`),
    ...(n.obstacles ?? []).map((m, i) => `${modWords(m.text)}${inLevels(n.levels?.obstacles[i])} blocks a modifier you want`),
  ];
  const carved = n.desecratedTarget ? `${modWords(n.desecratedTarget)} came from a Desecration`
    : n.desecratedJunk ? `the unwanted ${n.desecratedJunk} came from a Desecration`
      : n.abyssalMark ? `the unwanted ${n.abyssalMark} is ${ABYSSAL_MARK}` : '';
  return [item, ...stuck, carved, fracturedWords(n)].filter(Boolean).join('; ');
}

/** What a Forgemark reveal or a Fracturing Orb locked on the item, or '' — the fractured junk is outside the junk counts. */
function fracturedWords(n: EnginePolicyNode): string {
  const f = n.fractured;
  if (!f) return '';
  if (f.brick) return 'a modifier in the way of a wanted one is fractured';
  const locked = [...f.mods.map(modWords), f.junkPrefixes ? count(f.junkPrefixes, 'prefix') : '', f.junkSuffixes ? count(f.junkSuffixes, 'suffix') : '']
    .filter(Boolean).join(' + ');
  return locked ? `fractured: ${locked}` : '';
}

/** "a prefix", "two suffixes". */
const some = (n: number, side: 'prefix' | 'suffix'): string => (n === 1 ? `a ${side}` : count(n, side));
const verb = (n: number, one: string, many: string): string => (n === 1 ? one : many);
/** A button reads as a sentence, and "a prefix you did not ask for lands" starts one. */
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * What a move did to the desecrated modifier where the junk counts cannot show it: which of the unwanted ones went, a bone's
 * one in a plain one's place, or a wanted one gone and landed again. Null where the rest of the step says it.
 */
export function desecratedChange(node: EnginePolicyNode, next: EnginePolicyNode):
  { readonly kind: 'removed' | 'placed'; readonly side: 'prefix' | 'suffix' } | { readonly kind: 'again'; readonly text: string } | null {
  // On or off the Mark, the step says so itself (`StepChanges.mark`), and its counts leave the Mark out.
  if (next.isGoal || node.isGoal || node.abyssalMark || next.abyssalMark) return null;
  if (node.desecratedJunk !== undefined) {
    return next.desecratedJunk === undefined && next.desecratedTarget === undefined ? { kind: 'removed', side: node.desecratedJunk } : null;
  }
  // The flag goes with the modifier: there before and after, and from a bone at one end only, it came off and landed again.
  const text = node.desecratedTarget ?? next.desecratedTarget;
  const on = (mods: EnginePolicyNode['present']): boolean => mods.some((m) => m.text === text);
  if (text !== undefined && node.desecratedTarget !== next.desecratedTarget
    && ((on(node.present) && on(next.present)) || (on(node.blocked) && on(next.blocked)))) return { kind: 'again', text };
  const now = node.desecratedTarget === undefined ? next.desecratedJunk : undefined;
  return now !== undefined && (now === 'prefix' ? next.junkPrefixes - node.junkPrefixes : next.junkSuffixes - node.junkSuffixes) === 0
    ? { kind: 'placed', side: now } : null;
}

/**
 * What one outcome of a move DID to the item, as the player sees it: "Spell Damage lands", "a prefix you
 * did not ask for lands", "Cast Speed is removed". `next` undefined, or the state itself, is an outcome
 * that leaves the item where it was as far as the plan is concerned — a Chaos swapping one unwanted
 * mod for another on the same side.
 */
export function outcomeWords(node: EnginePolicyNode, next: EnginePolicyNode | undefined, edge: EnginePolicyEdge): string {
  if (!next || next.key === node.key) return 'Nothing that helps — the item counts the same as before';
  // A Fracturing Orb adds and removes nothing: it locked one of the modifiers the item already had.
  if (edge.action === FRACTURING_ORB && next.fractured) {
    const f = next.fractured;
    if (f.brick) return 'A modifier in the way of a wanted one is fractured — start over';
    const what = f.mods.length > 0 ? f.mods.map(modWords).join(' and ') : `${f.junkPrefixes > 0 ? 'a prefix' : 'a suffix'} you did not ask for`;
    return cap(`${what} is fractured: nothing can remove it`);
  }
  // An orb on a marked item, then the reveal: one modifier it had is locked beside the revealed ones, or a mark took the orb. Which
  // unwanted one was there before is not known, so the two are said together.
  if (edge.action.includes(FRACTURING_ORB) && next.fractured) {
    const f = next.fractured;
    if (f.brick) return 'A modifier in the way of a wanted one is fractured — start over';
    const had = f.mods.filter((m) => node.present.some((p) => p.text === m)).map(modWords);
    const landed = f.mods.filter((m) => !node.present.some((p) => p.text === m)).map(modWords);
    const parts = [
      ...(had.length > 0 ? [`${had.join(' and ')} ${verb(had.length, 'is', 'are')} fractured: nothing can remove it`] : []),
      ...(landed.length > 0 ? [`${landed.join(' and ')} ${verb(landed.length, 'lands', 'land')} fractured`] : []),
      ...(['prefix', 'suffix'] as const).flatMap((side) => {
        const d = side === 'prefix' ? f.junkPrefixes : f.junkSuffixes;
        return d > 0 ? [`${some(d, side)} you did not ask for ${verb(d, 'is', 'are')} fractured`] : [];
      }),
    ];
    return cap(`${parts.join(' · ')}${next.isGoal ? ' — finished' : ''}`);
  }
  // A Forgemark reveal: what it fractured is the whole story — the marked mods are what it replaced.
  if (next.fractured && !node.fractured) {
    const f = next.fractured;
    if (f.brick) return 'A wanted modifier lands fractured below the tier you asked — start over';
    const landed = [
      ...f.mods.filter((m) => !node.present.some((p) => p.text === m)).map(modWords),
      ...(['prefix', 'suffix'] as const).flatMap((side) => {
        const d = side === 'prefix' ? f.junkPrefixes : f.junkSuffixes;
        return d > 0 ? [`${some(d, side)} you did not ask for`] : [];
      }),
    ];
    const said = landed.length > 0 ? `${landed.join(' and ')} ${verb(landed.length, 'lands', 'land')} fractured` : 'Revealed';
    return next.isGoal ? cap(`${said} — finished`) : cap(said);
  }
  const c = changesBetween(node, next, edge);
  const parts: string[] = [];
  const bone = desecratedChange(node, next);
  // The modifier the item came with is named below, whether or not a Desecration placed it.
  const carved = edge.off && bone?.kind === 'removed' ? null : bone;
  if (c.mark === 'off') parts.push('the Mark is replaced');
  if (carved?.kind === 'removed') parts.push(`the desecrated ${carved.side} is removed`);
  if (carved?.kind === 'placed') parts.push(`a desecrated ${carved.side} you did not ask for lands`);
  /** A modifier by name, with its level where the plan reads it. */
  const named = (as: 'present' | 'blocked') => (text: string): string => `${modWords(text)}${inLevels(next.levels?.[as][next[as].findIndex((m) => m.text === text)])}`;
  if (c.gained.length > 0) parts.push(`${c.gained.map(named('present')).join(' and ')} ${verb(c.gained.length, 'lands', 'land')}`);
  if (c.blocked.length > 0) parts.push(`${c.blocked.map(named('blocked')).join(' and ')} ${verb(c.blocked.length, 'lands', 'land')} below the tier you asked`);
  if (carved?.kind === 'again') parts.push(`${named(next.present.some((m) => m.text === carved.text) ? 'present' : 'blocked')(carved.text)} is removed and lands again`);
  if (c.inTheWay) parts.push(`${c.inTheWay.map(modWords).join(' and ')} ${verb(c.inTheWay.length, 'lands', 'land')}, in the way of a modifier you want`);
  if (c.cleared) parts.push(`${c.cleared.map((m) => `${modWords(m.text)}${m.low ? ' below the tier you asked' : ''}`).join(' and ')} ${verb(c.cleared.length, 'is', 'are')} removed`);
  if (c.lost.length > 0) parts.push(`${c.lost.map(modWords).join(' and ')} ${verb(c.lost.length, 'is', 'are')} removed`);
  if (edge.off) parts.push(`${modWords(edge.off.text)} is removed`);
  // Into the goal the junk counts say nothing (the goal is drawn clean), and a finished item is finished
  // whatever else sits on it, so only the way there is worth a word.
  if (!next.isGoal) {
    for (const side of ['prefix', 'suffix'] as const) {
      const bones = carved && carved.kind !== 'again' && carved.side === side ? carved.kind : undefined;
      // Said by name above, the one that went is not counted here; a bone's own in another's place is no change of them.
      const d = (side === 'prefix' ? c.junk.prefixes : c.junk.suffixes) + (edge.off?.type === side && bones !== 'placed' ? 1 : 0) + (bones === 'removed' ? 1 : 0);
      const moved = levelMoves(node, next, side);
      // The Mark is one of the side's levels too. The essence puts nothing else on and the bone takes nothing else off.
      const by = moved && { on: next.abyssalMark === side || bones === 'placed' ? [] : moved.on, off: node.abyssalMark === side || bones === 'removed' ? [] : moved.off };
      if (by && (d === 0 || by.on.length + by.off.length > 0)) {
        for (const r of by.on) parts.push(`${some(r.count, side)} you did not ask for${inLevels(r)} ${verb(r.count, 'lands', 'land')}`);
        for (const r of by.off) parts.push(`${some(r.count, side)} you did not want${inLevels(r)} ${verb(r.count, 'is', 'are')} removed`);
        continue;
      }
      if (d > 0) parts.push(`${some(d, side)} you did not ask for ${verb(d, 'lands', 'land')}`);
      if (d < 0) parts.push(`${some(-d, side)} you did not want ${verb(-d, 'is', 'are')} removed`);
    }
  }
  if (c.mark === 'on') parts.push(`${ABYSSAL_MARK} lands as a ${next.abyssalMark}`);
  // The same modifiers, one of them rolled again at a level the plan tells apart.
  if (parts.length === 0) {
    for (const as of ['present', 'blocked'] as const) {
      next[as].forEach((m, i) => {
        const now = next.levels?.[as][i];
        const was = node.levels?.[as][node[as].findIndex((x) => x.text === m.text)];
        if (now && was && (now.from !== was.from || now.to !== was.to)) parts.push(`${modWords(m.text)} lands again${inLevels(now)}`);
      });
    }
  }
  if (next.isGoal) return parts.length > 0 ? cap(`${parts.join(' · ')} — finished`) : 'Finished';
  // Another state that reads alike: an Essence's modifier gone and the same line rolled in its place, or the other way round.
  return parts.length > 0 ? cap(parts.join(' · ')) : 'The same modifiers, one of them landed again';
}
