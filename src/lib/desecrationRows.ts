// The Quick check's Desecration rows: a bone that adds to an open slot, and the bone that REPLACES the
// sacrifice on a full side or item. Its own module so engine.ts's `currencyActions` stays the list of
// currencies, not their rules.

import { modWords } from './modWords.ts';
import type { ItemState, Mod, PatchData } from '../../packages/engine/src/types.ts';
import { boneOffers, type BoneOptions } from '../../packages/engine/src/bone.ts';
import { stepProbability, type PlanStep } from '../../packages/engine/src/plan.ts';
import {
  ANCIENT_BONE_FLOOR, bossOmenAllowed, desecrationBossAnySideProbability, desecrationOffered,
  desecrationOmenForMod,
} from '../../packages/engine/src/probability.ts';
import { ECHOES_OMEN, stepIsPriced, type PricedStep, type Prices } from '../../packages/optimizer/src/cost.ts';
import { addBlockedReason, bossOmenLabel } from './engineMap.ts';

/** One row before it is priced — a step descriptor plus the words that go beside it. */
export interface ActionRow {
  readonly step: PricedStep;
  readonly label: string;
  readonly detail: string;
  readonly prob: number;
  readonly reason?: string;
  /** Average spend beyond the step's up-front price: an Echoes omen, paid only if the offer is rerolled. */
  readonly extraCost?: number;
}

/** The chance the modifier is offered, the same with one reroll, and the chance of spending the omen on that. */
type Odds = readonly [once: number, rerolled: number, spent: number];

const NECROMANCY = { prefix: 'Omen of Sinistral Necromancy', suffix: 'Omen of Dextral Necromancy' } as const;

/**
 * The rows where the bone removes `remove` first and then adds `add` (`stepProbability`'s desecrate step
 * with `remove`, which holds the rules: odds = the removal's × the offer of three). One per way it can be
 * played: under the Necromancy omen of the add's side when that side is full, with no omen when the whole
 * item is full, and under the boss omen too for a carved mod. A row the engine gives no chance, or one the
 * sheet does not price (missing price = unavailable), is not a row. No Echoes or Ancient variants.
 */
function replaceRows(data: PatchData, state: ItemState, add: Mod, sheet: Prices, remove: string): ActionRow[] {
  const rows: ActionRow[] = [];
  const text = (id: string): string => modWords(data.mods.get(id)?.text ?? id);
  const offer = (step: PlanStep, label: string, detail: string): void => {
    if (!stepIsPriced(sheet, step)) return;
    const prob = stepProbability(data, state, step);
    if (prob > 0) rows.push({ step, label, detail, prob });
  };
  const bone = { currency: 'desecrate', add: add.id, remove } as const;
  const gets = `then offers 3 modifiers — the odds one of them is ${modWords(add.text ?? add.id)}`;
  offer(bone, 'Desecration', `removes one random modifier — odds it’s ${text(remove)}, ${gets}`);
  const sided = `removes one random ${add.type} — odds it’s ${text(remove)}, ${gets}`;
  offer({ ...bone, constrainTo: add.type }, `Desecration + ${NECROMANCY[add.type]}`, sided);
  const boss = desecrationOmenForMod(add);
  if (boss !== undefined && bossOmenAllowed(state.base.category)) {
    offer({ ...bone, boss, constrainTo: add.type },
      `Desecration + Omen of the ${bossOmenLabel(boss)} + ${NECROMANCY[add.type]}`,
      `${sided}, from the ${bossOmenLabel(boss)}’s carved pool`);
  }
  return rows;
}

/** Whether naming some mod on the item would give a replace row — a full side is then no refusal. */
function replaceable(data: PatchData, state: ItemState, add: Mod, sheet: Prices): boolean {
  return [...state.prefixes, ...state.suffixes].some((m) => replaceRows(data, state, add, sheet, m.modId).length > 0);
}

/**
 * The Desecration rows: a plain bone, an Ancient one where the sheet prices it, and — for a carved mod —
 * the bone plus its boss omen. Each comes again with an Omen of Abyssal Echoes where that is priced: the
 * same draw, and one reroll of all three if none of them is the mod.
 *
 * Sits beside the Exalt because it answers the same question, and inside the caller's `rare` branch
 * because the bone's own text says so: "Desecrates a **Rare** Weapon or Quiver" / "…a **Rare** Armour".
 *
 * Every row is the chance the modifier is among the THREE a bone offers, of which you keep one: `boneOffers`
 * for a bone alone, `desecrationOffered` over the boss's own draw with a boss omen. **An item holds at most
 * one desecrated mod**, so a bone is refused outright while a carved mod is still on it — the
 * `hasDesecrated` gate in `markovActions`.
 *
 * The boss omens are separate rows because they are a different draw (1/N
 * over one boss's carved pool, not bone.ts's hand of three), and their text is "your
 * next **Weapon or Jewellery** Desecration attempt" — so on armour they are impossible, said out loud
 * rather than left as a missing row, because that gap is the most confusing part of the mechanic.
 *
 * Where the add's side is full and a bone could replace something (`replaceRows`), "the side is full" is
 * not the answer: with the sacrifice named, the replace rows stand in for the blocked ones; without it,
 * the blocked plain and boss rows ask for it, and the Echoes and Ancient rows (never offered as a replace)
 * are left out.
 */
