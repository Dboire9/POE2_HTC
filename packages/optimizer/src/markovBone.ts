// A bone's three offers as the lattice sees them: how likely each HAND of three is, each offer said as where it lands.
//
// The player keeps the best of a hand, and which one is best is only known while solving. So the hand itself is what a
// move carries (`Hands`), and `keepWeights` (markovOffer.ts) picks from it. The rules are bone.ts's, exactly: one side,
// one desecrated modifier for certain where there is one, 8% each for the other two, nothing offered twice. With a boss omen all
// three are that boss's.
//
// Worked out once for all the states alike in what it reads: the families taken, and the junk beside them.

import type { ItemBase, PatchData } from '../../engine/src/types.ts';
import type { DesecrationBossOmen } from '../../engine/src/probability.ts';
import { bonePools, carvedCounts, type BonePool } from '../../engine/src/bone.ts';
import { familiesOf, modTierWeight } from '../../engine/src/pool.ts';
import type { Junk } from './markovJunk.ts';
import type { Dist, McTarget, StateKey } from './markovState.ts';
import { occupiedFamilies } from './markovState.ts';

/** Every hand a bone can deal. Shared between moves: never write to it. */
export interface Hands {
  /** Three per hand: places in the move's list of outcomes. */
  readonly cards: Uint8Array;
  /** How likely each hand is. They add up to 1. */
  readonly p: Float64Array;
  /** The hands of each side, `from` to `to`, and how likely the side is. A reroll stays on its side. */
  readonly sides: readonly { readonly side: 'prefix' | 'suffix'; readonly from: number; readonly to: number; readonly chance: number }[];
}

export interface BoneDraw {
  /** One of the three offers taken at random: where a bone can land, not how likely the player is to end there. */
  readonly dist: Dist;
  readonly hands: Hands;
}

/** Where one offer lands: `2i` fills position `i`, `2i + 1` blocks it, and `2n` is junk on the hand's side. */
type Card = number;

interface SideHands { readonly id: number; readonly cards: readonly (readonly [Card, Card, Card])[]; readonly p: readonly number[] }

/** The same hands, whatever built them. */
export const sameHands = (a: Hands | undefined, b: Hands | undefined): boolean => a === b
  || (a !== undefined && b !== undefined && a.p.length === b.p.length && a.sides.length === b.sides.length
    && a.p.every((x, i) => x === b.p[i]) && a.cards.every((x, i) => x === b.cards[i])
    && a.sides.every((s, i) => s.side === b.sides[i]!.side && s.to === b.sides[i]!.to && s.chance === b.sides[i]!.chance));

export interface BoneRoll {
  /** The positions whose family is on the item. */
  readonly taken: number;
  /** Unwanted modifiers on each side. */
  readonly junk: { readonly prefix: number; readonly suffix: number };
  readonly looped: boolean;
  readonly floor: number;
  readonly boss?: DesecrationBossOmen | undefined;
  readonly open: { readonly prefix: boolean; readonly suffix: boolean };
}

/** What one offer can be: where it lands, and how often at the tier asked. */
type Landing = readonly (readonly [card: Card, share: number])[];

