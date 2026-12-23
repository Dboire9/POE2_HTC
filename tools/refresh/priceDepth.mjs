// Market depth and the refresh verdict: which quotes are trusted, and when the hourly price PR is held.
//
// Kept apart from prices.mjs, which fetches on import, so the rules that decide whether the bot merges
// by itself can be tested (priceDepth.test.mjs) rather than only read.

/**
 * Market depth: is a price backed by a market, or by one listing?
 *
 * poe.ninja hands us `volumePrimaryValue` and a 7-day `sparkline` on every line, and until 2026-09-01
 * the refresh read neither — so a price backed by a single trade was trusted exactly as much as the
 * Exalted Orb's. That matters more here than in a price viewer, because **the optimizer RANKS plans by
 * cost**: a thin quote does not merely make a total wrong, it changes which route the app recommends,
 * and the shape tests pass because the shape is fine.
 *
 * **Depth is UNITS TRADED, which is `volumePrimaryValue / primaryValue` — never the raw volume.**
 * That field is denominated in the exchange's primary currency (divine), so it is systematically
 * wrong at both ends: a Transmute costs ~0.0004 div, so thousands of them trade for a tiny divine
 * figure, while a Mirror is huge per unit. Measured 2026-09-01, raw volume called plain Transmute the
 * fourth-THINNEST currency (0.42) and the Mirror the deepest market on the exchange (48,400); by units
 * it is Transmute 2,548/day and Mirror **7**. Reading the raw field ranks liquidity backwards.
 *
 * What that correction shows, on the same day's data:
 *   • Currency the sheet uses is healthy — transmute 2,548, regal 3,384, greater augment 1,536,
 *     annul 5,526, exalted 856,572 units/day.
 *   • Bones the sheet uses are healthy — preserved jawbone 220, rib 347, collarbone 357.
 *   • **Essences are not a market.** Median 2 units/day; 72 of 78 lines under 50; several at literally
 *     zero units still quoting a price, one of them (`essence-of-command`) up 16,567% in a week.
 *     They are also 1,292 of the sheet's 1,312 price keys.
 *
 * So no single quote holds the refresh; only a feed-wide event does. An orb or bone line is deep, so
 * one going thin-and-moving is abnormal — but it is one price, and it KEEPS ITS PREVIOUS VALUE
 * (`keepPreviousIfThin`), the same call the omen path makes with its stored quote. Until 2026-11-18 it
 * held the PR instead, and one thin currency kept ~1,500 good prices off the live site for a week. An
 * individual essence is thin every single day — its market's normal state, not a signal — and is
 * handled at the source by `minEssenceUnits`. A large SHARE of either moving at once is different in
 * kind: that points at the feed rather than at one listing, and does block.
 */
export const DEPTH = {
  /** Units traded per day below which a line has no real market behind it. */
  minUnits: 50,
  /** A 7-day move at or beyond this percent is "unstable". */
  spikePct: 50,
  /**
   * Units/day below which an ESSENCE quote is not evidence and is routed through the inference path
   * instead. Lower than `minUnits` because essences trade in tiny numbers even when real: the feed's
   * median is 2/day. Measured 2026-09-01, depth predicts stability sharply — of the 29 lines under
   * 1 unit/day, 72% had moved over 50% in a week; of the 25 above 10 units/day, 28% had. Under 1 is
   * where a "price" is one person's listing.
   */
  minEssenceUnits: 1,
  /**
   * Hours after the bot FIRST SEES a new league during which its refresh is held, not merged.
   *
   * History: until 2026-12-11 this was `leagueHoldDays: 7`. The changeover DAY was already named as a
   * blocker and that was not enough: the moment its PR merged, `prev.league` was the new league and
   * day 2 sailed through unread, and the first week is when the whole economy reprices (it is when
   * the 2026-09-05 alloy collapse shipped). So the first week of a league was handled by hand.
   *
   * The maintainer's ruling of 2026-12-11 replaced it: the bot runs every hour and may start merging
   * ONE HOUR after it first sees a league. The site says prices are updated about 8 hours after
   * launch (the maintainer's expectation of when a market has depth), and what protects the sheet in
   * between is not the hold but the per-line depth rules below (a thin-and-moving line keeps its
   * previous price; a quarter of them at once holds) and the whole test suite.
   *
   * The hold is still a hold, not a wall: the PR is open, titled REVIEW NEEDED, and one click merges
   * it. The age is measured from `leagueSince`, which the workflow carries from the bot's own open PR
   * branch because a held PR never lands on main (see `leagueSinceFor`).
   */
  leagueHoldHours: 1,
  /**
   * Share of essence lines moving that means a feed-level EVENT rather than the usual churn.
   *
   * Set high on purpose. Half this market swings 50% in a normal week (measured: 51%), so a threshold
   * near that would hold every refresh forever and defeat the point of automating it. The blocker is
   * for a change in KIND — a league rollover, where essentially everything moves at once — not a
   * change in degree, which the untraded-quote filter already handles at the source.
   */
  essenceShareToBlock: 0.9,
  /**
   * Share of the sheet's currency and bone lines thin-and-moving IN ONE RUN that means the feed broke.
   *
   * These lines are deep — hundreds to hundreds of thousands of units a day — so one going thin is a
   * market having a bad week, and keeps its previous price. A quarter of them at once (7 of the 25
   * keys) is not a market: it is poe.ninja serving partial or reset volumes, and every kept price would
   * be a guess about which ones to trust. That needs a human. Strictly MORE than this share blocks.
   */
  thinShareToBlock: 0.25,
};

