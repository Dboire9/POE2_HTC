import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPatch } from '../../packages/engine/src/index.ts';
import { SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { lineKey, PASTE_LANGUAGES, pasteLanguageOf, toEnglish, type LanguageFile } from '../../packages/engine/src/pasteLanguage.ts';
import { isOtherLanguage, languageFile, readPastedItem, translatePaste } from './pasteItem';
import { FOREIGN_ITEMS } from './pasteLanguage.fixtures';

const data = loadPatch(SHIPPED_PATCH_DIR);
const fileOf = (code: string) => JSON.parse(readFileSync(`data/languages/${code}.json`, 'utf8')) as LanguageFile;
const languageOf = (code: string) => PASTE_LANGUAGES.find((l) => l.code === code)!;
const english = (text: string) => { const l = pasteLanguageOf(text)!; return translatePaste(data, text, l, fileOf(l.code)); };

/** What each copied item is: its base, level and rarity, then every modifier with its tier and marks. */
const READ: readonly (readonly [base: string, level: number, rarity: string, mods: readonly string[]])[] = [
  ['Belts', 71, 'rare', ['IncreasedLife 2', 'PhysicalDamageReductionRating 10', 'BeltFlaskManaRecoveryRate 1', 'ChaosResistance 2', 'ChaosResistance 2',
    'PerfectEssence_FireDamageTakenRecoupedAsLife 1 crafted']],
  ['Rings', 39, 'rare', ['IncreasedAccuracy 7', 'EvasionRating 8', 'LightningResistance 7', 'ManaRegeneration 4']],
  ['TwoHand_Swords', 82, 'magic', ['IncreasedWeaponElementalDamagePercent 2', 'LocalStunDamageIncrease 2']],
  ['Amulets', 83, 'rare', ['PerfectEssence_LocalMaximumQuality 1 fractured crafted', 'BaseSpirit 2', 'ItemFoundRarityIncreasePrefix 1 desecrated',
    'GlobalIncreaseMinionSpellSkillGemLevel 1', 'FireResistance 2', 'Strength 2']],
  ['Rings', 39, 'rare', ['IncreasedAccuracy 7', 'EvasionRating 8', 'LightningResistance 7', 'ManaRegeneration 4']],
  ['Helmets_int', 81, 'rare', ['LocalEnergyShield 3', 'LocalEnergyShieldPercent 3', 'IncreasedAccuracy 5', 'ColdResistance 4', 'Intelligence 3', 'FireResistance 3']],
  ['Boots_dex_int', 84, 'rare', ['IncreasedMana 1', 'IncreasedLife 3', 'MovementVelocity 1 desecrated', 'ItemFoundRarityIncrease 1', 'ColdResistance 1',
    'EvasionAppliesToDeflection 3']],
  ['Gloves_int', 13, 'rare', ['LocalEnergyShieldPercent 7', 'ColdDamage 8', 'IncreasedLife 9', 'LifeGainedFromEnemyDeath 7']],
];

describe('an item copied in another language', () => {
  it.each(FOREIGN_ITEMS.map((item, i) => ({ ...item, read: READ[i]! })))('reads a real one: $code, $what', ({ code, text, read }) => {
    expect(pasteLanguageOf(text)!.code).toBe(code);
    const r = readPastedItem(data, english(text))!;
    expect([r.baseId, r.level, r.rarity]).toEqual(read.slice(0, 3));
    expect(r.unresolved).toEqual([]);
    expect(r.rows.map((x) => [x.modId?.split('/')[1], x.tierDisplay ?? '?', ...(['fractured', 'desecrated', 'crafted'] as const).filter((k) => x[k])].join(' ')))
      .toEqual(read[3]);
  });

  it('keeps what ends a craft, and what is no modifier of the item', () => {
    const belt = readPastedItem(data, english(FOREIGN_ITEMS[0]!.text))!;
    expect(belt.problems).toEqual(['This item is Corrupted, so no currency can modify it further.']);
    expect(belt.skipped.map((s) => s.kind)).toEqual(['implicit']);
  });

  it('takes the reading the base prints, where the language says two English lines alike', () => {
    const head = (cls: string, base: string) => `아이템 종류: ${cls}\n아이템 희귀도: 희귀\nX\n${base}\n--------\n아이템 레벨: 80\n--------\n`;
    const of = (name: string) => Object.entries(fileOf('ko').bases).find(([, b]) => b === name)![0];
    const leech = '물리 공격 피해의 6.5%를 생명력으로 흡수';
    expect(english(head('활', of('Warmonger Bow')) + leech)).toContain('Leeches 6.5% of Physical Damage as Life');
    expect(english(head('장갑', of('Massive Mitts')) + leech)).toContain('Leech 6.5% of Physical Attack Damage as Life');
    const cries = (n: number) => english(`${head('부적', of('Howling Talisman'))}함성이 공격 ${n}회 추가로 강화`);
    expect(cries(1)).toContain('Warcries Empower an additional Attack');
    expect(cries(2)).toContain('Warcries Empower 2 additional Attacks');
  });

  it('puts the numbers where English has them, and reads a modifier the language breaks elsewhere', () => {
    const head = '아이템 종류: 집중구\n아이템 희귀도: 희귀\nX\nY\n--------\n아이템 레벨: 80\n--------\n';
    // Korean has the count of Infusions on the second line, English no count and the break one word later.
    expect(english(`${head}원소 주입 획득 시 20% 확률로 (desecrated)\n같은 유형의 원소 주입 1개를 추가로 획득 (desecrated)`).split('\n').slice(-2))
      .toEqual(['20% chance when collecting an Elemental Infusion to gain an (desecrated)', 'additional Elemental Infusion of the same type (desecrated)']);
    const ja = fileOf('ja');
    const [key, value] = Object.entries(ja.lines).find(([, v]) => typeof v === 'string' && v.includes('{1}') && v.indexOf('{1}') < v.indexOf('{0}'))! as [string, string];
    const text = `アイテムクラス: ベルト\nレアリティ: レア\nX\nY\n--------\nアイテムレベル: 71\n--------\n${key.replace('#', '11').replace('#', '22')}`;
    expect(toEnglish(text, languageOf('ja'), ja, () => new Set()).split('\n').at(-1)).toBe(value.replace('{0}', '11').replace('{1}', '22'));
  });

  it('leaves a line it does not know as it was', () => {
    expect(english(`${FOREIGN_ITEMS[1]!.text}\n개구리 12마리`).split('\n').at(-1)).toBe('개구리 12마리');
  });

  it('is not taken for one where it is English, no item, or in a language with no file', () => {
    expect(pasteLanguageOf('Item Class: Bows\nRarity: Rare\nX\n--------\nItem Level: 80')).toBeUndefined();
    expect(pasteLanguageOf('some notes: on two lines\nand more')).toBeUndefined();
    const simplified = '物品类别: 弓\n稀 有 度: 稀有\nX\n--------\n物品等级: 80';
    expect(pasteLanguageOf(simplified)).toBeUndefined();
    expect(isOtherLanguage(simplified)).toBe(true);
  });
});

/** Not in the game texts RePoE publishes, under any id: `paste_languages.mjs -v` lists them. */
const NOWHERE = ['markoftheabyssallord', 'allocatesarandomnotablepassiveskill'];
/** The text of one language is empty in the dump. */
const UNTRANSLATED: Readonly<Record<string, readonly string[]>> = { pt: ['#%increasedspiritreservationefficiencyofskills'] };
const one = (line: string) => lineKey(line.replace(/#|\{\d\}/g, '1')).key.replace(/s$/, '');

describe.each(PASTE_LANGUAGES)('the $name file', ({ code, itemClass, rarity }) => {
  const file = fileOf(code);

  // After a data refresh: npx tsx tools/refresh/paste_languages.mjs
  it('has every line a shipped modifier prints', () => {
    const has = new Set(Object.values(file.lines).flat().flatMap((l) => l.split('\n')).map(one));
    const lines = new Set([...data.mods.values()].flatMap((m) => (m.text ?? '').split('\n')).map(one));
    const known = [...NOWHERE, ...(UNTRANSLATED[code] ?? [])].map(one);
    expect([...lines].filter((l) => !has.has(l) && !known.includes(l))).toEqual([]);
  });

  it('has every rarity, and all but a few bases', () => {
    for (const w of ['Normal', 'Magic', 'Rare', 'Unique', 'Corrupted', 'Mirrored', 'Sanctified']) expect(Object.values(file.words)).toContain(w);
    // Two bases of one name on one row are one entry, and a name shared by two rows is none.
    const names = new Set(Object.values(file.bases));
    const rows = [...data.bases.values()].filter((b) => b.bases?.length && !b.bases.some((n) => names.has(n)));
    expect(rows.map((b) => b.id)).toEqual([]);
    expect(names.size).toBeGreaterThan(1600);
  });

  it('is what the app loads, and its headings tell it apart', async () => {
    expect(await languageFile(languageOf(code))).toEqual(file);
    expect(pasteLanguageOf(`${itemClass}: X\n${rarity}: Y`)!.code).toBe(code);
  });
});
