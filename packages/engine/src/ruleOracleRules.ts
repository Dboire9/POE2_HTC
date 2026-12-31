// An INDEPENDENT restatement of the crafting rules, for ruleOracle.test.ts. It reads the raw patch JSON and
// calls nothing from probability.ts / pool.ts / item.ts: the point is that two readings of the same rules
// must agree. Sources: docs/USER_GUIDE.md ("Currencies the engine models" onwards), docs/engineering-notes.md
// (game mechanics), docs/copy-audit.md GAME RULE rows, and the maintainer's settled rulings.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface RTier { name: string; ilvl: number; weight: number }
export interface RMod {
  id: string; source: 'normal' | 'desecrated' | 'essence' | 'perfect_essence'; type: 'prefix' | 'suffix';
  family: string; families?: string[]; tags: string[]; tiers: RTier[];
}
export interface RPool { prefixes: string[]; suffixes: string[] }
export interface Change { prefixes: number; suffixes: number }
export interface RBase {
  id: string; category: string; limits?: { prefixes: number; suffixes: number; crafted: number }; change?: Change;
  slotBases?: { change: Change }[];
  pools: { normal: RPool; desecrated: RPool; essence: RPool; rune?: Record<string, RPool> };
}
export interface Raw { mods: Map<string, RMod>; bases: RBase[] }
export interface Held { modId: string; tierName: string; fractured?: boolean; desecrated?: boolean }
export interface Item {
  base: RBase; level: number; rarity: 'normal' | 'magic' | 'rare'; prefixes: Held[]; suffixes: Held[];
  desecrated?: boolean;
  limits: { prefixes: number; suffixes: number; crafted: number };
  /** What the base or a rune adds to the game's own count, a side. */
  change: Change;
  /** The normal pool with any socketed pool rune folded in. */
  normal: RPool;
}

export function readRaw(dir: string): Raw {
  const m = JSON.parse(readFileSync(join(dir, 'mods.json'), 'utf8')) as { mods: RMod[] };
  const b = JSON.parse(readFileSync(join(dir, 'base_items.json'), 'utf8')) as { items: RBase[] };
  // A base that changes its slots rolls what its class rolls, three a side give or take its change.
  const bases = b.items.flatMap((row) => [row, ...(row.slotBases ?? []).map(({ change }): RBase => {
    const limits = { prefixes: 3 + change.prefixes, suffixes: 3 + change.suffixes, crafted: 1 };
    return { ...row, id: `${row.id}_p${limits.prefixes}s${limits.suffixes}`, limits, change };
  })]);
  return { mods: new Map(m.mods.map((x) => [x.id, x])), bases };
}

export const isCrafted = (m: RMod): boolean => m.source === 'essence' || m.source === 'perfect_essence';
/** Essence of the Infinite gives a random attribute among those the base can roll (maintainer, 2026-12-22): the
 *  chance it is this one, given the families already on the item. 1 for every other Essence. */
export const attributePick = (raw: Raw, it: Item, m: RMod, taken: Set<string>): number => {
  if (!m.tiers[0]!.name.endsWith('of the Infinite')) return 1;
  const its = it.base.pools.essence.suffixes.map((id) => raw.mods.get(id)!)
    .filter((o) => o.source === m.source && o.tiers[0]!.name === m.tiers[0]!.name);
  return 1 / its.filter((o) => o.id === m.id || !fams(o).some((f) => taken.has(f))).length;
};
/** One mod per family, however each got there: a crafted mod and a rolled one exclude each other (maintainer, 2026-12-25). */
export const fams = (m: RMod): string[] => (m.families?.length ? m.families : m.family ? [m.family] : []);
export const held = (it: Item): Held[] => [...it.prefixes, ...it.suffixes];
export const occupied = (raw: Raw, mods: Held[]): Set<string> => new Set(mods.flatMap((p) => fams(raw.mods.get(p.modId)!)));
/** A minimum modifier level never excludes a modifier type: with nothing at that level, its best tier can still roll.
 *  An item below the minimum refuses the currency. */
