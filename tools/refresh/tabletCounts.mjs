// Weights of the suffixes only one tablet rolls, read off how many Rare tablets were listed for sale with each
// (data/tablets/trade-counts.json: totals read by hand, and why each step is there). Pure: no files, no network.
//
// A listed Rare tablet holds two suffixes, drawn one after the other and never two of one family, so a total is
// not quite proportional to a weight: a common suffix cannot land twice. `holds` is the exact chance a tablet
// holds each, and the fit finds the weights whose chances match the totals.

/**
 * The chance that a tablet's two suffixes include each one. `weights` by id, `families` by id (a Set each);
 * `taken` is the family of the prefix the search was narrowed by, which no suffix beside it can share.
 */
export function holds(weights, families, taken = new Set()) {
  const clash = (a, b) => [...a].some((f) => b.has(f));
  const ids = Object.keys(weights).filter((id) => !clash(families[id], taken));
  const total = ids.reduce((n, id) => n + weights[id], 0);
  const rest = Object.fromEntries(ids.map((j) => [j, total - ids.reduce((n, k) => n + (clash(families[k], families[j]) ? weights[k] : 0), 0)]));
  return Object.fromEntries(ids.map((i) => [i, weights[i] / total + ids.reduce((n, j) => (
    clash(families[i], families[j]) ? n : n + (weights[j] / total) * (weights[i] / rest[j])), 0)]));
}

const sum = (ids, of) => ids.reduce((n, id) => n + of(id), 0);

/** Listings per tablet that holds a shared suffix: what turns a chance into a total on this tablet. */
const scaleOf = (matched, chance, shared) => sum(shared, (id) => matched[id]) / sum(shared, (id) => chance[id]);

/**
 * How many times as often a tablet's OWN suffixes are listed as shared ones that roll as often: read on a tablet
 * whose own suffixes were rolled and counted, so both sides of the comparison are known.
 */
export function ownListedMore({ matched, shared, own, weights, families, taken }) {
  const chance = holds(weights, families, taken);
  return sum(own, (id) => matched[id]) / sum(own, (id) => chance[id]) / scaleOf(matched, chance, shared);
}

/** The weights of a tablet's own suffixes, rounded to 10. `known` holds the weight of every other suffix it rolls. */
export function fitOwnWeights({ matched, shared, own, known, families, taken, listedMore }) {
  const weights = { ...known, ...Object.fromEntries(own.map((id) => [id, 500])) };
  for (let i = 0; i < 500; i++) {
    const chance = holds(weights, families, taken);
    const scale = scaleOf(matched, chance, shared);
    let moved = 0;
    for (const id of own) {
      const by = matched[id] / (chance[id] * scale * listedMore);
      weights[id] *= by;
      moved = Math.max(moved, Math.abs(by - 1));
    }
    if (moved < 1e-9) return Object.fromEntries(own.map((id) => [id, Math.round(weights[id] / 10) * 10]));
  }
  throw new Error('the listed totals fit no set of weights');
}
