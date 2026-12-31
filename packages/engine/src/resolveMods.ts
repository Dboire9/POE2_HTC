import type { ItemBase, Mod, PatchData } from './types.ts';
import { resolveMod } from './pool.ts';
import { isEssenceMod } from './probability.ts';
// The tier half is shared with `statLookup`, which finds the same mods a different way. One copy, so
// the two can never disagree about which tier a roll came from.
import { fitsTier, gameTierName, tierFit, type TierFit } from './tierFit.ts';

/**
 * "Which mod is this line?" — the printed text on an item -> a mod id and tier in the pools.
 *
 * An item read from anywhere outside this app — a Ctrl+C paste, a poe.ninja profile — arrives as
 * rendered English: `+42% of Armour also applies to Elemental Damage`. The engine needs
 * `Helmets_str/ArmourAppliesToElementalDamage` at tier `of Furring`, because a mod id is what the
 * pools, the weights and every probability are keyed by. This is the bridge, and it is the only
 * place that knows how a mod's stored template relates to what the game prints.
 *
 * SCOPED TO ONE BASE, which is what makes it tractable. `+#% to Cold Resistance` is 64 different
 * mods across the shipped data — one per base, plus the essence twin — and a global text index would
 * be ambiguous on nearly every line. Inside a single base's pools it is at most a handful, and the
 * rolled values usually settle the rest.
 *
 * AMBIGUITY IS REPORTED, NOT GUESSED, exactly as `baseLookup` reports it: `modIds` names every
 * candidate and `modId` is set only when one survives. A caller that silently took the first would
 * plan against the wrong tier weights, and the numbers it printed would be wrong in a way nothing
 * on screen could reveal.
 *
 * RUNE POOLS ARE READ ONLY WHEN ASKED (`opts.runes`): the modifiers a "Can roll <X> modifiers" rune adds are
 * ordinary modifiers to the craft, so a line no ordinary modifier explains may be one of theirs.
 *
 * IT RESOLVES ONLY WHAT THE POOLS CONTAIN. Runes, enchants and corruption implicits are not craftable
 * and are not in any pool, so they land in `unresolved` — which is the correct answer for them, not a
 * failure. A caller must not feed them to the planner as targets: no orb can produce them.
 */

/** One modifier, read off the item and located in the base's pools. */
export interface ResolvedLine {
  /** The printed lines this one modifier occupied — two for a hybrid roll (see `linesOf`). */
  readonly lines: readonly string[];
  /**
   * Every candidate the ROLL leaves standing, in pool order — the mods whose text matches and whose
   * ranges could have produced these values. More than one here is real ambiguity in the data, not a
   * shortcut: three shipped mods read `#% increased Strength, Dexterity or Intelligence` with the
   * same range, and nothing printed on the item tells them apart.
   */
  readonly modIds: readonly string[];
  /**
   * The mod to plan against. Set even when `modIds` has several, if a documented preference settles
   * it (see `narrow`) — so `modIds.length > 1 && modId !== undefined` reads as "we chose, and here is
   * what we chose between". Undefined when nothing settles it.
   */
  readonly modId: string | undefined;
  /** The numbers read off the lines, in printed order. */
  readonly values: readonly number[];
  /**
   * Every tier each candidate in `modIds` allows, keyed by mod id.
   *
   * Per CANDIDATE rather than only for the pick, because a caller that asks the player "which of
   * these mods is it?" needs the tiers of whichever they answer — and where the mod is undecided
   * there is no pick to have computed them from. This is worked out for every candidate anyway;
   * reporting only the winner's used to throw the rest away and left an answered question with no
   * tier at all.
   */
  readonly tiersOf: ReadonlyMap<string, readonly string[]>;
  /** The tiers of `modId` — `tiersOf.get(modId)`, which is the common case. Empty when `modId` is. */
  readonly tierNames: readonly string[];
  /** The tier, when the values pin exactly one. Undefined when they do not — offer `tierNames`. */
  readonly tierName: string | undefined;
  /**
   * The roll is HIGHER than this mod can roll, which means it was Sanctified.
   *
   * Sanctification raises a modifier's value above what any tier of it produces (user ruling,
   * 2026-09-09 — it is not derivable from the shipped data, which only knows what can be rolled). So
   * a value over the top tier's maximum is not bad data and not a stale patch: it is a mod that was
   * already at its best and then pushed further. `tierName` is the best tier accordingly, because
   * that is the truthful reading — the mod is at least T1 — and leaving it unresolved would report a
   * player's finest item as unreadable.
   *
   * Measured on fubgun's gear the day this was added: 7 of 52 modifier lines. Every one of those
   * items was desecrated.
   *
   * It is only claimed when the roll is above the best tier's max and below NOTHING — a value under
   * the bottom of a range is evidence of a misread, not of Sanctification, and two of the nine
   * over-range lines on that character were exactly that (a hybrid grouping taken wrongly).
   */
  readonly sanctified: boolean;
  /**
   * The same lines read as ONE MOD PER LINE, when that reading also resolves.
   *
   * Present only on a multi-line group, and it means the grouping itself is undecidable. `Bows`
   * carries a hybrid `#% increased Physical Damage` / `+# to Accuracy Rating` AND standalone mods for
   * each half, so a bow printing those two lines together is either one hybrid or two ordinary mods
   * and nothing in the text says which. Silently taking the hybrid is a guess wearing a fact's hat —
   * it changes which pool the craft plans against and how many affix slots the item is using.
   *
   * A Ctrl+Alt+C paste settles it: its braces say which lines belong together, so resolve those lines
   * as their own call and this never arises.
   */
  readonly alternative?: readonly ResolvedLine[];
}

