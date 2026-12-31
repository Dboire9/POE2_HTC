// Imported from the modules themselves, NEVER from `packages/engine/src/index.ts`. That barrel
// re-exports `loadPatch`, which imports `node:fs` — so one convenient import of it would drag a Node
// builtin into the browser bundle and fail the build. (It did. See bundleIsolation.test.ts, which
// walks the graph so the next one fails in the suite instead.)
import type { PatchData } from '../../packages/engine/src/types.ts';
import { TABLET_CATEGORY } from '../../packages/engine/src/types.ts';
import { lineKey, pasteLanguageOf, toEnglish } from '../../packages/engine/src/pasteLanguage.ts';
import type { LanguageFile, PasteLanguage } from '../../packages/engine/src/pasteLanguage.ts';
import { parseItemText } from '../../packages/engine/src/parseItem.ts';
import type { ModKind, ParsedMod } from '../../packages/engine/src/parseItem.ts';
import { resolveMods } from '../../packages/engine/src/resolveMods.ts';
import type { ResolvedLine } from '../../packages/engine/src/resolveMods.ts';
import { baseNameIndex, findBaseInName } from '../../packages/engine/src/baseLookup.ts';
import { resolveMod } from '../../packages/engine/src/pool.ts';
import { tierDisplay } from '../../packages/engine/src/tierFit.ts';
import { limitsWithRunes, runesFor } from '../../packages/engine/src/runes.ts';
import type { ItemBase, ItemLimits } from '../../packages/engine/src/types.ts';
import type { ItemModInput } from './engineTypes.ts';
import former from '../../data/former-base-names.json';

/**
 * A pasted item, read into the shape the Item tab holds.
 *
 * The engine half of this — parse the text, find the base, resolve the lines — is three pure
 * functions in `packages/engine`. This is the layer between them and the UI: it runs them in order,
 * turns tier NAMES into the tier DISPLAY numbers the pickers use, and carries the player's answers to
 * the questions the text cannot settle.
 *
 * NO REACT HERE, deliberately, and for the same reason `solve.ts` has none: the interesting behaviour
 * is "what did we read out of this text", and a test of that should not have to mount a component.
 *
 * WHAT IT REFUSES TO GUESS. Three things about a pasted item are genuinely undecidable from the text,
 * and every one of them changes the craft:
 *   - which mod a line is, when a base carries two with the same text and overlapping ranges;
 *   - which tier, when tier ranges overlap;
 *   - whether two adjacent lines are one hybrid modifier or two ordinary ones.
 * Each is surfaced as a choice keyed on the printed lines, and `readPastedItem` is re-run with the
 * answer. Keying on the LINES rather than on a row index is what makes that stable: answering one
 * question re-groups the rows, and an index would then point at a different row than it did.
 */

/** The player's answers, keyed by a row's `key` (its printed lines, joined). */
export interface PasteChoices {
  /** Rows to read as one modifier per line instead of one hybrid. */
  readonly split: ReadonlySet<string>;
  readonly modId: ReadonlyMap<string, string>;
  readonly tier: ReadonlyMap<string, number>;
}

export const NO_CHOICES: PasteChoices = { split: new Set(), modId: new Map(), tier: new Map() };

export interface PasteTier {
  /** 1 = best, matching every tier picker in the app. */
  readonly display: number;
  readonly name: string;
}

export interface PasteRow {
  /** Stable identity: the printed lines, joined. Choices are keyed on this. */
  readonly key: string;
  readonly lines: readonly string[];
  /** Every mod the line could be, in pool order. Longer than one means a real question. */
  readonly modIds: readonly string[];
  readonly modId: string | undefined;
  /** Every tier the roll allows, best-first. Longer than one means a real question. */
  readonly tiers: readonly PasteTier[];
  readonly tierDisplay: number | undefined;
  readonly side: 'prefix' | 'suffix' | undefined;
  readonly fractured: boolean;
  readonly desecrated: boolean;
  readonly crafted: boolean;
  /** The rune whose pool `modId` is from. Unset for an ordinary modifier. */
  readonly rune: string | undefined;
  /** Set when these lines also read as one modifier per line — the grouping is a question. */
  readonly canSplit: boolean;
  /** The roll is above anything the mod can produce, so it was Sanctified and reads as the best
   *  tier. Worth showing: it is the difference between "your best mod" and "unreadable". */
  readonly sanctified: boolean;
}