/**
 * `id -> { units, chg }` for one feed.
 *
 * A line quoting a price at zero volume yields 0 units, which is the honest answer: nothing traded.
 */
export function depthIndex(feedLines) {
  return new Map(feedLines.map((l) => [l.id, {
    units: l.primaryValue ? (l.volumePrimaryValue ?? 0) / l.primaryValue : 0,
    chg: l.sparkline?.totalChange ?? 0,
  }]));
}

/** Lines in `ids` with no real market AND a big recent move. `label` names them in the report. */
export function suspectsIn(index, ids, label) {
  const out = [];
  for (const [name, id] of ids) {
    const d = index.get(id);
    if (!d) continue;
    if (d.units < DEPTH.minUnits && Math.abs(d.chg) >= DEPTH.spikePct) {
      out.push({ label, name, units: d.units, chg: d.chg });
    }
  }
  return out;
}

/**
 * Today's quotes, except that a key in `thin` keeps its PREVIOUS price.
 *
 * This runs BEFORE anything is written, so a thin quote never reaches the sheet; it does not merely
 * get reported afterwards. A key with no usable previous price (absent, or 0) keeps today's quote
 * instead and is named in `unbacked`: a thin price is still a price, while 0 or a deleted key would
 * read as a FREE orb (`stepCost` reads an absent key as 0), and a free anything wins every plan.
 *
 * @param {Record<string, number>} fresh   key -> today's quote
 * @param {Record<string, number> | undefined} prev   key -> the sheet's previous price
 * @param {Set<string>} thin   keys whose line is thin and moving today
 */
/**
 * The previous prices a thin line may fall back to: none on the first run of a new league, whose
 * "previous" is the old economy (the maintainer's ruling, 2026-12-11 — a thin quote of the right market
 * beats a dead league's price). `keepPreviousIfThin` then takes the thin quote and lists it as unbacked.
 */
export function newLeaguePrevious(prev, newLeague) {
  return newLeague ? undefined : prev;
}

export function keepPreviousIfThin(fresh, prev, thin) {
  const prices = {};
  const kept = [];
  const unbacked = [];
  for (const [key, value] of Object.entries(fresh)) {
    const before = prev?.[key];
    if (!thin.has(key)) {
      prices[key] = value;
    } else if (typeof before === 'number' && before > 0) {
      prices[key] = before;
      kept.push(key);
    } else {
      prices[key] = value;
      unbacked.push(key);
    }
  }
  return { prices, kept, unbacked };
}

/** A price that moves by more than this factor between two refreshes waits for the next one to say the same. */
export const JUMP_FACTOR = 10;

/**
 * Hold a price that jumped over ×10 (or under ÷10) since the last sheet, until a second refresh confirms it.
 *
 * One bad quote reaches every player within the hour and stays until the next run; a real move of that size
 * within an hour is rare and costs one hour's delay. `sections` and `prev` are the sheet's price maps by name
 * (`prices`, `bones`, `forgemarks`, `omens`); `pending` is the last sheet's `pendingJumps`, where a held price
 * waits as `section.key`. Confirmed means the new quote is still over the factor, the same way: how far is
 * not compared, since a real jump keeps moving. A key with no previous price has nothing to jump from.
 */
export function holdJumps(sections, prev, pending = {}, factor = JUMP_FACTOR) {
  const out = {};
  const waiting = {};
  const held = [];
  const confirmed = [];
  for (const [name, now] of Object.entries(sections)) {
    out[name] = { ...now };
    for (const [key, value] of Object.entries(now)) {
      const before = prev[name]?.[key];
      if (!(before > 0) || !(value > 0)) continue;
      const jumped = (x) => (x / before > factor ? 1 : x / before < 1 / factor ? -1 : 0);
      if (jumped(value) === 0) continue;
      const id = `${name}.${key}`;
      if (pending[id] !== undefined && jumped(pending[id]) === jumped(value)) { confirmed.push(id); continue; }
      out[name][key] = before;
      waiting[id] = value;
      held.push(id);
    }
  }
  return { sections: out, pending: waiting, held, confirmed };
}

/**
 * Why this refresh must be read by a human before it merges — empty means the bot merges it.
 *
 * Only what a bot cannot judge holds it: a new league, and a feed-wide event. A single thin price
 * does not (it kept its previous value — `keepPreviousIfThin`), and neither do essence keys the feed
 * did not list (they keep theirs in prices.mjs; essences are thin every day by nature).
 *
 * @param {object} a
 * @param {string | undefined} a.prevLeague   the league the previous sheet was built from
 * @param {string} a.league                   the league this run priced
 * @param {string} a.leagueSince              ISO timestamp (or an older date-only value) the bot first saw `league`
 * @param {number} a.leagueAgeHours           hours since `leagueSince` (`leagueAgeHours`)
 * @param {number} a.thinCount                currency + bone lines thin and moving today
 * @param {number} a.thinTotal                currency + bone keys the sheet uses
 * @param {number} a.essShare                 share of essence lines that moved over `spikePct`
 */
