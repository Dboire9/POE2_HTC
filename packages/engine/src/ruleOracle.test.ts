// The engine's odds against an independent restatement of the rules (ruleOracleRules.ts), on seeded-random
// items from the shipped patch and from 0.5.0. Exact enumeration everywhere; no sampling of outcomes.
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from './loadPatch.ts';
import { stepProbability, planStates, type PlanStep } from './plan.ts';
import { runesFor, withRunes } from './runes.ts';
import { alchemyProbability, desecrationOffered } from './probability.ts';
import type { ItemState, PatchData } from './types.ts';
import * as R from './ruleOracleRules.ts';

let seed = 1;
const rnd = (): number => { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (n: number): number => Math.floor(rnd() * n);
const pick = <T,>(a: readonly T[]): T => a[int(a.length)]!;
const some = <T,>(a: readonly T[], n: number): T[] => {
  const c = [...a]; const out: T[] = [];
  while (c.length && out.length < n) out.push(...c.splice(int(c.length), 1));
  return out;
};

// Two differences that are meant, each skipped as NARROWLY as it can be said; ORACLE_ALL=1 shows them.
const ALL = process.env.ORACLE_ALL === '1';
const known = {
  /** A placed tier ignores the orb strength's floor (by design: `applyStep` never reads `tier`). */
  orbFloor: () => !ALL,
  /** Rune-pool mods repeat tier names (TODO 33), so a tier looked up by name is the first of that name. */
  repeatedNames: (m: R.RMod) => !ALL && new Set(m.tiers.map((t) => t.name)).size < m.tiers.length,
};

const LEVELS = [10, 40, 64, 65, 71, 72, 75, 82];

function randomItem(raw: R.Raw, base: R.RBase, fits: ReadonlySet<string>): { item: R.Item; runes: string[] } {
  const runes: string[] = [];
  const limits = { ...(base.limits ?? { prefixes: 3, suffixes: 3, crafted: 1 }) };
  const normal = { prefixes: [...base.pools.normal.prefixes], suffixes: [...base.pools.normal.suffixes] };
  if (base.category !== 'Tablets' && rnd() < 0.25) {
    // Which rune fits which class is the rune table's (runes.ts); a rune that does not fit changes nothing.
    const fit = ['astrids-creativity', 'serles-triumph', ...Object.keys(base.pools.rune ?? {})].filter((r) => fits.has(r));
    for (const r of some(fit, 1 + int(2))) {
      runes.push(r);
      if (r === 'astrids-creativity') limits.crafted += 1;
      else if (r === 'serles-triumph') limits.suffixes += 1;
      else { normal.prefixes.push(...base.pools.rune![r]!.prefixes); normal.suffixes.push(...base.pools.rune![r]!.suffixes); }
    }
  }
  const level = pick(LEVELS);
  const roll = rnd();
  const rarity = roll < 0.07 ? 'normal' : roll < 0.3 ? 'magic' : 'rare';
  const item: R.Item = { base, level, rarity, prefixes: [], suffixes: [], limits, normal };
  if (rarity === 'normal') return { item, runes };
  const full = rnd() < 0.35;
  for (const s of ['prefix', 'suffix'] as const) {
    const cap = rarity === 'magic' ? 1 : s === 'prefix' ? limits.prefixes : limits.suffixes;
    const n = full ? cap : int(cap + 1);
    for (let k = 0; k < n; k++) {
      const occ = R.occupied(raw, R.held(item));
      const mods = R.held(item).map((p) => raw.mods.get(p.modId)!);
      const src = rnd();
      let ids = item.normal[s === 'prefix' ? 'prefixes' : 'suffixes'];
      if (src < 0.15 && rarity === 'rare' && mods.filter(R.isCrafted).length < limits.crafted) ids = base.pools.essence[s === 'prefix' ? 'prefixes' : 'suffixes'];
      else if (src < 0.27 && rarity === 'rare' && !R.held(item).some((p) => R.carved(raw, p))) ids = base.pools.desecrated[s === 'prefix' ? 'prefixes' : 'suffixes'];
      const ok = ids.filter((id) => { const m = raw.mods.get(id)!; return !R.fams(m).some((f) => occ.has(f)) && m.tiers.some((t) => t.ilvl <= level); });
      if (!ok.length) continue;
      const m = raw.mods.get(pick(ok))!;
      const tier = pick(m.tiers.filter((t) => t.ilvl <= level));
      const p: R.Held = { modId: m.id, tierName: tier.name, ...(m.source === 'desecrated' ? { desecrated: true } : {}) };
      (s === 'prefix' ? item.prefixes : item.suffixes).push(p);
    }
  }
  const all = R.held(item);
  if (all.length && rnd() < 0.15 && !all.some((p) => R.carved(raw, p))) pick(all).desecrated = true;
  if (all.length && rnd() < 0.3) for (const p of some(all, rnd() < 0.7 ? 1 : 2)) p.fractured = true;
  if (all.some((p) => p.desecrated)) item.desecrated = true;
  return { item, runes };
}

interface Miss { n: number; size: number; example: string }
const describeItem = (it: R.Item, runes: string[]): string => {
  const f = (p: R.Held): string => `${p.modId.split('/')[1]}@${p.tierName}${p.fractured ? '[frac]' : ''}${p.desecrated ? '[des]' : ''}`;
  return `${it.base.id} ilvl ${it.level} ${it.rarity}${runes.length ? ` runes=${runes.join('+')}` : ''} P{${it.prefixes.map(f).join(', ')}} S{${it.suffixes.map(f).join(', ')}}`;
};

function run(dir: string, items: number, startSeed: number): { misses: Map<string, Miss>; checks: number; positive: number; sums: number; runes: Set<string> } {
  const raw = R.readRaw(dir);
  const data: PatchData = loadShippedPatch(dir);
  const misses = new Map<string, Miss>();
  let checks = 0; let positive = 0; let sums = 0;
  const seen = new Set<string>();
  seed = startSeed;

  for (let i = 0; i < items; i++) {
    const base = raw.bases[i < raw.bases.length ? i : int(raw.bases.length)]!;
    const { item, runes } = randomItem(raw, base, new Set(runesFor(data.bases.get(base.id)!).map((r) => r.id)));
    const state: ItemState = {
      base: withRunes(data.bases.get(base.id)!, runes), level: item.level, rarity: item.rarity,
      prefixes: item.prefixes, suffixes: item.suffixes, ...(item.desecrated ? { desecrated: true } : {}),
    };
    runes.forEach((r) => seen.add(r));
    const size = R.held(item).length;
    const miss = (kind: string, detail: string): void => {
      const m = misses.get(kind);
      const example = `${describeItem(item, runes)} :: ${detail}`;
      if (!m) misses.set(kind, { n: 1, size, example });
      else { m.n++; if (size < m.size) { m.size = size; m.example = example; } }
    };

    /** Compare one step, and check the item it leaves is legal. */
    const check = (kind: string, step: PlanStep, want: number): number => {
      checks++;
      const got = stepProbability(data, state, step);
      if (!(got >= 0 && got <= 1 + 1e-12)) miss(`${kind}: outside [0,1]`, `${got} ${JSON.stringify(step)}`);
      if (Math.abs(got - want) > 1e-9 * Math.max(1e-3, want)) {
        miss(`${kind}: ${want === 0 ? 'engine allows, rules refuse' : got === 0 ? 'engine refuses, rules allow' : 'different odds'}`,
          `engine ${got} rules ${want} ${JSON.stringify(step)}`);
      }
      if (got > 0) { positive++; legal(kind, step); }
      return got;
    };
    const legal = (kind: string, step: PlanStep): void => {
      const after = planStates(data, state, [step, step])[1]!;
      const all = [...after.prefixes, ...after.suffixes].filter((p) => !p.throwaway);
      const mods = all.map((p) => raw.mods.get(p.modId)!);
      const lim = (n: number): number => (after.rarity === 'magic' ? 1 : n);
      const bad = (why: string): void => { miss(`${kind}: illegal result, ${why}`, JSON.stringify(step)); };
      if (after.prefixes.length > lim(item.limits.prefixes) || after.suffixes.length > lim(item.limits.suffixes)) bad('over the side cap');
      const f = mods.flatMap(R.fams);
      if (new Set(f).size !== f.length) bad('duplicate family');
      if (mods.filter(R.isCrafted).length > item.limits.crafted) bad('too many crafted');
      if (all.filter((p) => R.carved(raw, p)).length > 1) bad('two desecrated');
      for (const p of R.held(item).filter((x) => x.fractured)) if (!all.some((q) => q.modId === p.modId && q.fractured)) bad('fractured removed');
      const before = new Set(R.held(item).map((p) => p.modId));
      for (const p of all) {
        if (before.has(p.modId)) continue;
        const t = raw.mods.get(p.modId)!.tiers.find((x) => x.name === p.tierName);
        if (t && t.ilvl > item.level) bad('placed tier above item level');
        const floor = 'tier' in step && step.tier && step.currency in R.FLOORS
          ? R.FLOORS[step.currency as keyof typeof R.FLOORS][step.tier] : 0;
        if (t && t.ilvl < floor && !known.orbFloor()) bad('placed tier below the orb floor');
        const want = 'minTierIndex' in step ? step.minTierIndex ?? 0 : 0;
        if (want && t && raw.mods.get(p.modId)!.tiers.indexOf(t) < want
          && !known.repeatedNames(raw.mods.get(p.modId)!)) bad('placed tier below minTierIndex');
      }
    };
    const sumTo1 = (kind: string, probs: number[]): void => {
      sums++;
      const s = probs.reduce((a, b) => a + b, 0);
      if (s > 1 + 1e-9 || (s > 0 && s < 1 - 1e-9)) miss(`${kind}: odds sum`, `sum ${s}`);
    };

    const all = R.held(item);
    const normalIds = [...item.normal.prefixes, ...item.normal.suffixes];
    const rm = R.removable(all);
    const tierIdx = (id: string): number => int(raw.mods.get(id)!.tiers.length);

    // ── the four single adds ──
    for (const cur of ['transmute', 'augment', 'regal', 'exalt'] as const) {
      const legalRarity = item.rarity === { transmute: 'normal', augment: 'magic', regal: 'magic', exalt: 'rare' }[cur];
      const tier = pick(['base', 'greater', 'perfect'] as const);
      const only = cur === 'exalt' ? pick([undefined, 'prefix', 'suffix'] as const) : undefined;
      for (const minIdx of [0, -1]) {
        const probs: number[] = [];
        const table = new Map<number, ReturnType<typeof R.draw>>();
        for (const id of normalIds) {
          const k = minIdx < 0 ? tierIdx(id) : 0;
          if (!table.has(k)) table.set(k, R.draw(raw, item, { floor: R.FLOORS[cur][tier], minIdx: k, magic: cur === 'augment' || cur === 'transmute', ...(only ? { only } : {}) }));
          const want = legalRarity ? table.get(k)!.get(id)?.p ?? 0 : 0;
          const step = { currency: cur, add: id, tier, ...(k ? { minTierIndex: k } : {}), ...(only ? { constrainTo: only } : {}) } as PlanStep;
          probs.push(check(cur, step, want));
        }
        if (minIdx === 0) sumTo1(cur, probs);
      }
    }

    // ── annul ──
    for (const omen of ['none', 'sinistral', 'dextral', 'light'] as const) {
      const pool = omen === 'sinistral' ? R.removable(item.prefixes) : omen === 'dextral' ? R.removable(item.suffixes)
        : omen === 'light' ? rm.filter((p) => R.carved(raw, p)) : rm;
      sumTo1(`annul ${omen}`, all.map((p) => check(`annul ${omen}`, { currency: 'annul', remove: p.modId, omen }, pool.includes(p) ? 1 / pool.length : 0)));
    }

    // ── chaos ──
    for (const omen of ['none', 'whittling', 'sinistral', 'dextral', 'whittling-sinistral', 'whittling-dextral'] as const) {
      let pool = R.removable(omen.endsWith('sinistral') ? item.prefixes : omen.endsWith('dextral') ? item.suffixes : all);
      if (omen.startsWith('whittling') && pool.length) {
        const lv = (p: R.Held): number => raw.mods.get(p.modId)!.tiers.find((t) => t.name === p.tierName)!.ilvl;
        const min = Math.min(...pool.map(lv));
        pool = pool.filter((p) => lv(p) === min);
      }
      const tier = pick(['base', 'greater', 'perfect'] as const);
      for (const p of all) {
        const freed = R.without(item, p.modId);
        const d = R.draw(raw, freed, { floor: R.FLOORS.exalt[tier] });
        // Every outcome for the plain orb, so the sum can be checked; a few for each omen.
        const adds = omen === 'none' ? normalIds.filter((id) => !all.some((q) => q.modId === id)) : some([...d.keys()], 4);
        const probs = adds.map((add) => check(`chaos ${omen}`, { currency: 'chaos', remove: p.modId, add, tier, omen },
          item.rarity === 'rare' && pool.includes(p) ? (d.get(add)?.p ?? 0) / pool.length : 0));
        if (omen === 'none' && item.rarity === 'rare' && pool.includes(p) && d.size) {
          sums++;
          // A removed mod may come straight back (same id) - add it to the sum.
          const back = stepProbability(data, state, { currency: 'chaos', remove: p.modId, add: p.modId, tier });
          const s = probs.reduce((a, b) => a + b, 0) + back;
          if (Math.abs(s - 1 / pool.length) > 1e-9) miss('chaos: odds sum', `removing ${p.modId}: ${s} != ${1 / pool.length}`);
        }
      }
      // Minimum tier asked of the add.
      if (item.rarity === 'rare' && pool.length) {
        const p = pick(pool); const d0 = R.draw(raw, R.without(item, p.modId));
        for (const add of some([...d0.keys()], 3)) {
          const k = raw.mods.get(add)!.tiers.length - 1;
          const want = R.draw(raw, R.without(item, p.modId), { minIdx: k }).get(add)!.p / pool.length;
          check(`chaos ${omen}`, { currency: 'chaos', remove: p.modId, add, minTierIndex: k, omen }, want);
        }
      }
    }

    // ── essences ──
    const crafted = all.filter((p) => R.isCrafted(raw.mods.get(p.modId)!)).length;
    const occ = R.occupied(raw, all);
    for (const id of [...base.pools.essence.prefixes, ...base.pools.essence.suffixes]) {
      const m = raw.mods.get(id)!;
      if (m.source === 'essence') {
        const k = int(m.tiers.length);
        const want = item.rarity === 'magic' && R.room(item, m.type) && !R.fams(m).some((f) => occ.has(f))
          && m.tiers[k]!.ilvl <= item.level && crafted < item.limits.crafted
          ? R.attributePick(raw, item, m, occ) : 0;
        check('essence', { currency: 'essence', add: id, essenceTier: k }, want);
        continue;
      }
      // Perfect Essence / Alloy: removes one, then adds.
      for (const omen of ['none', 'sinistral', 'dextral'] as const) {
        const addFull = !R.room(item, m.type);
        const pool = omen === 'sinistral' ? R.removable(item.prefixes) : omen === 'dextral' ? R.removable(item.suffixes)
          : addFull ? R.removable(R.side(item, m.type)) : rm;
        const probs: number[] = [];
        for (const p of all) {
          const freed = R.without(item, p.modId);
          const craftedAfter = R.held(freed).filter((q) => R.isCrafted(raw.mods.get(q.modId)!)).length;
          const ok = item.rarity === 'rare' && pool.includes(p) && m.tiers[0]!.ilvl <= item.level
            && !R.fams(m).some((f) => occ.has(f)) && R.room(freed, m.type) && craftedAfter < item.limits.crafted;
          probs.push(check(`perfect ${omen}`, { currency: 'perfect-essence', add: id, remove: p.modId, omen }, ok
            ? R.attributePick(raw, item, m, R.occupied(raw, R.held(freed))) / pool.length : 0));
        }
        const s = probs.reduce((a, b) => a + b, 0);
        if (s > 1 + 1e-9) miss('perfect: odds sum', `${s}`);
      }
    }

    // ── desecration ──
    const anyCarved = all.some((p) => R.carved(raw, p));
    const des = base.pools.desecrated;
    const desIds = [...des.prefixes, ...des.suffixes];
    if (base.category !== 'Tablets') {
      for (const only of [undefined, 'prefix', 'suffix'] as const) {
        const d = R.draw(raw, item, { extra: des, ...(only ? { only } : {}) });
        const probs: number[] = [];
        for (const id of [...desIds, ...some(normalIds, 8)]) {
          const step: PlanStep = { currency: 'desecrate', add: id, ...(only ? { constrainTo: only } : {}) };
          check('bone', step, item.rarity === 'rare' && !anyCarved ? R.offered(d.get(id)?.p ?? 0) : 0);
        }
        for (const id of [...desIds, ...normalIds]) probs.push(d.get(id)?.p ?? 0);
        sumTo1('bone (oracle)', probs);
        // The replace: a full side (or a full item) loses one first.
        const from = only ? R.side(item, only) : all;
        const full = only ? !R.room(item, only) : !R.room(item, 'prefix') && !R.room(item, 'suffix');
        for (const p of all) {
          const after = R.draw(raw, R.without(item, p.modId), { extra: des, ...(only ? { only } : {}) });
          for (const id of some([...after.keys()], 3)) {
            const ok = item.rarity === 'rare' && !anyCarved && full && R.removable(from).includes(p);
            check('bone replace', { currency: 'desecrate', add: id, remove: p.modId, ...(only ? { constrainTo: only } : {}) },
              ok ? R.offered(after.get(id)!.p) / R.removable(from).length : 0);
          }
        }
        for (const boss of ['blackblooded', 'liege', 'sovereign'] as const) {
          if (['Body_Armours', 'Boots', 'Gloves', 'Helmets', 'Shields', 'Tower_Shields', 'Targes', 'Crest_Shields', 'Bucklers', 'Foci'].includes(base.category)) continue;
          const cands = R.bossCandidates(raw, item, boss, only);
          for (const id of desIds.filter((x) => raw.mods.get(x)!.tags.includes(R.BOSS[boss]))) {
            const want = item.rarity === 'rare' && !anyCarved && cands.includes(id) ? R.offered(1 / cands.length) : 0;
            check(only ? 'boss bone + side omen' : 'boss bone', { currency: 'desecrate', add: id, boss, ...(only ? { constrainTo: only } : {}) }, want);
          }
        }
      }
    }

    // ── Greater Exaltation ──
    const openDraw = [...R.draw(raw, item).keys()];
    for (let k = 0; k < 6 && openDraw.length > 1; k++) {
      const [a, b] = some(openDraw, 2) as [string, string];
      const tier = pick(['base', 'greater', 'perfect'] as const);
      const adds = [{ modId: a, minTierIndex: k % 2 ? tierIdx(a) : 0 }, { modId: b }] as const;
      const distinct = !R.fams(raw.mods.get(a)!).some((f) => R.fams(raw.mods.get(b)!).includes(f));
      const want = item.rarity === 'rare' && distinct ? R.multi(raw, item, [...adds], 2, R.FLOORS.exalt[tier]) : 0;
      check('greater exalt', { currency: 'greater-exalt', adds, tier }, want);
    }

    // ── Forgemarks ──
    for (let k = 0; k < 14 && all.length; k++) {
      const marks = some(all, k < 10 ? 1 : 2);
      let cur = item;
      for (const p of marks) cur = R.without(cur, p.modId);
      // Include the replaced mod's own id: its family may come back.
      const cands = [...R.draw(raw, cur).keys()];
      if (cands.length < marks.length) continue;
      const back = marks.map((p) => p.modId).filter((id) => cands.includes(id));
      const targets = (k % 3 === 0 && back.length >= marks.length ? back.slice(0, marks.length) : some(cands, marks.length))
        .map((modId) => ({ modId, minTierIndex: k % 2 ? tierIdx(modId) : 0 }));
      const tier = pick(['base', 'greater', 'perfect'] as const);
      const f = targets.flatMap((t) => R.fams(raw.mods.get(t.modId)!));
      const ok = R.FORGEMARK_BASES.has(base.category) && item.rarity === 'rare' && (tier !== 'base' || item.level <= 64)
        && !all.some((p) => p.fractured) && !marks.some((p) => R.carved(raw, p)) && new Set(f).size === f.length;
      const floor = { base: 0, greater: 35, perfect: 50 }[tier];
      check('forgemark', { currency: 'forgemark', marks: marks.map((p) => p.modId), adds: targets, tier },
        ok ? R.multi(raw, cur, targets, marks.length, floor) : 0);
    }
    // One mark: every outcome of the reveal, summed.
    if (R.FORGEMARK_BASES.has(base.category) && item.rarity === 'rare' && item.level <= 64 && !all.some((p) => p.fractured)) {
      const p = all.find((x) => !R.carved(raw, x));
      if (p) sumTo1('forgemark', normalIds.map((id) => stepProbability(data, state, { currency: 'forgemark', marks: [p.modId], adds: [{ modId: id }] })));
    }
  }
  return { misses, checks, positive, sums, runes: seen };
}

/** Alchemy against brute enumeration of its four draws, on small random slices of real pools. */
function alchemy(dir: string, trials: number): { bad: string[]; checks: number } {
  const raw = R.readRaw(dir);
  const data = loadShippedPatch(dir);
  const bad: string[] = [];
  let checks = 0;
  seed = 99;
  for (let i = 0; i < trials; i++) {
    const base = pick(raw.bases);
    const normal = { prefixes: some(base.pools.normal.prefixes, 3 + int(6)), suffixes: some(base.pools.normal.suffixes, 3 + int(6)) };
    const level = pick(LEVELS);
    const item: R.Item = { base, level, rarity: 'normal', prefixes: [], suffixes: [], limits: base.limits ?? { prefixes: 3, suffixes: 3, crafted: 1 }, normal };
    const small = { ...data.bases.get(base.id)!, pools: { ...data.bases.get(base.id)!.pools, normal } };
    const targets = some([...normal.prefixes, ...normal.suffixes], 1 + int(4));
    const f = targets.flatMap((t) => R.fams(raw.mods.get(t)!));
    const want = new Set(f).size === f.length ? R.multi(raw, item, targets.map((modId) => ({ modId })), 4) : 0;
    const got = alchemyProbability(data, small, targets, { level });
    checks++;
    if (Math.abs(got - want) > 1e-9) bad.push(`${base.id} ilvl ${level} ${targets.join(',')} engine ${got} rules ${want}`);
  }
  return { bad, checks };
}

const report = (name: string, r: ReturnType<typeof run>): void => {
  console.log(`${name}: ${r.checks} odds compared, ${r.positive} legal moves applied, ${r.sums} sums`);
  for (const [k, m] of [...r.misses].sort()) console.log(`  [${m.n}x] ${k}\n      ${m.example}`);
};

const N = Number(process.env.ORACLE_ITEMS ?? 120);
const SEED = Number(process.env.ORACLE_SEED ?? 1);

describe('rule oracle', () => {
  for (const [name, dir] of [['shipped', SHIPPED_PATCH_DIR], ['0.5.0', join(SHIPPED_PATCH_DIR, '..', '0.5.0')]] as const) {
    it(`${name}: odds and applied items agree with the rules`, () => {
      const r = run(dir, N, SEED);
      report(name, r);
      expect([...r.misses.keys()]).toEqual([]);
      // The two runes that change the caps were drawn: a misspelt id is filtered out without a sound.
      expect([...r.runes]).toEqual(expect.arrayContaining(['astrids-creativity', 'serles-triumph']));
    }, 600_000);
    it(`${name}: alchemy agrees with brute enumeration`, () => {
      const r = alchemy(dir, 300);
      console.log(`${name}: alchemy ${r.checks} compared, ${r.bad.length} differ`);
      expect(r.bad.slice(0, 5)).toEqual([]);
    }, 600_000);
  }
  it('an offer of three, and of six with a reroll', () => {
    for (const p of [0, 0.001, 0.2, 0.9, 1]) {
      expect(desecrationOffered(p)).toBeCloseTo(1 - (1 - p) ** 3, 12);
      expect(desecrationOffered(p, 1)).toBeCloseTo(1 - (1 - p) ** 6, 12);
    }
  });
});