export function createBone({ data, pools, level, list, blocks, junkHolds }: {
  readonly data: PatchData;
  readonly pools: ItemBase['pools'];
  readonly level: number;
  readonly list: readonly McTarget[];
  /** The position a same-side sibling blocks (markovSiblings.ts). */
  readonly blocks: ReadonlyMap<string, number>;
  /** Which families the junk on a side holds (markovJunk.ts); undefined leaves them all in the pool. */
  readonly junkHolds: Junk['holds'] | undefined;
}): (roll: BoneRoll, keyOf: (card: Card, side: 'prefix' | 'suffix') => StateKey) => BoneDraw | undefined {
  const JUNK: Card = 2 * list.length;
  const B = JUNK + 1;
  const LOOSE: Landing = [[JUNK, 1]];
  const landing = (id: string, floor: number): Landing => {
    for (let i = 0; i < list.length; i++) {
      const m = list[i]!.mods.find((c) => c.mod.id === id);
      if (m === undefined) continue;
      if (m.mod.source === 'desecrated') return [[2 * i, 1]]; // one tier
      const hit = modTierWeight(m.mod, floor, level, m.minIndex) / modTierWeight(m.mod, floor, level);
      return hit >= 1 ? [[2 * i, 1]] : hit <= 0 ? [[2 * i + 1, 1]] : [[2 * i, hit], [2 * i + 1, 1 - hit]];
    }
    const blocked = blocks.get(id);
    return blocked === undefined ? LOOSE : [[2 * blocked + 1, 1]];
  };

  /** Every choice of `k` of `n` things, `n` the loose ones counted as one: `[which, chance]`, each choice as likely. */
  const carvedSets = (named: readonly Landing[], loose: number, k: number): (readonly [readonly Landing[], number])[] => {
    const choose = (n: number, r: number): number => { let c = 1; for (let x = 0; x < r; x++) c *= (n - x) / (x + 1); return n < r ? 0 : c; };
    const all = choose(named.length + loose, k);
    const out: (readonly [readonly Landing[], number])[] = [];
    const pick = (from: number, got: readonly Landing[]): void => {
      const rest = k - got.length;
      const ways = choose(loose, rest);
      if (ways > 0) out.push([[...got, ...Array.from({ length: rest }, () => LOOSE)], ways / all]);
      if (rest > 0) for (let x = from; x < named.length; x++) pick(x + 1, [...got, named[x]!]);
    };
    pick(0, []);
    return out;
  };

  /**
   * `k` ordinary modifiers drawn by weight, none twice: `at(which, chance)` for each way the named ones and the loose can
   * fall. The last draw takes the loose together, so only the earlier ones are gone through one by one.
   */
  const drawOrdinary = (named: readonly { readonly w: number }[], loose: readonly number[], k: number, at: (code: number, p: number) => void): void => {
    const N = named.length + 1;
    const usedNamed = new Uint8Array(named.length);
    const usedLoose = new Uint8Array(loose.length);
    const go = (left: number, code: number, p: number, total: number, looseLeft: number): void => {
      if (left === 0) { at(code, p); return; }
      for (let x = 0; x < named.length; x++) {
        if (usedNamed[x] === 1) continue;
        const { w } = named[x]!;
        usedNamed[x] = 1;
        go(left - 1, code * N + x, (p * w) / total, total - w, looseLeft);
        usedNamed[x] = 0;
      }
      if (left === 1) { if (looseLeft > 0) at(code * N + named.length, (p * looseLeft) / total); return; }
      for (let x = 0; x < loose.length; x++) {
        if (usedLoose[x] === 1) continue;
        const w = loose[x]!;
        usedLoose[x] = 1;
        go(left - 1, code * N + named.length, (p * w) / total, total - w, looseLeft - w);
        usedLoose[x] = 0;
      }
    };
    const looseAll = loose.reduce((s, w) => s + w, 0);
    go(k, 0, 1, named.reduce((s, m) => s + m.w, 0) + looseAll, looseAll);
  };

  let dealtSoFar = 0;
  /** Every hand of one side, averaged over what the `held` junk on it can be: each takes its own families out. */
  const deal = (pool: BonePool, side: 'prefix' | 'suffix', floor: number, held: number, looped: boolean, boss: boolean): SideHands => {
    const ordinary = pool.ordinary.map(({ mod, weight }) => ({ w: weight, to: landing(mod.id, floor), families: familiesOf(mod) }));
    const carved = pool.carved.map((mod) => ({ to: landing(mod.id, floor), families: familiesOf(mod) }));
    const found = new Float64Array(B * B * B);
    /** One hand of these offers, at chance `p`: every way their tiers can fall. A short hand repeats a card. */
    const add = (offers: readonly Landing[], p: number, a = -1, b = -1, c = -1): void => {
      const [next, ...rest] = offers;
      if (next !== undefined) { for (const [card, share] of next) add(rest, p * share, card, a, b); return; }
      if (a < 0) return;
      const [x, y, z] = [a, b < 0 ? a : b, c < 0 ? a : c].sort((m, n) => m - n) as [Card, Card, Card];
      found[(x * B + y) * B + z]! += p;
    };
    const holdings = held === 0 || junkHolds === undefined ? [{ families: new Set<string>(), share: 1 }] : junkHolds(side, floor, held, looped);
    let shown = 0; // junk that takes a boss's every modifier leaves nothing to reveal: the hands are those of the rest
    for (const { families, share } of holdings) {
      const free = <T extends { readonly families: readonly string[] }>(from: readonly T[]): T[] => from.filter((m) => !m.families.some((f) => families.has(f)));
      const [plain, desecrated] = [free(ordinary), free(carved)];
      if (plain.length + desecrated.length === 0) continue;
      shown += share;
      const named = plain.filter((m) => m.to !== LOOSE);
      const loose = plain.filter((m) => m.to === LOOSE).map((m) => m.w);
      const namedCarved = desecrated.filter((m) => m.to !== LOOSE).map((m) => m.to);
      const N = named.length + 1;
      carvedCounts(desecrated.length, boss).forEach((chance, k) => {
        if (chance === 0) return;
        const draws = Math.min(3 - k, plain.length);
        const falls = new Float64Array(N ** draws);
        drawOrdinary(named, loose, draws, (code, p) => { falls[code]! += p; });
        const sets = carvedSets(namedCarved, desecrated.length - namedCarved.length, k);
        falls.forEach((p, code) => {
          if (p === 0) return;
          const rest: Landing[] = [];
          for (let d = 0, x = code; d < draws; d++, x = Math.floor(x / N)) rest.push(named[x % N]?.to ?? LOOSE);
          for (const [offers, q] of sets) add([...offers, ...rest], share * chance * p * q);
        });
      });
    }
    const cards: [Card, Card, Card][] = [];
    const p: number[] = [];
    found.forEach((q, key) => {
      if (q === 0) return;
      cards.push([Math.floor(key / (B * B)), Math.floor(key / B) % B, key % B]);
      p.push(boss ? q / shown : q);
    });
    return { id: ++dealtSoFar, cards, p };
  };

  /** Per side, the positions whose families its modifiers can share: the others change nothing there. */
  const reaches = (side: 'prefix' | 'suffix'): number => {
    const at = side === 'prefix' ? 'prefixes' : 'suffixes';
    const own = new Set([...pools.normal[at], ...pools.desecrated[at]].flatMap((id) => { const m = data.mods.get(id); return m === undefined ? [] : familiesOf(m); }));
    return list.reduce((mask, _, i) => ([...occupiedFamilies(1 << i, 0, list)].some((f) => own.has(f)) ? mask | (1 << i) : mask), 0);
  };
  const reach = { prefix: reaches('prefix'), suffix: reaches('suffix') };

  const dealt = new Map<string, SideHands | null>();
  const sideHands = (side: 'prefix' | 'suffix', { taken, junk, looped, floor, boss }: BoneRoll): SideHands | null => {
    const held = junkHolds === undefined ? 0 : junk[side];
    const id = `${side}|${floor}|${boss ?? ''}|${taken & reach[side]}|${held}|${held > 0 && looped}`;
    let hands = dealt.get(id);
    if (hands === undefined) {
      const pool = bonePools(data, pools, level, floor, occupiedFamilies(taken, 0, list), { prefix: side === 'prefix', suffix: side === 'suffix' }, boss)[side];
      const found = pool === undefined ? null : deal(pool, side, floor, held, looped, boss !== undefined);
      dealt.set(id, hands = found !== null && found.p.length > 0 ? found : null);
    }
    return hands;
  };

  const known = new Map<string, BoneShape>();
  return (roll, keyOf) => {
    const sides = (['prefix', 'suffix'] as const).flatMap((side) => {
      const hands = roll.open[side] ? sideHands(side, roll) : null;
      return hands === null ? [] : [{ side, hands }];
    });
    if (sides.length === 0) return undefined;
    const places = new Map<StateKey, number>(); // where the bone can land → its place in the list
    const at: number[] = [];
    for (const { side, hands } of sides) {
      const seen = new Set<Card>();
      for (const hand of hands.cards) {
        for (const card of hand) {
          if (seen.has(card)) continue;
          seen.add(card);
          const key = keyOf(card, side);
          let place = places.get(key);
          if (place === undefined) places.set(key, place = places.size);
          at.push(card, place);
        }
      }
    }
    // The same hands landing on as many different items, in the same order: one copy.
    const id = `${sides.map((s) => s.hands.id).join()}|${at.join()}`;
    let shape = known.get(id);
    if (shape === undefined) known.set(id, shape = shapeOf(sides, at, places.size));
    const dist: Dist = new Map();
    for (const [key, place] of places) dist.set(key, shape.odds[place]!);
    return { dist, hands: shape.hands };
  };
}

