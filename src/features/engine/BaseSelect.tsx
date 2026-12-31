import React, { useMemo } from 'react';
import type { EngineBase } from '../../lib/engine';
import { DEFAULT_LIMITS } from '../../../packages/engine/src/item.ts';
import notices from '../../../data/notice.json';
import { Chip } from '../../components/ui/chip';

// Two-level base picker: a CATEGORY menu (Helmets, Body Armours, Wands, …) plus a VARIANT menu that
// appears only when the category has attribute variants (the armour/shield Str/Dex/Int splits). Weapons
// and jewellery are a single base, so they show just the category menu. Drop-in for a flat base <select>:
// controlled by `value` (the base id) + `onChange(baseId)`.

const selectCls =
  'h-9 rounded-md border border-input bg-background px-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring';
const labelCls = 'text-xs font-medium text-muted-foreground';

/**
 * The categories a game-data update added, marked "new" in the menu while its notice is on. They come from
 * `data/notice.json` (`update.newCategories`), so the marks and the notice that explains them go together.
 */
const NEW_CATEGORIES: ReadonlySet<string> = new Set(
  notices.update?.enabled ? notices.update.newCategories ?? [] : [],
);

// "Body_Armours" -> "Body Armours"; "OneHand_Maces" -> "One Hand Maces".
function categoryLabel(category: string): string {
  return category.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
}

/** Whether the category splits by how many modifiers a base holds: an Amulet's or a Ring's own text can change it. */
const slotSplit = (variants: readonly EngineBase[]): boolean => variants.some((b) => b.limits?.change !== undefined);

/** "Dusk Amulet · 4 prefixes, 2 suffixes", the usual ones first and by their count alone. */
function slotLabel(base: EngineBase): string {
  const { prefixes, suffixes } = base.limits ?? DEFAULT_LIMITS;
  const holds = `${prefixes} prefix${prefixes === 1 ? '' : 'es'}, ${suffixes} suffix${suffixes === 1 ? '' : 'es'}`;
  return base.limits?.change ? `${base.name.replace(', ', ' or ')} · ${holds}` : `Most ${categoryLabel(base.category)} · ${holds}`;
}

// The attribute suffix of a base id, e.g. Helmets_str_int (category Helmets) -> "str_int" ("" if none).
function variantSuffix(base: EngineBase): string {
  return base.id.startsWith(base.category) ? base.id.slice(base.category.length).replace(/^_/, '') : '';
}

const ATTR: Record<string, string> = { str: 'Str', dex: 'Dex', int: 'Int' };
const DEFENCE: Record<string, string> = { str: 'Armour', dex: 'Evasion', int: 'ES' };
// Show single attributes first (Str/Dex/Int), then the hybrids, in a stable, intuitive order.
const VARIANT_RANK = ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int'];

/**
 * The second axis a category can split on: a wand or staff base locked to ONE spell element.
 *
 * A Frigid Wand rolls cold spell mods and no others — the base carries `no_fire_spell_mods` and the
 * rest, and the 10 gated mod groups are simply absent from its pool. Ranked with the unrestricted
 * base first, because that is what most bases are (9 of 18 wands) and what the id `Wands` has always
 * meant.
 */
const ELEMENT_RANK = ['', 'fire', 'cold', 'lightning', 'physical', 'chaos'];
const ELEMENT: Record<string, string> = {
  fire: 'Fire', cold: 'Cold', lightning: 'Lightning', physical: 'Physical', chaos: 'Chaos',
};

/**
 * Which game bases a row covers, shortened for a dropdown.
 *
 * The data carries every one — "Acrid Wand, Attuned Wand, Critical Wand, …" for the unrestricted row —
 * because a player picks by the name on the item in their stash, and a row that only said "Any
 * element" would leave them guessing which of their wands that is. Eight names do not fit in a
 * `<select>`, so two are shown and the rest counted; the full list rides in the `title`.
 */
function shortNames(name: string): string {
  const all = name.split(', ').filter(Boolean);
  if (all.length <= 2) return all.join(', ');
  return `${all.slice(0, 2).join(', ')} +${all.length - 2}`;
}

/** One of the category's items: "Wands" -> "Wand". Boots and gloves stay as they are. */
const SINGULAR: Record<string, string> = { Boots: 'Boots', Gloves: 'Gloves', Foci: 'Focus', Staves: 'Staff', Quarterstaves: 'Quarterstaff' };
const oneOf = (category: string): string => categoryLabel(SINGULAR[category] ?? category.replace(/s$/, ''));

/** The base in a few words, for the closed line: "Wand, any element" or "Helmets, Str/Int". */
export function baseWords(bases: readonly EngineBase[], value: string): string {
  const base = bases.find((b) => b.id === value);
  if (!base) return '';
  const variants = bases.filter((b) => b.category === base.category);
  if (slotSplit(variants)) return base.limits?.change ? base.name.replace(', ', ' or ') : oneOf(base.category);
  const suffix = variantSuffix(base);
  const elementSplit = variants.some((b) => ELEMENT[variantSuffix(b)] !== undefined);
  const variant = variants.length < 2 ? ''
    : elementSplit ? (suffix === '' ? 'any element' : `${(ELEMENT[suffix] ?? suffix).toLowerCase()} only`)
      : suffix.split('_').filter(Boolean).map((p) => ATTR[p] ?? p).join('/');
  return variant ? `${oneOf(base.category)}, ${variant}` : oneOf(base.category);
}

