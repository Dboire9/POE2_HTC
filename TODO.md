# Backlog

Ordered by value. Update this file in the same commit that closes an item — see `.claude/skills/ship`.

Last reviewed: 2026-09-01 — sections 7–17 are that review; see the note above them.

**Next up, in this order (2026-12-30):**

1. An Amulet whose plan opens on an Orb of Annulment that can take a modifier to keep — item 63.
2. Release 1.9: everything under `[Unreleased]` in `docs/CHANGELOG.md`, a tag on `main`, and a short Discord message. Goes out with later work.
3. ~~Any TWO elemental resistances — item 53~~ — done 2026-12-31.

**On hold until the maintainer says so:** Bloodvials — item 54.

---

## 1. ~~Pin down the desecrated spawn weight~~ — DONE 2026-08-24, SUPERSEDED 2026-12-26 (item 43)

**Measured in game.** 40 bones on an empty Rare `Helmets_dex_int`. A bone offers three modifiers, so
120 were shown, **22 of them carved** — 18.3% per draw. `scripts/desecrate-weight.mts` inverts that to
a maximum likelihood of **2,512**, plausible range **1,995–3,981**. `DESECRATED_ASSUMED_WEIGHT` moved
**1000 → 2500**, data rebuilt, docs/validation.md D4 rewritten.

The old 1000 predicted 7.6% per draw against 18.3% observed — not merely imprecise, outside the
interval. What it changed, held Rare with three ordinary targets:

| base | at 1,000 | at 2,500 | bone excluded |
|---|---|---|---|
| Wands | 2,181 ex | **2,494 ex** | 4,074 ex |
| Body_Armours_str | 1,359 ex | **1,396 ex** | 2,968 ex |

A heavier carved pool makes a bone *worse* at fishing for ordinary mods, so those crafts got dearer —
a bone is still clearly worth playing (39% off on Wands, 53% on Body Armour), just less of a bargain
than the app used to claim.

**Count MODIFIERS, not offers.** The sample was first recorded as "22 of 40 offers held a carved mod",
fitted at 3,981 and shipped at 4,000 before the reporter corrected it. The offer reading overstates the
weight by ~50% — "at least one of three" is a far higher bar than "one draw" — and modifiers are the
better statistic anyway, 3N Bernoulli trials against N for the same bones. The script now takes
modifier counts, says so in its usage, and carries the warning.

**What this did NOT settle:** one base is not every base. The measurement fixes a single GLOBAL
constant from `Helmets_dex_int` alone, so a per-category weight would be invisible to it.
`PriceBasisNote` keeps its caveat and `assumedOdds` still flags an unomened Desecration. A second
sample on a weapon would test it — same command, different base.

**The three-draw model, by contrast, IS corroborated.** The observer saw several offers holding two
carved mods and none holding three; at the fitted weight the model predicts 3.3 two-carved offers in 40
and a 78% chance of seeing no three-carved offer at all. That is independent of the headline rate the
fit consumed, so it checks the shape rather than restating the input — and it held under both readings
of the sample, which is why the misread was a wrong number rather than a wrong model.

## 2. Loose ends from putting rarity in the MDP

Done 2026-08-23: the true-cost model handles Normal and Magic starts, so the Lab tab has a policy
route and an honest cost. What that left open:

- ~~**The MDP has no Essence action**~~ — **DONE 2026-08-28.** A regular Essence is now an action on
  the Magic rung beside the Regal: forces its mod, converts Magic → Rare, removes nothing, P=1. Both
  planners buy the same level by construction (`clamp(minTierIndex)`), which a test pins. See
  docs/validation.md, and note the shared level-pricing limitation recorded there.
- **The step planner still cannot express filler — except for a Perfect Essence** (2026-09-18: a
  THROWAWAY step rolls anything for the essence to eat; see CLAUDE.md and docs/validation.md). The
  Desecration-from-white case below is still open. Interesting consequence: the MDP *can* — it rolls
  whatever lands and desecrates — so a lone desecrated target from white is feasible in one model and
  not the other. **Traced 2026-08-28 and the copy is FINE**: `FrontierView`'s empty-state says "Nothing
  this search tried worked … the craft may still be possible by a route the planner doesn't explore",
  which claims no impossibility and names no wrong cause. It could be *more* helpful — it could point
  at the policy graph, which does explore that route — but that is an improvement, not a correction,
  and it is not a copy-audit defect. Left alone deliberately.
- ~~**A lone essence target still throws in the LINEAR planner**~~ — **DONE 2026-08-29.**
  `frontierOrReason` in `solve.ts` mirrors `markovOrReason`, so the step planner declining a shape no
  longer removes the model's answer beside it. The planner's own sentence reaches the reader through
  `EngineResult.reason`. Teaching the linear planner to roll filler is still not done, and is still a
  step-vocabulary change rather than a bug.
- **Suite time.** Lab tests now run an MDP; keep an eye on it. (2026-08-23: `searchEffort.test.ts`
  was buying a 6-target from-white MDP to assert the STEP planner's orb depth — 209s and 134s for
  numbers it never read. It now calls `optimize` directly and keeps one `runSolve` case for the
  wiring. Full suite back to 23s.)

## 3. ~~Value iteration is still the whole cost of a from-white solve~~ — LARGELY CLOSED 2026-08-26

Partly addressed 2026-08-24: the stopping rule is scale-aware now (a thousandth of the craft's cheapest
action, not a flat 1e-9), worth a measured **1.77x** — interleaved, three reps, non-overlapping. Error
1.0e-3 relative and one-directional, so the number overstates a craft's cost and never flatters it.
See docs/validation.md for that and for three things tried and rejected on measurement (goal-first
sweep ordering, now re-tested against sweep COUNTS and closed for good; dropping the free restart's
zero-cost self-loop; a seed repair that repaired nothing).

**AND AGAIN, later on 2026-08-27 — with evaluation fixed, the SEED became the whole cost.** Phase B
fell to 1-2%; phase A (plain VI, computing the optimal push-forward value) is 92-98%.

`heuristicPolicy` + `evaluateClosedForm` replace it with a guessed proper policy — built, tested, and
left **opt-in (`heuristicSeed`) rather than default**, because it loses on the crafts that hurt:

| craft | states | two-phase | seeded | |
|---|---|---|---|---|
| 3 tgt T1 | 250 | 2.0s | **0.6s** | 3.22x faster |
| 4 tgt T2 | 312 | 4.5s | 4.1s | 1.09x |
| 5 tgt T2 | 1,166 | 34.4s | 28.0s | 1.23x |
| 6 tgt T2 | 3,963 | **264s** | 445s | **1.7x SLOWER**, both reps |

Skipping phase A starts policy iteration from a worse policy: small crafts converge in ≤20 rounds and
win, the big one needs enough extra rounds to lose badly. **A single before/after run said the big
craft was unaffected — it was not.** Only interleaved reps on a machine with a documented ~40% spread
showed it, which is the third time that spread has produced a wrong conclusion in this file.

