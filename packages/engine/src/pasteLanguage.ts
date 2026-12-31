/**
 * An item copied from a game in another language, put back into the English text the game would have copied (TODO 57).
 *
 * The parser and the modifier data stay English only: this turns the text over before either sees it. What each language
 * calls things is `data/languages/<code>.json`, written by tools/refresh/paste_languages.mjs from the game's own texts; only
 * the headings that tell the languages apart are here, so a page loads one language's file and only when it is pasted.
 *
 * TRACED, on items players copied into public bug reports in Russian, Japanese, French, Spanish, Korean and Traditional
 * Chinese (`src/lib/pasteLanguage.test.ts`): `(rune)`, `(desecrated)` and the like stay English in every language, decimals take a
 * point, and a player may keep the names of items in English beside translated modifiers.
 */

/** What a language's file holds. Keys of `lines`, `bases`, `tiers` and `words` are `squash`ed. */
export interface LanguageFile {
  /** Headings, rarities, item classes and flags, to their English. */
  readonly words: Readonly<Record<string, string>>;
  /** The heading of the line that gives the item level. */
  readonly itemLevel: string;
  /** The words of a `{ … }` header, most telling part only: `profanad` of "profanado". */
  readonly header: Readonly<Record<'prefix' | 'suffix' | 'implicit' | 'enchant' | 'crafted' | 'fractured' | 'desecrated', string>>;
  /** What an advanced copy adds behind a value no currency scales. */
  readonly unscalable: string;
  /** The sentence above the name of an item the character cannot use. */
  readonly cannotUse: string;
  /**
   * A modifier line to its English, `{0}` its first number. Several where the language says two English lines alike: weapons
   * print "Leeches #% of Physical Damage as Life", gloves "Leech #% of Physical Attack Damage as Life", and Korean one line
   * for both. A modifier of several lines is one entry where the languages break it in different places.
   */
  readonly lines: Readonly<Record<string, string | readonly string[]>>;
  readonly bases: Readonly<Record<string, string>>;
  /** A tier's name ("Hale"), where one English name has it. */
  readonly tiers: Readonly<Record<string, string>>;
}

export interface PasteLanguage { readonly code: string; readonly name: string; readonly itemClass: string; readonly rarity: string }

export const PASTE_LANGUAGES: readonly PasteLanguage[] = [
  { code: 'fr', name: 'French', itemClass: 'Classe d\'objet', rarity: 'Rareté' },
  { code: 'de', name: 'German', itemClass: 'Gegenstandsklasse', rarity: 'Seltenheit' },
  { code: 'es', name: 'Spanish', itemClass: 'Clase de objeto', rarity: 'Rareza' },
  { code: 'pt', name: 'Portuguese', itemClass: 'Classe do Item', rarity: 'Raridade' },
  { code: 'ru', name: 'Russian', itemClass: 'Класс предмета', rarity: 'Редкость' },
  { code: 'ja', name: 'Japanese', itemClass: 'アイテムクラス', rarity: 'レアリティ' },
  { code: 'ko', name: 'Korean', itemClass: '아이템 종류', rarity: '아이템 희귀도' },
  { code: 'zh', name: 'Traditional Chinese', itemClass: '物品種類', rarity: '稀有度' },
  { code: 'th', name: 'Thai', itemClass: 'ชนิดไอเทม', rarity: 'ความหายาก' },
];

/** Compared without case or spaces: older clients printed Russian lines capitalised, and Chinese ones come spaced and not. */
export const squash = (s: string): string => s.normalize('NFC').toLowerCase().replace(/\s+/g, '');

/** An own entry, not one every object has ("constructor"). */
const own = <V>(of: Readonly<Record<string, V>>, key: string): V | undefined =>
  (Object.prototype.hasOwnProperty.call(of, key) ? of[key] : undefined);

const NUMBER = /\d+(?:\.\d+)?/g;
/** A modifier line as its language's file is keyed, and the numbers taken out of it, in order. */
export const lineKey = (line: string): { readonly key: string; readonly numbers: readonly string[] } => ({
  key: squash(line.replace(NUMBER, '#')), numbers: line.match(NUMBER) ?? [],
});

/** `Label: value`, the colon of any script. */
const labelled = (line: string): { readonly label: string; readonly value: string } | undefined => {
  const m = /^([^:：]{1,40})[:：]\s*(.*)$/.exec(line.trim());
  return m ? { label: squash(m[1]!), value: m[2]!.trim() } : undefined;
};

/** Which language an item was copied in, or none: English, one the app has no file for, or no item. */
export function pasteLanguageOf(text: string): PasteLanguage | undefined {
  // The first heading only: Simplified Chinese, which has no file, heads the class its own way and the rarity as Traditional does.
  const first = labelled(text.trim().split('\n', 1)[0]!)?.label;
  return PASTE_LANGUAGES.find((l) => first === squash(l.itemClass) || first === squash(l.rarity));
}

const SEPARATOR = /^-{4,}$/;
const ANNOTATIONS = /(?:\s*\((?:implicit|rune|enchant|fractured|desecrated|crafted)\))+$/i;
/** `28(26-30)`, an advanced copy's roll and its range: the roll. */
const RANGE = /(\d)\(-?\d{1,9}(?:\.\d{1,9})?(?:--?\d{1,9}(?:\.\d{1,9})?)?\)/g;

/** The lines a base's modifiers print, by `lineKey`. */
export type PrintedOn = (nameLine: string) => ReadonlySet<string>;

/** The longest modifier the dictionaries hold whole. */
const MAX_LINES = 3;