// "str_int" -> "Str/Int · Armour + ES" (defence hint helps players who think in defence type).
// "cold"    -> "Cold · Frigid Wand".  "" in an element-split category -> "Any element · Acrid, … +6".
function variantLabel(base: EngineBase, elementSplit: boolean): string {
  if (base.limits?.change || (base.category === base.id && !elementSplit)) return slotLabel(base);
  const suffix = variantSuffix(base);
  if (elementSplit) {
    const head = suffix === '' ? 'Any element' : `${ELEMENT[suffix] ?? suffix} only`;
    return base.name && base.name !== base.id ? `${head} · ${shortNames(base.name)}` : head;
  }
  const parts = suffix.split('_').filter(Boolean);
  if (parts.length === 0) return base.name;
  const attrs = parts.map((p) => ATTR[p] ?? p).join('/');
  const defs = parts.map((p) => DEFENCE[p]).filter(Boolean).join(' + ');
  return defs ? `${attrs} · ${defs}` : attrs;
}

export interface BaseSelectProps {
  readonly bases: readonly EngineBase[];
  readonly value: string;
  readonly onChange: (baseId: string) => void;
}

export const BaseSelect: React.FC<BaseSelectProps> = ({ bases, value, onChange }) => {
  const byCategory = useMemo(() => {
    const m = new Map<string, EngineBase[]>();
    for (const b of bases) (m.get(b.category) ?? m.set(b.category, []).get(b.category)!).push(b);
    for (const list of m.values()) {
      // The usual count first, then from the most prefixes to the fewest.
      if (slotSplit(list)) {
        const at = (b: EngineBase): number => (b.limits?.change ? 10 - b.limits.prefixes + b.limits.suffixes / 10 : 0);
        list.sort((a, b) => at(a) - at(b));
        continue;
      }
      // A category splits on ONE axis — attributes or spell element, never both — so which ranking to
      // sort by is decided by which suffixes are actually present rather than by a list of categories
      // kept in step by hand.
      const byElement = list.some((b) => ELEMENT[variantSuffix(b)] !== undefined);
      const rank = byElement ? ELEMENT_RANK : VARIANT_RANK;
      list.sort((a, b) => {
        const r = rank.indexOf(variantSuffix(a)) - rank.indexOf(variantSuffix(b));
        return r !== 0 ? r : a.name.localeCompare(b.name);
      });
    }
    return m;
  }, [bases]);

  const categories = useMemo(
    () => [...byCategory.keys()].sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b))),
    [byCategory],
  );

  const current = bases.find((b) => b.id === value);
  const category = current?.category ?? '';
  const variants = byCategory.get(category) ?? [];
  const elementSplit = variants.some((b) => ELEMENT[variantSuffix(b)] !== undefined);

  const selectCategory = (cat: string) => onChange((byCategory.get(cat) ?? [])[0]?.id ?? '');

  return (
    <>
      <label className="flex flex-col gap-1">
        <span className={labelCls}>Base</span>
        <select className={`${selectCls} min-w-36`} value={category} onChange={(e) => selectCategory(e.target.value)}>
          {categories.map((c) => (
            <option key={c} value={c}>{categoryLabel(c)}{NEW_CATEGORIES.has(c) ? ' — new' : ''}</option>
          ))}
        </select>
      </label>
      {variants.length > 1 && (
        // Capped at the row's width: unconstrained, a select is as wide as its longest option, and
        // "Any element · Acrid Wand, Attuned Wand +7" stuck 11px past its card on a phone (2026-11-10).
        <label className="flex min-w-0 max-w-full flex-1 basis-40 flex-col gap-1">
          <span className={labelCls}>Variant</span>
          <select
            className={`${selectCls} w-full`} value={value}
            onChange={(e) => onChange(e.target.value)}
            title={current && current.name !== current.id ? current.name : undefined}
          >
            {variants.map((b) => (
              <option key={b.id} value={b.id} title={b.name !== b.id ? b.name : undefined}>
                {variantLabel(b, elementSplit)}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
};

/**
 * Says so, before anything is computed, when the picked base's odds rest on estimated weights: a player
 * choosing a base should know. Each tab draws it inside the picker's row as a line of its own (`basis-full`)
 * right before the runes, so it sits under the base's fields: that row also holds the runes, the effort and
 * the buttons, and placed last in it the line ended up below "Find the cheapest craft", off the first screen.
 * The flag is the same tag EstimatedOddsNote reads under every cost (`listBases`, `oddsEstimated`).
 *
 * A chip with the sentence in its ⓘ (the text rule in CLAUDE.md, 2026-12-15): a disclosure shrinks, it is
 * never dropped.
 */
export const BaseOddsHint: React.FC<{
  readonly bases: readonly EngineBase[];
  readonly value: string;
  /** Beside the base's line rather than a line of its own. */
  readonly inline?: boolean;
}> = ({ bases, value, inline = false }) =>
  bases.find((b) => b.id === value)?.oddsEstimated ? (
    <p data-note="base-estimated" className={inline ? 'flex text-xs' : 'basis-full -my-2 flex text-xs'}>
      <Chip text="odds estimated" tone="info" tip="Why the odds are estimated">
        Odds on this base are estimated: poe2db has not published all of its modifier weights for this game
        patch yet.
      </Chip>
    </p>
  ) : null;

export default BaseSelect;