export const weight = (m: RMod, floor: number, cap: number, minIdx = 0): number => {
  if (floor > cap) return 0;
  const can = m.tiers.map((t, i) => ({ ...t, i })).filter((t) => t.ilvl <= cap && t.weight > 0);
  const above = can.filter((t) => t.ilvl >= floor);
  const drawn = above.length > 0 ? above : can.filter((t) => t.ilvl === Math.max(...can.map((x) => x.ilvl)));
  return drawn.filter((t) => t.i >= minIdx).reduce((s, t) => s + t.weight, 0);
};
export const side = (it: Item, s: 'prefix' | 'suffix'): Held[] => (s === 'prefix' ? it.prefixes : it.suffixes);
/** A Magic item holds one a side, a Rare what its limits say; "+1 Suffix Modifier allowed" and its kind move both, never below none. */
export const most = (it: Pick<Item, 'limits' | 'change'>, s: 'prefixes' | 'suffixes', magic: boolean): number =>
  (magic ? Math.max(0, 1 + it.change[s]) : it.limits[s]);
export const room = (it: Item, s: 'prefix' | 'suffix', magic = false): boolean => side(it, s).length < most(it, s === 'prefix' ? 'prefixes' : 'suffixes', magic);
export const without = (it: Item, id: string): Item => ({
  ...it, prefixes: it.prefixes.filter((p) => p.modId !== id), suffixes: it.suffixes.filter((p) => p.modId !== id),
});
export const removable = (mods: Held[]): Held[] => mods.filter((p) => !p.fractured);
export const carved = (raw: Raw, p: Held): boolean => p.desecrated === true || raw.mods.get(p.modId)!.source === 'desecrated';

export interface DrawOpts { floor?: number; only?: 'prefix' | 'suffix'; minIdx?: number; magic?: boolean; extra?: RPool }

/** One weighted draw: every ordinary mod whose side has room and whose family is free. */
export function draw(raw: Raw, it: Item, opts: DrawOpts = {}): Map<string, { p: number; good: number; w: number }> {
  const occ = occupied(raw, held(it));
  const cands: { id: string; w: number; good: number }[] = [];
  for (const s of ['prefix', 'suffix'] as const) {
    if (opts.only && opts.only !== s) continue;
    if (!room(it, s, opts.magic)) continue;
    const ids = [...(s === 'prefix' ? it.normal.prefixes : it.normal.suffixes),
      ...(opts.extra ? (s === 'prefix' ? opts.extra.prefixes : opts.extra.suffixes) : [])];
    for (const id of ids) {
      const m = raw.mods.get(id)!;
      if (fams(m).some((f) => occ.has(f))) continue;
      const w = weight(m, opts.floor ?? 0, it.level);
      if (w > 0) cands.push({ id, w, good: weight(m, opts.floor ?? 0, it.level, opts.minIdx ?? 0) });
    }
  }
  const total = cands.reduce((s, c) => s + c.w, 0);
  return new Map(cands.map((c) => [c.id, { p: c.good / total, good: c.good, w: c.w }]));
}

/** `n` sequential draws without replacement: P(every target lands at its tier or better). By enumeration.
 *  A Magic item holds one modifier a side throughout: no step that draws several changes its rarity. */
export function multi(raw: Raw, it: Item, targets: { modId: string; minTierIndex?: number }[], n: number, floor = 0): number {
  const go = (cur: Item, left: number, need: Map<string, number>): number => {
    if (need.size === 0) return 1;
    if (left < need.size) return 0;
    let p = 0;
    for (const [id, c] of draw(raw, cur, { floor, magic: it.rarity === 'magic' })) {
      const m = raw.mods.get(id)!;
      const idx = need.get(id);
      const share = c.p * (c.w > 0 ? 1 : 0); // c.p is good/total with minIdx 0, i.e. w/total
      let take = share;
      let rest = need;
      if (idx !== undefined) {
        take = share * (weight(m, floor, cur.level, idx) / c.w);
        rest = new Map(need); rest.delete(id);
      }
      if (take === 0) continue;
      const next: Item = { ...cur, [m.type === 'prefix' ? 'prefixes' : 'suffixes']: [...side(cur, m.type), { modId: id, tierName: '' }] };
      p += take * go(next, left - 1, rest);
    }
    return p;
  };
  return go(it, n, new Map(targets.map((t) => [t.modId, t.minTierIndex ?? 0])));
}

export const FLOORS = {
  transmute: { base: 0, greater: 55, perfect: 70 }, augment: { base: 0, greater: 55, perfect: 70 },
  regal: { base: 0, greater: 35, perfect: 50 }, exalt: { base: 0, greater: 35, perfect: 50 },
} as const;