/** The one of a line's English readings that the base prints: an English "an additional" is the other language's 1. */
function reading(all: string | readonly string[], numbers: readonly string[], printed: ReadonlySet<string>): string {
  if (typeof all === 'string') return all;
  const here = all.filter((l) => l.split('\n').every((one) => printed.has(lineKey(one.replace(/\{\d\}/g, '1')).key)));
  const fits = here.length > 0 ? here : all;
  return fits.find((l) => l.includes('{') !== (numbers[0] === '1')) ?? fits[0]!;
}

/** A section's modifier lines in English. One the file does not know is left as it was, to be listed as not read. */
function modLines(section: readonly string[], file: LanguageFile, printed: ReadonlySet<string>): string[] {
  const unscalable = file.unscalable.trim();
  const read = section.map((line) => {
    const noted = ANNOTATIONS.exec(line)?.[0] ?? '';
    const text = line.slice(0, line.length - noted.length).replace(RANGE, '$1').trim();
    return { noted, text: text.endsWith(unscalable) ? text.slice(0, -unscalable.length).trim() : text };
  });
  const out: string[] = [];
  for (let at = 0; at < read.length;) {
    let taken = 1;
    let english: string | undefined;
    for (let n = Math.min(MAX_LINES, read.length - at); n > 0 && english === undefined; n--) {
      const { key, numbers } = lineKey(read.slice(at, at + n).map((l) => l.text).join('\n'));
      const known = own(file.lines, key);
      if (known === undefined) continue;
      english = reading(known, numbers, printed).replace(/\{(\d)\}/g, (_, i: string) => numbers[Number(i)] ?? '');
      taken = n;
    }
    const { noted, text } = read[at]!;
    out.push(...(english ?? text).split('\n').map((l) => l + noted));
    at += taken;
  }
  return out;
}

/** `{ Mod. de prefijo "congelante" profanado (Grado: 6) — Daño }` as the English client heads it. */
function header(line: string, file: LanguageFile): string {
  const said = squash(line.split(' — ')[0]!);
  const name = /["“«「]\s*([^"”»」]*?)\s*["”»」]/.exec(line)?.[1];
  // The tier's own name can hold any word, so it is out of what is searched.
  const about = name ? said.replace(squash(name), '') : said;
  const is = (word: keyof LanguageFile['header']): boolean => about.includes(file.header[word]);
  const marks = (['crafted', 'fractured', 'desecrated'] as const).filter(is);
  const kind = (['prefix', 'suffix', 'implicit', 'enchant'] as const).find(is) ?? 'unknown';
  const tier = own(file.tiers, squash(name ?? ''));
  return `{ ${[...marks, kind].map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ')} Modifier${tier === undefined ? '' : ` "${tier}"`} }`;
}

/** The line that names the base: the base alone, out of the words a Magic item wraps it in. */
function baseLine(line: string, file: LanguageFile): string {
  const name = squash(line);
  const exact = own(file.bases, name);
  if (exact !== undefined) return exact;
  // Already English, for a player who keeps the names so.
  if (Object.values(file.bases).some((b) => name.includes(squash(b)))) return line;
  const inside = Object.keys(file.bases).filter((b) => name.includes(b)).sort((a, b) => b.length - a.length)[0];
  return inside === undefined ? line : file.bases[inside]!;
}

/** The item's text in English. Properties and requirements are left out: nothing reads them, and nothing here translates them. */
export function toEnglish(text: string, language: PasteLanguage, file: LanguageFile, printedOn: PrintedOn): string {
  const sections: string[][] = [[]];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (SEPARATOR.test(line)) sections.push([]);
    else if (line !== '') sections.at(-1)!.push(line);
  }
  const word = (s: string): string => own(file.words, squash(s)) ?? s;
  const names = (lines: readonly string[]): string[] => lines.map((l, i) => (i === lines.length - 1 ? baseLine(l, file) : l));
  const head: string[] = [];
  const named: string[] = [];
  for (const line of sections[0]!) {
    const { label, value } = labelled(line) ?? {};
    if (label === squash(language.itemClass)) head.push(`Item Class: ${word(value!)}`);
    else if (label === squash(language.rarity)) head.push(`Rarity: ${word(value!)}`);
    else if (!squash(line).startsWith(squash(file.cannotUse))) named.push(line);
  }
  const nameless = named.length === 0; // "You cannot use this item" stands above the name, which has a section of its own
  const name = names(nameless ? sections[1] ?? [] : named);
  const printed = printedOn(name.at(-1) ?? '');
  const out = [[...head, ...name]];
  const rest = sections.slice(nameless ? 2 : 1);
  const levelled = rest.findIndex((s) => s.some((l) => labelled(l)?.label === squash(file.itemLevel)));
  if (levelled >= 0) {
    const level = rest[levelled]!.map((l) => labelled(l)).find((l) => l?.label === squash(file.itemLevel))!;
    out.push([`Item Level: ${level.value}`]);
  }
  for (const section of rest.slice(levelled + 1)) {
    const lines: string[] = [];
    let under: string[] = []; // the modifier lines since the last header
    const flush = () => { lines.push(...modLines(under, file, printed)); under = []; };
    for (const line of section) {
      const flag = own(file.words, squash(line));
      if (flag === undefined && !(line.startsWith('{') && line.endsWith('}'))) { under.push(line); continue; }
      flush();
      lines.push(flag ?? header(line, file));
    }
    flush();
    out.push(lines);
  }
  return out.map((s) => s.join('\n')).join('\n--------\n');
}