/**
 * The same hands with place `at` told apart into several: `parts` says which places it becomes and how likely each is, one
 * card at a time. For a pass that remembers more of an item than the hands were dealt for (markovWhittled.ts). Which modifiers
 * a hand holds is not known here, so two of its cards may come out alike a little oftener than the game, which never offers one
 * modifier twice, would have it: a choice a little worse than the real one, never better.
 */
export function splitHands({ cards, p, sides }: Hands, at: number, parts: readonly (readonly [place: number, share: number])[]): Hands {
  const outCards: number[] = [];
  const outP: number[] = [];
  const spans = sides.map((s) => {
    const from = outP.length;
    for (let h = s.from; h < s.to; h++) {
      const hand = [cards[3 * h]!, cards[3 * h + 1]!, cards[3 * h + 2]!];
      const kept = hand.filter((c) => c !== at);
      /** The `left` cards still to tell apart, in the order of `parts` from `x`: every way at once, `ways` orders of it. */
      const deal = (x: number, left: number, got: readonly number[], q: number): void => {
        if (left === 0) { outCards.push(...kept, ...got); outP.push(q); return; }
        if (x === parts.length) return;
        const [place, share] = parts[x]!;
        for (let take = 0, ways = 1, odds = 1; take <= left; take++) {
          if (take > 0) { ways = (ways * (left - take + 1)) / take; odds *= share; }
          deal(x + 1, left - take, take === 0 ? got : [...got, ...new Array<number>(take).fill(place)], q * ways * odds);
        }
      };
      deal(0, 3 - kept.length, [], p[h]!);
    }
    return { ...s, from, to: outP.length };
  });
  return { cards: Uint8Array.from(outCards), p: Float64Array.from(outP), sides: spans };
}