export function desecrationRows(
  data: PatchData, state: ItemState, add: Mod, sheet: Prices, remove?: string,
): ActionRow[] {
  const rows: ActionRow[] = [];
  const carried = state.desecrated === true;
  const held = carried ? 'the item already holds a desecrated mod — remove it first' : null;
  // Never while the item holds a desecrated mod: `stepProbability` refuses every bone there.
  const canReplace = replaceable(data, state, add, sheet);
  const replaces = canReplace && remove !== undefined ? replaceRows(data, state, add, sheet, remove) : [];
  const why = (): string => held ?? (canReplace
    ? `the ${add.type} side is full — pick a ${add.type} to remove`
    : addBlockedReason(data, state, add));
  const row = (step: PricedStep, label: string, detail: string, prob: number): ActionRow => {
    return prob > 0 ? { step, label, detail, prob } : { step, label, detail, prob, reason: why() };
  };
  // Every row comes twice where the sheet prices an Omen of Abyssal Echoes: as itself, and with one
  // reroll of the whole offer — wanting one mod, you reroll exactly when none of the three is it and the
  // fresh three could be. The omen is spent only then, so the row carries its average spend: its price
  // times that chance. `odds` is [offered, offered with a reroll, chance of spending the omen].
  const echoesPrice = sheet.omens[ECHOES_OMEN];
  const offer = (step: PricedStep, label: string, detail: string, [once, rerolled, spent]: Odds, reason?: string): void => {
    for (const e of echoesPrice === undefined ? [false] : [false, true]) {
      const r: ActionRow = e
        ? {
          ...row({ ...step, echoes: true }, `${label} + Omen of Abyssal Echoes`,
            `${detail} — if none is, the omen rerolls all 3 (spent only then)`, rerolled),
          extraCost: echoesPrice! * spent,
        }
        : row(step, label, detail, once);
      // A blocked row the replace rows answer: dropped once they are shown, and — for the variants they
      // never come in — as soon as they could be.
      if (r.prob <= 0 && reason === undefined && canReplace && (replaces.length > 0 || e || step.ancient)) continue;
      rows.push(reason === undefined ? r : { ...r, reason });
    }
  };

  // A plain bone offers ordinary modifiers beside the desecrated one, which is why this row belongs on
  // every add, not only on desecrated ones. It settles the side before the reveal, so an offer from the
  // other side is not worth the omen: the fresh three would be from there too.
  const bone = (opts: BoneOptions = {}): Odds => {
    const once = carried ? 0 : boneOffers(data, state, add.id, opts);
    if (once === 0) return [0, 0, 0];
    const onItsSide = boneOffers(data, state, add.id, { ...opts, constrainTo: add.type });
    return [once, boneOffers(data, state, add.id, { ...opts, reroll: true }), once / onItsSide - once];
  };
  const plain = bone();
  offer({ currency: 'desecrate' }, 'Desecration', `offers 3 modifiers — the odds one of them is ${modWords(add.text ?? add.id)}`, plain);
  // An Ancient bone reads "Minimum Modifier Level: 40": the same offer with every normal tier below ilvl
  // 40 taken out — better odds for a high tier, at a much dearer bone.
  if (sheet.currency.desecrate_ancient !== undefined) {
    offer({ currency: 'desecrate', ancient: true }, 'Desecration (Ancient bone)',
      `offers 3 modifiers of modifier level 40+ — the odds one of them is ${modWords(add.text ?? add.id)}`,
      bone({ floor: ANCIENT_BONE_FLOOR }),
      !carried && plain[0] > 0 && state.level < ANCIENT_BONE_FLOOR ? `an Ancient bone needs item level ${ANCIENT_BONE_FLOOR} or more` : undefined);
  }

  const boss = desecrationOmenForMod(add);
  if (boss !== undefined) { // only a carved mod: no boss owns any other, so no omen can target it
    const allowed = bossOmenAllowed(state.base.category);
    const name = bossOmenLabel(boss);
    const draw = carried || !allowed ? 0 : desecrationBossAnySideProbability(data, state, add.id, { omen: boss });
    offer({ currency: 'desecrate', boss }, `Desecration + Omen of the ${name}`,
      `draws only from the ${name}’s carved pool, then offers 3`,
      [desecrationOffered(draw), desecrationOffered(draw, 1), 1 - desecrationOffered(draw)],
      allowed ? undefined : 'the boss omens only work on a Weapon or Jewellery');
  }
  return [...rows, ...replaces];
}
