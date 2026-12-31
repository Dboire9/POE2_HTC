import { gameTierName } from '../../../packages/engine/src/tierFit.ts';
import React, { useEffect, useMemo, useState } from 'react';
import type { PatchData } from '../../../packages/engine/src/types.ts';
import { Button } from '../../components/ui/button';
import { Chip } from '../../components/ui/chip';
import { InfoTip } from '../../components/ui/info-tip';
import { RUNE_BY_ID } from '../../../packages/engine/src/runes.ts';
import { modSourceLabel } from '../../lib/engineMap';
import {
  readPastedItem, itemModsFrom, isOtherLanguage, isSettled, languageFile, NO_CHOICES, pasteLanguageOf, translatePaste,
  type PasteChoices, type PasteReading, type PasteRow,
} from '../../lib/pasteItem';
import type { LanguageFile } from '../../../packages/engine/src/pasteLanguage.ts';
import type { ImportedItem } from '../../lib/engineTypes';
import type { WantedItem } from '../../lib/wantedItems';
import { ReportItem } from './ReportItem';
import { PastedAgainstWanted } from './WantedItems';

/**
 * "Paste your item" — read a Ctrl+C block instead of rebuilding the item by hand.
 *
 * Entering a six-mod rare through the pickers is a dozen clicks and every one of them is a chance to
 * mistype a tier. The game already writes the item out as text, so this reads that.
 *
 * IT SHOWS ITS WORKING AND THEN ASKS. Three things are genuinely undecidable from the printed text
 * (which mod, which tier, and whether two lines are one hybrid modifier), so the panel lists what it
 * read, marks what it could not settle, and refuses to fill those in on the player's behalf. Guessing
 * would put a different mod on the item than the one they hold, and every number the app then prints
 * would be wrong with nothing on screen to say so. `src/lib/pasteItem.ts` holds the reading; this file
 * is the questions and the button.
 *
 * NOTHING IS APPLIED UNTIL "Use this item". Reading is free and reversible; overwriting a craft the
 * player has already set up is not.
 */

const selectCls =
  'h-8 rounded-md border border-input bg-background px-1.5 text-xs ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring';

const withSplit = (c: PasteChoices, key: string): PasteChoices => {
  const split = new Set(c.split);
  if (!split.delete(key)) split.add(key);
  return { ...c, split };
};

const withEntry = <V,>(m: ReadonlyMap<string, V>, key: string, v: V): Map<string, V> =>
  new Map(m).set(key, v);

/**
 * The modifiers a line could be, in words. Two can carry the same words (and source), and then only a number
 * tells them apart: the data's own ids are not words the game shows.
 */
function choiceWords(data: PatchData, ids: readonly string[]): ReadonlyMap<string, string> {
  const plain = ids.map((id) => {
    const m = data.mods.get(id);
    if (!m) return 'unknown modifier';
    const source = m.source === 'perfect_essence' ? 'perfect' : m.source;
    const rune = m.rune === undefined ? '' : ` · from ${runeName(m.rune)}`;
    return `${m.type === 'prefix' ? 'Prefix' : 'Suffix'} · ${(m.text ?? '').replace(/\n/g, ' / ')}${modSourceLabel(source)}${rune}`;
  });
  return new Map(ids.map((id, i) => {
    const same = plain.filter((w) => w === plain[i]).length;
    const nth = plain.slice(0, i + 1).filter((w) => w === plain[i]).length;
    return [id, same > 1 ? `${plain[i]} (${nth} of ${same})` : plain[i]!];
  }));
}

const runeName = (id: string): string => RUNE_BY_ID.get(id)?.name ?? id;

const tierName = (display: number): string => (display === 1 ? 'best tier' : `tier ${display}`);