/**
 * One bone whose deal waits on something else first, as on a full side, where it takes a modifier off and deals onto what is left:
 * `parts` are the ways that can go, each with its chance and where its cards land. The hands of each stay together, and so does a
 * reroll: what came off is off. `known` keeps one copy of the hands that come out alike.
 */
export function joinDraws(parts: readonly { readonly p: number; readonly draw: BoneDraw; readonly named: (key: StateKey) => StateKey }[], known: Map<string, Hands>, idOf: (h: Hands) => number): BoneDraw {
  const dist: Dist = new Map();
  const places = new Map<StateKey, number>();
  const at = parts.map(({ p, draw, named }) => [...draw.dist].map(([key, q]) => {
    const to = named(key);
    dist.set(to, (dist.get(to) ?? 0) + p * q);
    if (!places.has(to)) places.set(to, places.size);
    return places.get(to)!;
  }));
  const id = parts.map(({ p, draw }, k) => `${idOf(draw.hands)}*${p}:${at[k]!.join()}`).join('|');
  let hands = known.get(id);
  if (hands === undefined) {
    let from = 0;
    known.set(id, hands = {
      cards: Uint8Array.from(parts.flatMap(({ draw }, k) => Array.from(draw.hands.cards, (c) => at[k]![c]!))),
      p: Float64Array.from(parts.flatMap(({ p, draw }) => Array.from(draw.hands.p, (q) => p * q))),
      sides: parts.flatMap(({ p, draw }) => {
        const spans = draw.hands.sides.map((s) => ({ ...s, from: s.from + from, to: s.to + from, chance: s.chance * p }));
        from += draw.hands.p.length;
        return spans;
      }),
    });
  }
  return { dist, hands };
}

interface BoneShape { readonly hands: Hands; readonly odds: Float64Array }

function shapeOf(sides: readonly { readonly side: 'prefix' | 'suffix'; readonly hands: SideHands }[], at: readonly number[], size: number): BoneShape {
  const count = sides.reduce((n, s) => n + s.hands.p.length, 0);
  const cards = new Uint8Array(3 * count);
  const p = new Float64Array(count);
  const odds = new Float64Array(size);
  const chance = 1 / sides.length;
  const spans: Hands['sides'][number][] = [];
  let h = 0;
  let read = 0;
  for (const { side, hands } of sides) {
    const from = h;
    const place = new Map<Card, number>();
    const own = new Set(hands.cards.flat()).size;
    for (let k = 0; k < own; k++, read += 2) place.set(at[read]!, at[read + 1]!);
    hands.cards.forEach((hand, j) => {
      p[h] = hands.p[j]! * chance;
      hand.forEach((card, k) => {
        const to = place.get(card)!;
        cards[3 * h + k] = to;
        odds[to]! += p[h]! / 3;
      });
      h++;
    });
    spans.push({ side, from, to: h, chance });
  }
  return { hands: { cards, p, sides: spans }, odds };
}