export const BOSS = { blackblooded: 'kurgal_mod', liege: 'amanamu_mod', sovereign: 'ulaman_mod' } as const;

/** What a boss omen can show: that boss's carved mods that can legally land. */
export function bossCandidates(raw: Raw, it: Item, boss: keyof typeof BOSS, only?: 'prefix' | 'suffix'): string[] {
  const occ = occupied(raw, held(it));
  return [...it.base.pools.desecrated.prefixes, ...it.base.pools.desecrated.suffixes].filter((id) => {
    const m = raw.mods.get(id)!;
    return m.tags.includes(BOSS[boss]) && (!only || m.type === only) && room(it, m.type)
      && !fams(m).some((f) => occ.has(f)) && weight(m, 0, it.level) > 0;
  });
}

/** The chance a boss-omened bone shows each: one side, evenly among those with any of them; three of that side's, all different. */
export function bossBone(raw: Raw, it: Item, boss: keyof typeof BOSS, only?: 'prefix' | 'suffix'): Map<string, number> {
  const cands = bossCandidates(raw, it, boss, only);
  const sides = (['prefix', 'suffix'] as const).map((s) => cands.filter((id) => raw.mods.get(id)!.type === s)).filter((ids) => ids.length > 0);
  return new Map(sides.flatMap((ids) => ids.map((id): [string, number] => [id, (ids.length <= 3 ? 1 : 3 / ids.length) / sides.length])));
}

/**
 * The chance each modifier is among the three a bone with no boss omen offers (maintainer, 2026-12-26). One side, evenly
 * among those with something to offer; there one desecrated modifier for certain, and at each of the other two draws one
 * 8% of the time; otherwise an ordinary one by weight; never the same twice. Played draw by draw.
 */
export function bone(raw: Raw, it: Item, only?: 'prefix' | 'suffix'): Map<string, number> {
  const occ = occupied(raw, held(it));
  const sides = (['prefix', 'suffix'] as const).filter((s) => (!only || only === s) && room(it, s)).map((s) => {
    const at = s === 'prefix' ? 'prefixes' : 'suffixes';
    const free = (ids: string[]): RMod[] => ids.map((id) => raw.mods.get(id)!).filter((m) => !fams(m).some((f) => occ.has(f)));
    return {
      des: free(it.base.pools.desecrated[at]).filter((m) => it.level >= 65 && weight(m, 0, it.level) > 0).map((m) => m.id),
      ord: free(it.normal[at]).map((m) => ({ id: m.id, w: weight(m, 0, it.level) })).filter((m) => m.w > 0),
    };
  }).filter((s) => s.des.length + s.ord.length > 0);
  const out = new Map<string, number>();
  const see = (id: string, p: number): void => { out.set(id, (out.get(id) ?? 0) + p / sides.length); };
  for (const { des, ord } of sides) {
    const next = (drawn: number, desSeen: number, gone: Set<string>, p: number): void => {
      if (drawn === 3) return;
      const left = des.length - desSeen;
      const rest = ord.filter((m) => !gone.has(m.id));
      const total = rest.reduce((s, m) => s + m.w, 0);
      const pDes = left === 0 ? 0 : drawn === 0 ? 1 : 0.08;
      if (pDes > 0) {
        // Every desecrated one is as likely: each is this one's share of the draw.
        for (const id of des) see(id, (p * pDes) / des.length);
        next(drawn + 1, desSeen + 1, gone, p * pDes);
      }
      for (const m of rest) {
        const q = p * (1 - pDes) * (m.w / total);
        if (q === 0) continue;
        see(m.id, q);
        next(drawn + 1, desSeen, new Set([...gone, m.id]), q);
      }
    };
    next(0, 0, new Set(), 1);
  }
  return out;
}

export const FORGEMARK_BASES = new Set(['Bows', 'Crossbows', 'OneHand_Maces', 'Quarterstaves', 'Sceptres', 'Spears',
  'Staves', 'TwoHand_Maces', 'OneHand_Swords', 'TwoHand_Swords', 'Daggers', 'Talismans', 'Wands', 'Quivers', 'Body_Armours',
  'Boots', 'Gloves', 'Helmets', 'Shields', 'Tower_Shields', 'Targes', 'Crest_Shields', 'Bucklers', 'Foci', 'Belts',
  'Amulets', 'Rings']);
