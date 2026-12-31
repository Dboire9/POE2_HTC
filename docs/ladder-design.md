# The ladder planner: design note (TODO 27, phase 2a)

Written 2026-12-10 against `beta` at 7a3edbe. Sections 0 to 12 are the design as approved; phase 2b built it the same
day and section 13 records where the build differs. Phase 3 (Whittling, Erasure) is still design only. Line numbers are
from that commit. The numbers in section 9 were produced by a scratch prototype (not committed) that
drives the real `createActionSpace` and `markovFromItem`; phase 2b turns that fixture into tests.

## 0. Summary of decisions

1. **The ladder is a restricted MDP, solved exactly.** Same craft, same action space, same outcome
   distributions as the true cost; the only difference is which moves are LEGAL in a state. Agreed with
   the proposal, with the changes below.
2. **The state must carry the full ORDER of the locked mods, not (L, Y).** After a fall the new "last"
   is the mod locked before Y, which (L, Y) does not know. State = (S, B, jp, js): S the ordered stack
   of locked positions, B the set of blocked targets, jp/js junk counts. B is the `blocked` mask the MDP
   already has; the proposal left it out.
3. **Legality is structural and net-effect:** a move is legal in a state iff every outcome with positive
   probability loses no locked mod except possibly the last one in S. A landing pushes onto S (any
   target that lands, not only the one aimed at), a loss pops.
4. **Without Whittling/Erasure the ladder is a sub-policy-class of the true MDP**, so V_ladder >= V_MDP
   by construction (proof in 2.4). It is strictly larger on the worked example (28/3 against 7) and equal
   on a craft with no spare slot (20/3 both).
5. **The per-rung renewal form of TODO 27 is the value of one specific policy, not of the optimum, and
   it is wrong when a retry does not return to the same state.** On the worked example it says 5.5
   where the exact answer is 19/3 (section 9.4). The exact formulation replaces it; the renewal form
   survives as a test oracle for the policies where it does apply.
6. **No restart** in v1. A held Rare has none in the MDP either, and a below-Rare start is refused.
7. **States are found by forward search from the start over legal moves** (not enumerated), then solved
   by policy iteration. Phase 2 worst case enumerates 12,040 states for six targets at 3/3 (the MDP: 2,916).
8. **Phase 3 level classes are INTERVALS between the craft's target levels, not a binary
   "below/above"** (section 7.2: a binary class is wrong the moment a lower-level target is locked).
   Whittling and Erasure+Whittling are then exact where legal, and refused where the removal is not
   determined (ties, high rolls, two equal candidates on different sides). Refusal costs savings, never
   correctness, and that is why the replay can agree.
9. **The Monte Carlo checks supports, not just means:** every real transition must lie in the model's
   outcome set (count of violations must be 0), and no locked mod beyond the last may ever be lost.

## 1. What the proposal gets right, and what it changes

Right: the ladder is the MDP with a legality rule; moves are today's moves; a fall pops the last mod;
properties (1) to (3) are the right tests. Two of the three need a precise statement (2.4).

Changes:

| Proposal | Change | Why |
|---|---|---|
| State (S, jp, js) | State (S, B, jp, js) | `blocked` is how the MDP represents a target rolled below its tier or a same-family sibling (`markovState.ts:148`). Dropping it makes the add distribution wrong (a blocked family is out of the pool) and hides the off-tier mod that must be annulled. |
| DP over (L, Y) in TODO 27 | Whole ordered S | A fall of Y exposes the mod locked before Y. (L, Y) forgets who that is, so the cost of the next fall is unknown. |
| Closed form E = (c + f E_reclimb) / p | Exact solve; closed form kept as an oracle | See 9.4. A retry lands in a state with junk on it, which is a different state with a different cost. |
| Phase 3 junk class: below every locked level, or at/above the lowest | Interval classes over the craft's cut points | See 7.2. Locking a lower-level target moves the threshold; a binary class cannot be re-read against it. |
| Restart "from the start state, or not at all" | Not at all (v1) | 2.6. |
| Light with Annulment | Deferred | Light removes the Desecration-flagged mod; the flag axis exists only with Desecration, which the ladder refuses (3.4). |

## 2. The formulation

### 2.1 The craft

Taken from `resolveProblem` (`markovProblem.ts:44`), unchanged: the resolved target positions `list`,
slot masks, sibling and obstacle handling, side caps `limits` (fractured junk already folded in, TODO 28),
`spare` free slots, prices, policy exclusions, start state `s0`. The ladder calls it, so every refusal the
MDP makes by name is inherited and the two solves define the craft identically.

### 2.2 State

`LadderState = (S, B, jp, js)`

- `S`: ordered list of target POSITIONS (indices into `list`) that are present at their required tier and
  not fractured. Fractured targets are always locked and never in S. The last element is "last-locked".
- `B`: bitmask of blocked positions. `present = mask(S)`, so `(mask(S), B, jp, js)` is exactly an MDP
  `McState` with `flagged = none` and `rarity = rare`. That projection `proj` is how the ladder calls the
  MDP's action space.
- `jp`, `js`: junk per side, bounded by the side caps through `limitsOf` (already in `limits`).

Key: a string `S.join(',')|B|jp|js`. It is a refinement of the MDP key; no information is removed.

### 2.3 Moves, transitions, legality