export interface PasteReading {
  readonly baseName: string;
  readonly baseId: string | undefined;
  readonly baseIds: readonly string[];
  readonly level: number | undefined;
  readonly rarity: 'magic' | 'rare' | undefined;
  /** A Ctrl+Alt+C paste, which states sides and tiers and so leaves far less to guess. */
  readonly advanced: boolean;
  readonly rows: readonly PasteRow[];
  /** Lines no mod in the base's pools claims. */
  readonly unresolved: readonly string[];
  /** Runes, implicits and enchants. Listed rather than dropped, so the player can see they were read
   *  and understood — they are simply not craftable, so they are not part of the item we plan on. */
  readonly skipped: readonly { readonly kind: ModKind; readonly lines: readonly string[] }[];
  /** The runes the item needs: those its text names, those a read modifier comes from, and those its count of
   *  modifiers takes. */
  readonly runes: readonly string[];
  /** What the item can hold with `runes` socketed. */
  readonly limits: ItemLimits;
  /** Why this paste cannot be used as it stands. Empty means it can. */
  readonly problems: readonly string[];
  /** The base is one the app should know and does not: worth a report, where the other problems say what they are. */
  readonly unknownBase: boolean;
}

/** The other flags that end a craft. A Mirrored or Sanctified item takes no more currency (poe2wiki, read 2026-12-22). */
const LOCKED: readonly (readonly [flag: string, why: string])[] = [
  ['Mirrored', 'This item is Mirrored, so no currency can modify it.'],
  ['Sanctified', 'This item is Sanctified, so no currency can modify it further.'],
  ['Unmodifiable', 'This item is Unmodifiable.'],
  ['Unidentified', 'This item is Unidentified, so its modifiers are not in the text. Identify it, then paste it again.'],
];

/** The item classes with modifiers of their own that the app has no base for, as the game prints them. */
const NOT_HERE = new Set(['Jewels', 'Charms', 'Life Flasks', 'Mana Flasks']);

/** One file per language, fetched when an item in that language is pasted. */
const LANGUAGE_FILES = import.meta.glob<LanguageFile>('../../data/languages/*.json', { import: 'default' });

export const languageFile = (language: PasteLanguage): Promise<LanguageFile> =>
  LANGUAGE_FILES[`../../data/languages/${language.code}.json`]!();