/** One read line: what it resolved to, and any question left on it. */
const Row: React.FC<{
  row: PasteRow; data: PatchData; onChoose: (c: (prev: PasteChoices) => PasteChoices) => void;
}> = ({ row, data, onChoose }) => {
  const settled = isSettled(row);
  const words = choiceWords(data, row.modIds);
  return (
    <li className={`rounded border px-2 py-1.5 ${settled ? 'border-border/60' : 'border-info/60 bg-info/5'}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 break-words text-sm">{row.lines.join(' / ')}</span>
        {row.fractured && <Chip text="fractured" tone="good" />}
        {row.desecrated && <Chip text="desecrated" />}
        {row.rune !== undefined && <Chip text={`from ${runeName(row.rune)}`} />}
        {/* Above anything the mod can roll. Saying so is the difference between "your best mod" and
            a line the app appears not to understand. */}
        {row.sanctified && (
          <span className="inline-flex items-center gap-1 text-xs text-info">
            <span>sanctified · best tier</span>
            <InfoTip label="About sanctified" className="-my-[5px]">
              Sanctified: this rolled higher than the modifier can normally reach, so it is read as the best tier.
            </InfoTip>
          </span>
        )}
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-2">
        {row.modIds.length > 1 ? (
          <label className="flex min-w-0 max-w-full items-center gap-1 text-xs text-info">
            <span className="shrink-0">Which modifier?</span>
            <select
              className={`${selectCls} max-w-full min-w-0`}
              value={row.modId ?? ''}
              onChange={(e) => onChoose((p) => ({ ...p, modId: withEntry(p.modId, row.key, e.target.value) }))}
            >
              <option value="">— pick one —</option>
              {row.modIds.map((id) => <option key={id} value={id}>{words.get(id)}</option>)}
            </select>
          </label>
        ) : (
          <span className="text-xs text-muted-foreground">
            {row.side ? (row.side === 'prefix' ? 'Prefix' : 'Suffix') : 'not one this base can roll'}
          </span>
        )}

        {row.tiers.length > 1 ? (
          <label className="flex items-center gap-1 text-xs text-info">
            <span>Which tier?</span>
            <select
              className={selectCls}
              value={row.tierDisplay ?? ''}
              onChange={(e) => onChoose((p) => ({ ...p, tier: withEntry(p.tier, row.key, Number(e.target.value)) }))}
            >
              <option value="">— pick one —</option>
              {row.tiers.map((t) => (
                <option key={t.display} value={t.display}>{`${tierName(t.display)} · ${gameTierName(t.name)}`}</option>
              ))}
            </select>
          </label>
        ) : row.tierDisplay !== undefined && (
          <span className="text-xs text-muted-foreground">{tierName(row.tierDisplay)}</span>
        )}

        {row.canSplit && (
          <button
            type="button"
            onClick={() => onChoose((p) => withSplit(p, row.key))}
            className="text-xs underline text-info hover:text-info focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            these are two separate modifiers
          </button>
        )}
      </div>
    </li>
  );
};

/** The text in English, once the file of the language it is in has loaded. */
function usePasteInEnglish(data: PatchData, text: string) {
  const language = useMemo(() => pasteLanguageOf(text), [text]);
  const [files, setFiles] = useState<ReadonlyMap<string, LanguageFile | 'failed'>>(new Map());
  const file = language && files.get(language.code);
  useEffect(() => {
    if (!language) return undefined;
    let current = true;
    const put = (f: LanguageFile | 'failed') => { if (current) setFiles((m) => new Map(m).set(language.code, f)); };
    languageFile(language).then(put, () => put('failed'));
    return () => { current = false; };
  }, [language]);
  const english = useMemo(
    () => (!language ? text : file === undefined || file === 'failed' ? undefined : translatePaste(data, text, language, file)),
    [data, text, language, file],
  );
  return { english, language: language?.name, waiting: language !== undefined && file === undefined, failed: file === 'failed' };
}

const PasteItem: React.FC<{
  data: PatchData;
  onApply: (item: ImportedItem) => void;
  /** The textarea's id. Two of these can be on screen at once (the Item tab and Craft along). */
  inputId?: string;
  /** The apply button's words. */
  applyLabel?: string;
  /** What applying does, once the item is ready to use. */
  applyNote?: string;
  /**
   * Every read line must be settled before the item can be used. The Item tab can take an item with a
   * line left off and let the player add it by hand; Craft along cannot — a line left off is a mod the
   * item holds that the plan would not see, and so the wrong place in the plan.
   */
  requireSettled?: boolean;
  /** The box itself, with no line to open it: where pasting is the first thing to do. */
  bare?: boolean;
  /** Plan a wanted item from the one just pasted. Without it the box says nothing of wanted items. */
  onCraftWanted?: (wanted: WantedItem, item: ImportedItem) => void;
}> = ({
  data, onApply, inputId = 'paste-item', applyLabel = 'Use this item', applyNote, requireSettled = false,
  bare = false, onCraftWanted,
}) => {
  const [opened, setOpen] = useState(false);
  const open = bare || opened;
  const [text, setText] = useState('');
  const [choices, setChoices] = useState<PasteChoices>(NO_CHOICES);

  // Re-read on every keystroke and every answer. It is a few hundred regex matches over one base's
  // pools, and holding a stale reading beside a changed answer is the bug that would cost more.
  const { english, language, waiting, failed } = usePasteInEnglish(data, text);
  const reading: PasteReading | null = useMemo(
    () => (english === undefined || english.trim() === '' ? null : readPastedItem(data, english, choices)),
    [data, english, choices],
  );

  const mods = reading && itemModsFrom(reading);
  // The runes no row's own chip already names.
  const otherRunes = reading?.runes.filter((id) => reading.rows.every((r) => r.rune !== id)) ?? [];
  const unsettled = reading?.rows.filter((r) => !isSettled(r)).length ?? 0;
  const canApply = reading !== null && reading.problems.length === 0
    && reading.baseId !== undefined && reading.rarity !== undefined
    && (!requireSettled || (unsettled === 0 && (mods?.dropped ?? 0) === 0));

  // Something of it the app could not make sense of. A line with a question left on it is not that: the player answers it.
  const otherLanguage = reading === null && language === undefined && isOtherLanguage(text);
  const misread = text.trim() !== '' && !otherLanguage && !waiting && !failed && (reading === null || reading.unknownBase || reading.unresolved.length > 0
    || (mods?.dropped ?? 0) > 0);

  const ready: ImportedItem | null = !reading || !mods || !canApply ? null : {
    baseId: reading.baseId,
    level: reading.level ?? 82,
    rarity: reading.rarity,
    prefixes: mods.prefixes,
    suffixes: mods.suffixes,
    // Always said, even when empty: the pasted item replaces the one there, and its runes with it.
    runes: reading.runes,
  };
  const used = () => {
    setOpen(false);
    // A box that never closes would go on showing the item just used.
    if (bare) { setText(''); setChoices(NO_CHOICES); }
  };
  const apply = () => { if (ready) { onApply(ready); used(); } };

  return (
    <div className={bare ? undefined : 'rounded-md border border-border'}>
      {!bare && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="w-full flex min-h-10 items-center justify-between gap-2 px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          aria-expanded={open}
        >
          <span className="font-medium">Paste your item</span>
          <span aria-hidden="true" className="text-muted-foreground">{open ? '▾' : '▸'}</span>
        </button>
      )}

      {open && (
        <div className={bare ? 'space-y-2' : 'px-3 pb-3 space-y-2 border-t border-border pt-2'}>
          <p className="text-xs text-muted-foreground">
            <span>
              In game, hover your item, press <strong>Ctrl+Alt+C</strong>, then paste here.
            </span>{' '}
            <InfoTip label="Why Ctrl+Alt+C" className="align-middle">
              Ctrl+Alt+C includes each modifier’s tier and whether it’s a prefix or a suffix, which saves you
              answering that here. Plain Ctrl+C works too.
            </InfoTip>
          </p>
          <label htmlFor={inputId} className="sr-only">Paste your item’s text from the game</label>
          <textarea
            id={inputId}
            value={text}
            onChange={(e) => { setText(e.target.value); setChoices(NO_CHOICES); }}
            rows={bare ? 4 : 5}
            placeholder={'Item Class: Helmets\nRarity: Rare\n…'}
            className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring"
          />

          {text.trim() !== '' && reading === null && (
            <p className="text-xs text-info">
              {waiting ? `Loading ${language}…`
                : failed ? `Couldn’t load ${language}. Check your connection, then paste it again.`
                : otherLanguage ? 'The app can’t read items in this language. Set the game’s language to English, then copy it again.'
                : 'That doesn’t look like an item: copied from the game, it starts with “Item Class:”.'}
            </p>
          )}

          {reading && (
            <>
              <p className="text-xs">
                <strong>{reading.baseName || '(no name)'}</strong>
                {reading.level !== undefined && <span className="text-muted-foreground"> · item level {reading.level}</span>}
                {reading.rarity && <span className="text-muted-foreground"> · {reading.rarity}</span>}
                {reading.advanced && <span className="text-good"> · tiers included</span>}
              </p>

              {otherRunes.length > 0 && (
                <p className="flex flex-wrap items-center gap-1.5 text-xs">
                  {otherRunes.map((id) => <Chip key={id} text={`with ${runeName(id)}`} />)}
                  <InfoTip label="Why these runes">
                    Ticked for this item: its text names them, or it holds more modifiers than it could without them.
                  </InfoTip>
                </p>
              )}

              {reading.problems.map((p) => (
                <p key={p} className="text-xs text-info">{p}</p>
              ))}

              {reading.rows.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {reading.rows.map((r) => (
                    <Row key={r.key} row={r} data={data} onChoose={setChoices} />
                  ))}
                </ul>
              )}

              {reading.unresolved.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Left off, not craftable on this base:{' '}
                  {reading.unresolved.map((u) => `“${u}”`).join(', ')}
                </p>
              )}
              {reading.skipped.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Ignored, no currency makes them:{' '}
                  {reading.skipped.map((s) => `${s.lines.length} ${s.kind}`).join(', ')}.
                </p>
              )}
              {mods && mods.dropped > 0 && (
                <p className="text-xs text-info">
                  {`${mods.dropped} more than an item holds, left off: check the grouping above.`}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button size="sm" onClick={apply} disabled={!canApply}>
                  {applyLabel}
                </Button>
                {!canApply && requireSettled && reading.problems.length === 0 && unsettled > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span>Answer the questions above first.</span>
                    <InfoTip label="Why answer first">
                      A line left off would put the item in the wrong place.
                    </InfoTip>
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {!canApply ? 'Can’t use this one — see above.'
                      : applyNote !== undefined ? applyNote
                      : unsettled > 0
                        ? `${mods!.prefixes.length + mods!.suffixes.length} modifier${mods!.prefixes.length + mods!.suffixes.length === 1 ? '' : 's'} ready · ${unsettled} unanswered, left off`
                        : `${mods!.prefixes.length} prefix${mods!.prefixes.length === 1 ? '' : 'es'}, ${mods!.suffixes.length} suffix${mods!.suffixes.length === 1 ? '' : 'es'} · replaces what’s on the tab`}
                  </span>
                )}
              </div>
              {ready && onCraftWanted && (
                <PastedAgainstWanted
                  data={data} item={ready}
                  waits={unsettled > 0 ? 'Answer the questions above first.' : null}
                  onCraft={(wanted, item) => { onCraftWanted(wanted, item); used(); }}
                />
              )}
            </>
          )}

          {/* Keyed by the text: another item starts the report over, so what is shown is never the last one's. */}
          {misread && <ReportItem key={text} text={text} />}
        </div>
      )}
    </div>
  );
};

export default PasteItem;