Moves are `actionsOf(proj(state))` from `createActionSpace` (`markovActions.ts:276`, `actionsOf` at 885),
filtered to the currencies the ladder models: Exalt at every priced strength with side omens, Annulment
with side omens, plain Chaos. Costs come from `actionCostOf` (173) through `stepCost`, and the
priced/excluded gates are the ones `pusher` (851) already applies (`stepIsPriced`, `allowsStep`), so a
missing price makes a move unavailable exactly as in the MDP. Light, Desecration, Essence, Transmute,
Augment, Regal and restart are not offered (3.4).

For each outcome `(key', p)` of a move at state `(S, B, jp, js)`, with `t = decodeState(key')`:

- `lost = mask(S) & ~t.present`, `gained = t.present & ~mask(S)`.
- Successor: `S' = (S minus lost) ++ gained`, `B' = t.blocked`, `(jp', js') = (t.jp, t.js)`.
- The outcome is LEGAL iff `lost` is empty or `lost = { last(S) }`.
- The MOVE is legal iff all its outcomes with `p > 0` are legal. `actionsOf` already omits zero-weight
  outcomes (`if (below > 0)` and the like in `addOutcomes`, 380), so "positive probability" is
  structural, not numeric.

Net-effect semantics: a Chaos that removes a locked mod X and re-adds X at its tier gives a key equal
to the old one, so that outcome has `lost = gained = {}` and is legal; a Chaos that removes X and adds
something else loses X, so the move is illegal unless X is last. This is the right reading for phase 2
(the item really is in the same abstract state) and it is the one place phase 3 must be careful (7.5).

Consequences without omens that restrict removal (these are the facts that make phase 2 dull):

- Plain Chaos and plain Annulment can lose any non-fractured locked mod, so they are legal only when
  `|S| <= 1` (the first rung: chaos-spam onto a one-mod item).
- A side Annulment (Sinistral/Dextral) is legal iff the locked mods on that side are at most the last.
- Exalts (any strength, any side omen) never remove anything and are always legal.

### 2.4 Properties

(1) **V_ladder >= V_MDP.** The ladder state refines the MDP state and a legal move is an MDP move with the
same cost and the same outcome distribution (it is the same `ActionDef`). A ladder policy is therefore a
history-dependent policy of the MDP (it reads S). For a stochastic shortest path problem the optimum over
history-dependent policies equals the optimum over Markov policies, so V_MDP(s) <= V_ladder(S, s) for every
state, in particular at the start. Preconditions the test must hold fixed: same prices, same `policy`
exclusions, same `junkFamilies`, same start, same goal (`isAccepting`, `spare`). The informative
comparison is against the MDP restricted to the ladder's currencies (exclude everything else through
`opts.policy`); the plan's gate (against the full MDP) is then implied.
Numerical caveat: a value-iteration or tolerance-stopped number can sit slightly below the optimum (TODO
29); the gate compares with a relative slack of 2e-3 on large crafts and at 1e-9 on hand fixtures.

(2) **A fall loses only the last-locked mod, by construction:** the successor builder in 2.3 rejects any
move with an outcome whose `lost` is not empty or `{last}`. The test is structural: for every edge of
every solved lattice, `lost subset of {last(S)}`; plus a mutation check that widening the rule makes it fail.

(3) **The renewal form of TODO 27 is a special case.** For a policy that plays "attempt, then clean back
to the rung's clean state" the exact policy value equals `(c + f E_reclimb) / p` with `c` the expected
cost of the compound attempt. It is the value of one policy; it is exact only if every retry ends in the
SAME state. When a failed attempt leaves junk (the usual case when a removal can miss) it is not, and
9.4 gives the numbers. The exact solve is never worse than the renewal form.

Also true: a legal ladder reaching the goal almost surely may not exist (2.7).

### 2.5 Goal and start

Goal: `isAccepting(proj(state), slotMasks, spare, obstacles)` (`markovState.ts:348`), the MDP's own test,
so "finished" means the same thing. Start: `s0` classified from the held item (`classifyStart`,
401). If the held item already carries k >= 2 target mods, their ORDER is a plan choice with no cost: a
virtual start node takes the minimum over the k! orders (k <= 6, at most 720 starts, all in the same
lattice). The solver reports which order won.

### 2.6 Restart

None in v1. Reasons: (a) a held Rare has no restart in the MDP, so the comparison would not have one either (`restart` is offered only when `opts.restartCost` is given, `markovLattice.ts:48`); (b) a below-Rare start is
refused (3.4), so the only crafts with a restart are out of scope; (c) restart anywhere but `S = {}` throws
away every locked mod, which is the thing a ladder promises not to do, so the readout would no longer be
rungs. If a from-white ladder is ever wanted: restart is offered only at `S = {}` (nothing locked is lost)
and costs what `opts.restartCost` says, and V_ladder >= V_MDP still holds (restart is an MDP move).

### 2.7 No legal ladder