/** A paste in one of the languages the app has a file for, as the English client would have copied it. */
export function translatePaste(data: PatchData, text: string, language: PasteLanguage, file: LanguageFile): string {
  return toEnglish(text, language, file, (name) => {
    const { id } = findBaseInName(baseNameIndex(data, former.names), name);
    const pools = id === undefined ? undefined : data.bases.get(id)?.pools;
    const printed = pools === undefined ? []
      : [pools.normal, pools.desecrated, pools.essence, ...Object.values(pools.rune ?? {})].flatMap((p) => [...p.prefixes, ...p.suffixes]);
    return new Set(printed.flatMap((mod) => (resolveMod(data, mod).text ?? '').split('\n').map((l) => lineKey(l.replace(/#/g, '1')).key)));
  });
}

export { pasteLanguageOf };

/** An item copied in a language the app has no file for: the same blocks, under a heading that is not `Item Class:`. */
export const isOtherLanguage = (text: string): boolean => {
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l !== '');
  return lines.includes('--------') && /^[^:：]+[:：]/.test(lines[0]!) && !/^(Item Class|Rarity):/.test(lines[0]!);
};

const keyOf = (lines: readonly string[]): string => lines.join('\n');

/** Engine tiers run worst-first; every picker in the app runs best-first from 1. One copy of that
 *  inversion, in `tierFit.ts`, shared with the profile reader. */
const displayOf = (data: PatchData, modId: string, tierName: string): number =>
  tierDisplay(resolveMod(data, modId), tierName);

function toRow(
  data: PatchData, line: ResolvedLine, from: readonly ParsedMod[], choices: PasteChoices,
): PasteRow {
  const key = keyOf(line.lines);
  // A chosen mod only counts if it was actually a candidate — a stale choice from an earlier paste
  // must not put a mod on the item that this text never mentioned.
  const chosen = choices.modId.get(key);
  const modId = chosen !== undefined && line.modIds.includes(chosen) ? chosen : line.modId;
  // An advanced paste states the tier outright; otherwise the roll narrows it and the player settles
  // whatever is left.
  const stated = from.map((m) => m.tierName).find((t) => t !== undefined);
  // The tiers of whatever mod is in play — the player's answer, not the default pick, which is why
  // `tiersOf` carries every candidate's.
  const allowed = modId === undefined ? [] : line.tiersOf.get(modId) ?? [];
  const names = stated !== undefined && allowed.includes(stated) ? [stated] : allowed;
  const tiers = modId === undefined ? []
    : names.map((name) => ({ display: displayOf(data, modId, name), name }))
      .sort((a, b) => a.display - b.display);
  const pickedTier = choices.tier.get(key);
  const tierDisplay = tiers.some((t) => t.display === pickedTier) ? pickedTier
    : tiers.length === 1 ? tiers[0]!.display : undefined;
  return {
    key,
    lines: line.lines,
    modIds: line.modIds,
    modId,
    tiers,
    tierDisplay,
    side: modId === undefined ? undefined : resolveMod(data, modId).type,
    fractured: from.some((m) => m.fractured),
    desecrated: from.some((m) => m.desecrated),
    crafted: from.some((m) => m.crafted),
    rune: modId === undefined ? undefined : resolveMod(data, modId).rune,
    canSplit: line.alternative !== undefined,
    sanctified: line.sanctified,
  };
}

/**
 * The runes a paste's `(rune)` lines name. A socketed rune prints its effect, not its name: these three effects are
 * the game data's own wording (see `runes.ts`). No copied item with one of them was at hand to check the line.
 */
function namedRunes(base: ItemBase, lines: readonly string[]): string[] {
  return runesFor(base).filter(({ effect }) => lines.some((line) => (
    effect.kind === 'pool' ? new RegExp(`can roll ${effect.tag} modifiers`, 'i').test(line)
      : effect.kind === 'suffix' ? /\+\d suffix modifiers? allowed/i.test(line)
        : effect.kind === 'crafted' && /additional crafted modifier/i.test(line)
  ))).map((r) => r.id);
}

/**
 * The runes the item read needs, so the planners know its pools and hold what it holds. An item keeps what a rune
 * allowed after the rune is swapped out, so one holding more than its limits needs that rune whether or not it shows.
 */
function runesNeeded(base: ItemBase, rows: readonly PasteRow[], named: readonly string[]): string[] {
  const settled = rows.filter(isSettled);
  const runes = new Set(named);
  for (const r of settled) if (r.rune !== undefined) runes.add(r.rune);
  const held = { suffix: settled.filter((r) => r.side === 'suffix').length, crafted: settled.filter((r) => r.crafted).length };
  for (const { id, effect } of runesFor(base)) {
    const limits = limitsWithRunes(base.category, [...runes], base.limits);
    if ((effect.kind === 'suffix' && held.suffix > limits.suffixes) || (effect.kind === 'crafted' && held.crafted > limits.crafted)) {
      runes.add(id);
    }
  }
  return [...runes];
}

/**
 * Read a Ctrl+C (or Ctrl+Alt+C) paste against the shipped data.
 *
 * Returns `null` when the text is not an item at all — a paste box gets whatever was on the
 * clipboard, and a wrong guess about arbitrary text is worse than saying nothing.
 */
export function readPastedItem(
  data: PatchData, text: string, choices: PasteChoices = NO_CHOICES,
): PasteReading | null {
  const parsed = parseItemText(text);
  if (!parsed) return null;

  const problems: string[] = [];
  let unknownBase = false;
  const baseName = parsed.nameLines.at(-1) ?? '';
  const match = findBaseInName(baseNameIndex(data, former.names), baseName);
  const found = match.id === undefined ? undefined : data.bases.get(match.id);
  // A tablet is craftable, just not here: the Item tab's picker lists gear only (`listBases`), so
  // loading one would leave its base selector blank. Say where it goes instead.
  const tablet = found?.category === TABLET_CATEGORY;
  const base = tablet ? undefined : found;

  const rarity = parsed.rarity === 'rare' || parsed.rarity === 'magic' ? parsed.rarity : undefined;
  if (parsed.rarity === 'unique') problems.push('Unique items cannot be crafted — no currency this app models can change a unique’s modifiers.');
  else if (parsed.rarity === 'normal') problems.push('This is a white item with no modifiers. Use “Plan from scratch” instead.');
  if (tablet) problems.push(`${baseName} is a Precursor Tablet — craft it on the Tablets tab.`);
  else if (!base && NOT_HERE.has(parsed.itemClass ?? '')) problems.push(`${parsed.itemClass} can’t be planned here yet.`);
  else if (!base) {
    unknownBase = true;
    problems.push(match.ids.length > 1
      ? `“${baseName}” matches more than one base, so build this item by hand.`
      : `“${baseName}” is not a base in the ${data.patch} data. It may be from a newer patch.`);
  }
  if (parsed.corrupted) problems.push('This item is Corrupted, so no currency can modify it further.');
  for (const [flag, why] of LOCKED) if (parsed.flags.includes(flag)) problems.push(why);

  const explicit = parsed.mods.filter((m) => m.kind === 'explicit');
  const skipped = (['implicit', 'rune', 'enchant'] as const)
    .map((kind) => ({ kind, lines: parsed.mods.filter((m) => m.kind === kind).flatMap((m) => m.lines) }))
    .filter((s) => s.lines.length > 0);

  const rows: PasteRow[] = [];
  const unresolved: string[] = [];
  const named = base ? namedRunes(base, parsed.mods.filter((m) => m.kind === 'rune').flatMap((m) => m.lines)) : [];
  if (base) {
    const crafted = new Set(explicit.filter((m) => m.crafted).flatMap((m) => m.lines));
    const opts = { crafted, runes: named, ...(parsed.itemLevel === undefined ? {} : { level: parsed.itemLevel }) };
    if (parsed.advanced) {
      // The braces already say which lines belong together, so each modifier is its own question and
      // the grouping never is.
      for (const mod of explicit) {
        const r = resolveMods(data, base, mod.lines, {
          ...opts, grouped: true,
          ...(mod.side ? { side: mod.side } : {}), ...(mod.tierName ? { tierName: mod.tierName } : {}),
        });
        for (const line of r.resolved) rows.push(toRow(data, line, [mod], choices));
        for (const u of r.unresolved) unresolved.push(u.line);
      }
    } else {
      const r = resolveMods(data, base, explicit.flatMap((m) => m.lines), opts);
      // A plain paste is one line per parsed modifier, so a resolved row consumes exactly as many of
      // them as it has lines — which is how a hybrid's flags reach the row that swallowed both.
      let at = 0;
      for (const line of r.resolved) {
        const take = explicit.slice(at, at + line.lines.length);
        at += line.lines.length;
        const split = choices.split.has(keyOf(line.lines)) ? line.alternative : undefined;
        if (split) split.forEach((alt, i) => rows.push(toRow(data, alt, take.slice(i, i + 1), choices)));
        else rows.push(toRow(data, line, take, choices));
      }
      for (const u of r.unresolved) unresolved.push(u.line);
    }
  }

  const runes = base ? runesNeeded(base, rows, named) : [];

  return {
    baseName,
    baseId: base?.id,
    baseIds: tablet ? [] : match.ids,
    level: parsed.itemLevel,
    rarity,
    advanced: parsed.advanced,
    rows,
    unresolved,
    skipped,
    runes,
    limits: limitsWithRunes(base?.category ?? '', runes, base?.limits),
    problems,
    unknownBase,
  };
}

/** Only a row that knows its mod AND its tier can go on the item. */
export const isSettled = (r: PasteRow): boolean => r.modId !== undefined && r.tierDisplay !== undefined;

/**
 * The settled rows, as the Item tab's two lists.
 *
 * Over-full sides are TRUNCATED rather than rejected, and the caller is told how many were dropped:
 * an item that reads as four prefixes is a misread — almost always a hybrid grouping the player has
 * yet to answer — and refusing the whole paste over it would hide the four they could have fixed.
 */
export function itemModsFrom(
  reading: PasteReading, cap?: number,
): { prefixes: ItemModInput[]; suffixes: ItemModInput[]; dropped: number } {
  const prefixes: ItemModInput[] = [];
  const suffixes: ItemModInput[] = [];
  let dropped = 0;
  for (const r of reading.rows) {
    if (!isSettled(r)) continue;
    const into = r.side === 'prefix' ? prefixes : suffixes;
    if (into.length >= (cap ?? (r.side === 'prefix' ? reading.limits.prefixes : reading.limits.suffixes))) { dropped++; continue; }
    into.push({
      modId: r.modId!,
      tierDisplay: r.tierDisplay!,
      ...(r.fractured ? { fractured: true } : {}),
      ...(r.desecrated ? { desecrated: true } : {}),
    });
  }
  return { prefixes, suffixes, dropped };
}