**DONE 2026-12-25: the guess is the default, and no switch was needed.** The lever measured here in August and not built (solve each
strongly connected group of the plan's chain directly) was built, since sweeping had become 86% of a five-modifier Amulet's solve. A round then
costs milliseconds, the extra rounds stop mattering, and phase A is the slow part. Engineering notes, "The MDP solver"; validation.md,
"Loops solved outright".

**CLOSED FURTHER 2026-08-27 — the remaining cost was policy EVALUATION, and it is now closed form.**
Measured first: on hard crafts 99.6-99.8% of the time is the `solve` phase (the standing "VI is ~11%
of the work" note holds only for easy ones), and it is not the state count — 312 states took 83s, a
quarter-second per state. Varying only `tolerance` spanned 74.4s → 0.8s with the answer moving
4,753 → 35,417, so evaluation precision WAS the cost and could not simply be relaxed.

`evaluateClosedForm` solves the renewal instead of iterating it — `V(start) = c/(1−q)` over the
restart-absorbing chain, where restart states are terminal and are 98% of the lattice:

| craft | before | after |
|---|---|---|
| 3 targets T1 | 60.1s | **2.3s** |
| 4 targets T2 | 74.4s | **4.8s** |
| 6 targets T2 (5,300 states) | ~1,000s → ceiling | **292s, `bound: 'exact'`** |

Agreement with both iterated PI and VI within tolerance, plus the 100k-run MC cross-check.

**CLOSED 2026-08-26 by policy iteration, which this section correctly named as the only lever left.**
PI keeps the argmin VI throws away each sweep and alternates evaluate/improve, ending on a CERTIFICATE
— the policy stopped changing, so it is optimal — rather than a residual tolerance. Shipped as the
`Exhaustive` preset. Measured against VI at a 240s budget:

| craft | VI | PI |
|---|---|---|
| 2p+1s T1 | ceiling ≤14,588.62 | **exact 10,661.00** — VI was 37% high |
| 3p+1s T1 | ceiling ≤117,120.20 | **exact 93,204.10** — VI was 26% high |
| 3p+2s T1 | ceiling ≤466,194.87 | ceiling ≤391,689.89 — 16% tighter |

Where both converge they agree to **1e-6** (the licence for the swap) and PI runs **2-3.5x faster**.
End to end through `runSolve` on a 3-target T1 from white: Patient 138s, Exhaustive 73s, both 10,658.21.

Two things this did NOT close. The very hardest crafts still do not settle inside a preset's clock, so
the ceiling copy stays. And PI being faster everywhere makes it arguably the right DEFAULT — it is not,
only because `standard` is documented to reproduce the pre-setting behaviour exactly, and that promise
was judged worth more than the speedup. Revisit if that promise ever stops mattering.

**RESOLVED 2026-08-28 — it stopped mattering, and the measurement is what settled it.** Every preset
runs policy iteration now. Over 18 realistic crafts and 108 solves PI did not lose a single cell and
produced a ceiling ZERO times; at Patient's full 300s VI still returned a ceiling on 7 of 8 hard crafts
(up to 2.45x high) where PI was exact on 8 of 8. The promise survives where it was actually tested —
the orb search — and the MDP half changed deliberately, every move toward the exact answer. The ceiling
copy stays anyway: a truncated PI still yields `bound: 'upper'`, and `wand-6-T2` at Standard still
returns no number at all. See docs/validation.md.

Also closed here, from TODO 5: **`maxIters` is on the ladder** as `EffortLimits.maxSweeps`. It was a
hardcoded 100,000 the setting could not reach, so raising effort on a sweep-bound craft did nothing at
all — which is what a user reported, in exactly those words.

**What remains, re-measured 2026-08-24 on the path the LAB ACTUALLY RUNS.** Every earlier figure in
this section was taken with `markovFromItem(..., { restartCost: 0 })` or, worse, with
`optimizeItemMarkov` and no `restartCost` at all — which silently solves a *different and far easier*
problem, because without a restart action there is no phase B, and phase B is ~20x phase A. Anything
timed that way is the seed, not the solve. **Always pass `restartCost` when timing a from-white craft.**

From white `Body_Armours_str`, six targets, `restartCost: 0`:

| craft | phase A | phase B | wall | result |
|---|---|---|---|---|
| 6 targets, no tier floor | — | — | **61 s** | converged, exact |
| 6 targets, all T1 | 16,415 | **exhausted at maxIters=100,000** | **1,035 s** | `bound: 'upper'`, E=206,016 ex |

**The binding constraint on the hard craft is the sweep cap, not the clock.** That kills the obvious
fix: a higher effort preset was drafted and dropped, because more wall clock buys that craft nothing —
it stops at 100,000 sweeps whatever the clock says.

**And raising `maxIters` is not the fix either — measured, not assumed.** Tracing phase B's residual
every 2,000 sweeps on that craft gives the decay rate directly, so the remaining distance is arithmetic
rather than guesswork:

| sweeps | residual | per-sweep decay |
|---|---|---|
| 0 | 7.94e+2 | — |
| 40,000 | 8.84e-1 | 9.60e-6 |
| 70,000 | 6.69e-1 | 8.94e-6 |
| 98,000 | 5.31e-1 | 8.14e-6 |
| target | 7.39e-5 (`tol`) | |

Extrapolating that rate to `tol` needs **~1.0-1.1 MILLION more sweeps** — about **2.6-2.8 hours** at the
measured 9.14 ms/sweep, on a machine faster than a browser. And it is a FLOOR, not an estimate: the
decay rate is itself still degrading (9.60e-6 → 8.14e-6 between 40k and 98k), so the true figure is
worse. An eleven-fold cap raise for a multi-hour wait is not a setting anyone would choose.

**A free lower bound from the same residuals was then tried, and it does not work.** RETRACTED: an
earlier version of this note claimed the geometric tail put the true cost in [140,769, 206,016] ex,
"at most 32% high". That figure came from the method below and should not be relied on.

The idea was that value iteration's residual shrinks geometrically, so two samples give a decay rate
and the descent still to come sums to a closed form — turning "≤ x" into a range for nothing, without
the third VI phase dropped earlier. Two attempts, both rejected on measurement:

1. **Extrapolating `delta`, the max residual.** Wrong quantity: it is the max over the WHOLE lattice,
   so V(start) can be settled while a far corner still moves. On a 3-target Wand cut at 3,000 sweeps
   the ceiling was 2% high and the projection was 17% LOW — worse than the number it was improving.
2. **Extrapolating V(start)'s own fall**, sampled 2,000 sweeps apart. Better, and dramatic where the
   ceiling is bad (4-target Wand at 6,000 sweeps: ceiling 893 against a true 425, projection 395). But
   it is not sound: at 5,000 sweeps the range came out **[695.87, 1193.70] against a truth of 425.43**
   — it missed, and in the direction that tells a player a craft costs at least 696 when it costs 425.

The reason is structural and shows in the trace above: the decay rate is **not constant**, it creeps
toward 1 as the solve grinds (9.60e-6 → 8.14e-6 between 40k and 98k sweeps). Any geometric fit
therefore UNDERSTATES the remaining descent, and fitting it early — while the decay is still fast —
understates it worst. No amount of guarding fixes a fit whose error is one-directional against the
claim being made.

So a genuine lower bound still requires computing one: 0-init VI with restart, climbing from below,
which is the third phase that was costed and dropped. The ceiling stays a ceiling.

What the effort presets DO still cover is everything short of that: a 6-target craft with no tier floor
lands at 61 s, inside Thorough. The unconverged case is the tier-maxed end of the range, where the
honest ceiling may simply be the right answer — E=206,016 ex says "astronomically expensive" perfectly
well, and no player needs its third digit. Worth deciding deliberately rather than by default.

**Where the time actually goes, measured 2026-08-24 in sweeps rather than seconds** (deterministic, so
it survives the ~40% wall-clock spread that has already produced two opposite conclusions from noise):
phase B costs **20x phase A**. From-white Wand at 4 targets, 1,225 sweeps to seed against 24,838 to
solve; at 3 targets, 783 against 4,417. Phase A is the same problem minus one action, so the restart
action is where the whole cost sits — and it is not the zero-cost self-loop at the start state, which
was tested and changes the sweep count by exactly nothing (see docs/validation.md).

The likely reason, and the shape of the fix: with a free base, **98% of states choose restart** and so
share one value, V(start) — measured on a converged 3-target solve (1,015 of 1,041 policy states), and
stable at every sweep budget, so it is the true optimum and not a truncation artifact. Value iteration
is grinding a lattice whose answer is very nearly a single scalar, circulating it one edge per sweep.
**Policy iteration** solves each policy's linear system outright and should need a handful of rounds
where this needs 24,838 sweeps — and it is now the ONLY lever left for the tier-maxed craft, since that
one is sweep-capped and no setting the user can reach will change it. That is the next lever — bigger than prioritised sweeping (a worklist
skipping states whose successors have not moved), which is the fallback if policy iteration is too
much surgery. Measure either one in sweeps first, seconds second.

**CLOSED FOR GOOD 2026-08-28 — both remaining levers named above are dead, on measurement.**

*Policy iteration for phase A* cannot work: `evaluateClosedForm` is fast only because restart states are
absorbing and are 98% of the lattice, and phase A has no restart — so every phase-A policy plays forward
everywhere, which is the chain `heuristicPolicy`'s own comment records burning 5,000,000 sweeps and the
whole deadline. Evaluation there degenerates into the problem being solved.

*Prioritised sweeping* needs the residual to be LOCALISED, and it is not. Instrumenting phase A to count
states moving by more than `tol` per sweep: 99.8% of N at sweep 1 and still 99.2% at the halfway point on
a 4-target Wand (1,238 sweeps); 99.6% throughout on a 3-target Body Armour; 99.6% → 99.4% on a held Wand.
The count collapses only in the final two or three sweeps. A worklist would re-enqueue nearly everything
every round and pay predecessor bookkeeping for it. The same run found ZERO actions touching an
Infinity-pinned state, closing a third candidate too.

**What DID pay was the other axis — per-state work, which nothing had ever attacked.** 23-31% of the
actions the solver evaluates are exact duplicates of a cheaper sibling (a vacuous side omen, a strength
whose floor excludes nothing, a boss whose pool is the whole legal pool, a redundant Omen of Light).
`pusher` in `markovActions.ts` folds them at the push choke point: **1.18-1.51x** interleaved over six
crafts and 60 runs, with every craft returning exactly one `(cost, bound)` fold on and off. See
docs/validation.md.

Cheaper things to try first, both unmeasured:

- The `1000` divisor is a knee found on two crafts, not a law. Worth re-checking on a from-ITEM craft,
  where there is no phase B and the error lands differently.
- `maxIters` is 100,000 and irrelevant on crafts that converge in tens — but a craft that hits it burns
  the whole budget before the deadline check can stop it. A cheaper cap, or checking the clock more
  often than every 32 sweeps, may matter more than it looks.

## 4. ~~A Magic item can only be opened with a Regal — there is no Augment step~~ — DONE 2026-09-01

`fromItem.ts`'s openers now cover the whole add chain from a Magic start: Regal, Augmentation, and
Augmentation-then-Regal. An Augmentation fills a Magic item's second slot and leaves it Magic, drawing
from one side's pool where a Regal draws from both — likelier, and dearer for it (0.2699 against
0.1977).

**This section's stated reason was wrong on both halves.** It said "for a 2-mod target an Augmentation
(0.27ex) would be cheaper than a Regal": it is not, on this sheet. And the test pinning the gap used a
two-PREFIX target, which a Magic item cannot hold — so on that craft the Regal is required by a game
rule and no Augmentation could have helped. The gap was real; the example demonstrated something else.

**The rest of this section was STALE, and is now closed too.** It said "the MDP does not model a Magic
START as a distinct node", blocked on "the state key has no rarity" and "`stateLabel` would render
both identically". Both describe a design superseded when rarity entered the state: the key ends in a
rarity code (`0:0:0:0:0:1` for Magic against `:2` for Rare), and no `stateLabel` exists anywhere in the
repo. Verified 2026-09-01 — a Magic start solves exactly, over 397 states spanning the `magic` and
`rare` rungs, at 1,552.19 ex against the Rare item's 1,426.68.

The note survived a rewrite of this section because it was copied rather than checked. It is pinned by
tests now (`markovFromItem.test.ts`, "a Magic start is modelled, not approximated") rather than
described, which is the difference that would have caught it.

## 5. ~~The from-item step planner never varies orb strength~~ — DONE 2026-09-01

Closed by decomposing the axis rather than throttling it. `applyStep` reads only
`currency`/`remove`/`add`/`adds`/`essenceTier`, so orb strength and omens move a step's price and odds
and nothing else — the item trajectory is fixed by the SKELETON. That makes
`planExpectedCost` separable over the suffix product, and a backward DP (`leverDp.ts`) finds every
Pareto-optimal assignment exactly, subsuming `withOmenVariants`'s `2^k` power set on the way.
**3.3–3.5x faster on the big crafts while searching 192x more assignments**; up to **322x** better
success per attempt. Full measurement in `docs/validation.md`.

The throttle this section proposed would have been worse than slow: at the default `maxPlans` it picks
`strongest-only` on every craft big enough to need it, and that rung **drops base strength entirely**,
deleting the cheap end of the frontier rather than widening the search.

Three things came out of it that are NOT done:

### 5a. ~~`legalOrbTiers` suppresses the orb axis for any-tier targets~~ — DONE 2026-09-01

Fixed by 5b, which deleted `legalOrbTiers` outright. The from-white planner reported
`currencyDepth: 'full'` — rendered as "tried every orb strength" — on any-tier crafts where it had
tried exactly one, because `legalOrbTiers` read `tiers[minTierIndex].ilvl` (about 1 for an any-tier
target), found every strength floor above it, and returned `['base']`. A Greater orb is legal there: a
better tier still satisfies "any tier or better".

Measured consequence on live crafts: the cheapest plan for a 2-target any-tier craft fell **10.57 →
4.29 ex** and the surest rose **2.4x**. The reason it gets CHEAPER is worth remembering — on the live
sheet a Greater Transmute costs *less* than a plain one (0.1333 against 0.1775), so the stronger orb
was often strictly better and the search would not look at it.

### 5b. ~~Adopt the lever DP in the from-white planner~~ — DONE 2026-09-01

`paretoForOneCraft` now enumerates skeletons and hands them to `searchSkeletons`. **19-66x faster** on
tiered crafts, with cheaper plans where the old throttle had bitten (a 6-target T1 craft's cheapest
fell from 42.7 billion ex to 2.47 billion). Deleted: `orbAssignments`, `reduceOrbTiers`,
`legalOrbTiers`, `strengthUsable`, `ORB_TIERS`, `ADD_CURRENCIES`, `withOmenVariants`, the
`estimate`/depth ternary, and `maxPlans` from the effort ladder — 113 lines out of `optimize.ts`.

Both blockers named here turned out to be non-issues in practice: `essenceTier` stays resolved once per
craft by `cheapestEssenceLevel` and is part of the skeleton, and the alchemy openers simply became
extra skeletons.

What is still open, and is now the only orb-strength gap left:

- **`CurrencyDepth` has one reachable value.** Every planner reports `full`, so the badge always says
  "tried every orb strength" and `DEPTH_RANK`'s merge is a fold over a constant. The type is kept for
  now because deleting it touches `engineTypes`, `engineMap`, `FrontierView` and the alternatives
  merge; it is dead weight rather than a lie, so it is not urgent.

### 5c. ~~`planCostCdf` is 86% of a from-item alternatives run~~ — DONE 2026-09-01

Fixed by screening before settling: bracket every frontier plan cheaply, and skip the full sweep for
any whose ceiling sits below a rival's settled floor. **3.4-3.7x** on 3-target crafts, 1.8x on
4-target, with byte-identical rows. `bestByBudget` (`alternatives.ts`) owns the rule.

**The diagnosis in the first draft of this entry was wrong and is worth recording as such.** It said
`exactQuantum` fails on the live sheet because the prices are not commensurable at ≤6 dp. Measured:
it succeeds, returning **0.001 at d=3**. What actually happens is that `budget / quantum` is then
**5,000,000 cells** at a 5,000 ex budget — 25x over `DEFAULT_COST_CELLS` — so `exact` is false because
of the CAP, not because of the prices. Two different bugs with the same symptom, and only one of them
was real.

The obvious follow-on — just lower `DEFAULT_COST_CELLS` — was also measured, and it does not work.
The bracket has to be narrow enough that `fmtPct(lower)` and `fmtPct(upper)` render the SAME string,
or the panel shows a range like "1.2%-1.3%" instead of a number. On live plans:

| cells | bracket width | renders as |
|---|---|---|
| 200,000 | 3e-6 to 4e-5 | one number |
| 50,000 | 2e-5 to 1.6e-4 | a range on some rows |
| 20,000 | 5e-5 to 3.9e-4 | a range on some rows |
| 2,000 | 5e-4 to 2.3e-2 | a wide range |

So 200,000 is well chosen for the number the app prints; the waste was never the cell count, it was
running the full sweep on plans that could not win. Left open: whether a coarser-but-still-exact
quantum exists for this sheet, which would make the settle cheap as well as rare.

### 5d. ~~The MDP models Chaos at base strength only~~ — BUILT, MEASURED, REVERTED 2026-09-01

`markovActions.ts` has `{ currency: 'chaos' }` with no `strength`, where exalt/transmute/augment/regal
all carry one. The axis was added — `McAction`, `pricedStepOf`, `chaosOutcomes` taking a floor,
`strengthsFor('chaos')`, plus the `costConsistency` pairs and the exclusion keys — and then reverted on
the measurement.

Interleaved, medians of 3, six crafts (2 and 3 targets, any/T3/T1, two held junk mods):

| craft | axis off | axis on | | answer |
|---|---|---|---|---|
| 3 tgt T1 | 1,778 ms | 2,690 ms | **0.66x** | identical, 164,682.69 exact |
| 3 tgt T3 | 689 ms | 961 ms | 0.72x | identical, 28,377.16 exact |
| 3 tgt any | 131 ms | 182 ms | 0.72x | identical, 2,684.76 exact |
| 2 tgt T1 | 213 ms | 289 ms | 0.74x | identical, 19,362.79 exact |
| 2 tgt any | 39 ms | 47 ms | 0.83x | identical, 904.15 exact |

**1.2-1.5x the solve time, zero change to any answer.** The MDP is the app's slowest component and its
headline number, so slower means more crafts return a ceiling instead of an exact cost at a given
effort — a real loss, traded for a benefit that measured exactly zero.

The prices say why: a Greater Chaos is 2.95x the price of a plain one for at most ~2.6x the odds, and a
Perfect is 61.6x for at most ~4.5x. The model was paying to prove what the sheet already implies.

**Revisit if the prices move**, since it is the prices and not the mechanics that decide it — the axis
is mechanically correct and the engine has always honoured it. Two things make that cheap: the pricing
half already shipped (`currencyKey` handles `chaos_greater`/`chaos_perfect`), and `costConsistency.test.ts`
carries the reasoning beside the pair that would need adding back.

Two useful findings survive the revert. The exclusion test had to grow `chaos_greater`/`chaos_perfect`
to keep passing — a reminder that a strength axis is also an exclusion surface, and that "exclude
chaos" stops meaning "exclude every chaos" the moment one exists. And `pusher` folds only IDENTICAL
distributions, so it could not absorb strengths that differ in distribution but lose on price; a
dominance rule over distributions would be the principled fix, and there is no cheap one.

## 6. Startup: what measurement left on the table

Done: `mods.json` warm-start, immutable cache headers, dead UI kit removed. What the bundle
visualiser (`ANALYZE=1 npm run build`) showed, as a share of the 108.7 kB gzip bundle:

| share | package |
|---|---|
| 51% | react-dom |
| 21% | app source |
| 8.8% | tailwind-merge |
| 6.9% | sonner |
| 6.9% | @sentry/* (all three packages combined) |

(Per-module gzip sums overcount, since each is compressed alone — read these as shares, not bytes.)

Two things worth a look, neither obviously worth it:

- ~~**tailwind-merge at 8.8%**~~ — **AUDITED 2026-09-01, KEEP IT.** `cn()` has exactly three call
  sites (`badge.tsx`, `button.tsx`, `PolicyGraph.tsx`), and **two of them depend on conflict
  resolution**, so `clsx` alone would not do:
  - `<Badge variant="outline" className="border-amber-500/60 …">` — the "stopped early" badge. The
    outline variant supplies `border-input`; both are border-COLOUR utilities.
  - `<Badge className="text-[10px]">` — against the base's `text-xs`. Both are font sizes.

  "Order the classes correctly" is not a fix: both members of each pair land in the stylesheet at the
  same specificity, so the winner is decided by TAILWIND'S output order, not by the `class` attribute.
  Dropping the loser is the only reliable way to make the caller's intent win. `src/lib/utils.test.ts`
  pins this with the real class strings, so the audit does not need re-running and a swap fails the
  suite.
- **react-dom is half the bundle** and irreducible without changing framework. Not worth it.

**CORRECTED 2026-08-26 — the Sentry row above was measured on a build with Sentry compiled OUT.**
The original note read: "Sentry was the hypothesis going in and the measurement killed it: ~6.9%
across all three packages, Session Replay not in the bundle at all. Lazy-loading it would buy almost
nothing." Every part of that was an artifact. With no `VITE_SENTRY_DSN` at build time, Vite inlines
`undefined`, the guard in `sentry.ts` is provably true and Rollup deletes the entire `init` — so the
visualiser was measuring the leftovers of `Sentry.ErrorBoundary`, not Sentry.

Re-measured with a DSN set, the real figures are the opposite of that conclusion:

| build | entry chunk (gzip) |
|---|---|
| no DSN (what was measured) | 116 kB |
| DSN set, static import | **202 kB** — +74% |
| DSN set, dynamic import (now) | **111 kB**, Sentry in its own 158 kB chunk |

So lazy-loading bought ~90 kB gzip off the critical path, and Session Replay *was* in the bundle once
the DSN existed. Done 2026-08-26. **The lesson generalises: measure a bundle in the configuration it
actually ships in.** A feature gated on a build-time env var is invisible to the visualiser unless
that var is set.

---

---

# Review of 2026-09-01 — where the project stands, and what to do next

> Written by Claude Fable 5.1 after a full pass over the repo, the docs, the data pipeline, CI, and the
> deployed site, for Claude Opus 5 (or anyone) to execute from in later sessions. Each section is meant
> to be self-contained: what to do, WHY it matters more than the alternatives, how to verify it, and what
> NOT to do while there. Where a claim rests on a measurement it is stated with the number; where it
> rests on judgement it says so.
>
> **The one-line verdict: the engine has outrun the product around it.** The solver is exact, fast, and
> unusually honest about what it does not know. The README describes a Windows installer removed in
> August, the user guide explains a Java beam search that no longer exists, and no automated test has
> loaded the app in a real browser. The last 120 commits went almost entirely into the engine. The next
> week should go almost entirely into everything else — not because the engine work was wrong, but
> because it is done, and the surface a player touches first has been drifting for a month.
>
> Sections 7–9 are a day of work in total and should come before anything else. 10–12 are real product
> gaps of a few days each. 13–16 are larger and worth planning rather than starting. 17 records what was
> considered and deliberately rejected, so it is not re-proposed.
>
> **Update 2026-09-01, same day: 7, 8 and 9 are DONE.** Their sections are kept in full rather than
> deleted, because each records why the work was scoped the way it was and what NOT to do next time —
> see the closing note under each. **§10 (Playwright smoke tests) is now the first open item**, and it
> is where the verdict above still bites: nothing that ships has been seen in a browser by anything
> but a person.

---

## 7. ~~The public docs describe a retired app~~ — DONE 2026-09-01

**What is wrong.** `README.md` and `docs/USER_GUIDE.md` describe the application as it was in July: an
Electron desktop app with a Windows installer, an auto-updater, and a Java beam-search backend. All of
that is gone. A player who finds the project on GitHub — which is how most players will find it — reads
about a different app than the one at poe2htc.com, and the first thing they are told to do (download an
`.exe`) is impossible.

The specific lines, so the fix is a checklist rather than a hunt:

**`README.md`**
- Line 9 — the Platform badge says `Windows | Linux`. The app is a web page. Drop the badge or make it
  say "Web".
- Lines 69–82 — the entire **Desktop Application** section: "Download the installer", the `.exe`
  filename, the code-signing warning, "The installer includes everything you need!". Delete it. The
  Linux/macOS subsection that follows is really "run from source" and should be titled that.
- Line 199 — `[x] Auto-update system`. Removed with Electron on 2026-08-22. Delete.
- Line 200 — `[x] Multi-platform support (Windows, Linux)`. Same. Delete.
- Line 205 — `[ ] Add crafting cost estimation` is on the roadmap as NOT DONE. It is the headline
  feature: the MDP's true expected cost, the Pareto frontier's expected cost, live poe.ninja prices.
  Move it to Completed, and say what it actually is.
- The Features list (lines 56–61) does not mention the MDP at all — the one thing no other PoE2 tool
  does. "True expected cost from an optimal policy that recovers in place after a bad roll" belongs
  at the top of that list, not absent from it.
- The Known Issues line ("Some rare edge cases with essence combinations may not be fully optimized")
  is vague to the point of meaninglessness. Either name the real known limits — the step planner
  cannot express "roll filler and remove it"; the desecrated spawn weight is measured from 40 bones —
  or link to `docs/copy-audit.md`, which is the honest inventory.

**`docs/USER_GUIDE.md`** — this one is worse, because it describes the retired ALGORITHM, and a reader
who trusts it will misunderstand every number the app shows them:
- Lines 19–20 — the installer again.
- Line 34 — `http://localhost:5173` as "first launch". That is the dev server.
- Line 233 — "Click the **Start Simulation** button". There is no simulation; the engine is analytic.
  The button says Compute.
- Lines 241–245 — "Explores millions of possible crafting sequences … Returns the top 10-20 most
  efficient paths". This describes the Java beam search. The current engine evaluates plans exactly
  and returns a Pareto frontier — the whole point of `docs/ALGORITHM.md`, which the guide contradicts.
- Line 251 and 425 — "lower the threshold in settings". There is no threshold setting. There is a
  Search-effort preset, and it does the opposite of what "threshold" implies.
- Line 274 — "Expected Transmutes: ~4.2 million". Costs are in exalt-equivalents on a unit ladder,
  from a live price sheet. The guide never mentions prices at all.
- Lines 353–360 — "Dextral Omen: Removes 1 suffix when used with essence". That is not what a Dextral
  omen does in this app or in the game as modelled here (Dextral Exaltation constrains an Exalt to the
  suffix side; Dextral Annulment constrains an Annulment; Dextral Crystallisation constrains a Perfect
  Essence's removal). A player following this tip would buy the wrong omen.
- Lines 456, 462 — "Server error", "Restart the application". There is no server and no application
  to restart.
- The guide never mentions: the Item tab, the true expected cost, the policy graph, "≥ x" / "≤ x"
  bounds, Search effort, currency exclusions, share links, or the price basis note. That is most of the
  product.

**Why this outranks every engine item.** The engine's rigour is invisible if the front door says
something false. And this project's standing rule — never state something about the game or the
planner that has not been traced — is being broken by its own README, which is the most-read text it
has.

**How to do it.** Rewrite rather than patch. The USER_GUIDE in particular should be rebuilt from the
current UI: Lab tab (from white), Item tab (from what you hold), what each panel means, what the bound
markers mean, what Search effort trades. Screenshots are the maintainer's to take (they need a browser); the
text can be written from the components. Keep `docs/ALGORITHM.md` as the technical companion — it IS
current, and is the model for how the others should read. Delete `docs/DOWNLOAD.md` or leave it as the
one-line "nothing to download" it already is.

**Verify.** `grep -nE "Electron|installer|\.exe|auto-update|Start Simulation|threshold|beam|Java"
README.md docs/USER_GUIDE.md` returns nothing. Every feature the app has is named in the README's
Features list. The roadmap contains nothing that already ships.

**Do not** touch `docs/ABOUT.md`'s past-tense history of the Java era — that is deliberate and accurate
(see CLAUDE.md, "Java-retirement doc debt"). The problem is present-tense claims, not history.

**DONE 2026-09-01** (`b47e38a`). Both files rewritten rather than patched. The `grep` in *Verify*
returns only past-tense Java mentions, which are deliberate. Three claims written from the components
turned out to be wrong about the components and were corrected before landing: the exclusions control
is labelled **"Currency I don't have"** and ticking members NARROWS the exclusion rather than widening
it; **Copy link carries neither Search effort nor currency exclusions** (both are localStorage, and the
guide now explains why that split is right — they describe your machine and your stash, not the craft);
and **Report a problem builds a copyable block**, it does not file an issue. Screenshots are still
absent and still the maintainer's to take. `docs/DOWNLOAD.md` was already accurate and was left alone.
---

## 8. ~~Prices should refresh themselves~~ — DONE 2026-09-01

**What is wrong.** `data/patches/0.5.0/prices.json` was last updated 2026-08-22 — ten days before this
review. poe.ninja confirms "Runes of Aldur" is still the live league, so the data is not WRONG, but a
PoE economy moves: early in a league the chaos-to-exalt ratio can shift 2x in a week, and this optimizer
ranks plans by cost, so a stale relative price changes WHICH route it recommends, not just the total on
it (CLAUDE.md, "Prices"). The refresh (`npm run update-prices`) exists, works, and depends on someone
remembering.

**How to do it.** A GitHub Actions workflow on a weekly `schedule` (plus `workflow_dispatch`) that runs
`node tools/refresh/prices.mjs`, and if `prices.json` changed, opens a pull request with the script's
own console output as the body — it already prints every price that moved and by what factor, which is
exactly the review a human wants to see. Use a bot-created PR rather than a direct push so a bad feed
(poe.ninja down, a renamed currency id) cannot silently ship; CI runs on the PR and `priceResolution.test.ts`
plus `costConsistency.test.ts` guard the shape.

Concretely:
- `.github/workflows/refresh-prices.yml`, `permissions: contents: write, pull-requests: write`, on
  `schedule: cron '0 6 * * 1'` (Monday 06:00 UTC) and `workflow_dispatch`.
- Steps: checkout, setup-node 20, `npm ci`, `node tools/refresh/prices.mjs`, then
  `peter-evans/create-pull-request` (or `gh pr create` with a diff check) with the captured stdout as
  body and a fixed branch name so re-runs update one PR rather than piling up.
- The script already defaults `--league` to the first entry of poe.ninja's `/leagues` endpoint
  (`prices.mjs:181`), so a league change needs no code change — but it means the bot will silently
  switch leagues the week a new one starts, and the first PR after a league launch will show every
  price moving 5–50x. That is correct behaviour and the PR body will make it obvious; just do not
  auto-merge.

**Two things to preserve.** `omenQuotes` are hand-transcribed (poe.ninja has no omen endpoint —
`type=Omens` returns byte-identical output to an invalid type; see CLAUDE.md "Prices") and the script
already warns when they are over 30 days old. The PR body should carry that warning prominently, since
it is the one part of the refresh a bot cannot do. And `caveat` must stay a complete sentence
(`PriceBasisNote` renders it) — the script already ensures this; the test `priceResolution.test.ts`
should be checked to pin it if it does not.

**Verify.** Run the workflow by hand via `workflow_dispatch`; a PR appears with a diff confined to
`prices.json` and a body listing the moved prices. Merge it; the live site's `PriceBasisNote` shows the
new `updated` date.

**Do not** fetch prices at runtime from the browser. poe.ninja sends no CORS header and their docs ask
clients not to call the API directly; the committed-snapshot design is right (the header comment in
`prices.mjs` explains it). Automate the snapshot, do not replace it.

**DONE 2026-09-01** (`3d8bc5e`). `.github/workflows/refresh-prices.yml`, **daily at 06:00 UTC** plus
`workflow_dispatch`. (The plan above said weekly; daily was chosen on 2026-09-01 after costing it. One
run is FOUR poe.ninja requests — `/leagues` plus three overviews — from one runner, so daily moves 4
requests where the committed-snapshot design already saves thousands: a player never calls poe.ninja at
all, which is the thing they actually ask for. It is self-throttling on the review side too: no price
movement means no PR, and the fixed branch means daily refreshes ONE PR rather than stacking seven,
with the diff always against the default branch so a reviewer reads "since the last merge".) A dry run while writing it found **18 prices already moved** since the 2026-08-22
sheet, so the premise was live rather than theoretical. Three departures from the plan above, each for
a reason worth keeping: (1) the shape tests run in the REFRESH JOB, not on the PR — a PR opened with
the built-in `GITHUB_TOKEN` does not trigger workflows, so "CI will catch it on the PR" would have
opened a PR nothing had checked, and doing it this way needs no PAT; (2) `gh pr create` rather than
`peter-evans/create-pull-request` — `gh` is already on the runner, and this repo runs CodeQL, so adding
a third-party action to touch the file the whole cost model rests on is a poor trade for twenty lines;
(3) the dispatch input reaches bash through `env`, never `${{ }}` inline, which would be a script
injection.

**First scheduled run, 2026-09-02: it FAILED, at its own guard, and the cause is worth keeping.**
`priceResolution.test.ts` asserted `amulet / wand > 10` — the spread between the jewellery bone and
the weapon bone. Every assertion about RESOLUTION passed (each base charges its own bone); the ratio
came back 6.82 because the market moved, and held an otherwise-good refresh. A magnitude pinned from a
market snapshot is harmless in an ordinary test and actively wrong inside the gate the automation
depends on, because freezing that file is not an option — it IS the guard. The file now splits: live
assertions state what the CODE does (this base resolves to that bone), frozen ones state why it was
worth doing (the bones span 10x). Mutation-checked — a flat-bone regression still turns three tests
red. The same treatment was applied to the Greater-essence spread assertion, which was the next one
due to fail.

**Two things to know before the first run.** `gh pr create` under the built-in token needs
**Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests"**, which is
OFF by default — without it every step runs and the last one fails. And the re-run lookup must ask for
OPEN pull requests only (`gh pr list --head … --state open`): `gh pr view "$branch"` prefers an open PR
but FALLS BACK to a merged one, so the week after the first refresh was merged it would have taken the
edit path, retitled the merged PR, and never opened another — the automation stopping after exactly one
use, silently. Caught on re-reading, before the workflow had ever run. The omenQuotes staleness warning is lifted into a GitHub warning callout at the top of the
PR body, and the body says not to auto-merge and why.
---

## 9. ~~A linter, and manifest hygiene~~ — DONE 2026-09-01

**What is wrong.** There is no ESLint (or Biome, or anything) — only `.editorconfig`. `tsc` catches type
errors and nothing else: not unused imports, not accidental `any` in tests, not `console.log` left in
source, not inconsistent import ordering. With 114 of the last 120 commits AI-assisted, the drift that
lint catches is exactly the drift this codebase will accumulate — today's work removed unused imports
by hand after each edit because nothing else would have.

Also: `@testing-library/dom` is in `dependencies` rather than `devDependencies` (`package.json:30`).
Harmless — Vite tree-shakes it — but it is a sign the manifest has not been read in a while, and it
makes `npm audit --omit=dev` lie about the production surface.

**How to do it.**
- `npm i -D eslint typescript-eslint @eslint/js eslint-plugin-react-hooks` and a flat
  `eslint.config.js` using `tseslint.configs.strictTypeChecked` for `packages/**` and
  `recommendedTypeChecked` for `src/**` (the packages already run under stricter tsconfigs; lint
  should match). Enable `react-hooks/rules-of-hooks` and `exhaustive-deps` for `src/`.
- Add `"lint": "eslint ."` to scripts and a **Lint** step to `.github/workflows/ci.yml` after the
  type-checks. Also to `.claude/skills/ship` so the local verify chain matches CI.
- Move `@testing-library/dom` to `devDependencies`. Check nothing else is misplaced while there:
  `class-variance-authority`, `clsx` and `tailwind-merge` are in devDependencies but are runtime
  imports (one source file each) — that only works because Vite bundles them; it is wrong by
  convention and will confuse the next person who reads the manifest. Either move them or add a
  one-line comment saying why. And `lucide-react` is in devDependencies and **imported by nothing**
  (verified 2026-09-01: zero non-test files) — remove it, and let the lint's unused-import rule be
  what catches the next one.
- Expect a first run to flag real things. Fix them in a separate commit from the config, so the config
  commit is reviewable on its own.

**Verify.** `npm run lint` is green locally and in CI. `npm audit --omit=dev` reports the actual
production dependency set.

**Do not** add Prettier in the same pass. The codebase has a consistent hand style (the long doc
comments, the wrapped conditionals); reformatting 20,000 lines in one commit destroys `git blame` for
every file at once. If formatting is wanted later, do it file-by-file as files are touched.

**DONE 2026-09-01** (`c3b3cde` config + manifest, then the fixes). `npm run lint` is green, in CI
after the type-checks, and in the ship skill.

**The first run paid for the install immediately, in a way worth recording.** It reported 157
"unnecessary" non-null assertions in `src/` — unnecessary only because the ROOT tsconfig lacked
`noUncheckedIndexedAccess`. The code had always written `arr[0]!` as though the flag were on, matching
the packages. So the root project was a notch looser than the code assumed: paying the stricter
setting's cost without its protection. Turning it on cost **zero** errors and dropped the finding count
274 → 85. `exactOptionalPropertyTypes` is the remaining gap (8 errors, all React prop spreading) and is
NOT done — a good small follow-up.

**Do not clear findings with a blanket `--fix`.** It produced two wrong changes here. It deleted the
parameter defaults from the `StateEncoder` returned by `encoderFor` (`markovSymmetry.ts`) — `keepClass`
calls that with four arguments, so keys would have become `…:undefined:undefined`, stopped matching
`encodeState`, and disabled symmetry reduction **silently** rather than failing. And it stripped `mod!`
from `shipped-pools.test.ts`, which the engine's stricter tsconfig requires (`expect(x).toBeDefined()`
is not a type predicate). Both are now pinned with a disable comment carrying the reason.

Beyond the config, the fixes were real: 13 dead imports and variables removed; 7 `eslint-disable`
comments for `import/first`, a rule this repo never had a plugin for, deleted; `Response.json()`'s
`any` named at the boundary (`ModsFile` / `BasesFile` / `PricesFile`) so a data refresh that changed a
shape would now fail the type-check; `new Array(N)` given its element type in the MDP's three hot
allocations; two async click handlers made explicitly fire-and-forget; and `useField`'s setter wrapped
in `useCallback` — it was a fresh closure every render, which made it a **lying dependency**: any
caller that listed it, as `exhaustive-deps` asks, would re-run its effect on every render, and the
effects holding it are the ones that load the engine. Memoising is unconditionally safe there because
the closure captures nothing render-scoped; it reads `getWorkspace()` live by design.

Manifest: `lucide-react` removed (imported by nothing), `@testing-library/dom` moved to
devDependencies, `class-variance-authority`/`clsx`/`tailwind-merge` moved to dependencies where their
runtime imports say they belong, and a pre-existing high-severity `browserslist` advisory fixed.
`npm audit --omit=dev` now reports zero. Prettier was **not** added, per the note above.
---

## 10. ~~Browser smoke tests~~ — DONE 2026-09-02

**What is wrong.** 1,262 tests, all under jsdom. Zero run in a real browser. `docs/validation.md`'s
"Still deferred" says it in its own words: *"Nothing shipped since 2026-08-21 has been seen in a
browser."* jsdom has no layout engine, no Web Worker, no real `fetch`, no CSP enforcement, and cannot
tell you whether the 3.1 MB `mods.json` preload actually fires. The whole class of bug that ships as
"the page loads but nothing happens" is invisible to this suite, and on 2026-09-01 the numbers the Lab
tab shows changed by orders of magnitude (a 6-target T1 craft went 42.7bn → 2.47bn ex) with nothing
but jsdom confirming the panel still renders them.

**How to do it.** Playwright, not Cypress (it drives Chromium/Firefox/WebKit from one runner and has
first-class Worker support). Five tests, no more to start:

1. **Cold load.** Navigate to `/`, wait for the base picker to be enabled. Assert no console errors and
   no CSP violations (`page.on('console')`, `page.on('pageerror')`). This alone catches a broken
   preload, a bad CSP header, or a Worker that fails to construct.
2. **Lab compute.** Pick Wands, add one prefix and one suffix at any tier, click Compute, wait for the
   frontier to show a row with a cost. Assert the "checked N plans" line renders a number > 0 and the
   true-expected-cost panel shows a value. This is the whole product working end to end in the Worker.
3. **Item compute.** Item tab, build a Rare with one mod, target one more, Compute, assert a policy
   graph or route renders.
4. **Share link round-trip.** Build a workspace, click Share, navigate to the copied URL in a fresh
   context, assert the same targets are restored.
5. **Mobile viewport.** Test 2 again at 390×844. Assert the mod columns stacked (the
   `flex-col sm:flex-row` fix from 2026-08-22 has never been verified by anything) and nothing overflows
   horizontally (`document.documentElement.scrollWidth <= window.innerWidth`).

Run against `vite preview` of a production build, not the dev server — the dev server has no CSP
header and different chunking, so it would pass where production fails. In CI, add it as a job after
Build that installs Playwright's Chromium only (`npx playwright install chromium --with-deps`) to keep
it under two minutes.

**Verify.** All five green in CI. Then break something deliberately — remove `worker-src 'self'` from
`vercel.json`'s CSP — and confirm test 1 or 2 goes red. If neither does, the tests are not testing what
they claim. (The CSP lives in `vercel.json`, which `vite preview` does not read; the smoke suite should
serve `dist/` behind a tiny static server that sets the same headers — or read them from `vercel.json`
so they cannot drift.)

**Do not** try to assert on specific cost values. They change with the price sheet and with every
solver improvement; the smoke suite asserts that a number APPEARS, not what it is. Correctness of the
number is the unit suite's job, and it does that well.

**DONE 2026-09-02.** All five as specified, green, in CI after Build (Chromium only). `npm run test:e2e`.

**The verification step's own mutation does not work, and that is worth knowing before someone repeats
it.** This section says to remove `worker-src 'self'` and confirm a test goes red. Removing it breaks
NOTHING — `worker-src` falls back through `child-src` to `script-src 'self'`, which is present — so the
app kept solving and only the literal header assertion failed, which is a tautology, not coverage. The
mutation that actually proves the suite works is `worker-src 'none'`: that forbids the solver outright
and takes **four of the five** tests down, three of them behaviourally (the compute never renders and
times out at 60s). Done, and the suite passes again with the CSP restored.

**The harness needed two fixes the plan could not have predicted, both found by running it.** The
parenthetical about serving `dist/` behind a header-faithful server was right and is done —
`e2e/serve-dist.mjs` READS the headers out of `vercel.json` so they cannot drift. But (1) a naive SPA
fallback served `index.html` for any missing path, so a request for a missing `.js` came back as HTML
and Chromium's MIME refusal appeared as a console error in the very test that asserts there are none;
it now 404s anything with an extension, like a real static host. And (2) Vercel Analytics fetches
`/_vercel/insights/script.js`, which the PLATFORM serves and a local `dist/` does not have — so the
server stubs it. Filtering that error out in the test was the alternative and is worse: an exception
list is where a real error eventually hides.

**Selectors, for whoever extends this.** The Lab adds a target with an `Add …` button; the Item tab
adds one from a `<select>` labelled "Add a target mod", and its `Add …` buttons build the item you
HOLD. An unscoped `.first()` hits the wrong one and leaves `Compute plan` disabled on "Pick at least
one target mod above" — a failure that looks like a broken button and is really a mis-aimed click.

Deliberately NOT done, per the section's own instruction: no assertion anywhere on a cost VALUE. With
the price sheet now refreshing daily (hourly since 2026-12-11) that would have been a guaranteed false red — which is exactly
what broke the refresh automation on its first run (see 8).

---

## 11. ~~Belts~~ — DONE 2026-09-02

**What is wrong.** The shipped data has 41 bases across 19 categories and **no belts**, a core rare
slot every player crafts. The README roadmap has had "Belt item type support" open for months. Also
absent: Charms and Jewels (Jewels are arguably out of scope — different crafting model — but Charms are
ordinary rares).

**Why it is cheaper than it looks.** The upstream data is already on disk. `tools/refresh/cache/
repoe_base_items.json` contains **20 belt bases** (and 9 jewels). They are missing from the app
because `CATEGORY_CLASS` in `tools/refresh/refresh.mjs` (line 38) and `apply_pools.mjs` (line 64) —
the maps from our category names to RePoE item classes — simply do not have a `Belts: 'Belts'` entry.
Nothing filters belts out; they were never mapped in.

**How to do it.**
- Add `Belts: 'Belts'` to both `CATEGORY_CLASS` maps. Check whether belts count as "Jewellery" for the
  boss-omen rule (`bossOmenAllowed` in `packages/engine/src/probability.ts` — the omens read "Weapon or
  Jewellery"; CLAUDE.md lists amulets/rings/belts as the collarbone group, so belts ARE jewellery for
  desecration and the collarbone applies).
- Belts need a poe2db class page cached under `tools/refresh/cache/poe2db/` for spawn weights
  (`run.sh` says pages are "fetched once; re-fetch by deleting them"). Fetch `https://poe2db.tw/us/Belts`
  the same way the others were.
- Run `./tools/refresh/run.sh`, inspect `docs/refresh-0.5.0-diff.md`, and check `shipped-pools.test.ts`
  and `dataIntegrity.test.ts` still pass — they pin pool shapes and will say if a belt base came out
  malformed.
- Cross-check ONE belt's weights against craftofexile.com the way Wands/Rings/Amulets were
  (`scripts/coe-verify.mts`), and record the result in `docs/validation.md`. Belts have a small pool;
  it is a quick check.
- Then do Charms the same way if the RePoE dump has them (`grep -i charm` the cache).

**Verify.** Belts appear in `BaseSelect`; a two-mod belt craft computes on both tabs; the CoE
cross-check matches; the 41 → 61 base count is reflected wherever it is asserted (`grep -rn "41"
packages/engine/src/*.test.ts` to find any pinned count).

**Do not** add Jewels in the same pass. Jewels have no prefix/suffix cap of 3+3, cannot be Regal'd
the same way, and have their own mod pool structure. They would need their own validation, and
possibly their own `perSideCap`. Separate item, if ever.

**DONE 2026-09-02.** 41 bases → 42. Belts plan on both models: the step planner returns a 3-row
frontier (transmute → augment) and the MDP returns `bound: 'exact'` at 7.99ex on a 2-mod craft.

**ONE belt base, not 20, and that is what the data says.** All 20 share a byte-identical craftable
pool — 166 mods, the same `mod → tier → ilvl` map across all three tag groups. They differ only in
`drop_level` and in their IMPLICIT, which is fixed on the base rather than rolled, so nothing this app
models can touch it. Twenty rows would be twenty identical crafts, four of them sharing the name
"Runemastered Heavy Belt". This matches how Amulets and Rings already ship; only the armour slots
carry several bases, because there Str/Dex/Int genuinely changes the pool.

**Three corrections to the plan above, each of which would have cost time.**

1. **THREE category maps, not two.** `apply_weights.mjs` has its own copy, and missing it fails
   silently in the worst way: the pipeline completes, belts appear, and one line mid-log —
   `bases with NO poe2db page: Belts->undefined` — is the only sign that every belt weight defaulted.
   Coverage went 97.9% → 100.0% once it was added.
2. **Adding the map entry alone does nothing**, because `refresh.mjs:159` iterates
   `baseline.items` — the 0.5 Java baseline, which has no belts. But the loop reads only
   `id`/`name`/`category` (pools are rebuilt from RePoE), so the baseline is a ROSTER: `EXTRA_BASES`
   extends it without editing the frozen differential anchor.
3. **`BONE_BY_CATEGORY` had no `Belts` entry** despite its comment reading "Amulet, Ring or Belt".
   The fallthrough is `?? 'rib'`, so a belt would have been charged the armour bone (0.41ex against
   the collarbone's 4.69ex, ~11x under) and — since `bossOmenAllowed` is "not rib" — silently refused
   boss omens the game allows. Fixed. A comment is not a mapping.

`pickVariant` needed no change: `runeforged`, `not_for_sale` and `demigods` were already in
`SPECIALIZER`, and those are exactly the three tags separating the belt groups, so it picked
`[belt,default]` unaided.

`dataIntegrity`'s family/side ratchet caught two new violations, both instances of patterns already
baselined rather than anything new — `Desecrated_Thorns` / `_2` spanning sides (the
`CompanionDamage on Bows` shape) and a desecrated/perfect-essence pair on opposite sides. Baselined
with that reasoning recorded.

**STILL OUTSTANDING: the CoE cross-check.** Craft of Exile is client-rendered and the harness
(`scripts/coe-verify.mts`) takes hand-entered numbers, so this one needs a browser and is the maintainer's,
like the screenshots. The weight table is in `docs/validation.md` ready to compare. Internal
consistency is a good sign meanwhile: Chaos Resistance sits at 250 against 1000 for each elemental
resist, the same ~1:4 ratio Rings shows (1500 against 8000).

**Charms and Jewels are NOT done, and charms are less trivial than this section assumed.** Charms are
in the dump (13 bases, one shared pool, 4 prefix + 5 suffix families) but are tagged
`utility_flask,flask,default` — flasks — and this model assumes the 3-prefix/3-suffix rare
(`perSideCap` is keyed by RARITY, with no category axis). Whether that cap holds for a charm is
untraced, so adding them would be asserting a mechanic rather than reading one.

---

## 12. ~~Omen of Whittling~~ — DONE AND LIVE 2026-09-02

**The mechanic** (poe2db, `https://poe2db.tw/us/Omen_of_Whittling`, traced 2026-09-02): *"While this item
is active in your inventory your next **Chaos Orb** will remove the **lowest level** modifier"*, internal
id **`OmenOnChaosLowestLevelMod`**. It changes only the REMOVAL half of a Chaos Orb (the add half is
untouched), and it is the slam loop's tool: Chaos away the junk you rolled, keep what you have.

- **A Chaos omen, not an Annulment one.** The first draft of this item specified it on the Orb of
  Annulment, from memory; building that would have modelled a mechanic the game does not have.
- **Lowest LEVEL, not lowest tier.** Tier numbers are per mod and not comparable across mods — a T5 of a
  five-tier mod is its worst roll, a T5 of a ten-tier mod is mid-range — so "lowest tier" has no meaning
  on an item carrying both. Item level is the one scale the whole item shares, and every tier carries
  its `ilvl`.
- **It does not know what you call junk.** If a target is the lowest-level mod on the item, Whittling
  removes it. A model that "removes the lowest junk" would flatter every plan that uses it.

**Lesson kept:** an omen's wording is traced before it is specified, never recalled.

**The prerequisite was real and is DONE.** `addMod` placed every mid-plan add at `tierIndex 0` — the
LOWEST ilvl a mod has — whatever the step's `minTierIndex` said, so every mod a plan added would have
tied for "lowest level" and Whittling would have modelled removing whatever was added last. It now
places at `minTierIndex`, which is the worst tier that still satisfies the target and therefore the
conservative reading: a lower placed level makes a mod MORE likely to be whittled, so the walk can
never flatter a plan. Pinned by a test written to fail first, before the omen went in. A
Desecration keeps tier 0 — a bone offers what it offers and the step carries no tier target.

**What shipped**: `ChaosOmen` + `lowestLevelMods` + `chaosRemovalProbability` in the engine, the omen
on `PlanStep`'s chaos variant, `OmenofWhittling` in `stepOmenIds`, a price-gated lever in `levers.ts`,
and the label in `engineMap`. Hand-computed tests cover unique-lowest (P=1), not-lowest (P=0), the
no-omen uniform case, ties, a fractured mod (never whittled, and its exclusion moves the "lowest"),
and the flow through `chaosProbability` (exactly 3x on a 3-mod item, since only the removal factor
moves).

**It was dormant at first, deliberately.** `OmenofWhittling` was not in `omenQuotes`, and `stepCost`
charged 0 for a missing key — an ungated Whittling would have come back FREE and dominated every chaos
step it touched. `withOmen` therefore gates on the omen having a price, mirroring how the strengths are
gated, so it lit up on its own the day the quote landed.

**IT IS LIVE.** The blocker was believed to be the price, and that belief was wrong too: **poe.ninja
does serve omens, under `type=Ritual`** — omens are Ritual content in PoE2. `type=Omens` really is an
invalid type and the Omens page really is client-rendered, so the note in CLAUDE.md was half right;
nobody had tried the other name. Whittling prices at **~4,700ex** (11.7 divine, 839 traded a day), and
all 13 previously hand-transcribed omens now refresh daily too. See docs/validation.md.

Whittling has its own row in "Currency I don't have", and **nothing is excluded by default**, Whittling
included. It was briefly default-excluded, with a pinned on/off toggle beside Search effort; both went,
since the optimizer ranks plans BY cost and already declines an omen that does not pay. Why, in
`src/lib/currencyPrefs.ts` beside the exclusion defaults.

**Still outstanding: the TIE rule.** Where several mods share the lowest level the game's choice is
untraced; uniform among the tied is modelled, matching every other pick-among-equals here, and
recorded in `docs/validation.md` as an assumption rather than a rule.

**The MDP half** is 12b below, done 2026-12-26.

### 12d. ~~"A missing price means UNAVAILABLE, not free"~~ — DONE 2026-11-10

**Re-landed** as `stepIsPriced` / `stepAvailable` in `cost.ts`, asked by `leverOptions` and by the MDP's
`push`; the boss omens are gated with everything else. The two-carved goal below turned out to be a
DISPLAY problem — the goal box is drawn from the first finished state in the lattice, and that was an
unreachable item holding both carved mods — so `goalKeys` now excludes states with two carved targets.
Fixtures that wanted a free orb price it at 0. No answer moved on the live sheet (engineering-notes,
Prices). The history:

**The idea, and it is right.** `stepCost` reads `prices.currency[key] ?? 0`, so a key the sheet does
not carry reads as FREE and dominates every frontier it can reach. An orb nobody has quoted is
*unavailable*, not free. Both planners already gate a few cases by hand — orb strengths in `levers.ts`
and `markovActions.ts`, the side omens, Whittling — each remembering separately, and
**`markovActions`' BOSS omens were never gated at all**, which CLAUDE.md has listed as a known hole.

**The implementation is small and was working**: `stepIsPriced(prices, step)` + `stepAvailable(prices,
policy, step)` in `cost.ts`, derived from the same `currencyKey` / `stepOmenIds` descriptor that prices
the step, replacing the three ad-hoc gates and closing the boss-omen hole. There are exactly two
call sites — `levers.ts`'s `allowsStep` check and `markovActions`' `allowsAction`.

**Why it was reverted.** It surfaced that many synthetic test fixtures rely on unpriced currencies
being free — which CLAUDE.md already forbids ("price every currency the policy might reach") — and 12
of the 14 resulting failures were exactly that, fixed by completing the fixtures. But **two were not**:

1. `markovEssenceDesecrate.test.ts` prices a Crystallisation omen at literally `0` to mean "free, so it
   dominates". Under the new rule 0 means unpriced, so that has to become a negligible non-zero price.
   Fine, and arguably clearer — a zero price is not a market state.
2. **`never finishes on an item holding two carved mods` fails, and it is RIGHT to.** That test guards
   a game rule via the desecration slot relaxation. Closing the boss-omen hole removes free actions,
   the policy re-routes, and a two-carved GOAL state (`3:0:0:0:0:2`, present `[["DP1"],["DS2"]]`)
   appears in the node set. Isolated: it appears with `omens: {}` and with the original fixture, so it
   is the gate, not the fixture edits.

**The finding is the valuable part.** That state was ALWAYS in the lattice — the test passed only
because the policy never walked through it. So the invariant it claims to protect ("the finished item
never carries two carved mods") is not enforced by the state space; it was true of one path. Any change
that re-routes the policy can expose it, and this one did.

**Do this before re-landing the gate**: work out whether `goalKeys` / the slot relaxation should
exclude two-carved states outright, or whether the action space should. Then the gate is a small,
mechanical re-apply — the diff is described above and the fixture work is understood.

### 12b. ~~The MDP cannot play Whittling~~ — DONE 2026-12-26, by level bands

A first attempt averaged over levels, failed its replay by up to 279% and shipped off (2026-11-22). The average cost now plays the omen in a second pass
that remembers the level band of each unwanted modifier. How and why: docs/engineering-notes.md ("The MDP solver"); numbers: docs/validation.md, "The Omen of
Whittling by level bands".

**Still open:**

- A whittle on a Forgemarked item.
- *Check my method* compares without the omen: its rules have no word for a level.
- Crafts too big for the first pass gain nothing, since the second starts from it. The Bow below is one.
- Six of 38 players' crafts say "Whittling not tried" at Standard. Laying out the banded states is most of the time (`whittledLattice`), and it is spread thin: no one hot spot.

**A real craft that shows the size of it (2026-12-26, Fubgun, [video](https://www.youtube.com/watch?v=2XCNx-nGk_o)).** A Bow with its flat Physical fractured at tier 1,
then tier 1 Physical %, hybrid Physical, +4 Projectile, Surpassing arrows, Attack Speed and Critical Hit Chance, with Serle's Triumph. On screen: about 4,800 Chaos Orbs, about 100 Greater
Chaos Orbs with Whittling, and 30-odd Omens of Light with bones and Echoes. At our prices that is roughly 470,000 ex, and he was lucky on the whittles; at the averages he quotes, roughly
750,000. The average cost says "at most 27,796,301 ex" at Standard, and there is no step list. Both sums are read off a transcript: an order of size, not a measurement.

How he plays it, which is what a fix has to be able to say:

- Chaos Orbs until the rarest modifier (1 in 3,900 on our weights; the solver plays this part the same way: 48,117 ex, 3,565 Chaos Orbs).
- Then fill the **other** side with modifiers of a high level (78 and up), so that the lowest level on the item is always the one to replace.
- Whittle with a Greater Chaos Orb. A wanted modifier of level 81 or 82 is then never the lowest and cannot be lost; two of the same level are a coin toss.
- An unwanted modifier from a bone is whittled off too, which costs less than an Omen of Light.

The level bands say exactly this ("is every kept modifier above every unwanted one"). What stops this Bow is its size, before any whittle.

### 12c. A chaos step's `constrainTo` is inert, and now traceably so — NEW, TIER 3

`PlanStep`'s chaos variant carries `constrainTo`, `addOpts` feeds it to the exalt half, and
`stepOmenIds` charges nothing for it — a free omen if anything ever emitted one. Nothing does, so it
stays latent, and the 2026-09-01 design review left it alone for lack of evidence that a chaos side
omen exists at all.

It does, and it is **not this field**. The two traced chaos side-omens are **Sinistral Erasure** and
**Dextral Erasure** — *"your next Chaos Orb will remove only prefix/suffix modifiers"* — and they
constrain what the orb **REMOVES**, whereas `constrainTo` here tunes what it **ADDS**. Different
mechanics sharing a word. So do NOT close this hole by pricing `constrainTo` as Erasure; either delete
the field, or model the Erasure omens properly as a removal constraint (the chaos analogue of
Sinistral/Dextral Annulment, which `annulProbability` already does). `stepOmenIds` now carries that
warning at the call site.

**Planned in §27** (ladder planner), phases 0–1. **Phase 0 done 2026-12-10:** the Erasure omens are traced, priced by the bot and modelled in `chaosRemovalProbability` / `stepOmenIds` (`omen: 'sinistral' | 'dextral' | 'whittling-sinistral' | 'whittling-dextral'`); the step planners and the MDP play them since 2026-12-30.

---

## 13. ~~Split `mods.json` into solver data and display data~~ — DONE DIFFERENTLY 2026-09-02

**The split was not the fix, and it was not available either.** Both halves of this entry's premise
were wrong. `tiers[].ranges` is read by `valueRatio` (`alternatives.ts`) and `text` by `engineMap`,
which runs INSIDE the worker — so "fields the Worker never reads" named two fields it reads. And the
238 kB gzip figure was off the wrong compressor: Vercel serves brotli, and poe2htc.com returns
137,701 bytes, reproduced exactly at brotli q3 / lgwin 19.

**What is actually unread is dead, not display.** `group`, `field`, `categories` and `tiers[].stats`
are read by no code at all. Dropping them and minifying takes the asset to **65,013 wire bytes
(−52.8%)** and `JSON.parse` from **6.15 ms → 3.32 ms** — against **74,015** for the two-file split,
which loses because it duplicates the id column and gives brotli two smaller corpora. One file beats
two, so there is no second fetch and no interval where the picker shows mod ids.

Shipped: `Mod`/`Tier` now declare only what the app reads (so a stripped field is a compile error),
`shipMods.ts` projects the file onto that contract, and `vite.config.ts` applies it to the emitted
asset — hashing the bytes it writes rather than the repo's copy, which Rollup does not do by default.
Full measurement, including the cache hazard that found, in docs/validation.md ("Shipping the patch
data: the split loses to the strip").

**Still open from the original entry, and worth doing on its own merits:** nothing here made the
Worker start earlier. It starts when `loadEngine()` resolves, which still waits on all three files.
Whether that is worth splitting for is now a much smaller question than it was — the whole patch
payload is 85,599 bytes.

---


## 14. Omen of Greater Exaltation — STEP PLANNERS DONE 2026-09-02, MDP OPEN

**Both step planners now search it** (`doubleExalt.ts`, `greaterExaltProbability`). Traced to poe2db
(`OmenOnExaltAddTwoMods`), hand-computed and Monte-Carlo validated, priced as an Exalted Orb plus an
omen surcharge, excludable, and measured: a 6-target T1 Wand craft falls 4.04e9 → 2.35e9 ex (−42%),
and a held-item craft gains a surer route (1.997% → 2.266% per attempt) at ~2x the planner's time.
Full numbers in docs/validation.md ("Omen of Greater Exaltation, in the step planners").

### 14a. The MDP cannot play it — BUILT, MEASURED, REVERTED 2026-09-02

Built as `{ currency: 'greater-exalt', strength }`, its distribution composed from `addOutcomes` twice
(the way `chaosOutcomes` composes a removal with an add — so family exclusion and the per-side cap
carry across for free and cannot drift from the single-draw version). Instrumented, it was genuinely
offered **1,519 times per solve**. Interleaved over six crafts: **1.08–1.42x slower, every expected
cost identical to eight figures, `bound: exact` both ways, and the policy never played it once.**
Reverted, exactly as the Chaos strength axis was (§5d).

**Do not rebuild it without a price change, because the reason it loses is structural.** The omened
orb's distribution IS "exalt, then exalt" in this model, so

    Q(s, GE@T) − Q(s, exalt@T) = c_omen − c_orb(T) + E[ Q(mid, exalt@T) − V(mid) ]

and the last term — the regret of being forced to exalt at strength T again — is ≥ 0. The discount is
real (the omen is a flat surcharge, so at Greater strength one omened orb is 11.118 ex against 17.574
for two, at Perfect 1,025.331 against 2,046), but after one Greater Exalt the policy usually wants a
cheap base Exalt or a Chaos, not another Greater Exalt. **The MDP re-decides after every draw; this
omen is a promise not to.** The step planners want it precisely because a fixed sequence has no
flexibility to give up — the regret term is zero there by construction.

Re-measure only if the omen falls below a plain Exalted Orb's price. Numbers in docs/validation.md.

### 14b. Only ONE fusion per skeleton — OPEN, probably fine

`withGreaterExaltations` fuses one adjacent Exalt pair per skeleton, so a craft with four Exalts is
never offered two omened orbs. Four Exalts needs a held item missing four rollable mods. Covering it
adds a second combinatorial axis over a search that already enumerates orderings, and the measured
worth of the first fusion should decide whether that is bought.

### Original entry, kept for what it got right and wrong

"Rarity/slot legality: Rare only, needs two open slots (any sides — or one per side? find the rule)"
— answered: any sides, and the one-slot case is unmodelled rather than guessed. The claim that the
two-draw probability is "the same recursion `alchemyProbability` already does" was right, and the
factoring it proposed is what shipped.

## 15. Crowdsource the desecrated spawn weight — CLOSED 2026-12-26: there is no such weight (item 43)

**What is wrong.** `DESECRATED_ASSUMED_WEIGHT = 2500` (`tools/refresh/apply_pools.mjs:61`) is called,
in this file and in `docs/validation.md`, "the single largest unverified number in the app". It was
fitted from **one sample of 40 bones** on one base (`Helmets_dex_int`), maximum likelihood 2,512,
plausible range 1,995–3,981. It prices every craft on armour and weapons — not only carved ones — since
a bone became the cheapest way to add an ORDINARY mod. A 2x error in it moves a Wands craft ~4x.

**Why crowdsourcing.** It is cheap to observe (a bone shows three modifiers; count how many are carved)
and there is no data source — poe2db reports 1 for every row. `scripts/desecrate-weight.mts` already
turns a count into a fitted weight. What is missing is the sample, and a Discord full of players who
spend bones daily is the sample.

**How to do it.**
- A pinned Discord post (or a GitHub Discussion, linked from the app's Report-a-problem panel) asking:
  "Next time you use bones on a Rare, note the base, how many bones, and how many of the 3N modifiers
  shown were 'carved by the Abyss'." Three numbers. The script's own header says why MODIFIERS not
  offers — the form should say the same, because that exact misreading already inflated one fit by 50%.
- Collect in a simple table in `docs/validation.md` D4. Re-fit with the script per base as samples
  arrive; the weight may well differ by base, which would itself be a finding.
- When the pooled sample passes ~200 bones, replace the assumption with the fit, and change
  `PriceBasisNote`'s "assumed odds" wording to cite the sample size.

**Verify.** The fitted interval narrows. `assumedOdds` copy updates to say "measured from N bones by M
players" — a stronger claim than any competitor can make about this number.

---

## 16. ~~The Item tab shows two models, and one calls itself fiction~~ — DECIDED 2026-09-03

**Decided, and by the right person.** The entry's own recommendation was "do not decide this from the
code — decide it from users", and a user did: *"I'd rather just keep the true expected cost"*, of the
Lab tab this time rather than the Item tab. **The step planner's expected-cost total is gone from every
surface** — Lab cards, Item cards, and the budget panel's expanded rows.

Not the demotion this entry weighed, and not its other branch either. The routes stay, because the case
for keeping them was right: a fixed sequence with per-attempt odds and a per-run price is how players
talk about crafts, and the policy graph does not express that as a list. What went is the one number
that could not be defended — and the reason is stronger than the price it quoted. `expected` is the cost
of a policy FORBIDDEN TO REPAIR, which nobody follows from a white base any more than from a held Rare,
and the MDP already has `restartCost` among its actions, so wherever restarting really is cheapest True
expected cost agrees. It can only come out the same or lower. There was nothing to reconcile.

So the "two headline panels differing by orders of magnitude" problem is not managed, it is gone: one
total on screen, and a set of recipes that quote only what survives their own assumptions.

Removing it exposed that the frontier had been FILTERED on it (`docs/validation.md`, 2026-09-03) — half
of all cards were beaten on both visible numbers by another card in the same list. Fixed in the same
pass. `freeRestart` then had one reachable value, so the prop, `recommendPlan`,
`MAX_PRACTICAL_ATTEMPTS` and the `best value` / `cheapest` / `surest` badges went with it.

**Still open from this entry:** nothing about the cost model. `ItemActions.tsx` and `EngineLab.tsx` are
still large (888 and 914 lines after the Quick check moved out to its own component); if they need to
shrink further, that is a decomposition item and not a design question.

<details><summary>Original entry, kept for what it weighed</summary>

**What is being asked.** Not a bug. A question about whether the Item tab's shape is right, raised
because the code already half-answers it.

`ItemActions.tsx` (901 lines) and `EngineLab.tsx` (911 lines) each present TWO answers to "how do I
get from here to there": the step planner's Pareto frontier and the MDP's true expected cost + policy
graph. CLAUDE.md is explicit that on the Item tab the step planner's cost model "is fiction for a held
item" (it restarts to your item for free on a miss), that its total "was the single most-complained-
about number in the app" and is no longer shown, and that the routes "collapse once the MDP has
answered" via `trueCostAnswered`. So on the Item tab there is a large component whose main design
feature is hiding itself.

**The case for keeping it** is real: the frontier gives a RECIPE — a fixed sequence, per-attempt odds,
per-run cost — which is how players actually think and talk about crafts ("slam, annul, slam"), and
which the MDP's policy graph, correct as it is, does not express as a list of steps you can follow. The
2026-09-01 orb-strength work also made the frontier genuinely informative (a 5-target craft went from 1
row to 5 real choices).

**The case for demoting it**: two headline panels answering one question with numbers that differ by
orders of magnitude (the step routes sit ~68,000x above the MDP's cost on a five-target craft, and
that is AFTER orb strength) is a lot for a player to reconcile, and the panel already collapses to
manage that. A page that shows one answer and offers the other as "if you insist on a fixed recipe"
would be simpler to read and simpler to maintain.

**Recommendation.** Do not decide this from the code. Decide it from users: the Discord, and Sentry's
session data once it has some (which panels get expanded, whether the collapsed routes ever get
opened). If the routes are opened by fewer than one user in ten, demote them to a disclosure below
the policy graph and let the two 900-line components shrink. If they are opened often, the recipe view
is earning its place and the work is making its cost model honest instead (a from-item expected cost
that restarts to the item at the item's REAL replacement price, not zero — which is what
`freeRestart={false}` currently hides rather than fixes).

Either way, this is the item most likely to be wrong if decided from the engineer's chair.

</details>

---

## 17. Considered and rejected — so they are not re-proposed

Recorded with the reason, in the spirit of the negative results in `docs/validation.md`.

- **Recombinators.** The endgame crafting meta in PoE2, and a genuine gap. But a recombinator takes two
  items in and produces one out, with its own mod-inheritance rules — it is a different engine, not a
  new action in this one. Would double the model's state space and needs its own validation campaign.
  Not a 1.0 item; possibly not a 1.x item.
- **More MDP performance work.** It is exact, ends on a proof, and the worst measured craft is ~1
  second at Standard effort. The 2026-09-01 result on the Chaos strength axis — 1.2–1.5x slower for
  ZERO change to any answer — is what diminishing returns look like. Three earlier ideas (prioritised
  sweeping, dead-state pruning, PI for phase A) were also measured dead. Stop here unless a user
  reports a craft that is actually slow.
- **A backend, or runtime trade-API calls.** poe.ninja sends no CORS header and asks clients not to
  call it directly; any other source would need a proxy. A backend turns "static site on Vercel" into
  something that must be run, monitored, and paid for, and breaks the offline guarantee the README
  makes. The committed snapshot is right — §8 automates it. (Since 2026-12-23 the hourly sheet is on the `prices`
  branch, forwarded by a rewrite: still no backend, and the committed copy is what the site falls back to.)
- **Rust / WASM / a native engine.** The `C` branch is the monument to this. The TypeScript engine is
  fast enough (see above), the Worker keeps it off the main thread, and every hour spent on a port is
  an hour not spent on §7–§12.
- **Lowering the cost-CDF cell cap** and **making `exactQuantum` succeed** — both measured on
  2026-09-01 and both wrong; see §5c. The waste was running full precision on plans that could not win,
  and that is fixed.
- **A Chaos strength axis in the MDP** — built, measured, reverted; see §5d. Revisit only if
  `chaos_greater` falls well below 3x the plain price.
- **Prettier across the codebase.** See §9 — one commit reformatting everything destroys `git blame`
  for every file. Not worth it for a solo project with a consistent hand style.

---

## 18. ~~The Quick currency check offers fewer rows than the engine has~~ — DONE 2026-09-03

**Desecration shipped 2026-09-02**, prompted by a player asking the obvious question of the panel
("it says Exalted Orb but we could desecrate also?"). What landed:

- A **Desecration** row on every add, and a **Desecration + Omen of the …** row when the mod is a
  carved one — through `desecrationProbability` / `desecrationBossAnySideProbability`, both lifted by
  `desecrationOffered` because a bone offers three modifiers and you keep one. Quoting the per-draw
  number would have disagreed with every route that spends the same bone.
- Carved mods are now selectable in the check tab's *Mod to add*. `addBlockedReason` stopped saying
  "it can’t roll on this base" for them — it rolls fine, just not from an Exalt — and now names the
  currency that can place it.
- The two rules that belong to SPENDING a bone are enforced and explained on screen: at most one
  carved mod per item, and boss omens on Weapon-or-Jewellery only.
- **Every row is now priced by `stepCost` on a `pricesForBase` sheet.** That was the D8 requirement
  below and it fixed two live defects on the rows that already existed: a Desecration would have been
  charged the flat `desecrate` key (the RIB price, 0.30ex) on every base, and the Omen of Light
  surcharge was summed by hand here — a second copy of the pricing rule.

Seven mutations checked, all caught (`src/lib/engine.test.ts`).

**Essences and orb strengths shipped 2026-09-03**, which closes the entry.

- **Orb strengths.** Every add row now also appears at Greater and Perfect. Built from `atStrength`
  (exported from `levers.ts` rather than restated — a second copy of which currencies have strengths is
  how this panel and the planners would come to disagree about what the game sells) plus
  `stepProbability` and `stepCost`, so the odds and the price are the planners' own. Gated on
  `prices.currency[currencyKey(at)] !== undefined`, and the shipped 0.5 fixture makes that gate
  testable for free: it prices `exalt_greater`/`exalt_perfect` but not `chaos_greater`/`chaos_perfect`,
  so removing the gate offers a **Perfect Chaos Orb at 0 ex** — not merely wrong but the cheapest row
  on the panel. Mutation-checked exactly there.
  A strength that cannot land is DROPPED, not shown blocked: a raised ilvl floor legitimately puts low
  tiers out of reach, which is a different question from "can this mod go on this item", and showing
  both makes the panel argue with itself.
- **Essences.** Perfect Essence on a Rare, with the two Crystallisation omens — and only the one for
  the side the sacrifice is on, so a prefix sacrifice never sees a Dextral row. With no sacrifice named
  the row explains the trade instead of quoting a number, because the add is certain and the only
  uncertainty is which mod it eats. Regular Essence on the Magic branch at P=1, its LEVEL chosen by
  `cheapestEssenceLevel` — the same function both planners use, which matters at 140x between an
  Abrasion's Lesser and Greater.
- The check's dropdown now offers every mod some currency can place (normal, essence, perfect-essence,
  carved), labelled by a shared `modSourceLabel` so a source added to one picker cannot go unlabelled
  in the other.
- **`ItemActions.tsx` was 983 lines and the rows land in it**, so the Quick check moved out first, to
  `QuickCurrencyCheck.tsx` (141 lines). It owns its two selections and CLAMPS them against the lists it
  is handed, which fixed a live divergence: the parent cleared them from `dropItemMod` and the
  base-change reset but not from the rarity trim, so a Rare→Magic switch could leave a pick on a
  trimmed mod and render a blocked "can't apply" row underneath a dropdown reading "— none —".

**Do NOT add the Omen of Greater Exaltation here.** It adds two mods, and this panel's whole shape is
one add and/or one sacrifice. It would need a second "mod to add" control, which is a redesign of the
panel rather than a row on it.

**Also considered and deliberately skipped:** a Sinistral/Dextral Necromancy row. It constrains which
SIDE a bone draws on, which changes nothing whenever only one side is open — the common case on the
nearly-finished Rare this panel is for — so it would usually be an extra row quoting identical odds at
a higher price. Worth revisiting only alongside a way to show that it is a no-op here.

**Verify.** A row's probability must equal what the planner charges for the same orb on the same item
— the D8 rule, so route it through the same `stepCost`/`currencyKey` the planners use rather than a
second price lookup. The panel's own copy must keep naming what it checks (docs/copy-audit.md row 7).

---

## 19. Bases the data has and no row reads — PARKED 2026-11-12, found 2026-09-10

**Parked by the maintainer (2026-11-12): these bases are in the game files as placeholders, not fully in
the game yet.** Do not add rows for them until the game ships them for real; then this entry is the
checklist. Until then the "31 unread" line in the refresh log is expected, not a gap to close.

Reading base-type twins (CLAUDE.md; `tools/refresh/twins.mjs`) named 1,019 bases and deliberately left
**31 released names** unread, because none can honestly share an existing row's pool:

- **Tri-attribute armour — four new rows.** RePoE has Str/Dex/Int variants for Body Armours (Grand
  Regalia, Sacrificial Regalia, Grasping Mail, Garment), Boots (Grand Cuisses), Gloves (Grand
  Manchettes) and Helmets (Grand Visage), plus their Runeforged/Runemastered forms. `attributeTag`
  already maps `_str_dex_int`, so the roster entries are `EXTRA_BASES` lines. What is missing is
  WEIGHTS: no `*_str_dex_int` poe2db page is cached, and — the belts lesson — a row without one ships
  every weight defaulted while the log mentions it in one line. First establish whether poe2db has such
  pages at all; if not, whether the class page carries tri-attribute rows (`keepForBase` already
  filters the essence and desecrated tables per attribute).
- **The Trarthan Cannon — its own Crossbows row.** Its pool swaps Additional Ammo for 3 grenade
  suffixes. poe2db's Crossbows page lists the base; whether its weights cover those suffixes is the
  first check.
- **Fists of Stone — a question, not a row.** An Ascendancy glove (`FourGlovesDexIntAscendancy`) whose
  pool matches `Gloves_dex_int` only as a tag SET (it repeats `gloves`). If it crafts like ordinary
  gloves, twins.mjs could compare sets; nothing else needs that.
- Not candidates: the Str/Dex Venerable Defender (Unique-only) and the five Golden bases (Demigod).

**Found on the same pass — a stat-reader gap, not a base gap — FIXED the same day.** `#% reduced
Attribute Requirements` stayed unread on three streamer items though every row carries it. Not
poe.ninja against RePoE: both say `-35`. Our own `within` (`tierFit.ts`) flipped a negative range's
sign for printed text, which shows the magnitude, and so rejected the signed value a profile sends —
every "reduced" mod, 52 of them. It compares magnitudes now; `tierFit.test.ts` and the real Dusk Edge
line in `profileItems.test.ts` pin it.

**Verify.** New rows get the CoE check every other category had.

## 20. A bone in play costs 2-8x the solve time — DONE from white, 2026-11-12; big crafts built up 2026-11-13; held items OPEN

Optional bones are handled since 2026-09-24 (seeded from the plan without them, below). **Required bones —
a desecrated target — since 2026-11-12**: the craft with the carved target dropped is solved without bones
and seeds the full solve (`boneFreeCraft`, `markovBoneFree.ts`). Identical exact costs on all 13 crafts
both settle, up to 20x faster, three ×5 crafts get a number where they had none, and Zizaran's ring
(below) settles at Exhaustive in 10 s (docs/validation.md, 2026-11-12).

**The next lever is built, 2026-11-13** (`markovBuildUp.ts`): a from-white craft of four or more slot
groups is built up from its smaller crafts — each group alone, cheapest first, then 2, 3, … groups, each
seeded from the last that settled — and the full craft is seeded from the last. It serves both solves
without bones, so it helps any big craft, bones or not. The app's path at Standard, T2 unless marked
(docs/validation.md, 2026-11-13):

| craft | before | built up |
|---|---|---|
| Wands ×5, bones as priced | 39,332 in 5.1 s | same in 1.2 s |
| Rings ×6, bones as priced | 63,889 in 16.8 s | same in 5.0 s |
| Wands ×6, bones as priced | none (32.2 s) | 148,199 in 4.9 s |
| Amulets ×6, no bones | 674,493 in 43.1 s (plain, 60 s clock) | same in 2.4 s |
| Wands ×6 T1, no bones | none in 60 s (plain) | 19,890,381 in 11.3 s |

Every cost both sides give is the identical number. What stays open:

- **A held item with a carved target.** It cannot start over, so its solve climbs and stops on a floor;
  nothing to seed, and no ceiling. Same as for optional bones — and the build-up cannot reach it either,
  for the same reason.
- ~~**The ring still needs Exhaustive.** Its smaller craft (five targets, no bones) spends Standard's
  100,000 sweeps in 2 s without settling, so there is nothing to seed from. Seeding THAT craft the same
  way — from a smaller craft still — is the next lever, and would help any big craft, bones or not.~~
  DONE 2026-11-13: built up, the ring settles at Standard in 2.7 s, 304,623 ex.
- **Wands ×6 at Quick** still gives no number, before or after (about 0.25 s longer now). The only
  measured craft the build-up leaves without one.
- **Six-target crafts are too long to play out.** They take millions of orbs a run (6.2 million on Wands
  ×6 T2 without bones), past the replay's default cap of 1,000,000 moves, so the Lab's play-out declines
  them ("too long a craft to play out").
- **Where the built-up and the plain solve disagreed** (one craft), value iteration found the PLAIN one
  wrong: TODO 29.
- **A seeded solve that runs out keeps its plan's value as a ceiling** since 2026-12-25.

The price gate that kept Desecration off crafts it "could never help" was unsound and is gone
(docs/validation.md, 2026-09-10), so every craft with bones priced and allowed carries the flag axis.
Measured on ten ordinary from-white crafts at Standard (15 s): 2-8x slower, and two 5×T2 crafts that
finished in ~5 s now need ~20 s — past Standard, so the Lab asks for Exhaustive. They cost half as much
or less when they finish (Wands 52,758 → 27,006 ex; Amulets 141,127 → 37,717 ex), and fubgun's Aldur
staff takes roughly 450 s of Exhaustive's 900 s. The price of a right answer, not a regression to revert.

Two ways to buy the time back:

- ~~**Seed the bone solve with the bone-free policy.**~~ DONE 2026-09-24 (`markovBoneFree.ts`,
  `markovSeed.ts`): identical exact costs, 2.5–9x faster on the bone table and ~4x on the Aldur staff
  (docs/validation.md). The guessed seed (`heuristicSeed`) alone was measured too and never helped.
- ~~**Answer from the bone-free solve when the bone solve runs out.**~~ DONE 2026-09-24
  (`markovBoneFree.ts`): a from-white craft whose bones are optional and whose solve runs out gets the
  plan without bones as a ceiling, solved after the budget on a clock of its own. At Standard, Amulets and
  Rings 5×T2 now show "≤ 198,667 ex" and "≤ 49,234 ex" where they showed nothing. A ceiling from a held
  item (whose solve stops on a floor, a bracket with it) is not built.

**Verify.** The ten-craft table in docs/validation.md re-measured alone, and the Aldur staff at
Exhaustive.


**A second craft past the budget, found 2026-09-11** by the streamer sweep (`scripts/start-items-sweep.mts`,
docs/validation.md). Zizaran's Maelström Twirl, a 6-mod Ring asking T1 Cast Speed, T1 Cold Damage and a
desecrated T1 suffix, does not settle from white alone in 900 s, nor in 2,400 s: phase A does not converge in either.
At Exhaustive the Lab gets no number, and prints the solver's advice to raise Search effort, which at
the top preset is a dead end. **Closed 2026-11-12**: seeded from the craft without its carved suffix,
exact 304,623 ex in 10 s at Exhaustive; a play-out of 64 crafts agrees to 0.83 standard errors. Since
2026-11-13, built up from smaller crafts, it settles at Standard too (2.7 s, the same cost).
## 21. Ancient bones and the Omen of Abyssal Echoes — what is assumed, and where they are not — OPEN, 2026-09-10

Both are in the true-cost route and the Quick check (docs/validation.md, 2026-09-10). What rests on a
reading rather than a source, and where they are missing:

- ~~When the Echoes omen is consumed~~ and ~~the Greater Transmutation/Augmentation floor~~ — RESOLVED
  the same day: the omen is spent only on a reroll, and Greater is 55 (docs/validation.md).
- **No Ancient bone on a boss draw.** A boss draw is count-uniform over carved mods, all ilvl 65, so the
  floor cannot move it — the same odds for a dearer bone. Re-check if carved mods ever get real tiers.
- **The step planners** (`fromItem.ts`, `optimize.ts`) still spend a bone only on a carved target, and
  know neither grade nor omen.
- **Solve time.** A Desecration comes in up to two grades, and with the omen to hand the omened draw
  replaces the plain one. Before boss draws were pruned to the bosses a craft wants (`bossesWanted` — a
  measured pruning, not a proof) the new actions cost up to 1.8x the time, and fubgun's staff its answer.
  Now eleven ordinary crafts at Standard solve faster than on `main` in ten cases, and the staff takes
  717 s of Exhaustive's 900 s. TODO 20's seeding is what would buy real margin.

---

## 22. A route from a starting item is drawn on the main thread — OPEN, 2026-09-11

The Lab's "Start from an item you buy instead" draws each row's route with `routeFor`, on the main
thread, from the solved policy the result carries. On fubgun's staff, the heaviest shipped streamer
craft, that is **175 ms median and 228 ms max** per click across all 77 starting items; ordinary crafts
draw in about 20 ms. The panel shows "Drawing the route…" first, so the click is never silent.

The plan set ~150 ms as the point to move it into the solve worker, and it was **not** moved: the
worker is cancelled by `terminate()` and both tabs share it, so a session held there dies with any
later Cancel, and a click would queue behind a running solve. If a craft makes the click feel slow,
the cheaper move is a SECOND, route-only worker receiving the table (1.54 MB on the staff, 37 ms to
clone) with the key. It is stateless, so there is nothing for a Cancel to kill.

**Not** cheaper: converging the visit rates. Every staff route runs the full 1,000-sweep cap, and a
Gauss-Seidel solve with self-loops divided out still needed 1,978 sweeps. It changed nothing drawn
across 40 routes (docs/validation.md, 2026-09-11).

## 23. A junk mod's family stays in the next roll's pool — FIXED on average, 2026-09-24

Fixed by the mean-field correction (`junkFamilies`, on by default): each junk mod takes out the family it
holds on average, size-biased. Measured on 18 crafts against the replay (docs/validation.md): from 2–12%
high to within 2% and 2.4 standard errors on every one, tablets included — so the exact small-pool solver
below was not needed. What stays is the average's own error, inside the gate. The history:

The lattice counts junk, never WHICH junk, so it cannot take a junk mod's family out of the next roll's
pool the way the game does. Every roll with junk on board is priced at slightly worse odds than it
gets, and the true expected cost comes out HIGH. Measured by `markovReplay.ts` after the family-sibling
fix: −6.9% (z −4.7) on a Wand wanting Fire damage + Fire spell levels from a 30 ex base, −5.7% (z −5.7)
on Fire damage + a lonely suffix; within ±1.6% where junk rarely stays on the item (held items, free
bases). It is worse on a SMALL pool — a Precursor Tablet has 13 prefixes, and one junk prefix of weight
1,000 is 14% of the pool — so measure it on tablets before trusting a tablet number.
Directions: price the draw at the arrival-weighted mean junk weight per side (a mean-field correction:
still approximate, and it moves every number in the app); or, for a pool as small as a tablet's, a
concrete-state solve with no abstraction at all (~20k states for 2+2 on 13+20 mods). The replay is the
yardstick either way.

## 24. A zero upper bound from policy iteration — FIXED, 2026-09-23

**Cause and fix.** A craft that only finishes by starting over — no Chaos, no Annul, so a full item of the
wrong mods can only be binned; or a desecrated target the push-forward phase cannot reach — has its
start priced at Infinity by phase A. Phase B then had nothing to descend from: value iteration stayed
at Infinity, and policy iteration read the states it had no move for as FREE exits (c = 0), so an
improper policy quoted the craft at 0 as an "upper bound". Phase B is now seeded from the
restart-bounded `heuristicPolicy` when the start is stuck, and a no-move state costs Infinity.
Both reproductions below now solve exactly: the Temple tablet 387.2 ex (both solvers; replay 368.8),
Zizaran item 9 55,651 ex in 8.9 s. `stuckStart.test.ts` pins the first.


`Zizaran-6796` item 9 (a Wand, `Desecrated_HinderedEnemyTakeIncreasedDamage_3` among its targets),
solved from white at a free base with policy iteration: `expectedCost: 0`, `bound: 'upper'`, after 3 s —
identical before and after the family-sibling fix. An upper bound of 0 on a craft that has not started
cannot be right. Found by the before/after sweep in docs/validation.md; not investigated yet.
**Second reproduction, 2026-09-23, and it reaches the app:** a Temple tablet, target "Unique Monsters
have 1 additional Rare Modifier", `spare { prefixes: 2, suffixes: 1 }`, `fillOnFinish`, plain
tablet 1 ex, with Chaos (all three) AND Annul excluded — i.e. "Currency I don't have" with both ticked.
Policy iteration: `expectedCost 0`, `bound 'upper'`. Excluding only one of the two gives the right
387.18 ex (exact, replay 368.8). Value iteration on the same craft returns Infinity: with no removal
currency, phase A (no restarts) has no proper policy, so it cannot seed phase B. The same exclusion on
Ritual crafts at 100 ex solves correctly by policy iteration (Gold + XP 4.55 div, replay 4.53).

## 25. Tablets: what the tab does not do yet — OPEN, 2026-09-22

Shipped: the three tablets, their odds from Morce Faster's counts, the craft's true cost, trade searches
and typed prices, and the watch list with the curated valuable list (17 modifiers in two tiers, 2026-09-22).
Left, roughly in the order a player would miss them:

- *(Done 2026-09-23: selling mid-craft. The replay sells a priced set whenever the price beats
  `restartCost + V(start) − V(here)` — a one-step improvement on the solved policy — and the tab
  recounts on every watch-list price. The POLICY itself still does not know about sales: a plan that
  steered toward sellable sets could do better still, which needs them in the lattice.)*
- *(Fixed 2026-09-23: the rarest pairs stopped at a bound because the tab passed no Search effort; it
  passes the app's, and at Standard they solve exactly in ~0.1 s.)*
- **Values are assumed uniform.** A priced roll ("rerolling Favours 3 times") is counted as one value
  of its range, each equally likely. Morce Faster's sheets counted modifiers, not values, so nothing
  checks that yet — a sheet of values would.
- **Two wordings, one search.** 11 of 48 modifiers resolve to a stat id set that covers a near-identical
  modifier (Exiled Exchange 2 folds "an additional Shrine" and "(1-2) additional Shrines" into one row),
  so those searches list both and the row is marked ≈. The trade site's own stat list would separate
  them; reading it is a by-hand job, once.
- **A roll's VALUE is ignored.** "Map has (1-2) additional random Modifiers" is worth far more at 2 than
  at 1, and neither the craft nor the search says so — no Divine Orb in the model (TODO 2), and no
  minimum on the search.
- **Magic tablets — decided against (2026-09-23).** A tablet is always run with all four modifiers,
  so every craft is solved for a full Rare (`fillOnFinish`); a 1+1 finish is not a goal.
- *(Done 2026-12-24: all eight tablets. The five nobody rolled read their odds off the shared modifiers and trade listings;
  validation.md, "Weights read off trade listings".)* Left there: recorded rolls of a Delirium or an Expedition Tablet would
  replace the weakest estimates (about 200 Rare ones each); the trade id of Expedition's "Surpassing chance
  to contain an additional Verisium Remnant".
- ~~**Erasure omens, Greater Exaltation**~~ CLOSED 2027-01-01. Tablet plans have played the Erasure omens since 2026-12-30, where they pay (three or four rare modifiers). The Omen of Greater Exaltation is no use here: it puts two
  modifiers on for 4.9 ex, where two Exalted Orbs do the same for 2. Nor are Greater and Perfect orbs: every tablet modifier has one tier, at level 1 (the maintainer).

## 26. Craft along — what it does not do yet — OPEN, 2026-09-24

Shipped: the solved plan read one move at a time on both gear tabs (`CraftAlong.tsx`), with spend, Undo,
a Desecration's keep order and the Echoes reroll line, the place kept per browser. Left:

- ~~**Paste the item to jump to its state.**~~ DONE 2026-11-11: `markovLocate.ts` (`keyOfItem`) places a
  pasted item with the solve's own classifier, from `RouteTable.locate`; tested against every
  `holdings[].key`.
- ~~**Only exact solves.**~~ DONE 2026-11-11: a ceiling's plan is attached once `finishesFrom` checks it
  finishes, and Craft along follows it as not proven cheapest, its costs marked "≤".
- **Spend is the plan's average per move**, not what was paid: a reroll taken or not with the Echoes
  omen is counted at its expected cost either way.

## 27. A ladder planner — design the craft so most states never matter — OPEN, planned 2026-10-28 (phases 0 and 2 done 2026-12-10)

**Source.** Belton, "The Ladder Crafting Method" (https://www.youtube.com/watch?v=wLCthzpIrfE, patch
0.2, April 2025), a perfect Spike Spear; the design below is the maintainer's reading of it
(2026-10-28).

**The principle.** The MDP answers "what is optimal in every state that could exist". The ladder
answers a smaller question — *what is the next mod I want, and which move gets it without touching
what I already hold?* — and then ORDERS the craft so that question is all there is. A bad outcome does
not branch into a new state: it loops back into the same rung, or, in a few enumerated tie cases,
drops ONE rung. Belton's spear is eight rungs and two fallback edges, not thousands of states. The
point is not to solve every state; it is to design the craft so most of them never happen.

**Why this, and not a level axis on the MDP.** Whittling is what makes ladders work and what breaks the
MDP (§12b): "remove the lowest-LEVEL mod" needs every mod's level in the state, and that explodes the
lattice. Under ladder order the level question is answered BY THE PLAN — the lowest-level mod is the
one this rung just added — so it never has to be stored. **The MDP level axis is therefore NOT planned.**
§12b stays open as a known limit of the MDP, not as work. *(2026-11-13: no longer "not as work". A
best-case measurement put what Whittling could save at 8-95% on the biggest crafts, so §12b now plans a
Whittling action for the MDP — as an average over levels, still with no level axis. 2026-12-26: three level BANDS were enough, and §12b is done.)*

### The model

**The invariant.** A rung holds a LOCKED set L (fractured mods, plus every target already landed) and
wants one target X. Its moves may only touch mods outside L. For a Whittled Chaos that means: every
locked mod sits at a STRICTLY higher level than anything the rung can put on the item, so the
lowest-level mod is always the newcomer. Erasure narrows the same test to one side (lowest-level
SUFFIX), which is how a rung can be legal on one side while the other side holds lower mods.

**The formulation is in `docs/ladder-design.md` (2026-12-10), which replaces the (L, Y) DP and the per-rung
closed form that stood here.** The ladder is the MDP with a legality rule — a move is legal iff no outcome
can take a locked mod other than the last one locked — solved exactly over a state that carries the ORDER of
the locked mods. The renewal form `(c + f E) / p` is the value of one policy and is wrong when a retry does
not return to the same state (5.5 against an exact 19/3 on the worked example); the ties and high rolls of
the first design become states in which a Whittled Chaos is illegal, not modelled falls (design §7). Ties,
high rolls and mixed-kind lowest classes are refused by the model, never mispriced.

**The MDP stays — as the comparison.** Same craft, both numbers: the ladder (no progress ever lost
beyond the last rung) and the MDP optimum (anything goes). The gap is the price of safety. With today's
moves it is large (3x to 9x on the build-up crafts, docs/validation.md 2026-12-10) and some crafts have no
legal ladder at all; the value arrives with phase 3.

### Phases — each measured; a phase that changes no answer is reverted (§5d, §14a)

0. **DONE 2026-12-10 — Price and trace the Erasure omens.** Traced (ids `OmenOnChaosPrefix` / `OmenOnChaosSuffix`; stacking, fractured and empty-side behaviour untraced, so rulings), priced (`OMEN_KEYS`; both lines on the Ritual feed), modelled (`ChaosOmen`, `chaosRemovalProbability`, `stepOmenIds`) and tested; no planner emits them yet. Was: Neither Sinistral nor Dextral Erasure is in `prices.json`'s
   omens (Whittling is, via poe.ninja `type=Ritual`). Trace exact text and internal ids on poe2db
   first — §12 had Whittling's mechanic wrong until it was traced.
1. **DONE 2026-12-30 — Erasure in the step planners, and in the MDP** (closes §12c): a removal constraint on a chaos step, the chaos
   analogue of `annulProbability`'s side omens, priced through `stepOmenIds`, gated in `levers.ts`.
   Do not price `constrainTo` as Erasure (§12c says why).
2. **DONE 2026-12-10 — The ladder core, with today's moves only** (exalt, chaos, annul and its side omens,
   fractures): `ladder*.ts`, exact, tested against the hand-computed worked example (28/3 against the MDP's
   7), `V_ladder >= V_MDP`, legality on every edge, and a Monte Carlo (mean within 3 SE; no locked mod lost
   beyond the last; every outcome modelled). **Result: on 4-target build-up crafts (Wands, Rings, Amulets,
   T2 and T1) the ladder costs 3.3x to 8.6x the MDP, ladder >= MDP everywhere; 5- and 6-target Wands have
   no legal ladder** (the machine check, as designed — the savings are phase 3). Solver: the MDP's value
   iteration, no `ladderSolve.ts` needed (1-9 s per feasible craft). Not wired to the app (no `solve.ts`
   request). Details: engineering-notes "The ladder planner", validation.md 2026-12-10.
3. **Whittling and Erasure inside rungs**: the tie and high-roll contingencies, their recoveries, the
   one-rung fall. Tie rule as modelled today (uniform among tied, §12); the video also says 50/50 —
   cite it in docs/validation.md as supporting, not as proof.
4. **Validate on the spear**, re-checked against `data/patches/0.5.0` (the video is patch 0.2; weights
   and levels may have moved): Spike Spear ilvl 82+; prefixes 179% phys (ilvl 82), 79% phys + 200
   accuracy (ilvl 81), T9 flat phys (ilvl 77); suffixes +5% crit fractured plus two of 28% attack speed
   / 39% crit bonus / +5 projectile skills. The planner should find Belton's order or a cheaper legal
   one, and play the ladder on real items in `simulate.ts` (Monte Carlo) to confirm E and that no
   locked mod is ever lost.
5. **Show it as a ladder**: rungs up, "step down one" edges, "from here X is never at risk", next to
   the MDP figure and the gap. Players already think in rungs.

**Open questions.** Does a Whittled Chaos's ADD draw from the full pool or exclude anything? (Assumed
full pool, as a plain Chaos.) Is the one-rung fall always enough, or does some legal-looking order
need two? (If so the rung is illegal by the definition above — check the spear's step 7 against it.)

## 28. ~~A fractured mod that is not a target can be removed in the MDP~~ — DONE 2026-11-10

**Fixed** in `markovFromItem.ts`: a held fractured mod no target names is folded into the craft — its side's
cap drops by one, it uses one of that side's free slots (none ⇒ refused by name: "leave a prefix free"), and
its family comes out of every pool, exactly. `classifyStart` leaves it out of the state, so the replay
agrees. Refused by name too: one sharing a family with a target (blocks it for good), a fractured target
held below its tier, and a bone-placed one when the craft needs a bone (the item can never be desecrated
again; without such a target the craft runs with no bones). Pinned by `fracturedJunk.test.ts`: the cost
equals the same craft on a base with that slot and family gone, to 9 decimals. Three fixtures in
`markovEssenceDesecrate.test.ts` had relied on annulling a fractured mod; they now give it its free prefix.
The original entry:

`classifyStart` (`markovState.ts`) counts every non-target mod on a held item as junk, fractured or
not, so the MDP's Annulments and Chaos Orbs can remove a fractured junk mod. The game never removes a
fractured mod (`CLAUDE.md`, PoE2 semantics). Two effects: the odds of an Annulment hitting the right mod
are wrong whenever a fractured junk mod is on the item, and with no spare slot on that side the model
"finishes" a craft only by removing a mod the game will not touch — a target it should call impossible.
Seen while debugging TODO 12d: the two-carved fixture holds a fractured `NP1`, and the route to the goal
annuls it with probability 1/3.

**Direction.** A fractured junk mod is permanent: it fills its slot for good, so it belongs in the slot
accounting (one fewer prefix or suffix for the whole craft, like a fractured target) and outside `jp`/`js`
and every removal distribution. The step planners already get this right: `annulProbability` and the
Chaos removal in `probability.ts` never pick a fractured mod. Test: a held Rare with a fractured junk prefix, a full prefix side asked for, and no spare —
infeasible; with one spare prefix — feasible, and no route removes the fractured mod.

## 29. ~~Policy iteration can stop on a policy that is not the cheapest and still say `exact`~~ — DONE 2026-12-31

Two faults, neither the build-up's (engineering notes, "The chain is solved loop by loop"; validation.md, "Is an exact cost the cheapest"):

- **Too high:** the solve stopped once no move changed, while which of a bone's three offers it keeps still did. Cured 2026-12-25 by `SETTLED`; now proven the cause, and tested.
- **Slightly low:** a cost swept to a tolerance. Gone from the app's path on 2026-12-25; the last place that did it, for a held item whose guessed plan does not hold, is fixed.

The Belt of 2026-12-22 (808,165 against 799,845) could not be rebuilt from what was written down. A Belt with the same wishes shows the second fault on that day's code and agrees to
the last digit now. `scripts/exact-check.mts` asks it of random crafts.

Seen on the way: building big crafts up from smaller ones no longer paid (TODO 70).

## 30. A rolled target never came from its Essence — DONE 2026-11-13

The data stores an essence's modifier apart from the rolled one, and a target names the rolled one, so
no planner would force "Fire Resistance T3" with the Greater Essence of Insulation that IS that tier.
Now every rolled target is offered its essence twin in its own slot (`essenceTwins.ts`; engineering notes,
"Game mechanics: essences"; docs/validation.md, 2026-11-13). T3 crafts where a twin fits 12–94% cheaper;
the examples 72–94%. With bones, the six-target T3 Ring and Amulet have no room for a twin (nine positions
already) and are unchanged.
Found on the way: excluding an Essence LEVEL excluded nothing (fixed in `allowsStep`). What stays open:

- **The caster Wand example is slower**: 0.9 s → 5.6 s at Standard (three targets, two twins, too few
  slot groups for the build-up). Still exact; the examples were chosen to answer "in a second or two". At
  Quick its twins do not settle at all: the craft is solved again as asked (3,934, today's answer) in
  5.5 s instead of 0.8 s, because the twin solve overruns its 2 s clock before giving up. Building up a
  three-slot craft whose twins add positions, or seeding the twin solve from the craft as asked, are the
  two levers; neither measured.
- ~~**Perfect Essences as twins.**~~ Done 2026-12-31 (item 58), on held Rares too.

## 31. Example crafts by build type, cut from tracked gear — DONE 2026-11-14

*Or try one* files its crafts under chips — Caster, Attack, Minion, Defence — 15 in all, three or four each,
and every card says "From a/an <class> build". Each is cut from one item a tracked build wears in the gear
snapshot of 2026-09-16: a subset of what it rolled, at the tier worn or lower (copy-audit row 118). Chosen by
measurement with `scripts/example-crafts.mts` (docs/validation.md, 2026-11-14): all exact at Standard on the
live sheet, 0.2–1.8 s. The caster Wand, life and resistances Ring and armour Body Armour were replaced under
their names; the Spirit Amulet was dropped. (The caster Wand §30 speaks of is the old one: the Wand now shown
answers in about 1.4 s.) What stays open:

- **A cast speed Ring never settles.** FIXED 2026-12-24: it was the weight, not the solver (`known_weights.json`). The Invoker's
  Ring now answers in 1.2 s.
- **A gem-level Amulet costs the same at T1 and T2 but takes three to four times as long at T1** (the
  Martial Artist's melee Amulet: 1,715 ex both, 6.5–8.8 s against 1.6–2.2 s). Unexplained.
- **Minion has three crafts**: the snapshot holds one minion build, and the rest of its gear is not
  minion-specific. A refresh that brings another could add a fourth — by hand: the list is static, and the
  weekly gear refresh does not change it (`SOURCED` in the script says whether it still matches the file).
- **No cost on the cards**, deliberately: the price sheet moves hourly, and the card would quote a number
  the solve then contradicts.

## 32. Starter recipes: a first weapon from what drops — DONE 2026-11-15

*Or try one* opens on a **Starter** chip: type the item level of a white base, pick a recipe, and the Lab
plans a first weapon on the FOUND sheet (`data/found/prices.json`: a scarcity weight per currency a new
player picks up, nothing else usable) with `priceBasis: 'found'`. Fifteen recipes (`starterRecipes.ts`): an
easy and a better one for each of six attack weapons, one each for Wand, Staff and Sceptre; two modifiers
each, at the best tier the item level rolls or up to two below, every other slot left free. The result is
*What you'll use* — exact counts of each orb and Essence and of bases (`markovUses.ts`) — never an Exalted
figure. Measured with `scripts/starter-recipes.mts` (docs/validation.md, 2026-11-15): 146 rows, all exact in
0.27 s or less; copy-audit rows 119–123. Fixed on the way: an Essence was not offered when its cheapest
level was unpriced or excluded (`cheapestEssenceLevel`); interchangeable modifiers were named by the first
alone. What stays open:

- **The weights are a judgement the maintainer has not yet confirmed**: Transmute 1, Augment 1, Regal 3,
  Exalt 4, Alchemy 4, Lesser Essence 3, Essence 6, Chaos 8, a new base 1. Only the casters' route depends
  on one of them within a factor of two (Exalt halved: they Regal and Exalt where they started over).
- **The "good" modifiers per weapon are the maintainer's to confirm**: flat Physical + Attack Speed
  (better), flat Physical + any one damage modifier (easy), Spell Damage + Cast Speed, Spirit + allies'
  damage.
- **Two shapes got affordable with free slots and were not shipped**: "any flat damage + Attack Speed"
  (Bow 1.5–6.3 bases from item level 12, against 3–12 for the shipped better recipe; the flat damage may be
  elemental) and "Physical + Attack Speed + any one damage modifier" (Bow 3.4–10.5 bases at 8–40, not
  affordable from 46). Either could replace or join the better recipe.
- **A Magic weapon holding both modifiers is not the solve's goal** (the goal is a Rare; the plan would
  Regal). Craft along calls it done by wording (`holdsEverySlot`); the counts still include that Regal.
- ~~**The Starter panel is long on a phone**~~ — DONE 2026-11-15: a **Your weapon** picker shows one
  weapon's recipes at a time (the card went from about 2,400 px to 582 px at 375 px wide).
- **Starter armour and jewellery**, "what can I make with N orbs", the found basis on the Item tab, and
  where the game shows a base's item level (the panel states no game fact it cannot point to) — not built.
- **A two-slot craft whose alternatives ask different tiers can stop on the sweep cap when an unrelated
  weight changes** (seen on the clean casters at 60–65 with Chaos doubled, a currency the plan never plays).
  Gone with free slots; a solver observation, beside TODO 29.
- **A pasted modifier whose roll fits no rolled tier resolved to the Essence modifier** and was refused as
  "more modifiers than the plan has room for" (a bow with "Adds 3 to 6 Fire Damage" at item level 16). Seen
  once while probing, not investigated.

## 33. A tier was looked up by its NAME, and rune-pool mods repeat names — FIXED 2026-12-24 (found 2026-11-22)

Every tier of 258 rune-pool mods carried one name, so a held one read as its worst tier. The data now numbers them
(`uniqueTierNames`, tools/refresh/modText.mjs; engineering-notes.md, "Data pipeline and what ships"). The frozen 0.5.0 data
still repeats them; nothing that runs in the browser reads it.

Left open: **a pasted item's rune modifiers are not recognised** (`readPastedItem` reads the base without its rune's pool), so
gloves with +2 to Projectile Skills have to be built by hand.

## 34. At Standard a big craft can answer a ceiling 23x its exact cost — DONE 2026-12-10 (found 2026-11-27)

Done 2026-12-10: Standard gives the solve with Desecration 60 s (`withBonesMillis`) once the plan without it has
settled and finishes the craft; the Wand is exact at Standard (970,748.58 ex, ~21 s), the other 26 unchanged
(docs/validation.md, follow-up). The text below is the investigation.

Found while timing Check my method (docs/validation.md, 2026-11-27). A Wand at item level 82, five top-tier
targets (Chaos Damage, Spell Damage + Mana, Spell Damage; Cast Speed, Spell Critical Hit Chance), live sheet
of that day: at **Standard** the Plan tab answers the plan without Desecration as a ceiling, **≤ 22.8M ex**
(1,345 states, `markovBoneFreeFirst`'s `withoutBones`); at **Exhaustive** it settles exactly at **970,749 ex**
(6,557 states). The player sees a number 23 times too high, labelled as a bound but with nothing saying a
higher effort would cut it that much.

First step: measure how often the build-up set (`scripts/standard-ceiling.mts`) answers a bone-free ceiling at
Standard while Exhaustive settles, and by how much. Then choose: a longer Standard clock for crafts that
fall back, a note on a bone-free ceiling ("Exhaustive may find a much cheaper plan"), or the bone solve
seeded harder so it settles within Standard.

Measured 2026-12-10 (docs/validation.md, "Standard vs Exhaustive on the build-up set (TODO 34)", sheet
2026-11-26): of 27 crafts (the 24 build-up crafts, two streamer items, the five-T1 Wand) **only the five-T1
Wand** answers a ceiling at Standard (22,845,098 ex without Desecration, 20.8 s) where Exhaustive settles
exactly (970,749 ex, 32.9 s): 23.53x. The other 26 settle exactly at Standard and match Exhaustive to the
last digit; none was left without a number. The ceiling was rare in this set, but the one case was
large. `scripts/standard-ceiling.mts` reruns it.

## 35. ~~On the 2026-12-07 sheet the five-T1 Wand gets no number at Standard~~ — DONE, measured 2026-12-31

The plan without Desecration ran out of 15 minutes on that sheet: a loop hardly ever left, swept until it stopped moving. Cured 2026-12-25 by solving loops outright (`markovChain.ts`).
Today's code on that sheet: exact at 1,136,737 ex in 13 s at Standard and 4 s at Quick; without Desecration 3,639,699 ex in 3 s. Six other 0.5.0 sheets (2026-11-20 to 12-06) and, on the
1.0.0 data with its own chaos and spell damage modifiers, five sheets since (2026-12-14 to 12-31): all exact at Standard, in 3 to 31 s.

## 36. Replace the inferred 1.0.0 weights when poe2db publishes the real ones — OPEN, 2026-12-13

**Looked again 2026-12-31:** poe2db has Daggers now, and they ship. One and Two Hand Swords, Tower Shields, Targes and Crest Shields are still all at weight 1 there. The estimated sword weights fit a video's 2,800 Chaos Orbs
(validation.md, "A seven-modifier Greatsword, filmed"). What follows is as of 2026-12-13.

`data/patches/1.0.0/` ships weights poe2db had not published: 456 tiers on One Hand Swords, Two Hand Swords
and Daggers (438 from other weapons, 18 from weights those weapons themselves inferred), 127 on rewritten mods
(71 same slot, 56 that moved between prefix and suffix, from 0.5.0), 425 on Tower Shields, Targes and Crest
Shields (from 0.5.0; Crest's 26 pool mods built), and 124 tiers in 60 mods kept at weight 1 with no source
(`placeholder:no-counterpart`: unknown, not estimated). All are marked (`weightSource`, `weightsAssumed`) and the app says the
odds on those bases are estimates. Nothing needs editing when poe2db catches up; the work is noticing.

**How to check.** Fetch the poe2db class pages again (delete `tools/refresh/cache/poe2db/*.html`, or just the
placeholder classes: `OneHand_Swords`, `TwoHand_Swords`, `Daggers`, `Tower_Shields`, `Targes`, `Crest_Shields`,
`Wands`, `Staves`, `Gloves_*`), run `tools/refresh/run.sh`, and read the counts `infer_weights.mjs` prints (they
are also in `docs/refresh-1.0.0-inferred-weights.md`). Done when `tiers inferred per rule` is empty and
`bases flagged weightsAssumed` says `(none)`; the `weightsPlaceholder` flags on the mods are the other signal.
The marks vanish class by class as pages gain weights, so a partial publish is a smaller list, not a failure.
Then look at what changed: the diff report compares against 0.5.0, so compare the new weights with the inferred
ones in `git diff data/patches/1.0.0/mods.json` and note where the inference was wrong by more than 2x in
`docs/validation.md` (that is the evidence for the next time a class is new).

Decided 2026-12-13: `POE_BRIDGE_SIDE` and `POE_CHAIN_INFERRED` are on by default (set to 0 to switch off), and
the four desecrated mods RePoE offers Crest Shields are added. Left for when real weights arrive: the 60
no-counterpart mods.

## 37. Forgemarks: what v1 leaves out — OPEN, 2026-12-20

The true cost plays a Forgemark (`markovForgemark.ts`, engineering-notes "Game mechanics: Forgemarks"). Left out,
each to measure before building:

- **Crafting between marking and revealing.** v1 marks and reveals in one move. The game lets the item be
  crafted while marked; needs the maintainer's "Chaos and Annulment skip a mark" verified first (open in
  `docs/validation.md`).
- **More than one mark per move** (`FORGEMARK_MAX_MARKS = 1`): two moved no cost on three crafts; re-measure on
  crafts with several blocked targets.
- **Marking a present target**, and mixing grades in one reveal.
- **Interchangeable positions** (`encode !== encodeState`) get no Forgemark: the canonical spelling would need
  the mark to follow the permutation.
- **From-white step routes** (`optimize.ts`) — MEASURED AND TURNED DOWN 2026-12-21 (docs/validation.md, "Forgemark
  routes from white"): on 16 crafts no route got cheaper or likelier, and the search ran 3 to 13 times slower.
  Re-measure if Gold Forgemarks fall to about half their price of that day. The held-item routes (`fromItem.ts`)
  and the true cost from white both play Forgemarks.
- **Three marks or more in one route step** (`FORGEMARK_ROUTE_MAX_MARKS = 2`).
- **The method editor** (Check my method) names a Forgemark since 2027-01-01 (`markovMethodLocks.ts`).
  Not the essence-cycle remover (an Alloy played to take the desecrated mod off): "Start from the best plan"
  stops at the states that play it. The editor is on the Plan tab only, where no measured plan plays the loop.
- **The Mark of the Abyssal Lord.** A bone always replaces it with a desecrated modifier "of a higher tier" (poe2db);
  the average cost plays it since 2026-12-30, from a held item that carries it too (item 52). The reforging odds and the step routes
  still treat it as any modifier.
- **Marking before a Fracturing Orb** — DONE in the true cost 2026-12-30 (`markedOrb`; engineering-notes "The Fracturing Orb"). Still open: whether an orb that lands on a mark
  leaves it to reveal as usual, which no source says.
- **What a sword video shows (2026-12-26, `pioLXgyrdxw` on YouTube; three screenshots from the maintainer).** poe2db: "Bloodmarks behave identically to Forgemarks", one an item.
  - **A Bloodmark goes on a MAGIC item:** a blue sword holds one prefix and "Bloodmarked by Komaki". It is then reforged and is still Magic, with the Bloodforged suffix
    drawn as a fractured modifier is. So a Forgemark takes a Magic item too (the maintainer, 2026-12-26). The odds allow it; the true cost does not play it, since it never paid (validation.md).
  - **Nothing on whether an Annulment skips a mark.** The sword was reforged BEFORE the Annulments, so what they never removed was a fractured modifier. Still open.
  - **A mark seems to count towards the Fracturing Orb's four modifiers:** a Rare holds two modifiers, a Bloodmark and a Greater Forgemark, and the player goes on to
    use the orb on such swords, giving his wanted modifier 1 in 4 (1 hit in 8).
- **Bloodvials** (no weights published), **Upgrading Forgemarks** (Sanguar; maybe never), Raw Bloodstone (Jewels).

## 38. Streamer gear, done ourselves — OPEN, tab removed 2026-12-21

poe.ninja's API page (read 2026-12-21) says the builds / profiles API is internal and closed to third parties:
heavy to serve, and reading it bypasses players hiding characters or going private. The weekly job had failed
since 2026-11-23 (the gear moved to `/api/protected/…` behind a bot check), and the tab, its snapshot, the job and
the bot were removed (engineering-notes, "The streamer job is paused" and after). Kept: `profileItems.ts` (reads
GGG's own item JSON), `gearReading.ts` (`readGear`, `goalOf`), and the anonymised gear in `scripts/fixtures/`.

Ways back, each with the player's consent built in — options for the maintainer, nothing decided:

- **Paste a whole character.** The game copies one item at a time (Ctrl+C); a "gear set" box taking several
  pastes, or a Path of Building export code (base64 + zlib XML, items included), is read in the browser. No
  server, no third party. Needs the PoB item format traced against `pasteItem.ts`.
- **GGG's official OAuth API** (apply to GGG). A player signs in and grants the character scope; we read their
  own characters. Needs a server (token exchange, secret) and GGG's approval; check what the scope gives and its
  rate limits before building.
- **Shared builds by link.** A player who wants to show their gear exports it (pastes or PoB) and shares a
  `?g=` link, decoded through `WireIn` like `?s=`. Streamers could post their own: opt-in by construction.

## 39. The attribute Essences — DONE 2026-12-22, one number still assumed

Essence of the Infinite picks its attribute at random among those the base can roll (the maintainer's ruling), and
every planner now scores it so (engineering-notes, "Game mechanics: essences"). Left: whether the pick is even. The
app counts each attribute as equally likely and says so; poe2db publishes no weights. Also not offered: "either
attribute will do" as one target, refused because each counts as a crafted modifier of its own.

## 40. An Essence that only fills a free slot — SHIPPED 2026-12-22

The average cost offers the cheapest Essence on a side with a free position (`essenceFillers.ts`): a Magic item holding
everything asked for becomes a finished Rare for certain, where a Regal lands its modifier on either side. A Staff with
the gem level T1 and "any prefix": 207.30 → 68.35 ex, a Wand with one prefix, one suffix and "any prefix": 297.45 →
146.46 ex, both when the item must end as a Rare; no measured solve got slower (docs/validation.md). Beside a crafted
target or the essence-cycle remover it is played only where it finishes the item, because junk counts do not remember
that one of them is crafted. Left: the fixed step lists do not play it.

## 41. The bone and Omen of Light loop read low — FIXED 2026-12-22

The junk a bone lands was read as ordinary junk, so its family left the next Exalt's pool even when the bone had drawn a
desecrated modifier, which is in no Exalt's pool. The Staff it was found on read 8.6% low; it now reads about 2.5% high,
like the other crafts measured (docs/validation.md). The Omen of Light itself was not at fault.

## What 1.0 means — ALL FIVE SHIPPED, prepared 2026-09-02

The definition written on 2026-09-01 was: §7 the docs describe the app that exists, §8 prices refresh
themselves, §9 a linter runs in CI, §10 five browser tests run in CI, §11 belts ship. It was costed at
"roughly a week" and took two days. **All five are done**, and §12 (Omen of Whittling) and §14 (Omen
of Greater Exaltation) landed on top of them.

Prepared, not released: `package.json` is at 1.0.0, the header no longer says BETA and reads its
version from the manifest, and `docs/CHANGELOG.md` carries the 1.0.0 entry. **Nothing is pushed** —
the release goes out when the maintainer says so.

Released 2026-09-02. The flow is now: work on `beta`, check its Vercel preview, fast-forward `main`,
then `git tag vX.Y.Z && git push origin vX.Y.Z`.
`build-release.yml` fires on the tag, builds the site, names the artifact from `package.json` and
attaches it to a GitHub release. Vercel deploys from `main` independently of the tag.

Worth doing in the same session, since a release is when people look: post the Discord ask for
desecrated-bone counts (§15), which is now the only item left in the README's Short-Term list.

## Recently closed

- **Feedback is reachable, and the desktop promise is gone** (2026-08-23). The header's action block
  was `hidden md:flex`, so on a phone there was no Discord link and no way to report a bug — the exact
  loop the launch depends on. It now wraps and compacts instead of disappearing, with an explicit
  `aria-label` on every action (hiding the text would otherwise leave the emoji as the accessible
  name). A new **Report a problem** panel builds a paste-anywhere report carrying the share link that
  reproduces the user's exact craft; it offers Discord alongside GitHub, since most players have no
  GitHub account. The "⬇️ Desktop App" button promised an Electron build removed on 2026-08-22 and is
  gone; `docs/DOWNLOAD.md` now says there is nothing to download.
  Found on the way: `decodeWorkspace` counted an EMPTY base id as a lost id, so a link shared from a
  fresh workspace announced "2 mods in the link no longer exist" — no mods, nothing missing. The
  message also called a dropped base a "mod".

- **The evidence trail is current again** (2026-08-23). `docs/validation.md`'s last section was dated
  2026-08-21, so five mechanic changes existed only in commit messages — the boss-omen gate, armour's
  untargeted draw, the one-essence cap, perfect essences from white plus the missing ilvl-72 gate, and
  VI convergence reporting. Each is now recorded WITH ITS EVIDENCE QUALITY, which varies: two rest on
  user rulings, one (the desecrated weight) is an outright assumption and is flagged as the largest
  unverified number in the app. `docs/copy-audit.md` had also drifted into contradicting itself in
  three places — every row is now closed and marked.

- **Search effort is the user's setting now** (2026-08-23). Three solver caps were hard-coded guesses
  about someone else's patience: VI's sweep cap, the budget search's node cap, the orb search's plan
  cap. One `Search effort` preset drives all three, and the caps already announce themselves, so the
  loop closes: the app says where it gave up, the user decides whether to pay for more. Measured on a
  6×T3 Wand craft — the old default only searched `strongest-only` (5,760 plans); Patient reaches the
  full search (622,080), 108x more. `standard` reproduces the old behaviour exactly.
  Also: the solve progress bar now reports the max of two monotone measures (residual closed, budget
  burned), so it keeps moving when convergence stalls instead of freezing at 92%.

- **The desecrated weight is an assumption, and the app says so** (2026-08-23). poe2db publishes none
  (reports 1 for every row); all 527 now carry 1000. Body Armour goes 1-in-121,510 → 1-in-132. Only the
  UNOMENED draw inherits the assumption — the boss-omen path is count-uniform — so `assumedOdds` keys
  off the actual plan steps and `PriceBasisNote` drops its "odds are exact" claim only there. Armour
  MDP solves went 6s/unconverged → 159ms/converged as a side effect.

- **The MDP silently returned unconverged numbers** (2026-08-23). Value iteration bails at
  `maxIters` (100k) on long-odds crafts, and because VI 0-initialises and climbs, the value it returns
  is a strict LOWER BOUND. Nothing said so — `expectedCost` came back looking like an estimate and the
  UI printed it as a plain figure. `MarkovResult.converged` now carries it end to end, and the panel
  renders "≥ x" with a note that the real cost may be far higher.

- **The silent alternatives panel, and mobile mod columns** (2026-08-22). `AlternativesView` returned
  `null` on an empty frontier, so it just wasn't there — and an existing test asserted
  `toBeEmptyDOMElement()`, pinning the bug as intended behaviour. It now explains itself. Note the
  entry in this list previously claimed a low budget caused it; that was **wrong**. Row 0 is the exact
  target and enters with `bestP = -Infinity`, so it survives at any odds — verified at a budget of
  0.0001 ex. Rows only run out when every variant tried was unplannable, which is about the base and
  item level. The message says so rather than blaming the budget.
  Also: the prefix/suffix mod columns in both the Lab and the item builder were a bare `flex gap-4`
  that never stacked, crushing the mod text on a phone. Now `flex flex-col sm:flex-row`.

- **One essence modifier per item, and Lab support for perfect essences** (2026-08-22). Nothing capped
  the essence count: `fromItem.ts` built one `perfect-essence` op per perfect target, the MDP gave each
  its own action, and `optimize.ts` counted only `source: 'essence'` — so all three would plan an item
  carrying two essence modifiers, which the game forbids. `isEssenceMod` is now the single predicate
  they all count with. The Lab also lists perfect essences and plans them from white by sacrificing a
  placed mod and re-adding it with an Exalt. Fixed alongside: the perfect-essence path had **no
  item-level gate** at all (every such mod is ilvl 72).

- **Copy-audit rows 3, 4, 5, 6** (2026-08-22). The empty-frontier fallback no longer tells players the
  target is impossible; the two error headers name the planner; the from-item panel says which of its
  two cost models is the optimistic one. `FrontierView.test.tsx` pins the empty state.

- **Armour desecration in Item mode** (2026-08-22). The MDP gated every desecrate action behind a boss
  omen, so armour — 342 of 527 desecrated mods — reported `feasible: false` for a craft the game
  performs happily. `markovActions.ts` now offers the untargeted draw (weighted over the combined
  normal ∪ desecrated pool, mirroring `desecrationProbability`) on every base, with the boss variants
  layered on top only where the omen is legal. It also restores desecration for a player who has
  excluded every omen, which was broken on weapons too.

- Desecration empty state told players a legal filler → annul → Desecrate route was impossible (2026-08-22).
- Price line rendered as broken English when the sheet's caveat became a full sentence (2026-08-22).
- Boss omens gated to Weapon/Jewellery bases — they were being planned on armour, where the game
  refuses them (2026-08-22). The follow-on is the item above.

## 42. Catalysts and the Omen of Catalysing Exaltation — in the true cost since 2026-12-25 (estimated); the rest OPEN

**Built 2026-12-25** (`markovCatalyst.ts`; engineering-notes "Catalysts", validation "Catalysts in the true cost"): 20% quality and the omen as one move, ×4,
marked as an estimate. **Still open:** a real count of the boost; whether it works on both modifiers of a Greater Exaltation (beside a side omen it does: the maintainer, 2026-12-28; planned since 2026-12-30); less than 20%, and 40%
on a Breach Ring or with the "+20% to Maximum Quality" Essence, which players ask for; quality already on a held item; the step lists. Check my method
has them since 2027-01-01; Odds of one orb leaves them out on purpose, its odds being exact. What was read before building:

The omen makes the next Exalted Orb spend all of a Ring's or an Amulet's catalyst quality to make
modifiers with the catalyst's tag likelier (its own text). A player's video builds a +4 Melee amulet on it.

- **Which modifiers:** 13 catalysts, one tag each (Life, Mana, Defences, Physical, Fire, Cold, Lightning, Chaos, Attack, Caster, Speed, Attribute,
  Minion), on Rings, Amulets and Grasping Mail. "Refined" ones are for Jewels only (RePoE's texts). Our modifiers already carry the tags.
- **How much likelier: published nowhere.** ×4 at 20% quality in the video (a few hundred rings); Craft of Exile's calculator is reported to use
  1 + 0.2 × quality, so ×5 at 20%, then +0.12 per % above. Two Reddit tests of 100 tries each fit that, and little else. Whatever is
  used has to be marked as estimated.
- **Quality per catalyst:** 1% or 2% (the maintainer, 2026-12-24), so about 14 for 20% if both are as likely. Whether it is a roll or depends on
  the item level is open. The cap is 20%, 40% on a Breach Ring or with Essence of the Breach.
- **How much it is used:** in three episodes of a profit-crafting series (2026-12-25) every amulet and ring that takes an Exalt takes it with a catalyst and this
  omen, for attributes or a defence.
- **Prices:** poe.ninja has all 13 in `type=Breach` and the omen in `type=Ritual` (about 24 ex that day; catalysts 5 to 110 ex each).
- **Looked for again on 2026-12-25, still no real test.** GGG's text gives no number (poe2db). The only formula is the Craft of Exile one above. On the official forum:
  3 hits in 3 at 20% with the omen alone, 0 in 3 with a second omen beside it, "around 10" misses in another post, no quality given.
  The episodes named below read as about 5 hits in 7 on attributes (from transcripts): 4% likely with no boost, 55% at ×4, 66% at ×5. So a boost, its size unknown.
  Open too: whether both modifiers of a Greater Exaltation get it.
- **Cost of one try that day:** a side omen aside, a Perfect Exalted Orb 666 ex, 14 Flesh Catalysts about 160, the omen about 24. For Life on an open amulet prefix (10% → 35% at
  ×5) that is about 6,700 → 2,400 ex a hit. Spirit has no catalyst tag, so nothing helps it.
- **A video with 60% quality (2026-12-26, `irpacXI7A48` on YouTube; two screenshots from the maintainer).** A Breach Ring (+20% to Maximum Quality) with that modifier once more
  goes to 60%. Before: 60% Fire quality, three prefixes, no suffix. After one Perfect Exalt with this omen and the Omen of Greater Exaltation: +14% to all Elemental
  Resistances and +33% Fire Resistance, no quality left. Both have the Fire tag. At item level 81 that is 1 in 128 with no boost, 1 in 44 if only the first modifier gets ×4,
  1 in 13 if both do. So the omen works beside Greater Exaltation, and more likely than not on both. One try only.
- **What it could be worth:** at ×5, a Perfect Exalt on an open prefix (Spirit on the item, item level 82) lands Life or % Life 35% of the time instead
  of 10%; at ×7.4 (40% quality) 45%.

## 43. What a bone offers — BUILT 2026-12-26, boss omens 2026-12-30; two points OPEN

Rebuilt on the 8% a player read in the game's files and Krakenbul (Prohibited Library Discord) counted over 200 bones: one side; one desecrated modifier for certain where the side has
any; 8% for each of the other two (`bone.ts`, docs/validation.md "What a bone offers"). Left, each needing counts from the game
(`scripts/bone-count.mts` reads them):

- **(Settled 2026-12-28) A boss omen.** All three are that boss's, none twice: 24 of 24 offers in eight filmed reveals. In the planners since 2026-12-30.
- **The side.** Taken as even when both are open. Needed: bones on items with a free prefix and a free suffix, noting which side came up.
- **Every kind of bone.** The 200 were on a bow. 40 bones on a helmet fit (22 seen, 23 expected). Not counted: ribs and collarbones where the
  side has desecrated modifiers.

## 44. The Fracturing Orb — in the true cost since 2026-12-25; the rest OPEN

The true cost plays it (`markovFracture.ts`; engineering-notes "The Fracturing Orb"; measured in docs/validation.md). Left out, to build if players ask:

- **The fixed step lists** (`optimize.ts`, `fromItem.ts`): a list that counts on locking a named modifier has a one-in-four step in it.
- **Odds of one orb** has no row for it. The answer is 1 in the number of modifiers it can lock.

## 45. Fluxes — OPEN, found missing 2026-12-25

Blazing, Chilling, Crackling and Void Flux turn an item's resistances into Fire, Cold, Lightning or Chaos. Sources differ on whether Void Flux takes every elemental
resistance or one, and poe2db has no page under those names. On a finished item any resistance would then do for the one wanted, so "Cold T1" could be asked as "any resistance
T1" plus a Flux. The PoE2 wiki (2026-12-16) says each turns ONE random resistance modifier, hybrid and maximum resistances included, never a fractured one and never into a type the item already has. That settles the text.

## 46. A six-modifier Amulet needed 3 GB — DONE 2026-12-25

Now under 0.9 GB (`markovCompile.ts`; validation.md, "A six-modifier Amulet's memory"). Its time halved the same day, 37 to 17 s (validation.md,
"Building the biggest crafts"). What is left there is mostly state keys: they are strings, written and looked up once for each of 7 million outcomes.

## 47. A held item can cost far more than starting from scratch, and the page does not say so — DONE 2026-12-26

*Start over or keep going?* sits above the answer: both costs, the cheaper one marked, and a button that opens the craft from white in Plan from scratch, with Undo (2026-12-27).

## 48. Catalysts make a big Ring craft ten times slower — PARTLY DONE 2026-12-26

89 → 64 s and 2.4 → 1.8 GB at the same cost (validation.md, "The slowest Ring"); the building now has a clock when the plan without bones can answer. What is left is mostly items
with a locked modifier, 264,000 of 359,000 states, which bring the cost down by 4%. Next to try: number keys instead of strings, or knowing beforehand which locks can pay.

## 49. "No route with the currencies you have" takes ten seconds to say — DONE 2026-12-31

Gloves wanting the Greater Essence's Rarity with Greater Essences ruled out took 9.3 s when this was found, and under a second when timed again (Life beside it, 2026-12-31). It now takes a
tenth, and says which modifier and which currency (`noSource.ts`). The generic sentence stays for a craft where no one modifier is the cause: every orb that could finish it
ruled out, say.

## 50. A six-modifier Dagger gets no number from white at Standard — DONE, seen settled 2026-12-31

The desecrated double Projectiles, flat Physical T1, Physical % T2, Critical Hit Chance T1, Critical Damage T1 and the Perfect Essence's Corrupted Blood. On 2026-12-26 it stopped at 20 s with no number.
Measured again at Standard on the shipped prices, with nothing done for it by itself: an exact 603,155 ex at item level 75, 645,651 at 78 and 697,727 at 81, about 41 s each with the three
running at once. Which of the changes since did it was not looked for.

## 51. ~~A cheap craft on a held item reads up to 4% low: its own unwanted modifiers are averaged~~ — DONE 2026-12-31

The state counts two unwanted prefixes, and the plan averaged over which two. On a held item they are known. A second pass now lays states that remember which of them are still on the item, and works each move out with those as part of
the base (`markovOwn.ts`; engineering-notes, "Which junk is on the item is a matter of what PUT it there"; validation.md, "The unwanted modifiers an item came with"). The Dagger this was found on: 289.6 ex shown and 3.8 to 4.1% dearer to
play, now 301.2 and within 0.2%.

**Left as it was:** a Forgemark, a Fracturing Orb and an Essence that picks at random still read average ones, a Magic item's own are not told apart, and with no place free nothing changes (96 crafts, 0.1% at most). What is newly rolled is
still averaged on every craft: item 68.

## 52. The Mark of the Abyssal Lord: Essence of the Abyss, then a bone — in the true cost since 2026-12-30; points OPEN

The essence takes a modifier off and puts the Mark on; the next bone always takes the Mark off for an unrevealed desecrated modifier "of a higher tier" (poe2db). No planner plays it. Another
planner does, and it looks like most of the gap on a Stoic Sceptre of item level 82 (Mana T1, Spirit % and Spirit + Mana at T4 or better, Effect of Socketed Augment Items; a new base at
350 ex; other modifiers allowed on both sides): 26.8 div here, 20 there, with about 35 essences and 35 Preserved Jawbones in the plan.

**The rule to build (the maintainer, 2026-12-28): a bone on the Mark leaves out modifiers under 40% of the item level.** Five reveals in game that day, patch 1.0, on sceptres (no desecrated modifiers, so
all three choices are ordinary), Preserved Jawbone, no omen. The levels of the modifiers offered:

| Item level | Side | Levels | 40% |
|---|---|---|---|
| 80 | suffix | 79, 75, 44 | 32 |
| 79 | prefix | 60, 60, 54 | 31.6 |
| 78 | suffix | 35, 32, 33 | 31.2 |
| 79 | prefix | 60, 60, 33 | 31.6 |
| 79 | suffix | 33, 58, 42 | 31.6 |

About half of what a plain bone offers there is lower, so 15 of 15 above the line is about 1 in 25,000 by luck. The 32 rules out a fixed 33 (poe2fun.com) and an Ancient bone's 40. The PoE2 wiki is reported
to say 40% too. **Not tested:** a low item level. A fixed 31 or 32 would have looked the same here, and would differ on an item under level 75 or so. Read, not tested: an Ancient bone adds nothing on
top, a reroll with Abyssal Echoes keeps the effect (poe2fun.com). The wiki also says a modifier with no tier high enough keeps its best one.

**What it is worth on that sceptre, at item level 82, so from level 33** (chance a bone offers it, on the last open prefix):

| Bone | Spirit % T4 or better | Spirit + Mana T4 or better | One try |
|---|---|---|---|
| Preserved | 8.5% | 14.7% | 3 ex, omens aside |
| Preserved, on the Mark | 19.5% | 34.1% | about 80 ex, the essence and its Crystallisation omen included |
| Ancient | 27.4% | 25.9% | about 2,750 ex, with the Necromancy omen |

**Built** 2026-12-30 (engineering-notes, "desecration and bones"; validation.md has the costs). That Sceptre went from 28.6 to 16.0 div.

**Corrected** 2027-01-01: the essence is refused on an item that holds a desecrated modifier, and plans had repeated it there. That Sceptre's 16.0 div is too low (validation.md, "No Essence of the Abyss on a
desecrated item").

**Open:** a test on an item of a low level (say 40); whether the three choices are on the side the Mark was on; whether the essence is refused beside a crafted modifier it would
surely take off (either side equally often is settled by the wiki, 2027-01-01); an Ancient bone on the Mark, and the
Mark in step routes.

## 53. ~~Any elemental resistance, one or two~~ — DONE 2026-12-31

One row in the picker, then "any one" or "any two" on it (`src/lib/modGroups.ts`, `packages/optimizer/src/repeats.ts`; validation.md has the costs and times). Chaos Resistance is left out: its tiers roll
other values.

**Left:** "any attribute" could be a shortcut the same way. The nightly random crafts never ask for two of a choice. Fluxes (item 45) would go further: any resistance could then be turned into the one wanted.

## 54. Bloodvials — OPEN, asked by a player 2026-12-30

Season currency that marks an item with a "Bloodforged" suffix: about 70 of them, by vial (Komaki 27 for weapons, Eldra 17 for armour, Rithva 11 for amulets and rings, Sevira 13 for amulets and belts),
listed with their levels at poe2db.tw/us/Bloodmarks. No weights are published, and no other tool read on 2026-12-30 gives any. The plan: even odds, marked "estimated", as was done for a boss's
modifiers. What is known of how a Bloodmark behaves is in item 37.

## 55. Modifiers only a Breach ring can have — OPEN, found 2026-12-30

Asked for by a player too (Mnemonic Ring, Mana Cost Efficiency), 2026-12-28.

A video shows "otherworldly" ring modifiers, such as a Mana Cost Efficiency prefix up to 26%, that he says cannot be rolled: only found on the drop. The poe2db pages read do not list them, so a pasted ring
that has one reads as not recognised. The same rings can go to 40% quality, which the catalysts of item 42 do not count either.

## 56. ~~Talismans~~ — DONE 2026-12-31

One row, `Talismans`, for all 31 bases. Numbers: docs/validation.md, "Talismans". Left: no starter recipe, for the reason Swords have none.

## 57. ~~Pastes in other languages~~ — DONE 2026-12-31

Three of nine reported items were in Portuguese, Russian and Japanese. The page reads all nine languages the game has beside English and Simplified Chinese: `pasteLanguage.ts`, one file per language in
`data/languages/`, loaded when an item in it is pasted (engineering-notes, "Reading real items"; validation.md, "Pastes in nine other languages").

Left: the rows show the English lines, and no real item was at hand in German, Portuguese or Thai. A rune's own line (`(rune)`) stays untranslated, so a rune is known by the modifiers the item holds, not by its line.

## 58. ~~A Perfect Essence in place of a rolled modifier~~ — DONE 2026-12-31

"use Essence of Hysteria to get the increased Damage with Bow Skills." Seven modifiers roll and come from a Perfect Essence too: six from Hysteria, and Exposure Effect. The planner now offers it by itself wherever the
craft costs at least twice the Essence (`perfectOffer.ts`; engineering-notes.md, "essence twin"; validation.md for the costs). A held Rare gains the most.

**Left:** beside a wanted desecrated modifier the fixed step lists do not offer it; the average cost does.

## 59. ~~Exhaustive runs out of memory on the biggest held items~~ — DONE 2026-12-31

The solver counts what it stores and stops before the browser closes the tab (`markovRoom.ts`, `src/lib/memoryRoom.ts`). Table: docs/validation.md, "Crafts too big for the browser".

Left: Safari and Firefox do not say how much memory they give. The figures used there are guesses (`UNSAID`); an iPhone still has to be tried.

## 60. ~~Big crafts on a held Ring are slow, and some only get "at most"~~ — DONE 2026-12-30

Seven Rings a player waits longest for went from 33–95 s to 16–48 s, and none costs more. The table and what was slow: docs/validation.md,
"Big crafts on a held Ring"; the reasons: engineering-notes, "An item there is only one of". `scripts/ring-speed.mts` times them again.

Left, if it comes up again:

- The craft with three unwanted modifiers on it (row 5) still takes 48 s: 37 of them are the Omen of Whittling's own solve, which only sometimes ends in time.
- The two biggest still say "at most": with locks they are 340,000 and 439,000 states.

## 61. ~~Development packages with known warnings~~ — DONE 2026-12-30

`npm audit fix`: six packages in `package-lock.json`, all used to build and test only. `npm audit` finds nothing now.

## 62. ~~A share link forgets which modifier came from a bone~~ — DONE 2026-12-30

A fourth field on the item's modifiers in the link (`WireItemMod`, `workspace.ts`). An old link opens as it did, and an old page opens a new link without the mark.

## 63. ~~An Amulet's plan opens on an Annulment that can take a modifier to keep~~ — DONE 2026-12-31

It gets its exact cost at Standard now, with the safe first step. Three tangled plans on the way took most of the time (`markovRough.ts`), and the same craft was solved twice. docs/validation.md, "Tangled plans on the way".

Left, if it comes up again:

- A plan cut short can still open on a risk where a safe move costs less: nobody has looked at why.
- On two big Rings the Whittling solve ends "at most" with time left (validation.md, "Exhaustive by default").
- What is left of the Amulet's 29 s is mostly the Whittling pass, building and solving about evenly.

## 64. ~~The nightly random crafts never ask for a Perfect Essence's or an Alloy's modifier~~ — DONE 2026-12-31

They do now, and for desecrated ones, which were never drawn either. The first 600 found two live mistakes on crafts wanting a desecrated modifier, both fixed (validation.md, "Random crafts that ask for everything"), and item 66.

## 65. Ancient bones, catalysts and Abyssal Echoes in the fixed step lists — DONE 2026-12-30

All three, and a bone for an ordinary modifier, without which an Ancient one had no use (`boneAdds.ts`; engineering-notes, validation.md "Every omen a step can take"). Left out: catalysts in *Check my method* and *Odds of one orb*.

## 66. A marked modifier and what a failed bone leaves: the Forgemark's draw, 1.5 points off — OPEN, found 2026-12-31

A cheap white Staff plays 2 to 3% dearer than shown (random crafts 172 of seed 20261232 and 7 of 20261233), after the 5% and 6% of the day it was found: the Forgemark now reads what its marks leave (validation.md, "Random crafts that ask
for everything"). What is left is on the mark that takes a bone's own modifier off: 18.2% planned, 16.7% on the dice (± 0.5). The two others on that side were there when the bone MISSED, and it misses more often beside light
families than beside heavy ones. The plan does not record that, only how many there are. Item 51 is the same kind of gap.

## 67. ~~A bone's unwanted modifier is put at a desecrated one's level by the Whittling plan~~ — DONE 2026-12-31

Random craft 99 of seed 20261234: Gloves of item level 61 with Cold and Lightning Resistance to keep, Critical Hit Chance T1 and flat Cold T5 to add. 50,577 ex shown, played 53,226 on average (+5.2% ± 0.5, six plays of about 7,000 crafts).

**The cause:** a plan with the Omen of Whittling remembers the level band of each unwanted modifier, and spells one a bone left in the band of the desecrated ones only (`carvedBand`, markovLevels.ts). Under item level 65 or so no
desecrated modifier lands, so what the bone leaves is always an ordinary, lower one. No state says that (`readBands`, `odd`): the play falls back on the plan without bands (about 13 moves a craft start or end on such a state), and the
price does not know. At higher levels it happens too, on the ordinary share of what bones leave.

**Done:** on a side where a bone never offers a desecrated modifier, the state remembers the band of the ordinary one it leaves (`boned`, markovLevels.ts; engineering-notes.md, "The MDP solver"). The craft above now plays at its cost.

**Left:** where a bone does offer one, an ordinary modifier the player keeps instead is still counted at 65. The gate's crafts with bones play within 2% of their cost that way.

## 68. What is newly rolled is averaged as if a plain roll put it there — OPEN but rare, measured 2026-12-31

Seen once item 51 no longer hid it. The plan counts unwanted modifiers that landed during the craft and takes average ones, by one rule for how they came. Two crafts where that shows:

- Random craft 160 of seed 778 (Targes, item level 61, any places free): 87.7 ex shown, plays 2.6% dearer (± 0.2). Greater Exalts can land only three different prefixes there, the plan averages over five, and an Omen of Abyssal Echoes at
  964 ex is used 8.0% of the time for 7.1% planned.
- The Wand of `markovOwn.test.ts`, wanting Spell Damage: about 3% dearer. Increased Mana is most of the unwanted weight; on an item full of new ones a bone finishes 10.1% of the time for 10.7% planned, about twice a craft.

Rare: of 32 random held crafts of four or five modifiers this was the one. Measured over all kinds of craft (validation.md, "Do plans cost what they say"): 0.09% dearer on average (± 0.10), and none of 74 looked at one by one was off by 1%. The state
would have to say what kind of roll landed them, on every craft, so every solve would grow for it. Not worth it as things stand. Items 51 and 66 are the same kind of gap.

## 69. ~~Two outcomes in the same words in Craft along~~ — DONE 2026-12-31

Not only the unwanted prefix from a bone beside another: of 9,029 situations in 113 random held crafts, 911 had two buttons that read alike, for five reasons. A wanted modifier below its tier taken off read "Nothing that helps", which
was wrong. Now none, over 9,432 situations of two seeds; `ownJunk.test.ts` walks random crafts for it.

## 70. ~~Building big crafts up from smaller ones no longer pays~~ — DONE 2026-12-31

`markovBuildUp.ts` solved a craft of four or more modifiers from its smaller ones first, and a held item that can be bought again from two. Since a plan is costed in milliseconds
(2026-12-25) the guessed start is as good: the same cost in the same time on nearly every craft measured, and the build-up had lost one its answer (validation.md, "Built up against guessed").
Taken out, with its part of the progress bar, the Tablets tab's `smallLattice` and `scripts/build-up.mts`.

## 71. Does a Perfect Essence need the item's level? — OPEN, 2026-12-31

The planners never offer one below its modifier's level (72 for most). A real level 71 Belt holds a level 72 one (Sidekick #1167, `pasteLanguage.fixtures.ts`). One item, perhaps of an older patch: try one in game on an item
under 72. A second sign: a Greater Essence of Abrasion on an Act 2 weapon gave it "a level 48 requirement", a level 60 modifier (official forum, thread 4020634). Two guides say otherwise. If it works, drop the gate in `plan.ts`, `essenceForcedProbability`, `markovProblem.ts`, `essenceTwins.ts` and `removerPick.ts`.

## 72. Hinekora's Lock — OPEN, from a video, 2027-01-01

It shows what the next currency will do to the item. A player's Greatsword (validation.md, "A seven-modifier Greatsword, filmed") used about five at 340 to 400 div each, to take one unwanted suffix off a six-modifier item without risk.
No planner knows it. What he shows:

- Each currency has one fixed result on a locked item, so he looks at many and plays the best: Annulment, Dextral Annulment, Chaos and Dextral Chaos gave different ones; Greater and Perfect Chaos took the same modifier off.
- Nothing good among them: another currency is used and the item locked again.

The wiki adds that tiers of one currency give different results, against the last point of the video for Greater and Perfect Chaos, and that any change to the item ends the Lock.

As a move it would be "the best of several outcomes, for the price of the Lock", which a solve can hold. To settle first, in game or from a source: which currencies share a result, and whether a second Lock on an unchanged item shows
the same ones. Worth it only on crafts of thousands of div.

## 73. A rule can't ask whether a wanted modifier came from an Essence — OPEN, found 2027-01-01

An item holds one modifier an Essence gave. Once a wanted one did, the Essence of the Abyss and any other are out, so the best move changes, and *Check my method* has no test for it: a slot reads "on the item" either way. It is the
main reason left why the best plan cannot be written whole (14 of 92 random crafts; validation.md, "The best plan as rules, with the Essence of the Abyss"). A test "Modifier from an Essence: none / on the item" would say it. Only a
few of those plans (3 of the 14) are short enough to be filled in whole; for the others it would only make the first moves right.
