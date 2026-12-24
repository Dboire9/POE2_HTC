// One rule, in a module with NO side effects on import.
//
// It lives here rather than in refresh.mjs because that file is a SCRIPT: importing it runs the whole
// pipeline and rewrites data/patches/. Anything that wants to apply this rule — the refresh itself, a
// one-off migration of the shipped data, a test — has to be able to reach it without that.

/**
 * Put back the placeholder `cleanText` had nothing to collapse.
 *
 * The display text comes from `tierIds[0]` — the WORST tier — and `cleanText` only collapses a
 * PARENTHESISED range. A tier whose roll is a single fixed value is rendered by RePoE without
 * parentheses, so the literal survives: 115 shipped mods labelled themselves with their worst roll.
 * `15% reduced Attribute Requirements` really goes to 35%, and `+1 to Level of all Fire Spell Skills`
 * on a Wand really goes to +5 — which is what a player asking for +5 was shown as "+1".
 *
 * Only rewrites what it can prove: the tiers' rolls must actually VARY (a genuinely fixed mod should
 * keep its number), the representative tier's roll must be a single value, and the text must contain
 * exactly ONE number equal to it in magnitude — magnitude because the sign lives in the words, as
 * `15% reduced` does for a stored -15. Anything else is left alone, which is how
 * `Crossbows/AdditionalAmmo` ("Loads an additional bolt", no number at all) survives untouched.
 *
 * A text that already holds a `#` can still keep a literal beside it: `Adds 1 to # Lightning Damage`, or a
 * Light Radius line above an Accuracy one. Until 2026-12-22 those were skipped, and 61 mods filled the `#` with
 * the wrong line's roll. See `templateBesideRolls`.
 */
export function templateFixedRoll(text, tiers) {
  if (text == null) return text;
  if (text.includes('#')) return templateBesideRolls(text, tiers);
  const rolls = tiers.flatMap((t) => (t.ranges || []).flat());
  if (new Set(rolls).size <= 1) return text; // a mod that really is one value keeps it
  const first = (tiers[0]?.ranges || [])[0];
  if (!first || first[0] !== first[1]) return text;
  const nums = text.match(/-?\d+(?:\.\d+)?/g) || [];
  if (nums.length !== 1 || Math.abs(Number(nums[0])) !== Math.abs(first[0])) return text;
  return text.replace(nums[0], '#');
}

/**
 * The one attribute an Essence of the Infinite's mod gives. poe2db prints every row of it as "+# to Strength,
 * Dexterity or Intelligence"; its family says which (`Dexterity`, `PercentageDexterity`), and the item in the
 * game shows only that. Without this the picker listed two or three rows with the same words.
 */
export function attributeOfFamily(text, family) {
  const attribute = /^(?:Percentage)?(Strength|Dexterity|Intelligence)$/.exec(family ?? '')?.[1];
  return text != null && attribute ? text.replace('Strength, Dexterity or Intelligence', attribute) : text;
}

/**
 * The same repair where the text already has a `#`. The numbers and the `#`s of the text, read left to right,
 * must match the tiers' ranges one for one; then each literal is judged against its own range by the rule
 * above: the first tier rolls exactly that, and the tiers vary. "to fire 2 additional Projectiles" beside
 * one range does not line up, so it is left alone.
 */
function templateBesideRolls(text, tiers) {
  const TOKEN = /#|-?\d+(?:\.\d+)?/g;
  const count = (text.match(TOKEN) || []).length;
  if (tiers.length === 0 || tiers.some((t) => (t.ranges || []).length !== count)) return text;
  let i = -1;
  return text.replace(TOKEN, (token) => {
    i++;
    if (token === '#') return token;
    const [lo, hi] = tiers[0].ranges[i];
    const varies = new Set(tiers.flatMap((t) => t.ranges[i])).size > 1;
    return varies && lo === hi && Math.abs(Number(token)) === Math.abs(lo) ? '#' : token;
  });
}

/**
 * One name per tier. The game names every tier of a rune-pool modifier after the rune ("of the Hunt"), and the
 * engine finds a placed modifier's tier by its name, so a repeated one always read as the WORST tier: gloves holding
 * +2 to Projectile Skills were planned as if they held +1 (TODO 33). A repeated name gets the tier's number, 1 the
 * best, as the app counts them; the app takes it off again where it shows the name (`gameTierName`, tierFit.ts).
 * `tiers` run worst first. Names already unique are left alone.
 */
export function uniqueTierNames(tiers) {
  const seen = new Map();
  for (const t of tiers) seen.set(t.name, (seen.get(t.name) ?? 0) + 1);
  return tiers.map((t, i) => (seen.get(t.name) > 1 ? { ...t, name: `${t.name}, tier ${tiers.length - i}` } : t));
}