Compute almost-sure reachability of the goal over LEGAL moves only (`prob1`, `markovLattice.ts:205`, same
fixpoint). A state outside the set has value Infinity: it is "dead". A move with any outcome into a dead
state is worth Infinity (the MDP's rule), so illegal and dead are the same thing to the solver. Report:

- `feasible: false`, `reason: 'no legal ladder'`;
- the witness: the shortest legal path from the start to the first dead state, with the state described
  in words ("a junk prefix on a side that holds two locked mods; only a plain Annulment removes it, which
  could take either"), and for the start state the list of moves with why each is illegal or dead;
- the MDP result beside it (the app already has it), since the MDP route always exists when the craft is
  feasible at all.

Not an error: a craft whose ONLY ladders are very expensive. That is a number, not a refusal.

## 3. Mapping targets, slots, tiers

### 3.1 Required tier

`TierTarget.minTierIndex` becomes `McCandidate.minIndex` inside the resolved position (`markovState.ts`,
`McCandidate`). "Present" means landed at tier index >= `minIndex`; a roll of the same family below it is
`blocked`. The ladder reads this through `addOutcomes` (380) and never re-derives it. Weights at an
Exalt's strength floor come from `modTierWeight` (`pool.ts:17`) inside `succWeightOf`/`anyWeightOf`.

### 3.2 Slots and same-family alternatives

The MDP's resolved `list` already merges same-family alternatives into ONE position whose `mods` sum their
weights (`markovState.ts`, `McTarget.mods`; `markovSymmetry.ts`). The ladder takes the positions as
given, so a slot of three "Extra Fire/Cold/Lightning" is one element of S. Cross-family alternatives in
one slot stay separate positions and `isAccepting` accepts any one per slot (`slotMasks`,
`markovProblem.ts:212`).

One conservative rule: if a slot is already satisfied and a second member of it lands (rare), that
position still enters S and is protected like any other. It could be treated as spare, but that needs a
"needed" flag in the state and buys little.

### 3.3 Canonical encoding

The MDP collapses interchangeable positions with a canonicalising encoder (`encode`,
`markovSymmetry.ts:233`, `permutationClasses`). The ladder must NOT use it: S is a sequence of position
identities and a relabelling inside S changes which is last. The ladder builds its action space WITHOUT
`encode` (the default `encodeState`) and keeps positions distinct. If interchangeable twins make the
state count a problem, canonicalise by relabelling twins in order of first appearance in S, then by index;
decide after measurement.

### 3.4 What the ladder refuses (by name, with the MDP's own wording where one exists)

- start below Rare (white or Magic): the Regal/Transmute chain and restart are out of scope;
- any craft that needs a Desecration or has a bone-flagged mod on the start item: no flag axis, no Light;
- a target whose source is not the normal pool (essence, perfect essence, desecrated): not rollable by
  an Exalt or Chaos, so no legal ladder would exist anyway; say so by name instead of reporting dead;
- everything `resolveProblem` already refuses.

## 4. State count

Counted exactly (scratch script): enumerate ordered S, B, jp, js under the side caps, for T targets
split p prefix and s suffix, caps 3/3. `classes` is the number of junk level classes (phase 3).

| craft | MDP states | ladder, phase 2 | classes = 3 | classes = 5 |
|---|---|---|---|---|
| 2p + 2s | 576 | 1,016 | 8,400 | 35,128 |
| 3p + 2s | 1,296 | 3,316 | 18,804 | 65,592 |
| 3p + 3s (six targets) | 2,916 | 12,040 | 44,901 | 128,196 |

The class columns count junk-class multisets only; blocked classes add to them. Sequences alone are
1,957 for six targets (1 + 6 + 30 + 120 + 360 + 720 + 720), times blocked sets and junk counts.

Two things make the real numbers smaller than this table:

1. **Forward search from the start, not enumeration.** Only states reachable under LEGAL moves exist.
   Illegal moves prune most of the junk the MDP would clean with a plain Annulment, and a policy rarely
   holds two junk mods.
2. **Family exclusion:** a junk family is out of the pool once held, so large junk counts on a side are
   rarely reachable (in the worked example `jp = 2` never occurs, because the only junk family is
   excluded once held).

Is symmetry or merging needed? Not for phase 2: 12,040 is small. For phase 3 the class columns can reach
the low hundreds of thousands in the worst enumeration; the measured reachable count decides, and the plan
is a hard cap (default 400,000 states) that refuses by name ("this craft's ladder is too large to solve
exactly") rather than approximating. If a cap is hit, the first levers are: drop interval classes that no
non-target pool mod populates (exact), then canonicalise twins (3.3).

## 5. Where it plugs in

New files under `packages/optimizer/src/`, each well under 1,000 lines:

| file | holds |
|---|---|
| `ladderState.ts` | `LadderState`, key encode/decode, `proj` to `McState`, `successors(state, outcome)` (lost/gained, push/pop), the legality rule. No solver, no prices. |
| `ladderLattice.ts` | Forward search from the start over legal moves; compiles to `CompiledAction[][]` (the type from `markovLattice.ts:17`); dead-state fixpoint; the "no legal ladder" witness. |
| `ladderSolve.ts` | Policy iteration over the compiled lattice (6.2). |
| `ladderReadout.ts` | Turns the policy into rungs (8). |
| `ladder.ts` | `ladderFromItem(data, prices, start, targets, opts)`: `resolveProblem`, refusals, lattice, solve, readout, and the MDP's number beside it. |
| `ladderReplay.ts` | The Monte Carlo (10). |
| `ladder*.test.ts` | Hand fixtures (section 9), legality, mutation-checked. |

Reused, by name:

| need | existing code |
|---|---|
| craft definition, refusals, start | `resolveProblem` `markovProblem.ts:44` (`McProblem` at 501) |
| moves, costs, outcome distributions | `createActionSpace` `markovActions.ts:276`; `addOutcomes` 380, `removeOutcomes` 454, `chaosOutcomes` 539, `addAfter` 541; `actionCostOf` 173, `pricedStepOf` 118 |
| gating by price and exclusion | `pusher` `markovActions.ts:851` (`stepIsPriced` `cost.ts:330`, `allowsStep`); `stepAvailable` `cost.ts:338` |
| state keys, goal, classification | `encodeState`/`decodeState` `markovState.ts:175`, `isAccepting` 348, `classifyStart` 401, `sideIndexOf` 200 |
| compiled action type | `CompiledAction` `markovLattice.ts:17` |
| tier-window weights | `modTierWeight` `pool.ts:17`, `poolTotalWeight` 33 |
| dense solve | `solveDenseInPlace` `denseSolve.ts:12` |
| removal by level on a REAL item (replay) | `lowestLevelMods` `probability.ts:243`, `chaosRemovalProbability` 340 |
| RNG | `mulberry32` `simulate.ts:17` |
| percentiles | `percentiles` `markovReplay.ts:579` |

Two small extractions in existing files, each held to byte-identical output by the tests that already
pin those files (`markovSplit.test.ts`, `markovReplay.test.ts`):

1. `prob1` (`markovLattice.ts:205`) is a closure; export its body as a pure function over
   `(N, compiled, isGoalIdx, withRestart)`. The ladder needs the same fixpoint over its own lattice.
2. The real-item draws `add` (`markovReplay.ts:204`), `pickTier` (249), `place` (261), `remove` (273)
   are closures inside `replayPolicy`. Extract them into an exported `createItemDraws(ctx, rng)` that
   `replayPolicy` also calls. The ladder replay must use the SAME draws as the MDP replay, or a
   disagreement between the two cannot be attributed.

### 5.1 The solver: reuse or not

Reuse of the OUTCOME machinery is complete. Reuse of `solveLattice` (`markovSolve.ts:14`) is possible
but weak: it needs an `McProblem` and `McLattice` and, with no restart, runs phase A value iteration
only. That chain is slow to converge on rare targets (the contraction is 1 - p per attempt), which is
exactly why the MDP solver added the restart-absorbing closed form (`evaluateClosedForm`, 242) — a
device that does not apply here, since the ladder has no restart.

Plan for 2b:

- **Step 1 (baseline):** a duck-typed `McLattice` from `ladderLattice.ts` handed to `solveLattice` with
  `tolerance` 1e-13. Enough for the hand fixtures and small crafts; costs almost no code. Its limits are
  those of TODO 29 (fixed 2026-12-31).
- **Step 2 (if a measurement spike shows step 1 is too slow or inexact):** `ladderSolve.ts`: Howard
  policy iteration; policy evaluation by sparse state elimination (min-degree order) on the chain of the
  current policy over ALL lattice states, so improvement always sees exact values. This generalises the
  renewal closed form: eliminating the junk states of a rung gives, exactly, the (c + f E)/p form with
  matrices in place of scalars. `solveDenseInPlace` handles blocks up to about 1,000 states.
- **Oracle for both:** in tests, a 15-line value iteration at 1e-14 on lattices up to 200 states; the
  MDP for the V_ladder >= V_MDP property; and the renewal form for the policies it covers.

Decision criterion for the spike: wall time on the six-target craft at 3/3 and agreement with the oracle.

## 6. Solving details

### 6.1 Lattice construction

```
queue <- start state(s)
for state in queue:
  if goal: terminal, no actions
  for def in actionsOf(proj(state)) where currency in {exalt, annul (not light), chaos}:
    outcomes <- successors(state, each (key', p) of def.dist)
    if any outcome illegal: record the move as illegal (kept only for the witness), skip
    else: add compiled action; enqueue unseen successors
```

Legality must be checked on the whole move before any of its successors is enqueued; enqueueing from an
illegal move would put unreachable states in the lattice. Self-loops are hoisted exactly as
`buildLattice` does (`selfProb`).

### 6.2 Reporting

`LadderResult`: `feasible`, `expectedCost`, `mdpCost` (same sheet, same options, solved in the same
call), `gap = expectedCost - mdpCost`, `states`, `solveMs`, `bound` (`exact` only if the solver says so),
`rungs`, `falls`, `reason` and `witness` when infeasible, and the start order chosen (2.5).

## 7. Phase 3 preview: Whittling and Erasure

This is where the first attempt failed (TODO 12b), so it is stated precisely.

### 7.1 Why the MDP's Whittling failed

*(The first attempt, removed on 2026-12-26. The MDP now remembers level bands: docs/engineering-notes.md, "The MDP solver".)*

The MDP state has no level. `markovWhittling.ts` therefore draws each mod's level afresh from its tiers
at EVERY whittle, as an average. On the item, a junk mod that survived a whittle is thereby a high-level
one, and the next whittle will not take it; the average forgets that and re-draws it. The replay took
551 whittles where the model planned 167 (docs/validation.md, 2026-11-22). The error is not in the
arithmetic, it is in the independence assumption between whittles.

### 7.2 The level classes

For each position i let `l_i` be the level (ilvl) of the lowest tier that counts as present for it
(minimum over members of a merged position of `tiers[minIndex].ilvl`). Sort the distinct `l_i` of the
craft's non-fractured positions: `c_1 > c_2 > ... > c_m`. Define for any non-locked mod of level v

    class(v) = #{ j : v < c_j }     in 0 .. m

so class 0 means `v >= c_1` and class m means `v < c_m`. For a locked set S let `theta(S) = min over S of
l_i`, equal to some `c_j*`. A non-locked mod is **strictly below every locked mod** iff `class >= j*`.
Ties (`v = c_j*`) have `class < j*`, so a tie is never counted as below.

State addition: each non-locked non-fractured mod carries its class. Junk per side becomes a multiset of
classes; each blocked position carries a class too (a blocked mod's level is below its own `l_i` but
unknown against the other cuts); siblings the same. Classes are drawn when the mod LANDS, from exact tier
weights: the weight of class k of a pool mod is `modTierWeight(mod, floor = c_{k+1}, cap = c_k - 1)` (floor
0 for k = m, cap the item level for k = 0), the helper the plan calls "a small helper, not new maths".

Why intervals and not a binary class: with a binary "below the lowest locked level" mark, locking a new
target X with `l_X < theta` moves the threshold down. A junk mod marked "below" (level 70 against theta 80)
may now sit above the new threshold 60, and the mark cannot say. Popping X moves it up again and an
"at/above" mod may now be below. Intervals over ALL the craft's cut points answer both directions
because every threshold the plan can ever have is one of the cuts.

### 7.3 Determinacy, and the legality it adds

A Whittled Chaos removes the lowest-level non-fractured mod; ties are uniform (a ruling, `probability.ts:340`).
In ladder state (S, classes), let N be the non-locked non-fractured mods and `kmax` the largest class in N.

- If `N` is non-empty and `kmax >= j*(S)` (strictly below every locked mod): the removed mod is certainly
  in class kmax. If every mod of N in class kmax is the same KIND (same side, and both junk or the same
  blocked position) the removal is determinate: remove one of that kind. If kinds differ (for example a
  junk prefix and a junk suffix in the same class) the order WITHIN the class decides and the state does
  not hold it: the move is illegal.
- Otherwise (N empty, or `kmax < j*`): the lowest mod may be a locked one and which is unknown, because a
  locked mod's actual level is only known to be >= `l_i`. The move is legal only if the removal is
  certain to be the last-locked: `S = {last}` and N empty. Anything else is illegal.

Erasure with Whittling (`whittling-sinistral` / `whittling-dextral`) is the same rule over one side: the
threshold is `theta_side(S)`, the minimum over the locked mods ON THAT SIDE, and N is that side's
non-locked mods. Erasure alone is the uniform removal of that side (the Annulment arithmetic of
`annulProbability`, `probability.ts:269`) followed by a Chaos add; it needs no classes.

The ties, high rolls and tie-like contingencies of TODO 27 therefore do not become modelled falls. They
become states (a junk of class >= its threshold present) in which the Whittled Chaos is illegal and the
solver picks another legal move (a side Annulment, an Erasure Chaos), which may itself fall. The recovery
is whatever the policy chooses, and it is exact.

### 7.4 Why that is exact where it is used, and where it is not complete

Exact: every legal move's outcome distribution is the game's. The add half is the MDP's, with junk split
into classes by exact weights; the removal half is determinate by 7.3, so no probability is averaged over
unknown levels. A junk mod's class is stored when it lands and survives every later whittle unchanged,
so the survivor-selection bias that sank the MDP version cannot arise: a survivor is not re-drawn, and
the only selection (which junk a whittle takes) is a deterministic function of stored classes.

Not complete (the model refuses; it never gets the probability wrong):

- **ties** at equal level between a non-locked mod and a locked one (class strictness refuses them);
- **high rolls:** a locked mod that landed above its required tier is higher than `l_i`; moves that would
  be safe because of that luck are refused. For a start item the held mod's ACTUAL tier is known and `l_i`
  is set to it, which removes this loss for held mods;
- **two candidates of different kinds in the lowest class** (7.3);
- the strict-ness of the classes can make a Whittled Chaos illegal in states where the real order would
  be known to a player holding the item.

Not exact, inherited from the MDP and measured by the replay (not hidden): the `junkFamilies` mean-field.
The MDP's add draws take a held junk mod's family out of the pool ON AVERAGE (`createJunk`,
`markovActions.ts`, TODO 23), because it does not know which junk is held. With classes the ladder does
not know either. Class weights are scaled by the same factor. Set `junkFamilies: false` in the
exactness tests; keep it on in measurements, as in the app, and read the replay gap with that in mind.

Rulings that are not game facts (stay flagged in docs/validation.md): ties uniform among the tied; Erasure
and Whittling stack to "lowest level of that side"; a side with nothing removable offers no step.

### 7.5 Two places to be careful

- A Chaos that removes a locked mod X and re-adds X gives an unchanged key (2.3), but the re-added mod
  has a NEW actual level, only known to be >= `l_X`. Since the ladder uses only `l_X`, this is consistent;
  the replay must also keep the stack by identity, not recompute order from tiers.
- The hooks. `createActionSpace` returns only `actionsOf(McState)`, with no place for a class. Phase 3
  adds two optional parameters, absent by default and byte-identical when absent: a junk-class split at
  the two junk lines of `addOutcomes` (the `junkPref`/`junkSuf` branches), and a removal-odds provider so
  the ladder's determinate removal replaces the uniform one (the `RemovalOdds` shape of `markovWhittling.ts`
  is already what `removeOutcomes` accepts). The class vector reaches them as an extra argument to
  `actionsOf`, not through module state.

## 8. The readout: from policy to rungs

Starting from the start state, follow the solved policy and collect the states it can reach, with visit
rates (forward evaluation of the policy chain). Group them by S. For each S that is reached:

- **rung**: the locked mods (in order) and the next wanted mods;
- **move on a clean item** (`B = {}`, no junk): the policy's move, its cost, and the rung's value;
- **cases**: for each other configuration at this S the policy visits, what is on the item (junk
  prefix, off-tier roll of X, ...), the move to play, and where each outcome leads;
- **outcomes** are labelled by the successor: "next rung" (an element was pushed), "same rung" (S
  unchanged), "fall" (S lost its last), "lucky" (a target other than the aimed one landed, so the
  order differs from the main line).

A player-readable line: "Locked Y, X. On a clean item: Exalt. If a junk prefix lands: Sinistral
Annulment (if it removes X instead, you are back to Y alone; re-climb). If X lands: lock it and go to
the next rung." The main line is the most visited order; other orders are listed as alternatives with
their visit rates. Falls are listed per rung with their probability, which is the "step down one" edge of
phase 5. A state the policy cannot reach is not shown.

## 9. The worked example

### 9.1 The fixture

One base, level 100, a Rare with no mods, two targets: A (prefix) and B (suffix), each a single tier.

| mod | side | family | tier ilvl | weight |
|---|---|---|---|---|
| A | prefix | A | 1 | 1 |
| J | prefix | J | 1 | 2 |
| B | suffix | B | 1 | 1 |

Pools: prefixes {A, J}, suffixes {B}. Prices (ex): Exalt 1, Annulment 1, Chaos 2, Omen of Sinistral
Annulment 2, Omen of Dextral Annulment 2 (so a side Annulment costs 3). No greater/perfect strengths,
no side Exaltation omens, no Whittling. `junkFamilies` on (it is exact here: there is one junk family).
Side caps are the knob: **F1** `limits = { prefixes: 1, suffixes: 1 }`; **F2** `limits = { prefixes: 2,
suffixes: 1 }`. Junk can only ever be J (one mod, since its family is excluded once held), so `jp` is 0
or 1 and `js` is 0.

Add odds used below (Exalt, weights restricted to open sides, families on the item excluded):

- empty prefix side, A and J free: pool A 1, J 2; suffix B 1.
- A held: prefix pool is J only (weight 2). J held: prefix pool is A only (weight 1).

### 9.2 F2 (2 prefixes, 1 suffix): ladder against MDP

Ladder states (S, jp), with the goal `(A,B)` or `(B,A)` at jp = 0. Names: `s0` = (empty), `s0j` = (empty, J),
`a0` = (A), `aj` = (A, J), `b0` = (B), `bj` = (B, J), `abj` = (A,B with J), `baj` = (B,A with J).

Legal moves and values, by state (V is the exact value of the best legal move; the policy is below):

- `baj` (S = B,A; prefix holds A and J, suffix B): only a Sinistral Annulment is legal (a plain one could
  take B, which is not last; a Dextral one only removes B). It removes J (goal) or A (the last: fall to `bj`)
  with probability 1/2 each:
  `baj = 3 + (1/2) bj`.
- `bj` (S = B; prefix J, suffix B; one prefix slot open, pool A only): Exalt lands A for certain:
  `bj = 1 + baj`.
  Hence `bj = 1 + 3 + bj/2`, so **bj = 8** and **baj = 7**.
- `b0` (S = B): Exalt lands A (1/3, goal) or J (2/3, to `bj`): `b0 = 1 + (2/3) bj = 19/3`.
- `abj` (S = A,B; prefix A and J): a plain or Sinistral Annulment could take A, which is not last, so
  both are illegal; Chaos only loops. Only a Dextral Annulment (removes B, the last) is legal:
  `abj = 3 + aj`.
- `aj` (S = A; prefix full; suffix open): plain Annulment removes J (to `a0`) or A (the last; to `s0j`):
  `aj = 1 + (1/2) a0 + (1/2) s0j`. (Exalt would be `1 + abj = 4 + aj`, worse.)
- `a0` (S = A): Exalt lands B (1/3, goal) or J (2/3, to `aj`): `a0 = 1 + (2/3) aj`.
- `s0j` (S empty, J held): Exalt lands A (1/2, to `aj`) or B (1/2, to `bj`): `s0j = 1 + (1/2) aj + (1/2) bj = 5 + aj/2`.
- `s0` (S empty): Exalt lands A (1/4, `a0`), B (1/4, `b0`) or J (1/2, `s0j`):
  `s0 = 1 + (1/4) a0 + (1/4) b0 + (1/2) s0j`.

Solving: `aj = 1 + (1/2)(1 + (2/3) aj) + (1/2)(5 + aj/2) = 4 + (7/12) aj`, so **aj = 48/5 = 9.6**,
`a0 = 7.4`, `s0j = 9.8`. Then

    V_ladder(s0) = 1 + (1/4)(7.4) + (1/4)(19/3) + (1/2)(9.8) = 28/3 = 9.3333...

Every other legal move was costed and loses (for example at `b0`: plain Annulment 10.33, Chaos 11.67; at
`bj`: plain Annulment 9.07, Sinistral 9.33; at `aj`: Chaos ties the Annulment at 9.6).

The MDP on the same craft (`markovFromItem`, `solver: 'policy'`, tolerance 1e-13) gives **V_MDP = 7**
exactly. Its policy differs at the state the ladder forbids: with A, B and J all held it plays a PLAIN
Annulment (1/3 J, 1/3 A, 1/3 B): `V(A,B,J) = 1 + (2/3)(6) = 5`, `V(A,J) = V(B,J) = 6`, `V(A) = V(B) = 5`,
`V(empty, J) = 7`, `V(empty) = 1 + 1.25 + 1.25 + 3.5 = 7`. The ladder cannot play that move (it risks two
locked mods), and because the order in which A and B land is not under the player's control here (no side
Exaltation omen is priced), it pays for it.

Per state, V_ladder >= V_MDP everywhere:

| state | ladder | MDP |
|---|---|---|
| empty | 9.333 | 7 |
| A | 7.4 | 5 |
| B | 6.333 | 5 |
| empty + J | 9.8 | 7 |
| A + J | 9.6 | 6 |
| B + J | 8 | 6 |
| A,B + J | 12.6 | 5 |
| B,A + J | 7 | 5 |

**V_ladder = 28/3 > V_MDP = 7.** The gap (2.33 ex, +33%) is the price of safety on this craft. The
side-annulment omen price moves it but does not close it: at omen price 0 the numbers are 20/3 against
16/3, at 0.5 they are 22/3 against 37/6 (scratch runs).

### 9.3 F1 (1 prefix, 1 suffix): equal

With one slot per side, the two locked mods fill the item, so there is never junk to remove while both
are locked and legality never bites. States: `s0`, `s0j` (J on the full prefix side), `a0`, `b0`, `bj`.

    a0  = 1                                   (Exalt: suffix is the only open side, B certain)
    b0  = 1 + (2/3) bj                        (A 1/3 goal, J 2/3)
    bj  = 1 + (1/2) b0 + (1/2) s0j            (plain Annulment; legal, B is last)
    s0j = 1 + s0                              (plain Annulment removes J)
    s0  = 1 + (1/4) a0 + (1/4) b0 + (1/2) s0j

giving bj = 8, b0 = 19/3, s0j = 23/3, **s0 = 20/3**. The MDP gives **20/3** as well: **equal**, as
property (1) allows and as the "no spare slot" intuition predicts.

### 9.4 The renewal form against the exact solve

Rung B on F2 (S = B, clean, value `b0`). The TODO 27 form takes one compound attempt "Exalt; if J lands,
Exalt again (A lands for certain) and Sinistral-Annul":

    c = 1 + (2/3)(1 + 3) = 11/3,    p = 1/3 + (2/3)(1/2) = 2/3,    E = c / p = 11/2 = 5.5

The exact value is `b0 = 19/3 = 6.33`. The form is wrong because the failed branch (the Annulment takes
A) does not return to the clean item: it leaves J on it, state `bj`, whose cost is 8, not `b0`. That is
exactly the junk carried between attempts. Defining the attempt to end only on the clean item (after a
failure, Sinistral-Annul J away for 3) is a legal policy with a correct renewal value:

    c = 1 + (2/3)(3) = 3,    p = 1/3,    E = 9

which is above the exact optimum 19/3 and is the value of that policy only. So: the renewal form is
exact for the policy that makes it exact, is an upper bound on the optimum, and is a test oracle for
such policies. The ladder solve never uses it to decide anything.

## 10. The Monte Carlo (`ladderReplay.ts`)

Plays the SOLVED ladder policy on real items, with the extracted real-item draws (5): real tiers by
weight, real families excluded, real levels, the MDP replay's RNG and seeding.

Per craft: item = start; stack = the chosen start order. Each step:

1. Compute the ladder key from the REAL item (classification as `classifyStart` does, and in phase 3
   the real tier ilvls give the classes) with the replay's own stack for the order.
2. Look the move up in the policy. A key with no policy entry counts as `offPlan`.
3. Play the move on the item; diff the classification: `lost`, `gained`. Update the stack: pop if
   `lost = {last}`, push `gained`. If `lost` contains a locked mod that is not last, count
   `lockedLostBeyondLast`.
4. Check the new key is in the move's modelled outcome set. If not, count `unmodelled`.
5. Add the move's cost.

Counts and outputs: mean cost and standard error (the gate: within 3 SE of the model's value), `runs`,
percentiles, moves per craft by move, **falls per craft** against the model's expected falls, and the three
counters that must be 0: `lockedLostBeyondLast`, `unmodelled`, `offPlan`. In phase 3 one more must be 0:
`whittleMismatch` (the real whittle's removed mod was not in the kind the model predicted from the
stored classes).

Strongly recommended, cheap, and what would have caught the survivor-selection failure at the first
run: a per-(state, move) transition table. For every pair visited at least 1,000 times, compare the
empirical outcome frequencies with the model's probabilities within 4 SE. A disagreement names the state
and the move, which is far more useful than a mean that is off by 3%.

The mean test cannot separate the `junkFamilies` approximation from a real defect; the transition table
can (the approximation shows up only where junk is held).

## 11. Risks and open questions

1. **Phase 2 is mostly a machine check.** Without Whittling or Erasure, plain Chaos and plain Annulment
   are legal only at `|S| <= 1`, so most phase-2 ladders will cost well above the MDP, and some crafts
   will have no legal ladder. The gate (>= the MDP) is easy and says little. The value of the ladder is
   phase 3; expectations should be set that way.
2. **Phase 3 may save nothing.** The conservative determinacy rule refuses ties, high rolls and mixed-kind
   lowest classes. If the savings over the MDP are small, that is the answer, reported as such (plan gate).
3. **State growth in phase 3** (section 4: up to 128k enumerated at five classes, junk only). Mitigated by forward
   search, a hard cap and the exact reductions listed in 4.
4. **Solver exactness and speed.** The baseline solver inherited TODO 29, since fixed. The step-2 solver is new code;
   its test oracle is a plain value iteration on small lattices and the MDP.
5. **`junkFamilies` mean-field** can produce a replay gap on a ladder that is exact in every other way;
   the transition table localises it.
6. **Rulings** (tie uniform; Erasure and Whittling stack; empty side offers no step) are not observed
   game facts, and the replay uses the same rulings, so it cannot validate them.
7. **Slots with surplus members** are over-protected (3.2): safe, slightly pessimistic.
8. **Net-effect legality** treats "remove X and re-add X" as no change (2.3, 7.5); the replay must keep
   the stack by identity.
9. **Two byte-identical refactors** (5) in files with big pins (`markovSplit.test.ts`,
   `markovReplay.test.ts`); each lands first, alone, and is judged by those tests' exit codes.
10. **Relaxed variant (not v1, a flag later):** "any single locked mod may be at risk per move" drops S
    to a set, so the state count equals the MDP's and V_MDP <= V_relaxed <= V_ladder. Measuring it says
    how much of the gap is the ORDER rule rather than the one-at-a-time rule.

## 12. Phase 2b checklist

Create: `ladderState.ts`, `ladderLattice.ts`, `ladderSolve.ts` (step 2 only if the spike requires it),
`ladderReadout.ts`, `ladder.ts`, `ladderReplay.ts`, `ladder.test.ts`, `ladderReplay.test.ts`.

Touch (byte-identical, first and alone): `markovLattice.ts` (export the almost-sure reachability
function), `markovReplay.ts` (export `createItemDraws`).

Docs on landing: `docs/engineering-notes.md` (the why: restricted MDP, order, net-effect legality,
renewal form as a special case), `docs/validation.md` (dated), `TODO.md` 27 (replace the (L, Y) DP and the
closed form by this note's formulation; keep the phase list).

Tests (each mutation-checked): F1 equals the MDP to 9 decimals and F2 gives 28/3 against 7; the
structural fall rule on every edge; V_ladder >= V_MDP on a handful of random small crafts (same sheet,
same exclusions); the renewal oracle (`b0` = 9 under the cleaning policy, 19/3 optimal); the dead-state
witness on a craft with no ladder; a refusal per item in 3.4; the replay's three zero counters and the
3-SE mean on F2.

## 13. As built (phase 2b, 2026-12-10)

The formulation, state, legality rule and every number of section 9 held: the worked example gives 28/3 against 7
to 1e-9 (`ladder.test.ts`). What differs from the plan above, and what was added:

1. **Solver: the baseline of 5.1, not step 2.** `solveLattice` on a lattice built by `ladderLattice.ts`;
   `ladderSolve.ts` does not exist. The spike (validation.md, 2026-12-10): 0.5 s for 314 states, 1.0 to 8.5 s for
   the 1,016-state four-target crafts, the same answer at 1e-8 and 1e-12 to 2e-11 relative. The only change to
   MDP code is a type: `solveLattice` takes `SolveProblem`, a `Pick` of the three problem fields it reads.
   Phase 3's class lattice is the place to re-measure.
2. **The two extractions** were as planned (`prob1` exported; `createItemDraws(data, start, rng, valued, rolled)`),
   proven byte-identical by the pinned tests, which passed unchanged.
3. **Result shape.** `ladderFromItem(data, prices, start, targets, opts)` returns `feasible`, `expectedCost`,
   `bound` (`exact` or `lower`), `states`, `policy` (ladder key to move), `rungs`, `fallsPerCraft`, `startOrder` and
   `startOrders` (every order of the held targets with its cost), `witness`, and with options `mdpCost` / `gap`
   (`withMdp`: the UNRESTRICTED MDP on the same sheet, not the one restricted to the ladder's currencies),
   `replay`, `lattice` and `replayContext` (`keepLattice`, for tests and measurements).
4. **The witness is the start state's moves.** Each is marked "illegal: could remove X (locked, and not the
   last locked, Y)", "legal, but it never changes the item" or "legal, but an outcome leaves an item no legal move
   can finish". It is not the shortest path to a dead state: when the start is dead, that path is empty.
5. **A Chaos can be legal and useless.** With `junkFamilies` the MDP takes a held junk mod's family out of the
   pool on average, so on a craft whose only junk family is the one held, a Chaos always re-adds what it
   removed: every outcome is the item unchanged, which is a legal self-loop and a dead end. The witness says so.
6. **More than six held targets is refused** (720 start states is the cap on searching their order); fewer
   than that cost nothing extra to search.
7. **Not built:** the renewal-form oracle test (`b0` = 9 under the cleaning policy), because the cleaning policy
   cannot be expressed as an exclusion and the property tests already bound the exact solve from the MDP side;
   the relaxed variant of section 11.10; restart (section 2.6, as designed).
8. **Phase 2 finding the design only anticipated (11.1):** on the 2026-11-26 sheet every five- and six-target
   build-up craft (12 of 12) has no legal ladder, and the four-target ones cost 3.3x to 8.6x the MDP.

