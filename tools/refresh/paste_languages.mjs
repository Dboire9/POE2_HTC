// What the game calls things in its nine other languages, for items pasted from one (packages/engine/src/pasteLanguage.ts):
// data/languages/<code>.json.
//
//   npx tsx tools/refresh/paste_languages.mjs            downloads into tools/refresh/cache/languages/ what is not there yet
//
// Modifiers, tier names, bases and item classes are RePoE-fork's dumps, one per language with the same ids: a line is paired
// with the English line of the same modifier. Headings, rarities and flags are Exiled Exchange 2's (MIT), pinned.
//
// Run it again after a data refresh: `src/lib/pasteLanguage.test.ts` fails when a shipped modifier's line is in no file.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lineKey, squash } from '../../packages/engine/src/pasteLanguage.ts';
import { PATCH_DIR, ROOT } from './patch.mjs';
import { pairLines, sameBreaks, squareBrackets, templateOf } from './pairLines.mjs';

const EE2 = 'a025aebee21c7cda8076186806df482bba791204';
const FOLDER = { fr: 'French', de: 'German', es: 'Spanish', pt: 'Portuguese', ru: 'Russian', ja: 'Japanese', ko: 'Korean', zh: 'Traditional Chinese', th: 'Thai' };
const EE2_CODE = { zh: 'cmn-Hant' };
/** Where Exiled Exchange 2's word is one gender's ("Profanado:", "Criou"): what every form holds. */
const HEADER = {
  pt: { crafted: 'cri', fractured: 'rompid', desecrated: 'profanad' }, es: { fractured: 'fracturad', desecrated: 'profanad' },
  ru: { crafted: 'ремесленн', fractured: 'расколот', desecrated: 'очерн' },
};
/** The Chinese client copies `稀有度: 中` for a Normal item (seen on real ones); this is the word it shows. */
const NORMAL = { zh: '普通' };
const CACHE = join(ROOT, 'tools/refresh/cache/languages');
const OUT = join(ROOT, 'data/languages');
mkdirSync(CACHE, { recursive: true });
mkdirSync(OUT, { recursive: true });

async function cached(name, url) {
  const path = join(CACHE, name);
  if (!existsSync(path)) {
    const r = await fetch(url, { headers: { 'User-Agent': 'curl' }, signal: AbortSignal.timeout(180_000) });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    writeFileSync(path, await r.text());
  }
  return readFileSync(path, 'utf8');
}
const repoe = async (folder, file) => JSON.parse(await cached(
  `${folder || 'English'}_${file}.json`.replace(' ', '_'), `https://repoe-fork.github.io/poe2/${folder ? `${encodeURIComponent(folder)}/` : ''}${file}.min.json`,
));
/** One string of Exiled Exchange 2's file, which is code and is read as text. */
const headings = async (code) => {
  const text = await cached(`ee2_${code}.js`, `https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/${EE2}/renderer/public/data/${EE2_CODE[code] ?? code}/client_strings.js`);
  return (key) => {
    const m = new RegExp(`^  ${key}: (?:'((?:[^'\\\\]|\\\\.)*)'|/\\^([^(/]*))`, 'm').exec(text);
    if (!m) throw new Error(`${code}: no ${key}`);
    return (m[1] ?? m[2]).replace(/\\'/g, "'").trim();
  };
};

const shipped = JSON.parse(readFileSync(join(PATCH_DIR, 'mods.json'), 'utf8'));
const mods = Object.values(shipped.mods);
/** Every line a shipped modifier prints, with its numbers taken out. */
const wanted = new Set(mods.flatMap((m) => m.text.split('\n').map((l) => lineKey(l).key)));
const tierNames = new Set(mods.flatMap((m) => m.tiers.map((t) => t.name)));
const shippedBases = JSON.parse(readFileSync(join(PATCH_DIR, 'base_items.json'), 'utf8'));
const formerNames = JSON.parse(readFileSync(join(ROOT, 'data/former-base-names.json'), 'utf8')).names;
/** Each base's name, and the row it is on: a Dusk Amulet, which holds another number of modifiers, is on one of its own. */
const rowOf = new Map([...Object.entries(formerNames), ...shippedBases.items.flatMap((b) => [
  [b.id, b.bases ?? []], ...(b.slotBases ?? []).map(({ change, names }) => [`${b.id} ${JSON.stringify(change)}`, names]),
])]
  .flatMap(([row, names]) => names.map((n) => [n, row])));

const [enMods, enBases, enClasses] = await Promise.all(['mods', 'base_items', 'item_classes'].map((f) => repoe('', f)));

/** `<if:MS>{Sadio}<elif:FS>{Sadia}`: every form a name takes beside a noun, or the name. */
const forms = (name) => { const all = [...name.matchAll(/<[^>]*>\{([^}]*)\}/g)].map((m) => m[1]); return all.length > 0 ? [...new Set(all)] : [name]; };

