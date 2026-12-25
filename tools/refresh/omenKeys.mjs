// The omens the price bot prices, and the slug poe.ninja files each under. Kept apart from prices.mjs,
// which fetches on import, so it can be tested.

/** poe.ninja's id for an omen: OmenofSinistralAnnulment -> omen-of-sinistral-annulment. */
export const omenId = (key) =>
  key.replace(/^Omenof/, 'Omen-of-').replace(/(?<!^)(?=[A-Z])/g, '-').toLowerCase().replace(/-+/g, '-');


/** Omens this app prices. Anything here missing from BOTH the feed and the quotes is reported. */
export const OMEN_KEYS = [
  'OmenofSinistralAnnulment', 'OmenofDextralAnnulment', 'OmenofLight',
  'OmenofSinistralExaltation', 'OmenofDextralExaltation', 'OmenofGreaterExaltation',
  'OmenofCatalysingExaltation',
  'OmenofSinistralCrystallisation', 'OmenofDextralCrystallisation',
  'OmenofSinistralNecromancy', 'OmenofDextralNecromancy', 'OmenofAbyssalEchoes',
  'OmenoftheBlackblooded', 'OmenoftheLiege', 'OmenoftheSovereign',
  'OmenofWhittling', 'OmenofSinistralErasure', 'OmenofDextralErasure',
];
