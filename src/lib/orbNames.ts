// The full name of the orb a move plays, as the game spells it: "Transmute (Greater)" is what the solver's
// labels say, and "Greater Orb of Transmutation" is what the player looks for in their stash.
//
// It reads the closed set of labels `actionLabel` (engineMap.ts) makes, and gives anything it does not know
// back unchanged, so a new label can only look plain, never wrong. A player's own words for a move belong
// here and nowhere else.

import { formatOdds } from './currency';

export interface OrbName {
  /** The orb, essence, bone or Forgemark: "Perfect Exalted Orb". */
  readonly name: string;
  /** The omens to have active when it is used, in the order the label gives them. */
  readonly omens: readonly string[];
  /** What the label adds after a dot: "mark any unwanted prefix, reveal", "replaces a suffix". */
  readonly note?: string;
}

const ORB: Record<string, string> = {
  Transmute: 'Orb of Transmutation',
  Augment: 'Orb of Augmentation',
  Regal: 'Regal Orb',
  Alchemy: 'Orb of Alchemy',
  Exalt: 'Exalted Orb',
  Annul: 'Orb of Annulment',
  Chaos: 'Chaos Orb',
  Desecrate: 'Preserved bone',
  'Perfect Essence': 'Perfect Essence',
  'Essence of the Abyss': 'Essence of the Abyss',
};

/** The omen that steers a move to one side; Sinistral takes prefixes and Dextral suffixes, on every orb. */
const SIDE_OMEN: Record<string, string> = {
  Exalt: 'Exaltation',
  Annul: 'Annulment',
  Desecrate: 'Necromancy',
  'Perfect Essence': 'Crystallisation',
  'Essence of the Abyss': 'Crystallisation',
};

export function orbName(label: string): OrbName {
  const [head = label, ...rest] = label.split(' · ');
  const note = rest.length > 0 ? { note: rest.join(' · ') } : {};
  const chaos = /^Chaos(?: \((Greater|Perfect)\))?((?: \+ Omen of [^+]+)+)$/.exec(head);
  if (chaos) return { name: [chaos[1], ORB.Chaos].filter(Boolean).join(' '), omens: chaos[2]!.split(' + ').slice(1), ...note };
  const m = /^([^()]+?)(?: \(([^()]*)\))?$/.exec(head);
  const verb = m?.[1] ?? '';
  const plain = ORB[verb];
  if (!plain) return { name: head, omens: [], ...note };
  let name = plain;
  const omens: string[] = [];
  for (const part of m?.[2]?.split(', ') ?? []) {
    if (part === 'Greater' || part === 'Perfect') name = `${part} ${name}`;
    else if (part === 'Ancient') name = 'Ancient bone';
    else if (part.endsWith(' Catalyst')) omens.push(`20% quality from ${part}s`);
    else if (part === 'Sinistral' || part === 'Dextral') omens.push(`Omen of ${part} ${SIDE_OMEN[verb] ?? ''}`.trim());
    else omens.push(part);
  }
  return { name, omens, ...note };
}

/** "A", "A and B", "A, B and C". */
export const allOf = (names: readonly string[]): string => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** The orb and its omens on one line: "Perfect Exalted Orb with Omen of Dextral Exaltation". */
export function orbText(label: string): string {
  const { name, omens, note } = orbName(label);
  const withOmens = omens.length === 0 ? name : `${name} with ${allOf(omens)}`;
  return note ? `${withOmens} · ${note}` : withOmens;
}

/**
 * A chance in words a player can picture: "about 1 in 12", "about 7 in 10". From 95% it is "almost always",
 * and exactly 1 is "always" — a rounded "10 in 10" would promise what the odds do not.
 */
export function chanceWords(p: number): string {
  if (!(p > 0)) return 'never';
  if (p >= 1 - 1e-9) return 'always';
  if (p >= 0.95) return 'almost always';
  if (p > 0.45) return `about ${Math.round(p * 10)} in 10`;
  // From a million, "256.4 billion" rather than twelve digits.
  return p < 1e-6 ? `about ${formatOdds(p)}` : `about 1 in ${Math.round(1 / p).toLocaleString('en-US')}`;
}

// The fixed step lists have labels of their own (`mapFrontier`, engineMap.ts): "Transmutation (Greater)",
// "Exalted + Sinistral". Same rule as above: an unknown label comes back unchanged.

const STEP_ORB: Record<string, string> = {
  Transmutation: 'Orb of Transmutation',
  Augmentation: 'Orb of Augmentation',
  Regal: 'Regal Orb',
  Exalted: 'Exalted Orb',
  Alchemy: 'Orb of Alchemy',
  Chaos: 'Chaos Orb',
  Annulment: 'Orb of Annulment',
  Essence: 'Essence',
  Desecration: 'Preserved bone',
};

/** The bare "+ Sinistral" / "+ Dextral" of a step label names the omen of the move's own family. */
const STEP_SIDE_OMEN: Record<string, string> = { Exalted: 'Exaltation', Annulment: 'Annulment', Chaos: 'Erasure' };

export function stepOrbName(label: string): OrbName {
  const [head = label, ...extra] = label.split(' + ');
  const m = /^(.*?)((?: \([^()]*\))*)$/.exec(head);
  const verb = m?.[1] ?? head;
  const omens = extra.map((o) => (o === 'Sinistral' || o === 'Dextral'
    // Whatever else takes a side is a Perfect Essence or an Alloy: its omen is Crystallisation.
    ? `Omen of ${o} ${STEP_SIDE_OMEN[verb] ?? 'Crystallisation'}` : o));
  if (head === 'Desecration (Ancient)') return { name: 'Ancient bone', omens };
  let name = STEP_ORB[verb] ?? verb;
  for (const [, grade = ''] of (m?.[2] ?? '').matchAll(/\(([^()]*)\)/g)) name = `${grade.charAt(0).toUpperCase()}${grade.slice(1)} ${name}`;
  return { name, omens };
}