export function depthBlockers({ prevLeague, league, leagueSince, leagueAgeHours, thinCount, thinTotal, essShare }) {
  const blockers = [];
  // A new league is the one case worth naming outright rather than inferring from price movement:
  // on its first hours almost nothing has traded, so every price is thin, volatile, or absent.
  //
  // It is an AGE, not an event: `prev.league` becomes the new league the instant a changeover PR
  // merges, so a one-shot check guards the first run and waves through the rest. The age is measured
  // from `leagueSince`, when this bot FIRST SAW the league (poe.ninja's /leagues serves `id` and `name`
  // and nothing else — checked 2026-12-11 — so there is no start date to read). That is a lower bound
  // on the league's age, the safe direction: a missed start holds slightly longer, never shorter.
  if (leagueAgeHours < DEPTH.leagueHoldHours) {
    const hold = `held for the first ${DEPTH.leagueHoldHours} hour${DEPTH.leagueHoldHours === 1 ? '' : 's'} after the bot first saw a league`;
    blockers.push(prevLeague && prevLeague !== league
      ? `LEAGUE CHANGED: ${prevLeague} -> ${league} (first seen ${leagueSince}); ${hold}. Early-league prices are thin and move fast; read the whole diff before merging`
      : `${league} first seen ${leagueSince}; ${hold}`);
  }
  if (thinTotal > 0 && thinCount / thinTotal > DEPTH.thinShareToBlock) {
    blockers.push(`${thinCount} of ${thinTotal} currency/bone lines thin and moving at once (over ${DEPTH.thinShareToBlock * 100}%): the feed looks broken, not the market`);
  }
  if (essShare >= DEPTH.essenceShareToBlock) {
    blockers.push(`${(essShare * 100).toFixed(0)}% of essence lines moved over ${DEPTH.spikePct}%`);
  }
  return blockers;
}

/**
 * Hours since the bot first saw the league. `leagueSince` is an ISO timestamp; a sheet written before
 * 2026-12-11 holds a date-only value, which `Date.parse` reads as midnight UTC. An unreadable value
 * counts as "just now" (0), which holds: the safe reading of "I don't know" is "a human looks".
 */
export function leagueAgeHours(leagueSince, now = Date.now()) {
  const t = Date.parse(leagueSince);
  return Number.isNaN(t) ? 0 : Math.max(0, (now - t) / 3_600_000);
}

/**
 * When the sheet first saw `league`, which is how the hold knows its age.
 *
 * A held PR never lands on `main`, and every run reads main's sheet, so main alone would restart the
 * clock on every run and the hold would never end. The workflow therefore also hands over the sheet on
 * the bot's own open PR branch (`carry`, from `--carry-from`): when main is still on the OLD league and
 * that branch already saw this one, its timestamp is the real one. Order: main's own record, then the
 * branch's, then now. A `carry` for a different league is ignored.
 *
 * @param {object} a
 * @param {string} a.league
 * @param {{ league?: string, leagueSince?: string } | undefined} a.prev    main's sheet
 * @param {{ league?: string, leagueSince?: string } | undefined} a.carry   the bot's open PR branch's sheet
 * @param {string} a.now   ISO timestamp for a league seen for the first time
 */
export function leagueSinceFor({ league, prev, carry, now }) {
  if (prev?.league === league && typeof prev.leagueSince === 'string') return prev.leagueSince;
  if (carry?.league === league && typeof carry.leagueSince === 'string') return carry.leagueSince;
  return now;
}

/** Words that make a league id permanent (Standard, Hardcore, Early Access) or a variant of one. */
const PERMANENT_WORDS = new Set(['standard', 'hardcore', 'hc', 'ssf', 'ruthless', 'solo', 'early', 'access']);

/**
 * Is this league id one of the permanent economies or a variant of one? poe.ninja's /leagues serves
 * only `id` and `name` (checked 2026-12-11: no start date, no "temporary" flag), so the test has to be
 * the name: every word of it is a permanent-league word ("Standard", "HC Standard", "Hardcore SSF",
 * "Early Access"). A temporary league has a name of its own ("Forbidden Rites").
 */
export function isPermanentLeague(id) {
  const words = String(id).toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return words.length > 0 && words.every((w) => PERMANENT_WORDS.has(w));
}

/**
 * The current temporary challenge league: the first non-permanent entry of /leagues. None means the
 * game is between leagues, and the sheet must not follow Standard (a different, far thinner market).
 */
export function challengeLeague(leagues) {
  return leagues.find((l) => l?.id && !isPermanentLeague(l.id))?.id;
}

/** Whether a new sheet says what the last one did, the time it was made apart: then it must not be written. */
export const nothingMoved = (out, prev) =>
  JSON.stringify({ ...out, updated: prev.updated, updatedAt: prev.updatedAt }) === JSON.stringify(prev);