/** A map from what is printed to its English, without the prints that stand for two. */
class OneToOne {
  map = new Map(); clash = new Map();
  add(from, to) {
    const had = this.map.get(from);
    if (had === undefined) this.map.set(from, to);
    else if (had !== to) this.clash.set(from, new Set([...(this.clash.get(from) ?? [had]), to]));
  }
  record(keepClashes = false) {
    return Object.fromEntries([...this.map].filter(([k]) => keepClashes || !this.clash.has(k)).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
}

for (const [code, folder] of Object.entries(FOLDER)) {
  const [fMods, fBases, fClasses, h] = await Promise.all([repoe(folder, 'mods'), repoe(folder, 'base_items'), repoe(folder, 'item_classes'), headings(code)]);
  const pairs = new Map(); // key -> [[english, foreign], …] over every modifier that prints it
  const tiers = new OneToOne();
  for (const [id, en] of Object.entries(enMods)) {
    const f = fMods[id];
    if (!f) continue;
    if (tierNames.has(en.name)) for (const n of forms(f.name)) tiers.add(squash(n), en.name);
    const enLines = squareBrackets(en.text ?? '').split('\n');
    const fLines = squareBrackets(f.text ?? '').split('\n');
    if (fLines.some((l) => l.trim() === '')) continue; // not translated in the dump
    const add = (l, other) => {
      if (!l.split('\n').every((one) => wanted.has(lineKey(templateOf(one)).key))) return;
      const key = lineKey(templateOf(other)).key;
      pairs.set(key, [...(pairs.get(key) ?? []), [l, other]]);
    };
    if (sameBreaks(enLines, fLines)) enLines.forEach((l, i) => add(l, fLines[i]));
    else add(enLines.join('\n'), fLines.join('\n'));
  }
  const lines = Object.fromEntries([...pairs].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, all]) => {
    const english = pairLines(all);
    return [key, english.length === 1 ? english[0] : english];
  }));
  const bases = new OneToOne();
  for (const [id, b] of Object.entries(enBases)) if (rowOf.has(b.name) && fBases[id]) for (const n of forms(fBases[id].name)) bases.add(squash(n), b.name);
  // Two bases of one name plan the same craft when the site has them on one row: either will do.
  for (const [k, names] of bases.clash) if (new Set([...names].map((n) => rowOf.get(n))).size === 1) bases.clash.delete(k);
  const words = new OneToOne();
  for (const [k, en] of Object.entries({
    RARITY_NORMAL: 'Normal', RARITY_MAGIC: 'Magic', RARITY_RARE: 'Rare', RARITY_UNIQUE: 'Unique', CORRUPTED: 'Corrupted', DOUBLE_CORRUPTED: 'Twice Corrupted',
    MIRRORED: 'Mirrored', SANCTIFIED: 'Sanctified', UNMODIFIABLE: 'Unmodifiable', FRACTURED_ITEM: 'Fractured Item', UNIDENTIFIED: 'Unidentified',
  })) words.add(squash(h(k)), en);
  if (NORMAL[code]) words.add(squash(NORMAL[code]), 'Normal');
  for (const [id, c] of Object.entries(enClasses)) if (c.name && fClasses[id]?.name) for (const n of forms(fClasses[id].name)) words.add(squash(n), c.name);
  const word = (k) => squash(h(k)).replace(/[:«]/g, '');
  const file = {
    itemLevel: h('ITEM_LEVEL').replace(/:$/, ''), unscalable: h('UNSCALABLE_VALUE'), cannotUse: h('CANNOT_USE_ITEM').split(/[.。;]/)[0].trim(),
    header: {
      prefix: word('PREFIX_MODIFIER'), suffix: word('SUFFIX_MODIFIER'), implicit: word('IMPLICIT_MODIFIER'), enchant: word('ENCHANT_MODIFIER'),
      crafted: word('CRAFTED_MODIFIER'), fractured: word('FRACTURED_MODIFIER'), desecrated: word('DESECRATED_MODIFIER'), ...HEADER[code],
    },
    words: words.record(true), bases: bases.record(), tiers: tiers.record(), lines,
  };
  writeFileSync(join(OUT, `${code}.json`), `${JSON.stringify(file, null, 1)}\n`);
  const readings = Object.values(lines).flat();
  const got = new Set(readings.flatMap((l) => l.split('\n')).map((l) => lineKey(l.replace(/\{\d\}/g, '1')).key));
  const lost = [...wanted].filter((k) => !got.has(k));
  console.log(`${code}: ${Object.keys(lines).length} lines, ${Object.keys(file.bases).length} bases, ${Object.keys(file.tiers).length} tier names; `
    + `two meanings: lines ${Object.values(lines).filter(Array.isArray).length}, bases ${bases.clash.size}, tiers ${tiers.clash.size}, words ${words.clash.size}; no line for ${lost.length}`);
  if (process.argv.includes('-v')) {
    for (const [k, v] of Object.entries(lines)) if (Array.isArray(v)) console.log('  line', k, v);
    for (const [k, v] of Object.entries(lines)) if (/\(/.test(v)) console.log('  number lost', k, v);
    console.log('  header', file.header, file.itemLevel, '|', file.unscalable, '|', file.cannotUse, '|', Object.entries(file.words).slice(0, 0));
    for (const [k, v] of bases.clash) console.log('  base', k, [...v]);
    for (const [k, v] of words.clash) console.log('  word', k, [...v]);
    console.log('  lost', lost);
  }
}