/** A line no mod in the base's pools claims. Not necessarily an error — see the note above. */
export interface UnresolvedLine {
  readonly line: string;
}

export interface ResolveResult {
  readonly resolved: readonly ResolvedLine[];
  readonly unresolved: readonly UnresolvedLine[];
}

export interface ResolveOptions {
  /**
   * The item's level. A tier above it cannot have rolled, so this narrows candidates — and where two
   * tiers of one mod share a value it is the only thing that can. Omit and every tier is allowed.
   */
  readonly level?: number;
  /** The side the text states (an advanced paste). A mod of the other side is only read when nothing else fits. */
  readonly side?: 'prefix' | 'suffix';
  /**
   * The printed lines marked `(crafted)`, as in `lines`: an Essence, Perfect Essence or Alloy gave them. The mark
   * is what tells an Essence's modifier from its rolled twin, which prints the same words and numbers.
   */
  readonly crafted?: ReadonlySet<string>;
  /**
   * Set to also read the modifiers of the runes that fit the base (`base.pools.rune`). The ids are the runes the
   * item's text names, which are tried before the others; pass `[]` when it names none. Which rune a reading
   * needs is its mod's `rune`. An ordinary modifier wins wherever the text allows both.
   */
  readonly runes?: readonly string[];
  /** The text of an advanced paste: its tier's name, as the game prints it. */
  readonly tierName?: string;
  /** `lines` are one modifier's, as an advanced paste's braces say, so they are not read one by one. */
  readonly grouped?: boolean;
}

/**
 * How many printed lines a mod occupies. 142 of the shipped mods print as two (a few as three): a
 * hybrid defence roll is stored as one modifier and rendered as `+# to Armour` / `+# to Evasion
 * Rating` on separate lines, so a line-at-a-time reader sees two mods that do not exist and misses
 * the one that does.
 */
export function linesOf(mod: Mod): number {
  return mod.text === null ? 0 : mod.text.split('\n').length;
}

/**
 * A number as the game prints it, with the sign the template carries folded in.
 *
 * The sign belongs to the capture rather than staying a literal because a template's `+#` prints as
 * `-4` when the roll is negative, and a `\+` in the pattern would simply fail to match that line.
 */
const NUM = String.raw`([+-]?\d+(?:\.\d+)?)`;

/** `#`, or a number already baked into the template, with an optional sign; or a run of whitespace. */
const TOKEN = /[+-]?(?:#|\d+(?:\.\d+)?)|\s+/g;

const escapeRe = (s: string): string => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/**
 * Compile a mod's stored text into a matcher for the printed line.
 *
 * EVERY number in the template becomes a capture, not only the `#`s. Ten shipped texts have a roll
 * baked in as a literal — `Adds 1 to # Lightning Damage` carries ranges `[[1,3],[55,60]]`, so the
 * `1` is a real roll the text renders as fixed — and a pattern that insisted on a literal `1` would
 * refuse every item that rolled anything else. Templates whose numbers really are prose (`further
 * than 6m`) are unharmed: the line prints the same number back.
 *
 * Whitespace is matched as a run, so a two-line template matches lines joined by anything.
 *
 * A last word may end in an "s" or not: a mod keeps one tier's text, and the game prints `+1 Cooldown Use` at one tier and
 * `+2 Cooldown Uses` at the next.
 */
function compile(text: string): RegExp {
  let out = '';
  let last = 0;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m !== null; m = TOKEN.exec(text)) {
    out += escapeRe(text.slice(last, m.index));
    out += /\s/.test(m[0]) ? String.raw`\s+` : NUM;
    last = m.index + m[0].length;
  }
  out += escapeRe(text.slice(last)).replace(/([a-z]{2})s?$/i, '$1s?');
  return new RegExp(`^${out}$`, 'i');
}

/** Every mod id in a base's pools, in pool order, without repeats. */
function poolMods(base: ItemBase): readonly string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const pool of [base.pools.normal, base.pools.desecrated, base.pools.essence]) {
    for (const id of [...pool.prefixes, ...pool.suffixes]) {
      if (!seen.has(id)) { seen.add(id); ids.push(id); }
    }
  }
  return ids;
}

interface Candidate {
  readonly mod: Mod;
  readonly re: RegExp;
  readonly lines: number;
}

/** One attempt at a window of lines: the mods that matched it, and what they say the tier is. */
interface Attempt {
  readonly modIds: string[];
  readonly values: readonly number[];
  /** Per candidate, index-aligned with `modIds`: the tiers its roll allows, and whether it is above
   *  them all. */
  readonly fits: TierFit[];
}

function attempt(cands: readonly Candidate[], window: string, level: number | undefined): Attempt | undefined {
  const modIds: string[] = [];
  const fits: TierFit[] = [];
  let values: readonly number[] = [];
  for (const c of cands) {
    const m = c.re.exec(window);
    if (!m) continue;
    const vs = m.slice(1).map(Number);
    modIds.push(c.mod.id);
    fits.push(tierFit(c.mod, vs, level));
    values = vs;
  }
  if (modIds.length === 0) return undefined;
  return { modIds, values, fits };
}

/**
 * Pick one of several candidates, or leave it open.
 *
 * The only preference applied is `normal` over anything else, and only among candidates the roll
 * already permits. Which currency placed a mod is not recorded on the item, so a normal roll and its
 * essence twin can print identically at a value both allow — and when they do, the normal one is what
 * an exalt would have added and what a recraft has to beat. Everything else stays undecided: two
 * normal mods with the same text (`increased Rarity of Items found`, prefix and suffix) are a
 * question only the player can answer, and answering it here would be a guess wearing a fact's hat.
 */
function pick(modIds: readonly string[], byId: (id: string) => Mod): string | undefined {
  if (modIds.length === 1) return modIds[0];
  const normal = modIds.filter((id) => byId(id).source === 'normal');
  return normal.length === 1 ? normal[0] : undefined;
}

/** Resolve exactly this window, or nothing. Shared by the main scan and by the split-reading check
 *  that decides whether a multi-line grouping was a real choice. */
function one(
  cands: readonly Candidate[], window: readonly string[], level: number | undefined,
  byId: (id: string) => Mod,
): ResolvedLine | undefined {
  const fitting = cands.filter((c) => c.lines === window.length);
  const atLevel = attempt(fitting, window.join('\n'), level);
  if (!atLevel) return undefined;
  // A Perfect Essence's modifier above the item's level is still on the item: a real level 71 Belt holds a level 72 one.
  const a = atLevel.fits.some((f) => f.names.length > 0) ? atLevel
    : attempt(fitting.filter((c) => c.mod.source === 'perfect_essence'), window.join('\n'), undefined) ?? atLevel;
  // The roll is EVIDENCE, not a preference: a candidate whose ranges cannot produce these values did
  // not produce them. Only drop them when something is left, so an off-range roll still resolves
  // rather than vanishing — a Sanctified mod is above every range by design and must not disappear
  // for it.
  // Narrowed in order of how much explaining each reading needs, which is what keeps the roll useful
  // as evidence. A candidate whose ordinary tiers produce these values wins outright; a candidate
  // that needs SANCTIFICATION to explain them is a weaker reading and is only taken when nothing
  // ordinary fits; and if the roll fits nothing at all, every candidate is still offered rather than
  // the line vanishing.
  //
  // Without the middle rung the roll stopped ruling anything out: any mod is possible if it may have
  // been Sanctified, so `19% increased Rarity of Items found` — which the prefix rolls plainly and
  // the suffix could only reach Sanctified — went from settled to ambiguous.
  const plain = a.modIds.filter((_, i) => a.fits[i]!.names.length > 0 && !a.fits[i]!.sanctified);
  const anyFit = a.modIds.filter((_, i) => a.fits[i]!.names.length > 0);
  const modIds = plain.length > 0 ? plain : anyFit.length > 0 ? anyFit : a.modIds;
  const modId = pick(modIds, byId);
  const tiersOf = new Map(modIds.map((id) => [id, a.fits[a.modIds.indexOf(id)]!.names]));
  const fit = modId === undefined ? undefined : a.fits[a.modIds.indexOf(modId)];
  const tierNames = fit?.names ?? [];
  return {
    lines: [...window], modIds, modId, values: a.values, tiersOf, tierNames,
    tierName: tierNames.length === 1 ? tierNames[0]! : undefined,
    sanctified: fit?.sanctified ?? false,
  };
}

/** The longest template in the shipped data is three lines; try the longest window first, so a
 *  hybrid roll is read as the one mod it is rather than as its first line plus a stray. */
const MAX_WINDOW = 3;

/**
 * Read an item's printed modifier lines against one base's pools.
 *
 * `lines` are the rendered lines in printed order, one per line — a hybrid modifier arrives as the
 * two lines the game prints and is rejoined here. Blank lines are ignored.
 */
export function resolveMods(
  data: PatchData, base: ItemBase, lines: readonly string[], opts: ResolveOptions = {},
): ResolveResult {
  const byId = (id: string) => resolveMod(data, id);
  const candidate = (id: string): Candidate => {
    const mod = byId(id);
    return { mod, re: compile(mod.text ?? ''), lines: linesOf(mod) };
  };
  const cands: readonly Candidate[] = poolMods(base).map(candidate);
  const rows = lines.map((l) => l.trim()).filter((l) => l.length > 0);

  const runeCands = opts.runes === undefined ? []
    : Object.values(base.pools.rune ?? {}).flatMap((p) => [...p.prefixes, ...p.suffixes]).map(candidate);
  const named = new Set(opts.runes);
  const namedCands = runeCands.filter((c) => named.has(c.mod.rune!));

  /** Whether `mod` agrees with what the text says outright: its side, the `(crafted)` mark, its tier's name. */
  const said = (mod: Mod, window: readonly string[]): boolean =>
    (opts.side === undefined || mod.type === opts.side)
    && (!window.every((l) => opts.crafted?.has(l)) || isEssenceMod(mod));

  /** A reading whose tiers really roll these numbers: nothing has to be Sanctified or misread. Not `tierFit`, which
   *  gives a single-tier mod its tier whatever the number. */
  const isPlain = (row: ResolvedLine): boolean => row.modIds.some((id) => byId(id).tiers
    .some((t) => (opts.level === undefined || t.ilvl <= opts.level) && fitsTier(t, row.values)));

  /** Whether the tier name an advanced paste states is one of the reading's. */
  const hasTierName = (row: ResolvedLine): boolean => row.modIds.some((id) => byId(id).tiers
    .some((t) => gameTierName(t.name) === opts.tierName));

  const readOrdinary = (window: readonly string[]): ResolvedLine | undefined =>
    one(cands.filter((c) => said(c.mod, window)), window, opts.level, byId) ?? one(cands, window, opts.level, byId);

  const readRune = (window: readonly string[], keep: (c: Candidate) => boolean): ResolvedLine | undefined =>
    one(namedCands.filter(keep), window, opts.level, byId) ?? one(runeCands.filter(keep), window, opts.level, byId);

  /**
   * One window, ordinary modifiers before a rune's, unless the text settles it for the rune: by its side, mark or
   * tier name, or by a roll no ordinary modifier can reach without being Sanctified.
   */
  const read = (window: readonly string[]): ResolvedLine | undefined => {
    const ordinarySaid = one(cands.filter((c) => said(c.mod, window)), window, opts.level, byId);
    // A rune's two-line modifier is not read where each line is an ordinary one by itself, unless the braces say
    // the two are one.
    const noRune = runeCands.length === 0 || (window.length > 1 && !opts.grouped && window.every((l) => {
      const alone = readOrdinary([l]);
      return alone !== undefined && isPlain(alone);
    }));
    if (noRune) return ordinarySaid ?? one(cands, window, opts.level, byId);
    const runeSaid = readRune(window, (c) => said(c.mod, window));
    const runePlain = runeSaid !== undefined && isPlain(runeSaid);
    if (ordinarySaid && isPlain(ordinarySaid)
      && !(runePlain && opts.tierName !== undefined && !hasTierName(ordinarySaid) && hasTierName(runeSaid))) {
      return ordinarySaid;
    }
    if (runePlain) return runeSaid;
    return ordinarySaid ?? runeSaid ?? one(cands, window, opts.level, byId) ?? readRune(window, () => true);
  };

  const resolved: ResolvedLine[] = [];
  const unresolved: UnresolvedLine[] = [];
  for (let i = 0; i < rows.length;) {
    let taken = 0;
    // Longest window first, so a hybrid roll is read as the one mod it is rather than as its first
    // line plus a stray.
    for (let n = Math.min(MAX_WINDOW, rows.length - i); n >= 1 && taken === 0; n--) {
      const window = rows.slice(i, i + n);
      const row = read(window);
      if (!row) continue;
      // Does the split reading work too? Only then is the grouping a real question, and the caller
      // has to be told rather than handed the longer match as though it were the only one.
      const split = n > 1 ? row.lines.map((l) => read([l])) : [];
      const alternative = split.length > 1 && split.every((x) => x !== undefined) ? split : undefined;
      resolved.push(alternative ? { ...row, alternative } : row);
      taken = n;
    }
    if (taken === 0) { unresolved.push({ line: rows[i]! }); taken = 1; }
    i += taken;
  }
  return { resolved, unresolved };
}
