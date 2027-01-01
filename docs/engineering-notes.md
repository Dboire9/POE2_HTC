# Engineering notes

Why the code is the way it is. `CLAUDE.md` states each rule in a line; this file keeps the bug, the
measurement or the decision behind it. **Read the section for an area before changing code there** —
several of these record a design that was built, measured and reverted, and a rebuild would repeat it.

Measurements and divergences are logged in full in `docs/validation.md`; every claim the UI makes, with
what enforces it, in `docs/copy-audit.md`. The entries dated up to 2026-09-23 were moved here from
`CLAUDE.md` on 2026-09-24 and regrouped by area, with their wording kept.

## Contents

- [Architecture and conventions](#architecture-and-conventions)
- [Game mechanics: orbs and omens](#game-mechanics-orbs-and-omens)
- [Game mechanics: desecration and bones](#game-mechanics-desecration-and-bones)
- [Game mechanics: essences](#game-mechanics-essences)
- [Game mechanics: what an item can hold (limits, crafted mods, runes)](#game-mechanics-what-an-item-can-hold-limits-crafted-mods-runes)
- [Game mechanics: Forgemarks (reforging)](#game-mechanics-forgemarks-reforging)
- [Data pipeline and what ships](#data-pipeline-and-what-ships)
- [Reading real items: pastes, profiles, streamer gear](#reading-real-items-pastes-profiles-streamer-gear)
- [The MDP solver (true expected cost)](#the-mdp-solver-true-expected-cost)
- [The ladder planner (never risk a locked mod)](#the-ladder-planner-never-risk-a-locked-mod)
- [The step planners](#the-step-planners)
- [Prices](#prices)
- [The app](#the-app)
- [Tablets](#tablets)
- [Deploy, monitoring and security](#deploy-monitoring-and-security)
- [Testing and measuring](#testing-and-measuring)

## Architecture and conventions

The long form of CLAUDE.md's layout, commands and core rules.

- `src/` — React 19 + Vite + Tailwind frontend. The only view is the Engine Lab (`src/features/engine/`), driven by the browser facade `src/lib/engine.ts`. Three tabs: **Plan from scratch** (craft from a white base), **I have an item** (craft from an item you already hold) and **Tablets**.

- `packages/engine` (pure TS, no I/O/DOM) + `packages/optimizer` — the crafting engine + optimizer the app runs on.

- **Every solve runs in a Web Worker.** `src/lib/solve.ts` (pure: request → result, the only part worth testing) → `engine.worker.ts` (thin adapter) → `engineClient.ts` (main-thread client; cancel = `terminate()` + respawn, cheap because rebuilding patch data is ~10ms). The main thread keeps its own copy of the data for the mod lists it filters synchronously while you type — don't "fix" that duplication by making listing async.

- **Two planners, one step vocabulary.** The linear/Pareto planner (`optimize.ts`, `fromItem.ts`, `alternatives.ts`) and the MDP (`markovFromItem.ts`, `markovActions.ts`) both reduce a step to a `PricedStep` (`cost.ts`) for pricing. Keep that single mapping — duplicating step→price is how the D8 desecration mispricing survived, with the linear planner charging for a boss omen the MDP did not.

- **Currency exclusions.** `CurrencyPolicy` + `allowsStep` (`packages/optimizer/src/cost.ts`) let a player exclude currency they don't own; the UI model is `src/lib/currencyPrefs.ts`. Exclusions **prune** the search rather than filter results (63ms → 4ms on a 6-mod craft), so an excluded currency can never reach the frontier.

- **Workspace persistence + sharing.** `src/lib/workspace.ts` — a `useSyncExternalStore` module store with `useField` / `useMode`, plus a base64url URL codec for share links. Use `useOnChange` (never a bare `useEffect` with a dep array) for "reset when X changes": a plain effect fires on mount and wipes restored state.

- `data/patches/<patch>/*.json` — versioned data. **The app ships `0.5.0`** (poe2db, cross-checked exact vs Craft of Exile). `0.5` (Java-extracted) is retained ONLY as the engine differential anchor (see below).

- **Java is gone** (`src/main/java/`, `pom.xml` removed). Its validation legacy survives as frozen golden fixtures: `packages/engine/src/__fixtures__/*-java.json`, read by the differential tests (no live Java). Its full history is in `main`'s own history, reachable by walking back past the 1.0 release — the `revival` branch that used to be named as its home was deleted at 1.0, having become byte-identical to `main`.

- `C` branch: abandoned partial C/WASM engine — reference only, do not continue.
- **Electron was removed on 2026-08-22**: the app is web-only. The packaged desktop build could not
  coexist with the solver Web Worker (Chromium blocks module Workers from `file://`).

- `npm run dev` / `npm test` (vitest) / `npm run build` / `npm run preview` — static site into `dist/` (the whole deliverable)

- **Three type-checks, not one.** `npm run type-check` (root) plus `npm run type-check:engine` and `npm run type-check:optimizer`. The package tsconfigs enable `exactOptionalPropertyTypes`, which the root one does not — the package checks were red for days while root stayed green. CI runs all three; so should you. (`noUncheckedIndexedAccess` used to be the second difference. The root config gained it on 2026-09-01, at a cost of ZERO errors: `src` had always written `arr[0]!` as though the flag were on. ESLint is what surfaced that, by reporting 157 "unnecessary" assertions.)

- **`npm run lint`** (ESLint, flat config, added 2026-09-01) — in CI, and in the ship skill's chain. `packages/**` run `strictTypeChecked`, `src/**` `recommendedTypeChecked` plus the React Hooks rules; tests relax the `unsafe-*` family and `no-unnecessary-condition`, because a test asserting a fact the type already guarantees is the test doing its job (`dataIntegrity.test.ts` checks that `mods.json` on disk matches what `Mod` claims). **Never clear a finding with a blanket `--fix`.** On the first run it deleted the parameter defaults from `encoderFor`'s returned `StateEncoder` (`markovSymmetry.ts`) — `keepClass` calls that with four arguments, so keys would have become `…:undefined:undefined` and quietly stopped matching `encodeState`, disabling symmetry reduction instead of failing — and stripped `mod!` from an engine test the engine's own tsconfig needs. Prefer a targeted `eslint-disable-next-line` carrying its reason over relaxing a rule for a whole tree.

- `npm run test:engine` / `npm run test:optimizer` — scoped test runs.

- `npm run update-data` — refresh `data/patches/0.5.0` from poe2db (`tools/refresh/`)

- `npm run update-prices` — refresh `data/patches/0.5.0/prices.json` from poe.ninja (`tools/refresh/prices.mjs`)

- **Never state a game impossibility you haven't traced to the code or data that enforces it.** If a craft is out of reach because the *planner doesn't search that route* — not because the game forbids it — the copy must say which. A plausible-but-wrong explanation is worse than none: it sends the player off fixing something that was never the problem. When you can't settle it, phrase it neutrally. `docs/copy-audit.md` is the standing inventory of every such claim and what enforces it.
  This cuts both ways, and the second half is the one that is easy to forget: **do not call something a planner limit either without tracing it.** Two worked examples. (1) The desecration explainer told players a legal filler→annul→desecrate route was impossible — a real game rule invented out of a search-space gap. (2) That same audit then claimed "at most one essence-only mod per craft" was a planner limit, reasoning that `perfectEssenceProbability` has no rarity gate so a Perfect essence could supply a second one. The rarity fact is true; the conclusion was wrong, because regular-essence and perfect-essence mods are **disjoint pools** (317 vs 363 ids, zero overlap) and a Perfect Essence cannot grant a regular-essence mod at all. One rule stated as a limit, one limit stated as a rule.

- **Data lives in JSON, never in source.** The hardcoded Java/C mod data is the disease being cured. All new code reads `data/patches/<patch>/`. Never "fix" a probability by editing engine logic when the weight data is the problem — change the data and the generator that produces it. (`weights_overrides.json` exists only under `data/patches/0.5/`, is an empty stub, and **nothing reads it** — `loadPatch` opens `mods.json` and `base_items.json` and nothing else. Earlier versions of CLAUDE.md claimed it "always wins at load time"; that mechanism was never built. Don't plan around it.)

- **Differential testing:** the ported mechanics are anchored to frozen golden fixtures (`__fixtures__/*-java.json`, originally from the Java engine) — keep those tests green. Chaos/alchemy/existing-item (no Java counterpart) are validated by Monte-Carlo + Craft of Exile. Divergence = investigate, don't average.

- **PoE2 semantics only:** no scouring/alt-spam. Chaos = remove one mod, add one. Omens constrain currency behavior. Family exclusions and ilvl gates apply everywhere.

- **Analytic first:** exact weight-pool math; Monte Carlo only for validation and intractable interactions.

- **Patch versioning:** loader rejects mixed-patch data. Data edits need a source comment in `weights_overrides.json`.

- Strict TypeScript, no `any` in engine/optimizer. Probabilities as f64 in [0,1] internally; format % at UI edge only. Prices in exalt-equivalents.

## Game mechanics: orbs and omens

Enforced in `packages/engine` (mostly `probability.ts`).

- **Boss omens are "Weapon or Jewellery" only.** Omen of the Sovereign / Liege / Blackblooded read *"your next Weapon or Jewellery Desecration attempt…"*, so on armour a Desecration cannot be boss-targeted at all — it draws untargeted across the pool. `bossOmenAllowed` / `desecrationBoneFor` (`packages/engine/src/probability.ts`). 342 of 527 desecrated mods sit on armour bases, so this is the common case, not the edge case.

- **Annulment does not downgrade rarity.** A Rare stays Rare as you annul mods off it — which is why "roll filler, annul it, then Desecrate" is a legal route even though no planner here searches it.

- **A minimum modifier level never removes a modifier entirely** (`floorFor`, `pool.ts`, 2026-12-23). poe2db
  `/us/Minimum_Modifier_Level`: *"Added random Modifiers are at least this level or higher, except if a specific Modifier type
  would be excluded entirely from being able to roll."* The PoE2 wiki quotes the same text, and players report the result: the
  modifier lands at its best tier. The Java engine dropped such mods and the port kept that, so nothing caught it: the
  differential fixtures and the replay shared the mistake. A player's video did. The best tier is the best the ITEM LEVEL
  can roll. It cuts both ways: more mods share the draw, and a Greater Transmutation (55) on an item level 64 base always gives
  Movement Speed at 25%. One place holds the rule and every planner reads it through `modTierWeight`; the replay's tier pick, the
  sampler (`validate.ts`) and the rule oracle (its own version) apply it too. Same page: *"cannot be used on items with an item
  level below the Minimum Modifier Level"*, so a floor above the item level gives nothing.
  **An orb that REMOVES first needs the check said out loud** (2026-12-31): an empty draw stops an Exalted Orb by itself, but the plan with Whittling valued a Chaos Orb by what it takes off, so on an
  item level 30 Ring its "exact" plan was two Greater ones. `whittles` (`markovWhittling.ts`) drops the strengths over the item's level, and the replay refuses them too.
- **Orb strength floors are per currency** (`CURRENCY_FLOOR`, `packages/engine/src/types.ts`): Regal and
  Exalted 35/50; Transmutation and Augmentation 55/70 (both confirmed 2026-09-10). `REACHABLE_FLOORS` (`markovActions.ts`) derives from it plus the Ancient
  bone's 40 — a floor missing there lets markovSymmetry merge positions that behave apart.

- **The Omen of Whittling is a CHAOS omen, and it removes the lowest LEVEL modifier** — traced to poe2db 2026-09-02: *"your next Chaos Orb will remove the lowest level modifier"*, internal id `OmenOnChaosLowestLevelMod`. TODO 12 specified it as an Orb of Annulment omen removing the lowest TIER, and both halves were wrong; building it that way would have modelled a mechanic the game does not have. **Level, not tier**, matters because tier numbers are per-mod and not comparable across mods (a T5 of a five-tier mod is its worst roll, a T5 of a ten-tier mod is mid-range) — item level is the one scale the whole item shares, and every tier already carries its `ilvl`. `lowestLevelMods` / `chaosRemovalProbability` (`probability.ts`) model it; a FRACTURED mod is excluded from the removal pool, so it is never whittled AND its exclusion can move which mod counts as lowest. The TIE rule is untraced and modelled by RULING: uniform among the tied (50/50 on two, 1/k on k), chosen by the user 2026-09-02 and matching every other pick-among-equals here. That is a decision to model it so, not an observation — it stays flagged in docs/validation.md.
  **It is LIVE as of 2026-09-02**, priced at ~4,700ex from the Ritual feed. `withOmen` (`levers.ts`) still gates the lever on the omen having a price — `stepCost` charges 0 for a missing key, so ungated it would come back FREE and dominate every chaos step — and `levers.test.ts` pins both sides of that gate by deleting the key from a copy of the sheet.
  **NOTHING is excluded by default, and a pinned Whittling toggle was built and REMOVED** the same day — do not rebuild either. The optimizer already declines an omen that does not pay, since it ranks BY cost, and a Whittling route lands on the frontier as its own ROW beside the plain one, so the comparison a button would give you is already on screen. And once the button went the default could not stay: a currency silently excluded with no visible control is hidden state — the app would refuse a route and nothing on screen would say why, which is `docs/copy-audit.md`'s failure in a new place. Default-off and a visible control are a pair; either both or neither. A player who owns none still ticks the row in "Currency I don't have", like any other currency they lack.
- **The Omens of Sinistral / Dextral Erasure are CHAOS omens (2026-12-10).** Traced to poe2db (`/us/Omen_of_Sinistral_Erasure`, `/us/Omen_of_Dextral_Erasure`, `/us/Omen_of_Whittling`, `/us/Chaos_Orb`): *"While this item is active in your inventory your next Chaos Orb will remove only prefix modifiers"* (`Metadata/Items/Currency/OmenOnChaosPrefix`) and *"...only suffix modifiers"* (`Metadata/Items/Currency/OmenOnChaosSuffix`); both Omen class, drop level 80, stack 10. poe2db's Chaos Orb page lists the three chaos omens beside each other and says nothing more. **Not traced, so RULINGS** (the comment on `ChaosOmen` and copy-audit rows 149-150 say so): (a) the removal is uniform among the NON-FRACTURED mods of that side (the Sinistral/Dextral Annulment arithmetic, `annulProbability`); (b) Erasure and Whittling on one Chaos Orb (`omen: 'whittling-sinistral' | 'whittling-dextral'`) remove the lowest-LEVEL non-fractured mod OF THAT SIDE, ties uniform as for Whittling alone, and nothing in the sources says the two stack; (c) a side with no removable mod: every removal probability is 0 and a planner must not offer the step, because what the game does (refuse, or waste the orb and the omen) is untraced. poe.ninja's Ritual feed carries both under `omen-of-sinistral-erasure` / `omen-of-dextral-erasure`, the slugs `omenId` produces (checked 2026-12-10, Standard: 73 and 98 traded a day, so they clear `DEPTH.minUnits`); the bot prices them (`OMEN_KEYS`, now in `tools/refresh/omenKeys.mjs` so it can be tested; `prices.mjs` fetches on import). `stepOmenIds` charges the Erasure omen (plus Whittling when stacked), so `stepIsPriced` gates it. **No planner emits an Erasure step yet** (`levers.ts`, the MDP: TODO 12c, 27 phase 1); the model exists for the ladder planner.
  **A chaos step's `constrainTo` is NOT the Erasure omen.** Sinistral/Dextral Erasure constrain what a Chaos Orb REMOVES; that field tunes what it ADDS. Nothing emits it, so it is inert — do not "fix" it by pricing it as Erasure.

- **`addMod` places a mid-plan add at the step's `minTierIndex`, not tier 0** (2026-09-02). It was tier 0 — the LOWEST ilvl a mod has — regardless of what the step asked for, which was invisible while nothing read a walked item's tiers: `tierName` fed the UI and the MDP's `classifyStart`, which reads the item a player HOLDS. Whittling ended that, since a placed tier is now an input to a probability, and with every add pinned at tier 0 everything a plan added would have tied for "lowest level". `minTierIndex` means "this tier or better", so placing at exactly it is the worst tier that satisfies the target — the conservative reading, since a lower level makes a mod MORE likely to be whittled. A Desecration keeps tier 0: a bone offers what it offers and the step carries no tier target.

- **The Omen of Greater Exaltation makes an Exalted Orb add TWO modifiers**, and that is why it is a
  STEP and not a lever (traced to poe2db 2026-09-02, `OmenOnExaltAddTwoMods`). `levers.ts` may only
  offer choices that leave the same item behind; this leaves a different one, so it is chosen where
  the ORDERINGS are (`doubleExalt.ts` fuses adjacent Exalt pairs in a skeleton) rather than per step.
  `levers.test.ts` is what enforces that boundary — it would go red if someone made it a field.
  **Its price key is `exalt`, not its own currency name.** It is spent ON an Exalted Orb, so
  `currencyKey` maps it to `exalt`/`exalt_greater`/`exalt_perfect` and `stepOmenIds` adds the omen as
  a surcharge. Keying it as `greater-exalt` would have made it FREE (no such key on any sheet) and
  made "I don't own Exalted Orbs" stop excluding it, since `allowsStep` reads the same key.
  **`currencyKey` is exported for exactly this reason**: `leverOptions` used to rebuild the strength
  key inline as `` `${step.currency}_${tier}` ``, which agreed with `currencyKey` only by coincidence
  and would have gated this step on a nonexistent `greater-exalt_perfect`, silently dropping every
  strength above base. One step, one key — the D8 rule again.
  **A Greater or Perfect Exalted Orb CAN carry it** — user ruling 2026-09-02, not the item text,
  which says "your next Exalted Orb" while a Greater Exalted Orb is its own BaseType
  (`CurrencyAddModToRare2`). That ruling is what gives the step a strength axis. The **one-open-slot**
  case is deliberately unmodelled and scores 0; an explicit guard for it was written and DELETED
  because no mutation could distinguish it from the recursion's own answer.
  **From WHITE the route needs five targets to exist at all** (the add chain is
  transmute→augment→regal→exalt…, so no adjacent Exalt pair below five). Measured worth: a 6-target
  T1 Wand craft 4.04e9 → 2.35e9 ex (−42%); from a held item it does not lower the cheapest cost but
  makes a SURER route exist (1.997% → 2.266% per attempt). Costs ~2x the step planner's time, on a
  planner whose worst measured craft is 105 ms.
  **The MDP was given this action and it was REVERTED** (2026-09-02, the §5d pattern): offered 1,519
  times per solve, 1.08–1.42x slower, and every expected cost identical to eight figures across six
  crafts with the policy never playing it. The reason is structural, so do not rebuild it without a
  price change. Its distribution IS "exalt, then exalt" in that model, so
  `Q(GE@T) − Q(exalt@T) = c_omen − c_orb(T) + E[Q(mid, exalt@T) − V(mid)]`, and that last term — the
  regret of being FORCED to exalt at strength T again — is ≥ 0. The discount is genuine (a flat
  surcharge means one omened Greater Exalt is 11.118 ex against 17.574 for two, and Perfect 1,025 vs
  2,046), but after one Greater Exalt the policy usually wants a cheap base Exalt or a Chaos instead.
  **The MDP re-decides after every draw; this omen is a promise not to.** The step planners want it for
  exactly the mirror reason: a fixed sequence has no flexibility to give up, so the regret term is zero
  there by construction. One mechanic, worth 42% to one model and nothing to the other, and each
  model's shape explains its own answer.

- **`alchemyProbability` and `greaterExaltProbability` share one recursion** (`multiDrawProbability`),
  parameterised by draw count, starting item and ilvl floor. The rule it adds over the alchemy version:
  **a target landing at too LOW a tier is a failure, not a retry** — its family is spent, so the craft
  can never reach the tier asked for. A needed mod advances only on its at-or-above-tier weight while
  occupying its family on its FULL weight. Collapsing those two is a mutation the tests catch.

- **Fractured mods are locked**: never annulled, never chaosed, out of every removal pool.

## Game mechanics: desecration and bones

- **A bone on a full side REPLACES** (the maintainer's rulings, 2026-12-21; the bones' own text says only
  *"Desecrates a Rare Amulet, Ring or Belt"*, so this is a ruling, not a traced rule). Under a Sinistral or
  Dextral Necromancy omen with that side full, the bone removes a non-fractured mod of that side, uniformly,
  then adds there; with no omen on a full item it removes one from either side, uniformly, then draws across
  the sides with room — in practice the one it freed. A side with room adds without removing, as before, and
  an item holding a desecrated mod takes no bone at all. The removed mod may be a crafted one (the Alloy's)
  or a present target. In a step route it is `remove` on the desecrate step (`plan.ts`).
- **The essence-cycle loop in the true cost** (2026-12-21, `markovActions.ts`). Three moves, all behind
  `MarkovOptions.fullSideRules` (ON; `false` is the old model, which the identity recordings
  `pre-split-markov.json` / `pre-sibling-markov.json` use, so they still show what they were recorded to show):
  - **The replace** (`replacing`): a bone on a full side removes first, then deals its three offers on that
    one item. A hand is dealt from one item, so it is exact only when the removal has ONE outcome — the
    replace is offered only then (a pruning; on the loop it always is, and a side full of junk merges into one).
  - **The full-side Perfect Essence**: removal confined to the add side, as a matching Crystallisation omen
    would (the unomened spelling is pushed first, so the fold keeps it).
  - **The remover**: a Perfect Essence or Alloy whose mod no target wants (`resolveProblem`: the cheapest priced
    one per side, `removerPick.ts`), offered only on a full side whose one removable mod is the item's desecrated mod; it lands
    as junk. Only on the side with more fractured slots, and only where nothing crafted is wanted or offered as
    a twin — so an item never holds two crafted mods without a state axis to count them. A crafted mod the item
    STARTS with is fine when it sits loose on that same side (`removerSides`): the remover fires only once the
    side's one removable mod is the desecrated one, so the crafted one has left. It used to switch the loop off,
    and planning again from the item right after its Alloy cost 80 times too much. **Never the Perfect Essence of
    the Abyss**: a bone does something special to its Mark (docs/validation.md). The crafted
    junk's family counts against later rolls like any junk (the `junkFamilies` mean field), and the remover is
    never of a target's family.
  - **In the held-item step routes** (`loopUnits.ts`): on a side with exactly ONE loose slot and one missing target, a
    route may bone the empty slot, replace the junk in it, or play the Alloy then the replace. Only there, because
    the true cost offers the replace only where the removal is certain, and a route must never read cheaper than the
    true cost could play. Both planners pick the remover through `cheapestRemover` and `removerSides`. The desecrate
    step carries `minTierIndex` (a plain draw only: a boss draw is count-uniform and scores 0 when asked for a tier).
  - **A bone's mod carries `desecrated: true` in a walked plan**, an ordinary mod included, and every desecrate step
    checks for one first. The plain step did not, so a route could bone first and take the old one off after.
  - Measured on the shipped data and sheet (2026-12-21): a held Amulet, two fractured prefixes and three
    wanted resistances, aiming for Spirit T2+: 21,315 → 5,340 ex, about twice as fast (median of three,
    interleaved). From white (Spirit T2 + two resistances) unchanged, 3,535.77 ex, 29.5 s either way.

- **A Desecration needs a Rare item**, and the bone depends on the base: jawbone = weapons + quivers, rib = armour, collarbone = amulets/rings/belts. **`BONE_BY_CATEGORY` said "Amulet, Ring or Belt" in its comment for weeks while having no `Belts` entry**, and the fallthrough is `?? 'rib'` — so the day belts landed a belt would have been charged the armour bone (0.41ex against the collarbone's 4.69ex, ~11x under) and, because `bossOmenAllowed` is defined as "not rib", silently refused the boss omens the game does allow on it. A comment is not a mapping; grep the map, not the prose. Only the **Preserved** grade applies while every desecrated mod is ilvl 65 (`prices.mjs` warns if that stops being true).

- **A Desecration OFFERS three modifiers and you keep one** (`DESECRATION_OFFER_COUNT`,
  `packages/engine/src/probability.ts`), and you cannot decline — all three bad means you still take
  one. Confirmed by the user 2026-08-24. The three are one hand, with a boss omen or without (next),
  dealt where the bone is SPENT (`plan.ts`'s desecrate step; `hands` on the MDP's actions), never inside
  `desecrationBossProbability`, a port of Java's `DesProbability` pinned by a differential fixture.

- **A bone deals a HAND, not three draws** (`bone.ts`, 2026-12-26; boss omens since 2026-12-30). With no boss omen: The side is settled when the bone is used; where it
  has desecrated modifiers, one offer is one for certain and each of the other two is one 8% of the time; the rest are ordinary, by weight; none twice.
  From Krakenbul (Prohibited Library Discord), who counted 200 bones; the evidence, and why every one-pool model is out, is in validation.md, "What a bone offers".
  Not confirmed, and said on screen: that the sides are even. Not confirmed either: that every kind of bone has the 8%.
  - **With a boss omen all three are that boss's, each as likely, none twice** (24 of 24 offers in eight filmed reveals, 2026-12-28; validation.md, "A boss
    omen deals a hand too"). The side is settled first, evenly among those where that boss has a modifier the item can take; with three or fewer there, all are
    shown. **Side first is our reading, not a count:** it is what a plain bone does, and dealing three from both sides at once would contradict "all prefixes or
    all suffixes". Until then the three were independent draws over both sides, which missed a wanted modifier 3 times in 10 on a side that holds only three, where it is certain.
  - **So there is no per-draw number to raise to a power.** A bone move carries every hand it can deal with its chance (`Hands`, `markovBone.ts`), and
    `keepOfHands` (`markovOffer.ts`) keeps the best card of each. The hands match `boneOffers` to 1e-16.
  - **An Echoes reroll stays on the side,** so the line under which a hand goes back is one per side (`rerollAbove.prefix`, `.suffix`). Craft along
    says which: one shared line would have told the player to throw back suffixes the plan keeps.
  - **Held junk is dealt over, not averaged.** Taking the average junk out of the pool is right for one draw and wrong for two different ones: the
    first version read a pair of Boots 5.5% low. `Junk.holds` lists what the junk on a side can be, and the hand is dealt once for each.
  - **The replay shuffles the hand** before the keep. It dealt the certain desecrated card first, so every tie went to it, and a method check was
    7 standard errors off.
  - **The odds note reads the moves the plan REACHES,** not every state's: any Desecration now counts as an estimate, and crafts that never use a bone
    were told they did.

- **An offer cannot be folded into a probability distribution ahead of time.** Which of the three a
  player keeps is whichever leads to the cheapest state, so a Desecration's value is
  `E[min over the offer]`, which depends on V. `keepOfHands` (`markovOffer.ts`) works it out inside value iteration, hand by
  hand. (Until 2026-12-30 boss draws used a tail-sum identity for independent draws; it went with them.) `realizedDist` applies the same weights to the GRAPH's edges: publishing the
  per-draw odds there would put a 50% on an arrow that is really 12.5%, and the Monte-Carlo validator
  — which samples those edges — would then "confirm" a cost the solver never computed.

- **A Desecration FLAGS the mod it placed, and the flag follows the MOD, not the pool.** A bone marks
  whatever it applied — an ordinary mod exactly as much as a desecrated-pool one. An item carries at
  most one flagged mod; while it does, the Well of Souls will not touch the item; removing or rerolling
  that mod frees it. `McState.flagged` (`markovState.ts`) is the single axis: `none`, junk-on-a-side, or
  target-*i*. It replaced `desJunk`, which could only describe a desecrated-POOL mod and also charged it
  a slot OUTSIDE `jp`/`js` — a phantom extra affix. Once a mod is on the item its pool decides nothing,
  so the state no longer records it.

- **A bone is one resource, not a repeatable orb, and the model plays it that way.** Asked for three
  ordinary mods on a held Wand the policy opens with an **Exalt** and holds the bone back, which is how
  the mechanic is actually played. Measured worth on a held Rare: Wands 4,073.8ex → 2,493.7ex (−39%),
  Body Armour 2,967.6ex → 1,396.4ex (−53%), Amulets 52,738.7ex → 26,561.2ex (−50%).

- **A bone competes at ANY price.** `desecratable` in `markovProblem.ts` opens whenever a bone is
  priced and the player has not excluded Desecration. A price gate (`bonePrice < 3 × exaltPrice`) used
  to stand there, sold as a necessary condition. It was not: it weighed one bone against three Exalts,
  and three Exalts put three mods on the item where a bone puts one — each miss an Annulment or the
  item. A jawbone at 30 Exalts still takes a held-Rare Wand 4,073.8ex → 2,608.8ex, and by 2026-09-10
  the market had closed the gate on every base. With Desecration excluded the flag axis is pure cost
  (worth 6x on one craft) and is skipped. In play it costs 2-8x the solve time; see TODO 20.

- **Two grades of bone, and a reroll.** An Ancient bone ("Minimum Modifier Level: 40",
  `ANCIENT_BONE_FLOOR`) is the same draw with every normal tier below 40 taken out, priced `<bone>_ancient`
  in the sheet's `bones` block and resolved to `desecrate_ancient` by `pricesForBase` — an absent price
  means no Ancient bone, never a free one. The Omen of Abyssal Echoes throws the whole offer back once.
  `keepWeights` in `markovOffer.ts` is the ONE formula for what an offer is worth: the value, the
  closed-form evaluation and the published edges all read it. The reroll is part of the action
  signature. The omen is spent only when the reroll is TAKEN (confirmed 2026-09-10), so it is not in
  `stepCost`'s up-front price (`ECHOES_OMEN`, cost.ts): `keepWeights` adds its expected spend and rerolls
  only while the offer is worse than the omen plus a fresh three. Since the player may always decline, the
  omened draw dominates the plain one and REPLACES it wherever the omen is to hand; `published` shows it
  as the plain draw wherever the reroll is never taken, and `PolicyNode.actionCost` carries the spend.

- **Boss draws are built only for a boss whose carved mods the craft targets** (`bossesWanted`,
  markovActions.ts). A PRUNING, and labelled as one: junk can have value, so nothing proves an unwanted
  boss draw useless — 24 crafts measured identical to 1e-6 ex without them. It exists because Ancient +
  Echoes took a weapon from 12 Desecration actions per state to 30 and fubgun's staff past Exhaustive's
  900 s; do not widen the action space again without timing that craft.

- **Nothing reads the desecrated spawn weight since 2026-12-26** (the hand above took its place). What follows is history: the 2,500 is still written
  on every desecrated row, only so that a row is never weightless.

- **(Superseded) The desecrated spawn weight is MEASURED, not published.** poe2db reports a literal 1 for every row, so it cannot be read off the data. As of 2026-08-24 all 527 are set to `DESECRATED_ASSUMED_WEIGHT = 2500` in `tools/refresh/apply_pools.mjs`, from an in-game sample: 40 bones on an empty Rare `Helmets_dex_int` showing 120 modifiers, **22 of them carved**, inverted by a script since replaced by `scripts/bone-count.mts` (ML 2,512; range 1,995–3,981). Count MODIFIERS, not offers — reading that 22 as "offers holding one" overstates the weight by ~50% and did, once. It matters enormously — at poe2db's literal 1 a bone produced a desecrated mod about 1 in 121,510 on a Body Armour. Only the UNOMENED draw uses weights, so only it depends on this — the boss-omen path is count-uniform and stays exact. The UI must still say which, since one base is not every base: `assumedOdds` (engineMap) → `PriceBasisNote`'s `exactOdds`. See docs/validation.md D4.

- **Two desecrations, not one.** With a boss omen the hand is that boss's modifiers alone; *without* one it is mixed. Both are `bone.ts` (`boneOffers`, and `markovBone.ts` in the MDP). Armour only ever gets the second. Both planners must offer both, or a base loses the ability to desecrate entirely — that bug reported `feasible: false` for 342 of 527 desecrated mods for a day (fixed 2026-08-22).

- **A boss draw counts only what can land** (fixed 2026-12-21, found by `ruleOracle.test.ts`). The Java port
  reads no item, and pricing with it went wrong twice: a side-omened boss bone counted carved mods whose
  family was already on the item (0.2917 shown where the odds were 0.3333), and no boss bone checked the
  item's level, so every tab priced a carved mod (all ilvl 65, `carvedInReach`) on an item below 65, the true
  cost "exactly". Every real bone now goes through `bonePools` (`bone.ts`), with the side for
  the Necromancy omen; the port stays for its fixture alone, and the true cost refuses the target by name.

- **The Mark of the Abyssal Lord** (built 2026-12-30, `MarkovOptions.abyssalMark`: off in the optimizer, on for gear through `asGear`). Two moves: the Essence of the Abyss (`perfect-essence` with
  `mark`), then a bone (`desecrate` with `marked`). What rests on what:
  - *The floor, 40% of the item level* (`markBoneFloor`): the maintainer's rule, from five reveals of the maintainer's at item level 78 to 80. A lower item level is untested.
  - *The Mark's side is picked first, evenly, and then what comes off* (`markRemovals`, 2027-01-01): a prefix or a suffix as often "regardless of whether a prefix or suffix was removed" (PoE2 wiki). A side that is full
    gives up one of its own; with room there, anything loose goes. A Crystallisation omen pointing away from a full side makes the game refuse that side, and players try again. Two other planners' notes report the same order, one
    from Craft of Exile's code and one from forum players. Until then the removal came first, and the Mark only ever landed where that left room.
  - *The bone's three are on the Mark's own side*: read from "replacing it" (poe2db), not confirmed.
  - The Mark is junk with a flag of its own (`FLAG_MARK_PREFIX`, `FLAG_MARK_SUFFIX`), so no state axis was added. From a marked item the only moves are the bone and starting over, and the essence is not
    offered on an item that holds a crafted modifier ("The game looks before it removes", below).
  - What the loop's Alloy leaves is plain junk to the solve, yet crafted to the game. So it has a flag too (`FLAG_ALLOY_PREFIX`, `FLAG_ALLOY_SUFFIX`), only in a craft that can also buy the Mark. Refusing the Mark beside ANY junk an
    Alloy might have left was tried first: 28% dearer on one craft, for nothing.
  - *The essence is refused on an item that holds a desecrated modifier*, even where that is the one it would take off: the PoE2 wiki ("not possible to add this affix to an item that already has a desecrated
    modifier", there since 2025-09-24), and a player who was told to do it (2027-01-01). Until then `markOutcomes` looked only at the item after the removal, an assumption nobody had sourced or tested, and plans
    repeated essence and bone for as long as the bone missed. That made about half of all crafts look too cheap (validation.md). The replay could not catch it: it plays the same moves as the solve, so it
    checks the arithmetic and never the rules. A rule of the game needs its source written here before the move ships.
  - A held item that carries the Mark must be read as marked before the lattice is built (`classifyStart` in `resolveProblem`). Read as plain junk, the plan annulled what a bone takes off for nothing.
  - The plan that remembers levels takes the Mark off before it writes down what the bone put on (`bonePlaces`). Left on, no such plan was ever cheaper and the craft lost the Omen of Whittling without a word.
  - The step list of an item you hold follows moves that come strictly closer, and putting the Mark on is a step sideways: the list vanished and the page showed the graph alone. A marked item
    now counts as half a step on (`depth` in `engineMap.ts`), and where no way only comes closer, `mainLine` takes the likeliest way through (`likeliestWeight`). Found by the graph's own tests, not by
    any cost check: a new move needs a look at a held item's page.
  - Not played: an Ancient bone on the Mark (read to add nothing), the Mark in step routes.
  - **Rules name it since 2027-01-01** (`markovMethodEssences.ts`). On the Mark the lattice has one bone, so a rule's plain Desecration is that one there (`toAction`), and the Mark is a fourth reading of the "Desecrated modifier" test,
    with its side. Until then `specOf` had no name for the essence, and half the best plans came back as first moves, blamed on "items that read alike" without anyone counting. **A fallback gives the reason it had, not the one
    it was written for**: `unnamed` is now told apart from `in-part`.

## Game mechanics: essences

- **Essence of the Infinite gives a random attribute among those the base can roll** (the maintainer's ruling,
  2026-12-22): one on a pure base, so certain; two on a hybrid; three on an Amulet (Perfect only). The data had it
  right all along — one mod per attribute the base rolls, all from one Essence — and every planner forced the one
  asked at 100%, so those crafts were priced two or three times too low. `essenceRivals` finds the mods that share
  an Essence (by the first tier's name; no other Essence has two on one base) and `essencePickChance` scores the
  pick, each equally likely: poe2db publishes no weights, so the app says it is an estimate.
  In the true cost a wrong attribute from a REGULAR Essence is plain junk — that Essence is never played twice on
  an item. From a PERFECT one it is an obstacle position (`resolveSiblings`' `rivals`): it is the item's one
  crafted mod, so the next try waits until something else has taken it off (until 2027-01-01 it was offered where the essence was sure to take it). Never the loop's remover: the
  bone after it replaces the mod by name. A held Magic item that may not start over gets one try, so no expected
  cost exists and the refusal says why.
- **On a FULL side, a Perfect Essence or Alloy removes from that side only** (the maintainer's ruling,
  2026-12-21). Every Perfect Essence and every Alloy reads *"Removes a random modifier and augments a Rare
  item with a new guaranteed modifier"* (RePoE `base_items.json`, checked 2026-12-21), so they always remove;
  the text does not say where. Where the added mod's side is full the removal must make room there, so it is
  uniform among that side's non-fractured mods (`perfectEssenceProbability`, `'none'`); where that side has
  room it stays uniform over every removable mod, the Java port's rule. Until then the step planners scored
  the full-side case as the uniform 1/(pf+sf) and the true cost refused it. It is what makes the
  essence-cycle loop work: two fractured prefixes and a desecrated third, and an Alloy that adds a prefix
  takes the desecrated one off for certain — an Omen of Light's job for a few exalts.

- **A rolled target can be met by its ESSENCE TWIN** (2026-11-13, `essenceTwins.ts`). The data keeps an
  essence's mod apart from the rolled one (`Rings/Essence_FireResistance` beside `Rings/FireResistance`),
  but its levels ARE rolled tiers (Greater Insulation is the rolled T3, 31–35). A target names the rolled
  mod, so no planner ever forced it. `withEssenceTwins` now offers, per rolled target, the essence whose
  level has the ranges of a rolled tier at or above the asked one, as an ALTERNATIVE in the target's own
  slot (`essenceTwin: true`) — the slot machinery every planner already has. Rules, each mutation-tested
  (`essenceTwins.test.ts`): match by identical ranges, never a near miss; offered only where a level that
  gives the tier is under the item level, priced and not excluded; never when the slots already need as
  many crafted mods as the base holds; only on an item a regular Essence can still go on (Normal or Magic,
  no crafted mod held — `twinsFor`, engine.ts). **A twin is its own position, never merged with the rolled
  mod**: the two exclude each other (they share a family), but only the twin is a crafted mod, which an item holds one
  of. Three consequences: twins do not count toward the crafted cap (`markovProblem.ts`; a twin
  is an alternative to a rolled mod, and only one regular Essence ever lands — every NAMED crafted position
  still counts, since two named Perfect Essences could be stacked) and the step planners drop expansions holding two crafted mods
  (`itemLegalCombinations`); twins that would pass `MAX_POSITIONS` are DROPPED, rarest roll kept first
  (`fitTwins`) — an offer the player never made must not refuse their craft; and the lattice prunes what a
  twin cannot be (`onlyCanonical`: never blocked, at most one present, only on a Rare — an Essence needs a
  Magic item and leaves it Rare), which took the four-twin Ring from 8.2 s to 1.4 s. **And an offer never
  costs an answer**: a craft whose twins did not settle is solved again as asked (`optimizeItemMarkov`),
  which kept the caster Wand's 3,934 at Quick. Measured: T3 crafts
  where a twin fits 12–94% cheaper, the measured T2/T1 crafts unchanged (on most mods the Greater level
  is the rolled T3; 49 levels across the data do reach a T1 or T2, e.g. Greater Opulence is the T1
  Rarity), none lost, none dearer (validation.md).
  - **A PERFECT Essence is a twin too, offered last** (2026-12-31, TODO 58, `perfectTwinOf`, `src/lib/perfectOffer.ts`). Seven modifiers have one: six from Essence of Hysteria, whose range is a rolled T2 (a Belt's T1), and
    Exposure Effect, whose 40-50 always reaches a T2 of 25-40 (`rolledTierOf`: the best tier whose lowest roll it never misses, not a guess at a near one). It goes on a Rare, so a held item gains the most: nothing else puts a
    wanted modifier there for certain. The Essence costs over 200 ex and one more position slows the solve (6 to 44 s on an Amulet of 368 ex, for the same answer), so the craft is solved without it first, and again with it only
    where it came out at twice the Essence's price or more, or without an answer. The cheaper plan stands. Comparing the two is needed, not only quicker: any crafted modifier on offer
    shuts out the remover (`removerSides`), so beside a wanted desecrated modifier the craft with the offer can come out dearer. Not offered on an item already holding a crafted modifier, which the states could not count. `checkItemMethod` tells which of the two crafts was solved by the positions of the plan's table.

- **An item carries at most ONE essence modifier — regular and perfect counted TOGETHER.** `isEssenceMod` (`probability.ts`) is the single predicate; every planner and picker counts with it. A regular essence needs a Magic item and turns it Rare; a **Perfect Essence works on a Rare and is a SWAP** — it forces its mod on while removing one existing mod uniformly at random (`1/(pf+sf)`, or `1/pf`,`1/sf` under a Sinistral/Dextral Crystallisation omen), and is gated at ilvl 72. The two grant from **disjoint pools**: 317 `source: 'essence'` mods vs 363 `perfect_essence`, zero id overlap, both inside `base.pools.essence`. So a Perfect Essence can never supply a second regular-essence mod, and can never be added on top of one either.
- **One essence's modifier lands FRACTURED: Essence of the Breach** (`Mod.fractures`, 2026-12-24). poe2db's text for it is *"Removes a random
  modifier and augments a Rare item with a new guaranteed Fractured Crafted modifier"*; of the essence texts on its Essence page only that one
  (Rings and Amulets, "+20% to Maximum Quality") says Fractured. The rows `apply_pools.mjs` reads carry no such field, so the
  name sits in the generator (`FRACTURES`) with its source. A player's video found it: solver and replay shared the mistake, so they agreed.
  Its position is `fractured` from the outset (`resolveProblem`): a state holds it only once the essence has placed it, so no forged class is
  needed. It takes no Forgemark after, it is never the essence cycle's remover, and `buildItemState` reads a held one as fractured unticked.
  **A step route feeds a Perfect Essence a THROWAWAY when nothing it holds should be eaten** (2026-09-18).
  `ThrowawayStep` (plan.ts): a Regal (Magic) or Exalt (Rare) landing anything on one side, leaving a
  placeholder `PlacedMod` (`throwaway: true`, an id that names no mod) for the NEXT step to remove. Rules
  that keep it exact and safe — each mutation-tested in `throwaway.test.ts`:
  - **It lives exactly one step.** `stepProbability` scores 0 for every step on an item holding one
    except the Perfect Essence naming it. That is WHY the odds are exact rather than bounded: the one
    step that sees it counts mods, and the draw leaves out the family that step adds (`Throwaway.for`: one of those
    would refuse the Essence, so landing it is a miss). Let a throwaway
    linger and a second throwaway draw would be OPTIMISTIC (the first one's family, ignored, really
    shrinks the "anything else" pool) — do not relax the rule without re-deriving that.
  - **Its currency is `'throwaway'`, its orb is `orb`.** Two members sharing `currency: 'exalt'` make TS
    demand `{ currency: AddCurrency, add }` literals fit both, breaking every planner. The cost of the
    separate discriminant: anything keyed on `currency` must map it — `currencyKey` above all, where an
    unmapped 'throwaway' prices at 0 (free) and escapes "I don't have Exalted Orbs".
  - **Never resolve a placeholder.** `itemFamilies` skips it; levers read the Crystallisation side off the
    ITEM (`withOmen`), because `resolveMod(step.remove)` throws on one — at run time, past the types.
  - **Only generated for a Perfect Essence** (`buildParetoSteps`, `victimChoices`, the Magic-start
    opener), so every other craft searches the identical skeleton list — pinned by a snapshot recorded
    before the change (`__fixtures__/pre-throwaway-frontiers.json`). Regenerating that fixture from the
    current code would make the test vacuous; only do it for a change that is MEANT to move those crafts.
  **The MDP models BOTH grades as of 2026-08-28.** A regular Essence is an action on the Magic rung
  beside the Regal: it forces its mod and converts Magic → Rare, removing nothing, at P=1 — the mirror
  of `essenceForcedProbability`, condition for condition. Its side-room check is against the RARE cap,
  because the essence converts as it adds and the slot it needs is a slot on the item it makes; the
  Magic cap would refuse a legal essence on a 1-suffix Magic item. An essence mod's TIERS ARE ITS
  LEVELS (Lesser ilvl 15 → Essence 30 → Greater 60, ascending like any other mod's), so
  `mod.tiers[minTierIndex]` is at once the tier the player gets, the essence they buy, and the
  `essence:<level>:<modId>` key that prices it. **Which level to buy is `cheapestEssenceLevel`
  (cost.ts), called by BOTH planners** — one function on purpose, because pricing one step two ways is
  how the D8 desecration bug survived. It was `clamp(minTierIndex)` in both until 2026-08-29, which
  agreed on the wrong number: every level at or above the wanted one satisfies the target AND rolls
  better, and **the sheet is not monotone in level for 250 of 302 fully-priced essences (83%)**. Across
  all 317 essence targets in 0.5.0 the quoted price falls **8,595.8ex → 646.6ex (13.3x)**, with
  `Bows/Essence_FireDamage` alone going 364.2ex → 0.3ex. Priced through `stepCost`, not the raw key, so
  a level whose per-mod entry is missing is compared at its `essence_<lvl>` fallback and the choice can
  never disagree with the bill.
  From a held RARE the action is unreachable and `markovFromItem` says so by name, because a regular
  Essence needs a Magic item — that refusal replaced a blanket `applicable: false` in the facade which
  was also refusing the from-white case the model handles.
  **The cap counts the item you already HOLD, and the two one-per-item rules reach that fact by opposite routes.** A held CARVED mod is in the state: `classifyStart` flags it (from `PlacedMod.desecrated`, or simply from its pool), `hasDesecrated` empties both bone builders, and `push` drops an action with an empty distribution — so a bone is *structurally* absent from every state holding one, not merely priced out. A held ESSENCE mod is NOT in the state: it lands in `jp`/`js`, a bare count with no marker, so nothing can tell it from ordinary junk. Measured, four states played a Perfect Essence with junk still on the item. `markovFromItem` therefore REFUSES (naming the held mod) when an essence target is asked and the item carries an essence modifier that isn't that target — and only then, since with no essence target `perfectTargets` is empty and the held mod is ordinary junk the model handles correctly. Fixing it properly needs a state axis of its own (the desecration flag means "a bone placed this" and cannot be reused), and only a pasted item reaches it: the item builder offers rollable and desecrated mods alone. **A share link keeps what a paste read** (2026-12-30): the decoder dropped a held Essence or Alloy modifier, so the link of a pasted item planned another one. The linear planner has no such gap: it plans a fixed sequence over concrete mods, so it annuls the held mod first — `annul → annul → perfect-essence`.

## Game mechanics: what an item can hold (limits, crafted mods, runes)

- **HOW MUCH AN ITEM CAN HOLD BELONGS TO THE ITEM, not to a constant.** `ItemBase.limits`
  (`ItemLimits { prefixes, suffixes, crafted }`, defaulting to 3/3/1) read through `limitsOf(base)` —
  because a socketed rune raises one of them and nine places used to hard-code the answer. **One
  crafted modifier is the game's rule** (0.5.0: "items can only have 1 crafted modifier at a time"),
  and crafted covers Essences, Perfect Essences and Alloys alike: poe.ninja's item data files all
  three that way, 68 crafted mods across 64 items on 18 streamer characters. Checking the TARGETS against
  the cap is not enough: until 2026-12-21 `plan.ts`'s perfect-essence step never counted the crafted mods the
  item keeps, so a route put a second one beside a fractured first at 100%. The step itself refuses now.

- **THE GAME LOOKS BEFORE IT REMOVES** (2027-01-01). A currency that takes one modifier off and puts one on is refused for what is on the item BEFORE, even where the thing in the way is what would go. Three cases, all for
  Perfect Essences, Alloys and the Essence of the Abyss:
  - *a desecrated modifier*, for the Essence of the Abyss: the PoE2 wiki, and a player;
  - *the same family*: a player with the omen that would have removed it (forum thread 3902657);
  - *a crafted modifier, at the item's limit*: "this item already has a crafted modifier" (forum thread 3960848), and "only have 1 crafted modifier at a time" (0.5.0 notes). **The weakest of the three**: neither says the crafted one was
    sure to go, and one guide (poe2path) thinks a new one replaces the old, calling it "community analysis, not official". To undo it: `craftedFull` (markovActions.ts), the perfect-essence step in `plan.ts`, `craftedBlockedReason`.

- **WHERE EACH MOVE'S RULES COME FROM** (read through 2027-01-01). The replay plays what the solve plays, so only a source can tell a wrong rule.
  - *Game text or wiki, and we agree*: Transmutation, Augmentation, Regal, Alchemy (also on a Magic item, which keeps nothing), Exalted, Chaos, Annulment, the Erasure and Light omens, Fracturing Orb (four modifiers, a desecrated one not
    counted), Forgemarks (not on a fractured item; what they reveal is no longer desecrated, so a bone works again), boss omens on Belts and without the bone's level floor.
  - *Other planners do the same, nobody counted it in game*: a bone takes either side as often when both have room; on a full item one loose modifier goes, evenly, and the new one takes its side; with a Necromancy omen on a full
    side, the one that goes is from that side.
  - *Assumed by everyone*: an orb that removes picks evenly among the loose modifiers.
  - *Sources differ from us*: catalysts (×5 at 20% quality on the wiki, ×4 here; "Game mechanics: catalysts"), and an Essence on an item below its modifier's level (TODO 71).

- **A BASE'S OWN TEXT CAN CHANGE HOW MANY MODIFIERS IT HOLDS, at Magic as well as Rare** (2026-12-31). The game's glossary (`AllowedModCountChange`, RePoE `keywords.json`): *"Changes to the number of
  Prefixes or Suffixes allowed on an item are applied to the base limit imposed by the item's Rarity"*, with its examples: +1 suffix is 1 and 2 when Magic, 3 and 4 when Rare; -1 and -1 is none when
  Magic, 2 and 2 when Rare. Thirteen Amulets and Rings carry one, and every planner gave them 3 and 3, one a side when Magic. Serle's Triumph has the same tag, so it counts on a Magic item too.
  - **One function answers: `sideLimit(rarity, side, limits)`** (`item.ts`). `ItemLimits.change` holds the +1 or -1. "A Magic item holds one a side" was written out in a dozen places, each right
    until a base said otherwise. The rule oracle keeps its own version.
  - **An Absent Amulet (-1, -1) can hold nothing when Magic**, so an Orb of Alchemy is its only way up.
  - **The data keeps the names and the change, never a second pool.** `slotBases` on the class's row (`apply_slots.mjs`, read from the bases' implicits); `indexPatch` makes a row of each
    (`Amulets_p4s2`) sharing the class's pools, so modifier ids stay `Amulets/…`. A base outside the pattern (a rolled count) stops the generator.

- **`runes.ts` IS THE RUNE TABLE, and `withRunes` is the only place a rune changes anything.**
  Astrid's Creativity allows a second crafted modifier, Serle's Triumph a fourth suffix; every planner
  reads its limits through `limitsOf`, so raising one there reaches all of them and nothing downstream
  learns the word "rune". A rune that does not fit the base, or an id from a future patch arriving in
  a share link, is ignored rather than fatal. The item KEEPS what the rune allowed after the rune is
  swapped out (user, 2026-09-15), which is why a plan may end by replacing it.

- **THE SIX "Can roll …" POOL RUNES ADD MODIFIERS, and they live in `base.pools.rune[<runeId>]`**
  (`apply_runes.mjs`, built from RePoE's own pool TAGS — `destruction`, `chronomancy`, `marksman`,
  `decay`, `berserking`, `soul`). `withRunes` folds the ticked ones into `pools.normal`, which is why
  no planner has a rune branch in it: a rune-pool mod's engine `source` is `'normal'`, so every
  rollable check already treats it as ordinary, and a `rune` marker carries the UI half (the split
  `alloy` makes). **The restrictions are encoded NEGATIVELY** — a mod lists the bases it must NOT roll
  on at weight 0 BEFORE its pool tag — so `resolveWeight(mod, [...baseTags, poolTag])` answers them
  with no special case. **Their weights are PLAYERS'**: RePoE publishes 1 for all of them,
  so `tools/refresh/rune_weights.json` holds a players' sheet by the game's own modifier id (2026-12-24; a flat 1000,
  the maintainer's call, before). The sheet gives no sample size, so the app still says the odds are estimated.

- **AN ALDUR RUNE STACKS A MODIFIER THE FAMILY RULES ALLOW ONLY ONCE, and the route needs no engine
  change at all.** Mechanic confirmed by the user 2026-09-09: the rune is SOCKETED (so it spends a
  rune socket as well as its price), each rune FIXES the output element rather than the player
  choosing, it converts EVERY `gain as extra <element>` modifier on the item rather than one, and
  nothing gates it. So two `Gain #% of Damage as Extra Fire` — which no item may hold, one family —
  are reached by rolling **fire AND cold**, which are different families and coexist perfectly, then
  socketing the rune. `runeConvert.ts`.
  **The engine never sees two mods of one family, which is the whole point of that shape.** During the
  craft the targets are genuinely cross-family, so this is an ordinary multi-prefix craft plus one
  deterministic step: no state axis, no exception to family exclusion, no probability touched.
  Modelling the conversion as a mechanic instead would have meant making family exclusion conditional,
  and every pool denominator in the engine depends on it. `runeConvert.test.ts` asserts the produced
  targets can actually coexist (`itemFamilies(...).size === targets.length`) — if that ever failed the
  route would be asking for an item the game forbids.
  **`runeOpportunity` + `RuneHint` are the half a player meets, and they unlock nothing.** Asking for
  Extra Fire AND Extra Cold together was always allowed — different families, the picker never
  objected — so the gap was never permission. It was that nobody would think of it and that the plan
  never mentioned the rune it ends on. The hint appears beside the targets on BOTH tabs once two are
  chosen. Both costs beyond the price are in WORDS because neither is in the plan's arithmetic: the
  rune is socketed rather than spent, and it converts every one of them, so a sibling meant to be kept
  does not survive. An unpriced rune quotes NO price rather than "0 ex" — `stepCost` charges 0 for a
  missing key, and saying it in words would be the same lie.
  **It reads the engine through `runeHint` in `src/lib/engine.ts`, not the snapshot directly**, and
  that is load-bearing rather than tidy: `EngineLab.test.tsx` mocks the facade with `data: {} as
  never`, which is honest for tests about the picker and instantly fatal to any component that reaches
  into `data.bases` itself. Sixty-seven tests went red on the first wiring. Mutation-checked by
  removing the `?.`.
  The element is read out of the STAT KEY (`…_to_gain_as_fire`), never a hardcoded list, so a new
  element needs no code. **Only the FIRE rune is traced** — a real staff carried "Forged by the
  Passion of Aldur" beside two gain-as-extra-fire mods — and the other four Aldur runes are priced by
  the feed but unmapped, because a guessed element would print a route that does not work. Twelve
  bases roll all three elements (the Staves and Wands families), so the stack caps at 3.
  **Runes are on the price sheet under `rune:<id>`** (`prices.mjs`, from poe.ninja's `type=Runes`
  feed — 5 Aldur lines). Not optional: `stepCost` reads `prices.currency[key] ?? 0`, so an unpriced
  rune is a FREE one and would dominate every frontier it reached. Passion of Aldur is **12.13 ex**,
  not the 0.064 the feed's raw `primaryValue` shows — that field is denominated in divine and must be
  divided by the Exalted Orb's own primary value, exactly as every other line is.

- **A CRAFTED MODIFIER IS OF ITS FAMILY LIKE ANY OTHER** (the maintainer, 2026-12-25). `familiesOf` (pool.ts) reads the
  plain family off every source, so a rolled and a crafted Cast Speed never share an item, whichever is there first.
  From 2026-09-16 to that day it returned `crafted:<family>` for essence mods, on three uncorrupted items recorded on
  2026-09-15 (0.5.0) that carried a rolled and a crafted resistance of one family. Trade-site searches of the 1.0 league
  found no item with both, and three player guides say an Essence fails on an item holding its family; no official source
  settles it, nor explains those three. If it has to be undone, undo it there: every exclusion is decided through that function.
  - **A Perfect Essence is refused where its family is on the item, even as the modifier it would remove.** Its odds are 0 there. Untraced until 2027-01-01: a player was refused ("already has a mod of this type") with a
    Crystallisation omen that would have taken it off (official forum, thread 3902657).
  - **"Rolled, or the Essence's" in one slot is two positions of one family.** What takes the family is written on the
    rolled one (`oneBlock`, `resolveSiblings`), so a twin's position is never blocked and the lattice stays as small.
  - **Fire and Cold Damage are no longer interchangeable where their Essences are in play**: each excludes its own
    Essence's modifier, so they form no permutation class.

## Game mechanics: Forgemarks (reforging)

The Conquerors of Wraeclast league (1.0.0) mechanic. Traced to poe2db on 2026-12-19; what poe2db leaves
open was settled by the maintainer the same day. Every rule below has a row in `docs/copy-audit.md`.

- **What it is** (poe2db `/us/Forgemarks`): Forgemarks are *"unfinished modifiers which can be revealed by
  Reforging the item in the Reforging Bench, transforming them into new Fractured Modifiers from the pool of
  Modifiers that could normally appear on the item."* *"There is no limit to the number of Forgemarks an item
  can have, but you cannot Forgemark an item that already has a Fractured Modifier."* Greater Forgemarks:
  *"Minimum Modifier Level of 35"*; Perfect: *"50"* — the Regal/Exalt ladder, so `FORGEMARK_FLOOR` mirrors
  `CURRENCY_FLOOR.exalt`.
- **The currencies** (poe2db item pages, verbatim *"Applies a [Greater|Perfect] Forgemark in place of a
  modifier of your choice on a …"*): Crimson / Sanguine / Sovereign **Iron** — *"Weapon or Quiver"*; Scarlet /
  Incurable / Undying **Hide** — *"Armour or Belt"*; Vermilion / Auric / Eternal **Gold** — *"Amulet or Ring"*.
  "Armour" is the game's Equippable Armour: Helmets, Body Armours, Gloves, Boots, Shields and Foci (the
  maintainer, 2026-12-19) — so Bucklers and the three 1.0.0 shield classes take Hide. **Belts take Hide**, where
  the Desecration bones put them with jewellery: the two maps are not the same grouping, so
  `FORGEMARK_BY_CATEGORY` is its own table and has NO fallback (the bone map's `?? 'rib'` is the trap it
  avoids). Raw Bloodstone (Jewels) is out: Jewels are not craftable bases here.
- **Settled by the maintainer (2026-12-19), not stated by poe2db** — rulings, flagged as such:
  - **Magic or Rare** (2026-12-26, reversing "Rare items only" of 2026-12-19). A player's sword video, on screenshots the maintainer sent: a Magic sword with a Bloodmark, reforged and still Magic; poe2db:
    *"Bloodmarks behave identically to Forgemarks"*. A Magic item holds one modifier a side (`sideLimit`, give or take what its base changes), so with the other side full the reveal can only land on the marked one's.
    **The true cost still marks Rares only**, a pruning: valued on 62 of that day's crafts (item level 65 and up, where only Greater and Perfect work) no mark on a Magic item was worth its price, and the best
    lost nearly all of it. At item level 64, with the basic one at 1 to 8 ex, it gained 0 to 4% on 10 of 35. It would add Magic forged states to every craft. Re-measure if Greater ones fall under about 10 ex.
    A mark holds its side's slot. **No minimum number of modifiers** (2026-12-23): the app asked for
    four until then, and no source does (poe2db, eight guides). Four is the Fracturing Orb's rule.
  - **A basic Forgemark stops at item level 64** (`FORGEMARK_MAX_LEVEL`, 2026-12-23), as a Gnawed bone does; Greater
    and Perfect have no limit. Six guides say so, one quoting the client data, and the maintainer agrees; poe2db's
    item page shows no limit. The app had been spending basic ones at item level 82, so its costs read too low there: four-modifier
    boots 228 → 266 ex, three at T1 3,452 → 3,639 (live sheet of that day, before the `floorFor` fix of the same day raised both). The costs measured below before this date
    used them.
  - **A desecrated modifier can be marked** (2026-12-24, reversing the 2026-12-19 ruling), and the item can take a bone again. A
    player's dagger video does it on screen: he marks the desecrated modifier and desecrates again, where the other way
    out is an Omen of Light. poe2db's *"Desecrated Modifiers cannot be Fractured"* is about the Fracturing Orb. In
    the solver it is a move of its own (`markFlagged`), since which modifier is marked then matters. A held
    dagger wanting two damage modifiers went 6,560 → 4,703 ex; most crafts tried did not move.
  - A revealed modifier lands on **either side** while that side has room (the Exalt's rule).
  - **No repeats**: never a family already on the item, never one another mark revealed. **The family of
    the modifier a mark replaced CAN come back** — the maintainer's ruling of 2026-12-21, reversing the one
    of 2026-12-19 that kept it out, prompted by a player's video in which a marked life prefix revealed as
    tier-one life. Keeping a mod on the item is how a player blocks a family (a kept mana prefix blocks
    mana); marking it does not.
  - The item is not corrupted while marked, so crafting can go on around the marks; Chaos and Annulment
    are believed to skip a mark — **unverified**, and nothing modelled in v1 depends on it.
    A video of December 2026 says otherwise for a Perfect Essence: with both prefixes of an amulet marked, one with a Crystallisation
    omen took a mark off (the finished item has the essence's prefix, a desecrated one and one reveal). So a mark is likely removable.
  - Gold (the bench's cost) is ignored, and the app need not say so.
- **Prices**: poe.ninja serves them from `type=Forgemarks` (found 2026-12-19: 17 lines — the nine Forgemarks,
  four Bloodvials, Raw Bloodstone and the three Sanguar upgrade materials, under ids like `crimson-iron`,
  `sovereign-iron`). On that day basic ones cost 1.2–6.9 ex, Greater 94–435 ex, Perfect 990–1,166 ex.
- **How the planners play it (v1)** — prunings, labelled as such, to be measured later:
  - Marking and revealing is **one move**: the crafting the game allows between them is not searched.
  - A present target is never marked; one grade per move.
  - **The brick rule** (maintainer): a reveal can fracture a target BELOW its tier, which can never be fixed.
    From a held item that cannot be bought again such a reveal is never offered; from white (or a rebuyable
    item) it is a start over, priced like any other.
- **In the true cost** (`markovForgemark.ts`, 2026-12-20). A reveal fractures what it lands, so a forged item
  is a different craft: each `ForgeTag` (`fp` landed positions, `fjp`/`fjs` fractured junk) gets its own copy of
  the action space — those positions `fractured` (every removal already skips one), side caps less the
  fractured junk, an encoder that spells the tag onto every key (`:f<fp>.<fjp>.<fjs>`). A held fractured mod
  was always modelled that way once per solve (`resolveProblem`); here it is once per tag a reveal reaches.
  `isAccepting` counts fractured junk against the free slots. The reveal's odds are the Exalt's add
  (`addOutcomes`) repeated, from the item without the marks — a marked position's family is back in the draw
  (2026-12-21; until then the reveal was conditioned off it). Only where the sheet prices a
  grade, the base takes one, nothing on the item is fractured, and positions are not interchangeable
  (`encode === encodeState`: a mark names a position, and a canonical spelling may hold another than the
  real item, so the replay could not follow). Every other craft keeps its lattice to the state.
  - **One mark per move** (`FORGEMARK_MAX_MARKS = 1`), a pruning: on a Ring, a Sword and a Buckler (live sheet,
    2026-12-20) two marks moved no cost to the cent and took 1.5–2x the time.
    **Except two junk marks on one side, where the essence-cycle loop can follow** (`loopSides`, 2026-12-21): an
    item with a fractured mod takes no second Forgemark, so with one mark the loop could never be set up. It
    needs a remover for the side, a target there and two free slots there; nothing else gets the extra moves.
    A held Amulet with three unwanted prefixes goes 19,460 → 6,525 ex; from white no measured cost moved.
  - **Junk families**: fractured junk's family stays out of every later roll — on average, as all junk
    (`fixedJunk`). Until 2026-12-21 the marked junk's family was kept out of the reveal too (an `also`
    argument, removed with the ruling); the measurement below was taken then. Without them the solver read 2–6% high against the
    replay; with them, within noise on the Sword and 1.2% high on the Buckler (docs/validation.md).
  - **Speed**: forged classes multiply the states (2,589 → 15,001 on a 3-mod Sword). Two fixes, neither moving
    an answer: phase A pins forged states at Infinity where the craft can restart (a valid upper-bound seed,
    as for any state only a restart rescues) — sweeping them was most of the solve; and a seed policy starts
    over in forged states its table never saw — the heuristic's long loops there ran out the 20,000-sweep cap.
    3-mod Sword at Standard: 19.6 s → 4.7 s (1.8 s without Forgemarks). Folding goal-less classes into the
    BRICK was built, measured no faster, and reverted. **A goal-less class now gets one move, the restart** (2026-12-26): every other one only delays it. Its states stay, so
    the plan still says what was locked. A sixth of the moves of a big Ring.
  - **The replay** marks real mods (junk uniformly — the lattice knows how many, not which) and reveals real
    ones, fractured; `classifyStart(…, forged)` reads them back as the tag. The method editor names no
    Forgemark yet (`specOf` → undefined).
- **In the held-item step routes** (`fromItem.ts`, 2026-12-20). One Forgemark step per route marks `k` junk mods
  and aims all `k` reveals at missing targets (`forgesOf`, routeStates.ts) — as many aims as marks, because a reveal
  that misses leaves fractured junk no later step can remove, so a fixed route can count only on reveals it
  names. Its grade is a lever like an orb's strength (`atStrength`), so the lever DP picks it. Up to two
  marks (`FORGEMARK_ROUTE_MAX_MARKS`): on a held Belt the two-mark step lifts the best chance per attempt
  3.8x over one mark (13x on a 6-target Sword), while a one-mark cap saved no time (the cost is the extra orderings, not the pairs).
  Gated as the true cost is (material, a priced and allowed grade, nothing fractured); the gate is speed
  only, since `leverOptions` drops an unpriced grade anyway. Alternatives from an item inherit it.
  **Not from white**: there a mark would fall on a throwaway. Prototyped 2026-12-21 and turned down: nothing got
  cheaper on 16 crafts and the search ran 3 to 13 times slower (docs/validation.md).
- **In the Quick check** (`forgemarkRows.ts`, 2026-12-20): with an add and a sacrifice picked, one row per
  priced grade — mark the sacrifice, the odds the reveal lands the add (`stepProbability` on the step a route
  would spend). A blocked basic row says which rule refused it; a Greater/Perfect row that cannot land is
  left out, as for orbs.
- **Names**: a move or step names the item to buy (`forgemarkName`: Crimson / Sanguine / Sovereign Iron, …),
  from the `material` the planner carries on it — read for the label only, never for odds or price.
- **Reforge odds** (`reforgeOdds.ts`, 2026-12-24): the whole distribution of a reveal, where `forgemarkProbability` answers
  for named targets. Exact: the draws are walked one mark at a time and branches with the same families taken, side counts and
  hits are merged. Six marks on an Amulet take 0.3 to 0.5 s, hence the memo in the panel. Both ask `forgemarkRefusal`, so
  they cannot disagree on what the game refuses.
- **Deferred**: Bloodvials (Bloodmarks — 70 Bloodforged suffixes, no weights published), the Sanguar
  "Upgrading Forgemarks" (Acts 1–2, item level ≤ 35; maybe never), Raw Bloodstone.

## Game mechanics: the Fracturing Orb

- **The rule** (poe2db's item text, read 2026-12-25): *"Fracture a random modifier on a rare item with at least 4 Fracturable modifiers,
  locking it in place."* *"Cannot be used on Fractured items."* *"Desecrated Modifiers cannot be Fractured."* Read together: a desecrated
  modifier is neither picked nor counted among the four. A crafted (Essence) one can be: a player's video shows a "fractured crafted" Rarity. It
  goes on counting as the crafted modifier (unstated; the cautious reading). No source gives the pick any odds, so it is even.
- **In the true cost only** (`markovFracture.ts`, 2026-12-25). It adds and removes nothing, so its outcomes are the forged classes one Forgemark
  already reaches (`ForgeTag`), built by `createForgemark`'s `classOf`. Same gates: priced, not excluded, nothing fractured, positions not
  interchangeable, and gear only: nothing read says it works on a Precursor Tablet, and there is no fallback for a new kind of base. Same brick rule: locking a modifier that blocks a wanted one is a start over, and a held item is never offered the risk.
- **What stands in a wanted desecrated modifier's place can be locked** (`lockable`, 2026-12-31, random craft 165). A position is named after the modifier WANTED there, so asking "is it desecrated?" of the position
  answered for the wrong one: with an ordinary modifier of the same family on the item, the orb was read as unable to touch it, on held items too, where that lock is the risk never offered. Only the bone's own mark
  (`flagged`) says a blocker is desecrated.
- **Not played**: the fixed step lists, the Quick check, and marking before fracturing outside the true cost.
- **On a marked item** (`markedOrb`, `markovForgemark.ts`, 2026-12-30; two players' videos). A fractured item takes no Forgemark, so the orb goes between the marks and the
  reveal, and up to three modifiers end locked. ONE move, the Forgemark action with `fracture: true`, for the reason a reveal is one: nothing is crafted in between, and no
  state for a marked item is needed. Its outcomes are the orb's even pick times the plain reveal's own draw, which a lock cannot change (it moves no slot and no family).
  **A mark counts among the four and can be picked** (a mark "behaves like a normal modifier before it is reforged", the maintainer, 2026-12-28); it then reveals as ever, which
  no source states. Only with a wanted modifier on the item to lock: without one the orb is a price on top of the marks.
  - **Two marks at most** (`MARKED_ORB_MAX_MARKS`), on any side, where a plain reveal has one: a third moved no cost on seven crafts.
  - **The ceiling is read on the whole move** (`orbBelow`): the orb and the marks may each pay alone and not together.
  - **Price**: the step carries the orb (`PricedStep.fracture`), so `allowsStep`, `stepIsPriced`, `stepCost` and `stepPriceParts` all see two currencies, and what a plan uses counts them apart.
  - **On screen a locked unwanted modifier is still on the item.** Its state counts it apart, so the step list said "clears an unwanted suffix"; `changesBetween` adds it back.
- **Value iteration never finished on a fractured item until this was built.** Phase A pins forged states at Infinity, and the finished ones were
  pinned with them; no sweep writes a goal, so they stayed there. Every plan through a reveal or the orb read as worthless, and the wrong cost was
  called exact (2,075 against 355 on a small craft). The app always solves by policy iteration, which was right; `solver: 'value'` is the
  default for scripts and tests. A forged craft is now held to the same cost both ways (`markovFracture.test.ts`).

## Game mechanics: catalysts

- **The rule**: a catalyst puts quality of one kind "on a ring or amulet" and replaces any other kind (RePoE's texts, 13 of them, read 2026-12-25); the
  Refined ones are for Jewels. The Omen of Catalysing Exaltation makes the next Exalted Orb spend all of it to make modifiers of that kind likelier.
- **How much likelier is a judgement** (`CATALYST_TIMES` = 4 at 20%). No official number exists. A player's video counted ×4 over a few hundred rings; Craft of
  Exile's calculator is reported to use 1 + 0.2 × quality, ×5. The lower one is used, so a plan never looks cheaper than either says. A real count would replace it: one number.
  The PoE2 wiki also gives ×5 at 20%, and ×7.5 at 40%, tested by the Prohibited Library in 0.4.0 (read 2027-01-01). The maintainer's to decide.
- **About 13.6 catalysts to 20%** (`CATALYSTS_TO_FULL`): 1% or 2% each (the maintainer, 2026-12-24), taken as even odds.
- **In the true cost** (`markovCatalyst.ts`, 2026-12-25) **and the step lists** (levers.ts, 2026-12-30), as ONE move: the catalysts, the omen and the Exalt. The omen spends all the quality, so an item with
  some on is never a state worth having. Offered for each kind a still-missing wanted modifier has, at each Exalt strength. The weights of that kind are multiplied in the
  pool, in the wanted modifiers and in what blocks them. The junk already on the item takes its family out at the weight the catalysed orb gives it; what
  that junk IS stays the plain average, since nothing records that a catalyst put it there. Until 2026-12-30 the plain average was scaled up instead: a nightly
  craft that rolls % Mana on an Amulet over and over read 6.5% over what it costs to play, once a side omen made that loop worth playing (validation.md).
- **Interchangeable positions must agree on the kind too** (`permutationClasses`): two modifiers of equal weight stop being one situation when a catalyst helps only one.
  So on a Ring wanting "any of these resistances", catalysts also switch the Forgemarks and the Fracturing Orb on, which are off where positions are interchangeable: three quarters of its states are
  locked ones, and they are most of its time.
- **Not offered where it cannot help** (`usefulTags`, 2026-12-26): for a slot another choice already fills, or on a side with no room. It was a fifth of that Ring's moves.
- **Beside a Sinistral or Dextral Exaltation since 2026-12-30** (the maintainer's ruling, 2026-12-28: the two work together). Offered only where both sides have room, else the side omen
  buys nothing, and only for a kind that helps a modifier wanted on that side. Both omens are charged (`stepOmenIds`). Before, one forum post of 0 hits in 3 had kept them apart. Not beside Greater Exaltation.
- **Not played**: always 20%, never less; the 40% cap of a Breach Ring or of the "+20% to Maximum Quality" Essence; quality already on a held item; the step lists, the Quick check.
- **In Check my method since 2027-01-01.** Until then `actionId` left the catalyst out, so a plain Exalt and a catalysed one had one spelling: where the best plan used catalysts and the
  method did not, that loss was missing from "where it costs you" (15% of the gap on a small Amulet). A field added to `McAction` goes into `actionId` too.
- **It pays less than the odds suggest.** From white, most wanted modifiers are rolled on a cheap Magic item, where no Exalt is used; on a held item a bone with an Omen of Light
  can be far cheaper (29,039 against 453,071 ex on one amulet), since a miss can be taken off for certain.

## Data pipeline and what ships

`tools/refresh/`, `data/patches/`, `shipMods.ts`, `vite.config.ts`.

- **Every tier has its own name** (`uniqueTierNames`, 2026-12-24, TODO 33). A placed modifier carries its tier's NAME, and the game
  gives every tier of a rune-pool modifier the same one ("of the Hunt"), so the first match, the worst tier, was read for
  all of them: in the solver, the replay, Whittling and pastes alike, which is why no replay could catch it. The generator numbers a
  repeated name ("of the Hunt, tier 1"), and the app shows it without the number (`gameTierName`). A tier index beside the
  name was the alternative: a dozen readers to change, and the next one to forget it.
- **A modifier's text takes its numbers from its own ranges, one for one** (2026-12-22). RePoE prints a tier that
  rolls one value without a range, so the worst tier's literal survives into the label. `templateFixedRoll` put the
  `#` back only where the text had none, and 61 mods with a literal BESIDE a `#` ("Adds 1 to # Lightning Damage",
  "5% increased Light Radius" above "+# to Accuracy Rating") filled that `#` with the other line's roll. The trade
  ids inherited it: `gear_trade_stats.mjs` counted only `#`, so the second line took the first line's stat.
  `templateBesideRolls` pairs numbers and `#`s with the ranges, and leaves alone a text that does not line up.
- **An exclusion group is not a modifier** (2026-12-22). `apply_runes.mjs` made one mod per (side, group), and
  RePoE's groups hold modifiers with different stats: Destruction's Fire, Lightning, Cold and Elemental magnitudes were
  four "tiers" of Fire (34 mods, all in rune pools). The stats are in the key now. A group's first modifier keeps the
  old id, so saved crafts and links still resolve; the others add the game's own id. Both repairs are in the generators
  and the shipped 1.0.0 files; 0.5.0 is frozen and keeps the old shape.
- **Belts ship as ONE base, and that is the data's answer, not a shortcut** (2026-09-02). All 20 of RePoE's belt bases carry a **byte-identical** craftable pool — 166 mods, the same `mod → tier → ilvl` map across all three tag groups (`belt,default`, `runeforged,belt,default`, `not_for_sale,demigods,belt,default`). They differ only in `drop_level` and in their IMPLICIT, and an implicit is fixed on the base rather than rolled, so no currency this app models can touch it. Twenty picker rows would be twenty identical crafts, four of them literally named "Runemastered Heavy Belt". This is exactly how Amulets and Rings already worked; only the armour slots carry several bases, because there the Str/Dex/Int split genuinely changes the pool.
  **THREE maps had to learn the category, not two.** `refresh.mjs`'s `CATEGORY_CLASS` (→ the `repoeByBase` key), `apply_pools.mjs`'s (→ a poe2db page name), **and `apply_weights.mjs`'s** (→ the same page name, a separate copy). Missing the third is silent in the worst way: the pipeline completes, the base appears, and only the line `bases with NO poe2db page: Belts->undefined` in the middle of the log says every belt weight defaulted. Note the `item_class` in `repoe_base_items.json` is the SINGULAR `Belt`; neither map uses that field, and `repoeByBase` is keyed `Belts`.
  Adding a base does NOT mean editing `data/patches/0.5/base_items.json`. That file is the frozen Java differential anchor, and `refresh.mjs` reads only `id`/`name`/`category` off it — the pools are rebuilt from RePoE every run — so it is a ROSTER. `EXTRA_BASES` in `refresh.mjs` extends the roster with bases Java never had, leaving the anchor untouched. `pickVariant` then chose `[belt,default]` unaided, because `runeforged`, `not_for_sale` and `demigods` were already in `SPECIALIZER`.
  **Charms and Jewels stay out.** Charms exist in the dump (13 bases, one shared pool, 4 prefix + 5 suffix families) and look trivially addable, but they are tagged `utility_flask,flask,default` — flasks — and this model assumes the 3-prefix/3-suffix rare (`perSideCap` is by RARITY, with no category axis). Whether that cap holds for a charm is untraced, so adding them would be asserting a mechanic. Jewels have their own affix model besides.

- **A row answers to its base-type TWINS' names** (2026-09-10, `tools/refresh/twins.mjs`). Each row is
  built from RePoE's PLAIN variant, but most bases sit in variants that add only a `SPECIALIZER` tag —
  the Ezomyte/Maraketh/Vaal/Karui base-type families and `runeforged` — and their names were never read:
  **1,019 released names against the 529 shipped**, campaign bases (Leather Vest, Crude Bow) and the
  Karui endgame set among them. So a paste or a streamer's item on any of them was "not a base in the
  0.5.0 data" while sitting in the dump. A variant is folded only if its tags minus `SPECIALIZER` ARE the
  row's tags, in order, AND `poolKey` matches — the same prefix and suffix groups with the same tier ids;
  a tag-twin rolling another pool is warned and left unread. Measured: all 332 tag-twins pool-identical,
  no name on two rows, and only `bases` moved — rows, `mods.json`, every pool and weight byte-identical,
  plus one caption (Wands gained "Runemastered Runic Fork"). A name must also be `release_state:
  released`, which kept out Golden Hoop and Golden Obi and dropped none of the 529. **Left unread on
  purpose** (TODO 19): tri-attribute armour (Grand Regalia, Sacrificial Regalia, Grasping Mail, Garment,
  Grand Cuisses/Manchettes/Visage) has NO row and no cached poe2db page, so a row now would ship
  defaulted weights; the Trarthan Cannon rolls its own pool (`cannon`: grenade suffixes, no Additional
  Ammo); Fists of Stone is an Ascendancy base matching only through a doubled `gloves` tag, and whether
  it crafts like ordinary gloves is untraced; the Str/Dex Venerable Defender is Unique-only and the
  Golden bases are Demigod. **Three tests had pinned the bug with a false reason**: "Obliterator Bow" was
  the suite's example of "a base from a later patch" — a Karui bow, in the data all along.

- **PRECURSOR TABLETS ARE ITEMS, NOT A SPECIAL CASE** (2026-09-21). The eight tablets are
  eight bases in category `TABLET_CATEGORY` (engine `types.ts`), built by `tools/refresh/apply_tablets.mjs`
  (run by `run.sh`, idempotent) with `limits {2, 2, crafted 0}` and one-tier, level-1 mods — so Greater
  and Perfect orbs roll exactly what the basic one does (`floorFor`; until 2026-12-23 they read as landing nothing), used only when
  cheaper, and no solver branches on "tablet". Two things differ, each in one
  place: **no bone desecrates a tablet** (`NO_BONE` in `desecrationBoneFor`; `pricesForBase` then strips
  the sheet's flat `desecrate` fallback too — before that, 5 of 7 tablet crafts routed through a bogus
  Desecration at a third of the cost), and **the gear tabs never list one** (`listBases`; a pasted tablet
  is refused with a pointer). **Weights are Morce Faster's** (`data/tablets/morce-faster.json`: his counts,
  and per mod the weight and its basis) — his ladder everywhere except of Undertaking, the one mod his
  own three sheets reject at 99% (25 → 41). Credit him by name wherever the odds are shown. **The watch
  list is the maintainer's** (`data/tablets/valuable.json`): four tiers of sets priced on the trade site, each
  entry naming the tablets it was priced for and, where the roll matters, the value (`min`/`max`, which
  the replay rolls uniformly — see `WatchMod`). Every id sits beside what it `reads`
  in game, because the internal ids mislead (`RitualMagicMonsters` reads "chance to be Rare").
  `tablets.test.ts` holds each id to its text; match new lines by TEXT, never by id. **A tablet is solved
  FULL** (the maintainer's call, 2026-09-23: always run with four modifiers): `spare` = every slot not picked, plus
  `fillOnFinish`, which charges one Exalt per slot still empty as the cost of finishing (goal V = that,
  in every solve path and the replay). The first plain tablet is added to the shown total once.
  **Irradiated (2026-12-24) was never counted, and needs no count of its own**: its 13 prefixes and 11 suffixes are exactly
  the ones the three counted tablets share, each with a single `default` spawn weight, so nothing on it has a weight of its
  own to guess. `TabletBase.counted` is false for it, which puts "odds estimated" beside the tablet before a solve. The
  others each have 7 to 13 suffixes nobody counted, and those cannot be guessed. A flat guess is up to 10 times
  wrong on one modifier, and what sells well is not what is rare (Ritual's Omen modifier sells and is as common as one that
  does not). **They can be read off trade listings**
  (2026-12-24, `trade-counts.json` and `tabletCounts.mjs`; totals read by hand, never fetched). Four things make it work:
  search each suffix beside the same uncommon prefix, because the site stops counting at 10,000 and the two sides roll
  separately; take the scale from shared suffixes of known weight; divide a tablet's OWN suffixes by 1.22, which is how much more
  often Ritual's are listed than they roll; and fit the chance a tablet HOLDS a suffix, not its weight, since a common one
  cannot land twice. Not rounded to the ladder: Breach and Abyss sit on it, Delirium and Expedition do not. A modifier that sells
  well is the roughest: Ritual's two are listed 1.8 times more again, the shared one is not. One Expedition suffix has no
  trade id anywhere we may read (`NO_ID` in `tablet_trade_stats.mjs`), so a search with it says "not every modifier".
  `valuable.json`
  was priced anew by the maintainer on 2026-12-24, all eight tablets, with what each tier means in its `about`: the same set sells
  differently on each tablet, so prices are never copied from one to another.

- The shipped `0.5.0` data is cross-checked exact vs Craft of Exile (Wands/Amulets/Rings/Body Armour/Quivers); re-validate with the `scripts/coe-*` harness when 1.0 lands. `data/patches/<patch>/` versioning is what makes a re-refresh safe.

- `0.5` (Java-extracted) and `0.5.0` (poe2db) use DIFFERENT mod-id schemes (`MAXIMUM_MANA` vs `IncreasedMana`); the app + facade tests are id-agnostic (they list from the loaded data), but hardcoded ids in a test must match whichever patch that test loads.

- Java-retirement doc debt was audited 2026-08-21 — `docs/{API_EXAMPLES,DEVELOPMENT,CONTRIBUTING,ABOUT,data-layer}.md` all lead with the "backend retired, pure client-side TS" note, and the remaining Java mentions (the frozen `__fixtures__` anchor, the `0.5` snapshot, past-tense history in ABOUT) are deliberate and accurate. Don't "fix" those. The audit predated the Electron removal; `DOWNLOAD.md` was rewritten separately on 2026-08-23 and now says there is nothing to download.

- **The repo's copy of the patch data and the browser's copy are two different jobs** (2026-09-02).
  On disk `data/patches/<patch>/*.json` is the RECORD: pretty-printed so a refresh diffs readably,
  and complete down to `group`/`field`/`categories`/`tiers[].stats`, which **no code reads**. Over
  the wire it is a download, where all of that is cost. `shipMods.ts` projects a parsed `mods.json`
  onto exactly the fields `Mod`/`Tier` declare and minifies it; `shipPatchData` (vite.config.ts)
  applies that to the emitted asset and minifies the other two. Measured at the live site's own
  compression (**brotli q3 / lgwin 19**, which reproduces poe2htc.com's byte counts exactly — not the
  q11 default, which flatters every option ~3x): mods 137,701 → 65,013 wire bytes, `JSON.parse`
  6.15 ms → 3.32 ms, patch data total −46.3%, first load −26.6%.
  **The type is what makes it safe, not the plugin.** `Mod` used to say it "mirrors the JSON exactly"
  while declaring four fields nothing read; now it declares only what the app reads, so a stripped
  field is a compile error in dev as well as in a build. `shipModsFile` is typed `ModsFile ->
  ModsFile` **with `: Mod` / `: Tier` annotations on its two `.map` callbacks** — contextual typing
  through `.map` alone does NOT run excess-property checking, so without them only a MISSING field
  was caught and an added one shipped silently. Both directions are mutation-verified.
  **TODO 13 asked for a solver/display SPLIT and it was the wrong shape twice over.** `tiers[].ranges`
  is read by `valueRatio` (alternatives.ts) and `text` by `engineMap`, which runs INSIDE the worker —
  so the "fields the Worker never reads" were read by it. And two files cost 74,015 wire bytes against
  one file's 65,013, because splitting duplicates the id column and gives brotli two smaller corpora.
  Don't re-propose it. `tiers[].stats` stays in the FILE as the named route to cross-family similarity.

- **Rollup fixes an asset's content hash BEFORE `generateBundle`, so rewriting content there ships new
  bytes at the old URL.** The first working strip emitted 988 kB as `mods-BfEpI_vg.json` — byte-for-byte
  the name the live site serves the 3.1 MB file under. Harmless that day; a silent correctness bug the
  day someone adds a field to `Mod` and the projection without the DATA changing, because
  `immutable, max-age=31536000` then pins every returning browser to an asset missing it. `assetFileNames`
  is therefore a FUNCTION that hashes the bytes the build will write, sharing one `shippedJson` helper
  with the rewrite so a name can never describe bytes nobody emitted. Both output configs (main build
  and worker build) must pass the same function, or the two stop resolving to one file and the data
  ships twice. Mutation-checked: dropping `tags` from the projection moves `mods-z68ZDNnb` → `mods-FDp1al5J`.

- **A stat the game files store finer than the game prints is converted at refresh** (2026-09-23,
  `tools/refresh/displayUnits.mjs`): `_per_minute` ÷ 60 to one decimal, `_permyriad` ÷ 100 to two — the
  suffixes the game's own translation files convert. `refresh.mjs`, `apply_tablets.mjs` and
  `apply_runes.mjs` pass every RePoE range through `shownRange`; poe2db's (Essence, Desecrated) are printed
  already. So `mods.json` holds PRINTED units — never divide again downstream. Read raw, a T1 body armour
  showed "1986–2160 Life Regeneration per second" where the game says 33.1–36, and its trade search found
  nothing.

- **A weight poe2db has not published is inferred, marked, and replaced by itself** (2026-12-13,
  `tools/refresh/infer_weights.mjs`, `inferWeights.mjs`). poe2db had not finished 1.0.0: three new weapon
  classes and two shield classes read weight 1 everywhere (`weightsPlaceholder` on the base), Crest Shields had
  no desecrated or essence pools, and 77 rewritten mods read 1 on otherwise-weighted pages (`weightsPlaceholder`
  on the mod). A tier at 1 beside thousands is not data, and shipping it makes the mod effectively unrollable,
  so the maintainer decided to infer every placeholder and say so. Order of rules, each recorded per tier in
  `weightSource`: (1) a rewritten mod takes its 0.5.0 counterpart's weight on the same base, same side and
  family, by item level, nearest tier at or below where the ladder moved; (2) a new weapon takes the median of
  the same mod at the same item level on the closest analogue class that has REAL weights (1.0.0 first, 0.5.0
  after); (3) a renamed shield class takes its 0.5.0 original's weights, and a class whose page lists no
  desecrated or essence mods gets them from the original where RePoE's 1.0.0 structure has them; (4) anything
  left keeps weight 1, flagged `placeholder:no-counterpart` (`POE_UNMATCHED=exclude` drops it instead; keep is
  the default because an excluded mod makes a pasted item that carries it unresolvable; such a target's weight
  is UNKNOWN, not estimated, and `assumedWeightsFor` reports it as `unknownTargets`). Two extensions are ON by
  default (2026-12-13, `POE_BRIDGE_SIDE`, `POE_CHAIN_INFERRED`, exported by run.sh): a mod that moved between
  prefix and suffix takes its 0.5.0 same-text weight (`inferred:0.5.0-other-side`), and a new weapon may take a
  weight another weapon inferred (`inferred:other-weapons-inferred`).
  **The replacement rule is the design.** The step runs after `apply_pools.mjs`, looks only at tiers
  `apply_weights.mjs` flagged from the poe2db page as it is NOW, and clears every mark it ever wrote before it
  starts. So a tier poe2db weighs for real is never touched; the day a page gains real weights the flag is gone
  from `apply_weights`, the inferred tags, `weightsAssumed` on the mod and base, and Crest Shields' built pool
  mods all disappear on the next `run.sh`, with no edit. Two consequences to keep: do not add an inferred
  number anywhere the step does not own (a hand-edit would survive the refresh as a "real" weight), and do not
  make the step read its own output as a source (rule 2 refuses a tier that is itself marked; the
  chain option is the one exception, tagged apart).
  **The marks, and why the granularity is the base.** `Tier.weightSource`, `Mod.weightsAssumed` and
  `ItemBase.weightsAssumed` all ship (`shipMods.ts` copies the first two; `base_items.json` is shipped whole).
  An add's odds are weight(target) / total(pool), so one inferred weight anywhere in the pool moves every
  target's odds: "this base's pool includes inferred weights" is what the screen must say, with the targets that
  are themselves inferred named separately. `assumedWeightsFor(data, baseId, targetIds)` returns exactly that
  and counts both kinds (`hasPlaceholder` for a kept 1). A mod whose 0.5.0 counterpart ALSO weighed 1 on every
  tier is "confirmed" rather than inferred (poe2db's 1 is 0.5.0's number). That rule was wrong for the six modifiers it met:
  0.5.0's 1 was the same placeholder (next entry). The browser file grows 50 KB raw, 2.8 KB brotli.
  Detail, counts and every number: docs/validation.md "Inferred weights for 1.0.0".

- **A weight corrected by hand does not survive a refresh** (2026-12-24, `known_weights.json`, `knownWeights.mjs`). poe2db lists
  six modifiers at its placeholder 1 in every patch, Cast Speed on Rings and Amulets among them. They were
  corrected from Craft of Exile in the shipped 0.5.0 file on 2026-07-11, and the refresh of 2026-08-26 wrote the 1s back.
  Nothing failed: 1 is a legal weight, 1.0.0 then "confirmed" it against 0.5.0's own 1, and an untagged weight is not
  disclosed. For four months any craft asking for one got no answer (one tier of a Ring's Cast Speed: about 1 in 157,000 for each modifier added), and
  the TODO entry "a cast speed Ring never settles" described it without naming it. Now such a weight is a line in
  `known_weights.json` with its source, applied by `infer_weights.mjs`, and `knownWeights.test.mjs` fails on any shipped
  ordinary modifier at 1 that does not say so. Craft of Exile also had weights for 47 modifiers that had no
  counterpart (mostly a flat 500), so one modifier is left unknown: the Sceptre's Puppet Master chance, enabled by 1.0.1.
  Order matters: the weights go in BEFORE `inferWeights` (which would call them confirmed, and can then use them for
  the Swords) and the tags AFTER it (it starts by clearing every tag). Where poe2db and Craft of Exile both have a
  weight, poe2db's is kept: they agree on 915 modifiers and differ on seven, all "+# to Level of" skills on weapons.
- **The game's patch notes move weights without giving them** (2026-12-24, 1.0.1: "now appear 25% more often"). The dump and
  poe2db carry the new ranges the same day and not the new weights, so the change is a factor in `known_weights.json`
  against the weight it was written for (`from`). When poe2db publishes another number, `from` no longer matches, the
  factor is skipped and the run names the stale entry.
- **A class can have no plain variant** (2026-12-31, Talismans). `pickVariant` skipped every variant with a base-type tag, and since 1.0.0 every
  Talisman has one, so the class left a warning in the log and no row. It now takes the family with the most bases when nothing is plain, and
  `twinsOf` drops the row's own markers too, so the other eight variants lend their names. Never a Runeforged or one-element variant.
  A new class needs a name in: `variants.mjs` (class and page), `patch.mjs` (`extraBases`), `BONE_BY_CATEGORY` and `FORGEMARK_BY_CATEGORY`, `WEAPONS` in
  `runes.ts`, `FORGEMARK_BASES` in the rule oracle, `TRADE_CATEGORY`, `WEAPONS` in `gear_trade_stats.mjs`. Its Essence prices are keyed by modifier,
  so the committed sheet lacks them until the price job runs on `main`: they were copied from the same Essence on another weapon.
- **poe2db began writing "reduced" rolls as (30—20)** with 1.0.1; `apply_pools.mjs` sorts each pair, and a test holds it.

- **The site ships 1.0.0, named in ONE file** (2026-12-13, `data/shipped-patch.json`). The app imports its three
  data files through the `@shipped` alias (`vite.config.ts` and `vitest.config.ts` read the file; `tsconfig.json`
  cannot, so its `paths` line is held to it by `src/lib/shippedPatch.test.ts`, and tsx needs that line too: the
  measurement scripts load `src/lib/engine.ts`). Scripts and tests import `SHIPPED_PATCH_DIR` from `loadPatch.ts`.
  The price bot and the streamer job default to it; the workflow reads it with `node -p`. **0.5.0 stays as the
  frozen anchor**: its mods, bases and prices are never regenerated, and its sheet is no longer refreshed, so a
  test that reads it holds still like `loadFrozenPrices()` — `classifySheetPath` calls it `anchor`, and the live-sheet
  allowlist shrank to the tests that read the SHIPPED sheet (15 price-independent readers that stayed on 0.5.0
  data left it). The subject tests moved with the sheet (`priceResolution`, `costConsistency`, `alloys`,
  `currencyPrefs`, `deployConfig`, the rune-price checks, `PriceBasisNote`), because the bot's guard has to guard
  the sheet the bot writes. **What stayed on 0.5.0**: every golden and every exact value (the markov, planner and
  alternatives suites), the frozen streamer fixture (resolved on 0.5.0 mod ids), `methodCheck`/`methodRules`, and
  the engine-facade exact cases. **What moved and its numbers changed with the data**, each traced: a Wand's spell
  level ladder is four tiers, not five; the Wand's and Staff's "increased Spell Damage" are now `WandMoreSpellDamage` /
  `StaffMoreSpellDamage` (same tiers, same weights; their spell-level modifier moved from the suffixes to the prefixes,
  so the starter recipes' base counts were re-measured: Quarterstaff, Spear and Mace 4–11 → 3–10, Wand and Staff
  3–16 → 2–10, Sceptre 3–16 → 3–17); a tablet's "additional random Modifier" rolls 1, not 1–2, so three veryGood
  watch entries (priced at "2 additional") were removed; the frozen price sheet carries no Tower/Targe/Crest
  essence keys, which is fine (missing = unavailable). Tablet rows came out of the pipeline alphabetical, so
  `listTablets` fixes the order (`TABLET_ORDER`).
- **Old base ids are a map in the data** (2026-12-13): `renamedBases` in `base_items.json`, written by `refresh.mjs`
  from `patch.mjs`, read by `currentBaseId` (`types.ts`). `decodeWorkspace` carries `Shields_str`/`_str_dex`/`_str_int`
  to Tower Shields / Targes / Crest Shields (mods re-prefixed; a mod the new class lacks is dropped and counted as
  before) and returns `renamed` so the toast says so; a saved workspace goes through the same door on load
  (`migrateWorkspace`, called from `useDefaultBase`, which skips data with no bases at all — a failed load). Any
  other vanished id stays on the old "aren't part of this build" path.
- **The 1.0.0 classes in the engine and the app**: swords and daggers take the jawbone (the dump's bone text,
  "Weapon or Quiver", did not change) and so allow boss omens; the shield classes take the rib as `Shields` did.
  `BONE_BY_CATEGORY` is exported and a test requires every shipped category to be named in it, since the fallthrough is
  the rib. Weapon runes (`WEAPONS` in `runes.ts`) now include the three, and `apply_runes.mjs` gave each three
  Thrud's Might modifiers (the other destruction modifiers are gated off swords and daggers by the dump's own
  spawn weights: 410 rune modifiers, was 401). The trade categories are Exiled Exchange 2's own (`weapon.onesword`,
  `weapon.twosword`, `weapon.dagger`, and `armour.shield` for all three shield classes). **`gear-stats.json` was
  regenerated on 1.0.0 against the SAME pinned EE2 commit** (193 of 3,273 modifier lines have no trade stat, 5.9%,
  against 60 of 3,086 on 0.5.0): EE2's newest `stats.ndjson` wraps 42 rows in `{ resolve, stats: [...] }`, and
  reading it by merging each wrapper's stats per wording finds 44 more lines but changes the ids of 49 others
  (Item Rarity among them), which cannot be checked without the trade site. Not taken then; see the next point.
- **The trade ids are read from Exiled Exchange 2's newest file since 2026-12-25** (commit `a025aeb`). Its `{ resolve, stats }` rows are
  not to be merged: `resolve.test` names the item class each stat is for (`WEAPON`, `ARMOUR`, `Focus`…), so `byWording` picks one by
  the base, as EE2's `_resolveTranslation` does. **The check that was missing:** 1,659 lines also carry the game's stat id, which names
  the row with no wording at all, and the two agree on every one; the generator prints that count, so read it after a re-pin. Lines with
  no trade stat 235 → 105, lines that asked for a local stat or its global twin 315 → 0. A wrong search went with it: a weapon's
  Critical Hit Chance was asked as the global stat, which is not the one it rolls.
  `crafted` ids are asked for too. Whether the trade site already lists an Essence modifier under `explicit` was not settled (EE2 searches it
  that way); asking for both can only add results. A re-pin that needs a new class name in `CLASSES` shows up as `differ` or as unmatched.
- **Estimated weights are said where a cost or an odds is shown** (2026-12-13, `EstimatedOddsNote`, `assumedWeightsFor`):
  under the true cost on both gear tabs and on the found-sheet card, above the step routes, and on Quick odds once a
  modifier is picked. `PriceBasisNote` no longer says "the odds are exact" over such a base (`oddsEstimated`).
  Starter recipes and example crafts on estimated bases carry it too, as they must.
- **The streamer snapshot is kept and labelled** (2026-12-13): the weekly job got 404 on every profile once the new
  league started, so `data/streamers/snapshot.json` (renamed from `0.5.0.json`; the job writes it, with the `patch` it
  was read on) is the 0.5.0 file. Measured against 1.0.0: 209 of 213 modifier ids still resolve, 4 do not (Staves'
  and Wands' Spell Damage, Staves' Fire Damage, Spears' Critical Hit Chance) and `readGear` already leaves each off
  with a sentence; the panel now says when the file's patch differs from the data's.
- **The streamer job is paused** (2026-12-21). The 404s were never the league: poe.ninja moved character gear to
  `https://poe.ninja/api/protected/characters/poe2/profile/characters/<slug>/<league>/<char>/model/<n>`, behind a
  Cloudflare bot check (a script gets a 403 challenge page; a browser passes). The old `/poe2/api/profile/…/model/600`
  path is 404 for every league, Early Access included; the character list (`/poe2/api/profile/characters/<slug>/<id>`)
  still answers. "Protected" plus a challenge is poe.ninja closing the data to scripts, so the job does not fake a
  browser or replay a cookie: the schedule is off, the snapshot stays with its date, and both ⓘ that said "refreshed
  weekly" now say "not refreshed for now". It returns with a way poe.ninja sanctions (TODO §38).
- **The Streamer gear tab is removed** (2026-12-21). poe.ninja's API page names the builds / profiles API internal
  and not available for third-party use (load, and players' privacy choices), so a dated copy was no better than a
  live one. Gone: `StreamerGear.tsx`, the snapshot, `tools/streamers/`, `refresh-streamers.yml`, e2e 8. Kept:
  `profileItems.ts`, `gearReading.ts` (was `streamerGear.ts`, minus its loader), and the gear as anonymised dev
  fixtures (`scripts/fixtures/gear-2026-09-16.json`, profiles `gear-a`…`gear-e`; the 0.5.0 sample fixtures renamed
  and stripped of names) for the measurement scripts and the reading tests. A saved workspace or link on `g` opens
  `plan` (`load` checks the mode; `modeOf` already did). The streamer handles in old comments and in validation.md
  are history and were left.

## Reading real items: pastes, profiles, streamer gear

> **The Streamer gear tab and its job were removed on 2026-12-21** (end of "The streamer job" notes under Data
> pipeline). Below, what is said about the tab, its panel, its file and `npm run update-streamers` is history,
> kept for the reading rules (`profileItems.ts`, `gearReading.ts`) and the bugs behind them.

- **CRAFTED TIERS CARRY THE GAME'S OWN MODIFIER IDS, as `tiers[].codes`** — a FILE field like
  `tiers[].stats`, stripped from the browser asset by `shipMods.ts` and read only by the periodic gear
  job. Written by `tools/refresh/apply_codes.mjs`, which **must run after `apply_pools.mjs`** (that
  rebuilds the essence pools and would leave the codes pointing at nothing); `run.sh` does. Read back
  by `codeIndex` (profileItems.ts). It exists because **no essence, perfect-essence or alloy mod
  carries `tiers[].stats`**, so `resolveByStats` cannot resolve a crafted line at all. Ambiguous joins
  are left unmatched rather than guessed — see docs/validation.md (2026-09-16).

- **TWO MODIFIERS CAN PRINT AS ONE LINE, and no reader of the text can undo it.** The game SUMS
  same-stat modifiers on screen: a staff carrying 71% and 62% `Gain as Extra Fire` displays a single
  `133%`. That is the reverse of the hybrid case `resolveMods` handles (one modifier printing as two
  lines) and it is not recoverable from text at all. It is reachable because a **Passion of Aldur**
  converts one modifier's element onto another's, so an item can carry two mods this data calls one
  — in ONE FAMILY, which `ItemState` cannot represent, since family exclusion is an invariant the
  whole engine rests on. Neither the transform nor Sanctification is modelled as a mechanic and
  neither should be: three untraced mechanics stacked, against a planner whose every probability
  assumes one mod per family.
  **`statLookup.ts` is the answer for any source that serves structure rather than prose.** A profile
  API gives each modifier its own entry with the game's stat identifiers and rolled values, so the two
  fire mods arrive as two entries and never merged. Measured on a real character: 43 of 52 modifiers
  resolved to id + tier against 41 through the text path, with the family clash NAMED
  (`familyConflicts`) rather than one of them silently dropped. A mod's stat SET identifies it
  uniquely within a base except in 8 cases over 52 bases — all the `ItemFoundRarity` prefix/suffix
  pair, which the source's own id then settles as a TIE-BREAKER ONLY (the two id schemes disagree 24
  times in 43, `FireResist7` against our `FireResistance`, so it is never a key).
  **One tier check, two sign conventions** (2026-09-10). A "reduced" mod stores its range NEGATIVE
  (`[-35,-35]` for `#% reduced Attribute Requirements`); pasted text prints the MAGNITUDE, and a profile
  API sends the SIGNED stat (`-35`). `within` (`tierFit.ts`) flipped a negative range's sign
  unconditionally — right for text, wrong for stats — so the stat path found the mod and then no tier,
  and none of the 52 shipped "reduced" mods (Attribute Requirements on 38 bases, Bleed and Poison
  duration on you on 6 each, the two belt charge mods) could be placed from a profile, while pasting the
  same item read them fine. It compares magnitudes now, as `aboveEveryTier` always did; a positive range
  still compares raw. The fubgun fixture holds no "reduced" line, which is why the suite never saw it.
  **Anything the browser runs is tested on `loadShippedPatch`** (2026-09-10). The app downloads the mods
  file PROJECTED by `shipMods.ts` — no `tiers[].stats` — while `loadPatch` reads the full record, so a
  browser module leaning on a stripped field passes every test and does nothing for a player.
  `runeConvert.ts` did exactly that: it found the Aldur siblings through `statsOf`, a job-only helper, so
  in the app the streamer tab sent fubgun's staff to the Lab as 5 modifiers and `RuneHint` never showed.
  It now reads the element off the NORMAL pool's text, pinned equal to the stat-id answer on all 52 bases
  — a text match over every pool would also take carved and Perfect Essence "gain as extra" lines, which
  have text and no stats, so the stat version never saw them. `statsOf`/`statLookup` stay job-only; the
  rune, streamer-tab and RuneHint suites load `loadShippedPatch`.
  **A streamer goal is a TARGET LIST with slots, not an item** (2026-09-10). `GearReading.goal` is a
  `CraftGoal` (`baseId`, `level`, `targets`), because the rune route's converted copy may be ANY sibling:
  `runeRoute` returns `slots` (`[[Fire], [Cold, Lightning]]`) and the goal carries them as one target slot,
  so the MDP solves "Cold or Lightning" directly (`slots.ts`) instead of throwing away every roll that
  lands the other. A candidate joins the slot only if `place()` still holds with it standing there — no
  shipped base exercises that, a built test does. `runeOpportunity`/`RuneHint` count POSITIONS, one per
  slot: counting candidates printed "3× fire" for Fire beside "Cold or Lightning", an item that cannot exist.
  **`profileItems.ts` is the whole read, and `tools/streamers/fetch.mjs` the job around it**
  (`npm run update-streamers`, config in `tools/streamers/profiles.json`, output
  `data/streamers/<patch>.json`). Measured on a real character: **9 items, 52 of 54 modifiers placed**,
  the Unique skipped with a reason, the two it cannot place NAMED. The output is the ANSWER — base
  ids, mod ids, tier numbers — a few hundred bytes an item against the 400 kB payload it came from,
  so nothing about `stats` has to ship. `__fixtures__/profile-fubgun.json` is that character, trimmed
  to the fields the resolver reads; every hard case in it is real rather than invented.
  **DESECRATED modifiers are read from TEXT, not stats**, and the data says why: **0 of 693 desecrated
  mods carry `tiers[].stats` against 951 of 951 normal ones** — the stat vocabulary is RePoE's and
  that pool is not. Pairing the structured entries to the printed lines by POSITION was tried and does
  not work (5 of 30 category arrays disagree in length on one character, because the game sums
  same-stat modifiers and splits hybrids), so each category uses the route that can answer it and
  nothing is matched by index. Worth 50 → 52 modifiers.
  **THREE routes out of the gear tab, because they are three different questions** (2026-09-09):
  `craftFromScratch` sends the modifiers to the Lab as targets on a white base of the same kind;
  `useAsTarget` makes them the Item tab's target and leaves your own item alone (the "I already have
  two of these six" case); `importToItem` says you own it. All in `src/lib/importItem.ts`, and each
  button names the tab it lands on — three arrows and no destinations is how a player loses a craft.
  **One rule decides what survives a route: a modifier list belongs to the BASE it was chosen on.**
  Held mods and targets are both `<base>/<mod>` ids, meaningless elsewhere and unshowable by the
  picker. So `useAsTarget` keeps your item on the same base and clears it on a different one, and
  `importToItem` keeps a target on the same base — it used to clear one unconditionally, which
  silently undid "aim at this item, then paste mine", the exact order that flow is used in. A
  fractured flag is dropped on the way to a target list: there it would claim the base you buy
  already carries it.
  **It is its own TAB, not a panel on the Item tab** (2026-09-09). Browsing gear is not crafting, and
  a third collapsible stacked above the Item tab's pickers was clutter on the densest view in the app.
  Picking an item there calls `importToItem` (`src/lib/importToItem.ts`), which writes the item and
  switches to `I have an item` — one crafting surface, not two that have to agree. `Mode` gained
  `'gear'` and the share link a `g`; an OLDER deployed client decoding it falls through to `plan`, so
  no FORMAT bump (the `bc` trade), and `modeOf` treats `m` as the untrusted leaf it is.
  **BOTH tabs used to clear themselves from an effect watching `baseId`, and it silently emptied
  every import AND every share link naming another base.** `useOnChange(baseId, …)` cannot tell a base PICK from an import that brings its own
  modifiers, so pasting anything that was not a Wand — the tab's default — arrived with the base and
  level set and every modifier stripped. The fix is `changeBase`, a handler on the picker: the clear
  happens where the user changes a base, so intent is known rather than inferred from a value both
  paths move. The Lab had the identical bug and it was WORSE there: `decodeWorkspace` writes a base
  and its targets together, so **any share link on a base other than the one on screen arrived with
  every target stripped**. The e2e suite missed it twice over — test 4 never left the default base,
  and its "fresh" page was `context.newPage()`, which shares the origin's `localStorage`, so it was
  restoring the very workspace the link was supposed to carry and would have passed with the link
  doing nothing. Test 4 now opens a real second CONTEXT and 4b covers a non-default base.
  `useOnChange` survives with no callers and a comment saying why: the hook is right, but reach for
  it only when the value has ONE cause. Note what did NOT fix any of this: making the write atomic. The effect fires on the new value
  however few writes produced it, and `importToItem.test.ts` says so in a comment beside the test that
  proves the single write is real (counted through `localStorage`, because React batches the renders
  and a render-counting version of that test passed against the five-setter code it claimed to rule
  out). `ItemActions.test.tsx` pins the regression with a stubbed paste box calling the REAL helper.
  **The Item tab has a Reset now**, on the same contract as the Lab's: it keeps the base and item
  level and clears the modifiers, the target and any result. The Lab has had one since it shipped;
  here the only way to start over was to remove six modifiers one at a time.
  **A GEAR READING HAS TWO ITEMS, AND CONFLATING THEM QUOTED A CRAFT FOR AN ITEM NOBODY OWNS**
  (2026-09-09, caught by the user). `GearReading.item` is what the planner can HOLD; `GearReading.goal`
  is what to AIM AT, and on the Aldur staff those differ. The staff carries two `Gain as Extra Fire` —
  one family twice, which no currency can roll — so `item` has five modifiers. But the item is not
  impossible: it was made by rolling fire AND cold (different families, legal together) and socketing
  a Passion of Aldur. `readGear` now asks `runeRoute` and SUBSTITUTES the sibling in `goal` rather than
  dropping it, so the two craft routes plan six targets and the panel names the rune that finishes
  them. Measured: the five-target craft is **6,615 ex** and the real six-target one **19,415 ex + 12.13
  for the rune — 2.9x dearer**, so the old answer flattered the craft as well as misdescribing it.
  **Both at ANY tier** — the measuring script (`scripts/policy-vs-mc.mts`) passes bare mod ids. At the
  streamer's real tiers, which is what the tab sends, the six-target craft is **1,981,936 ex** with the
  Cold-or-Lightning slot (1,997,322 naming Cold): 100x the any-tier figure. Say which one you quote.
  `I own this one` still loads the five, because that IS the limit on what can be held.
  The pairing rule (each substituted sibling takes the tier of the copy it replaces) is invisible on
  the shipped fixture — both fire copies are T1 — so its test builds an item with two tiers instead.
  **The panel is `StreamerGear.tsx`, and its whole job is naming what it left off.** `readGear`
  (`src/lib/streamerGear.ts`) turns one gear entry into the Item tab's shape and returns a SENTENCE per
  modifier that did not make it — a mod id this app no longer has (the two files refreshed apart), a
  second modifier of one exclusion family, a fourth of one side, or a line the job could not read at
  all. All of them print. An empty list is the claim that the import is exact, and nothing else in the
  panel is allowed to make it. The family case is the Aldur staff and it is not hypothetical: that item
  is in the shipped file, so the panel loads 5 of its 6 modifiers and says which family and why.
  Both import routes hand back one `ImportedItem` through one callback, so the tab cannot treat "the
  item I hold" and "the item a streamer holds" as different kinds of thing.
  The gear file is fetched BY URL when the tab is first shown, never imported as a value — it ships as its own
  content-hashed asset (`dist/static/json/<patch>-<hash>.json`) and a player who never opens the panel
  never downloads it. `streamerGear.test.ts` runs against the shipped gear file and the shipped patch
  data TOGETHER, which is where drift between two independently-scheduled refreshes has to surface; a
  synthetic fixture would pass forever while the app quietly stopped recognising the gear.
  **FIVE streamers as of 2026-09-10** — fubgun, Zizaran, Steelmage, XTheFarmerX, SpicySushi
  (`tools/streamers/profiles.json`). A slug is the account name plus its `#` number and it is
  CASE-SENSITIVE: `Zizaran-6796` works, `zizaran-6796` 404s, while fubgun's is lowercase because his
  account is. Copy slugs from a poe.ninja build URL — the official site 403s scripts and poe.ninja's
  builds HTML carries no account data. XTheFarmerX's account is `xthefarmerx-5994`; SpicySushi's is
  `TwitchTVSpicysushi-7614`, NOT `FoosballGG-7971`, a different account with a character named after him.
  **The new characters exposed a PIPELINE gap, first misread here as a data gap.** 11 Rares across four
  of them sat on bases no row named — Sekhema Sandals, Ancestral Tiara, Daggerfoot Shoes, Secured Wraps,
  Sirenscale Gloves, Akoyan Spear, Skullcrusher Quarterstaff, and Runeforged forms. This note said they
  were missing from the 2026-07-04 RePoE cache too; **every one is in it**, once, in
  `repoe_base_items.json`. A name search of `repoe_mods_by_base.json` finds NO base at all — it lists
  bases by metadata path — so it proves nothing. Fixed the same day by reading base-type twins (Data pipeline
  and what ships), and all 11 resolve. The tab still NAMES any item it cannot read: the job persists `skipped` (Rares and Uniques only — socketed runes in `Chakra` slots
  and Incursion limbs carry no such rarity and would be noise) and `StreamerGear` lists them under
  "Not shown". Before that, Steelmage displayed 4 items and silently omitted 6, which broke the tab's
  one promise for the one kind of omission it had never been asked to name: whole items.
  **The tab is labelled BETA**, in the tab bar and in a note whose every clause is a current limitation.
  Delete a clause when it stops being true, rather than leaving a caveat that no longer applies.
  **Its tests are split the `loadFrozenPrices()` way.** Tests that name a specific real case (the Aldur
  staff, Kraken Crest) read `src/lib/__fixtures__/streamers-2026-09-09.json`; the shipped file, which the
  job rewrites every run, carries only checks that hold for ANY gear, run over EVERY character.
  **`npm run update-streamers` is `npx tsx …`.** It was bare `tsx`, which is not a dependency, so the
  script never ran from npm at all — the same convention `og` already uses.
  **poe.ninja's profile endpoints**: `/poe2/api/profile/characters/<slug>/<anything>` is the character
  list — that second segment is REQUIRED AND IGNORED (the slug alone 404s; `0`, the real account id
  and `999999` all return the same 36,953 bytes) — and
  `/poe2/api/profile/characters/<slug>/<leagueUrl>/<char>/model/600` is one character with its items.
  **It needs the FULL mods file and cannot run in the browser.** `tiers[].stats` is stripped by
  `shipMods.ts`, so a browser-built `PatchData` carries none and `statIndex` comes back empty. That
  suits the job it exists for — reading profiles in a periodic task, as prices are refreshed, which
  also keeps requests off user machines — and it is why wiring it into a browser path would first
  mean shipping `stats`, which was measured and deliberately declined.

- **SANCTIFICATION raises a modifier above what any of its tiers can roll** — user ruling 2026-09-09,
  and NOT derivable from the shipped data, which records only what is rollable. So a value over the
  top tier's maximum is not a stale patch and not bad data: it is a mod that was already at its best
  and then pushed further. `aboveEveryTier` (`resolveMods.ts`) reads one as the BEST tier and sets
  `sanctified`, because "at least T1" is the truthful reading and leaving it unresolved reports a
  player's finest item as unreadable. Measured on fubgun's live gear: **7 of 52 modifier lines**, and
  handling it took that character from 34 to 41 lines resolved to id + tier.
  **The claim is only made when the roll is above the best tier's max and below NOTHING**, compared
  by MAGNITUDE so a "reduced" mod (stored negative, printed positive) is judged the same way. A value
  under a range's bottom is evidence of a MISREAD, not of the mechanic — two of the nine over-range
  lines on that character were a hybrid grouping taken wrongly, and labelling those Sanctified would
  have buried the bug under a plausible name.
  **A reading that needs no extra mechanic beats one that does.** Folding Sanctification into "which
  tiers fit" made every over-range candidate viable again — any mod is possible if it may have been
  Sanctified — and `19% increased Rarity of Items found`, which the prefix rolls plainly and the
  suffix could only reach Sanctified, went from settled to ambiguous. `resolveMods` therefore narrows
  in three rungs: candidates whose ORDINARY tiers produce the roll, then candidates that need
  Sanctification, then everything. That is what keeps the roll useful as evidence.
  **A single-tier mod can never be detected as Sanctified**, because `tiersFitting` returns the only
  tier without checking ranges at all. Harmless for the tier (there is just the one) and it costs only
  the label — but it also means a test written against a single-tier mod exercises none of this, which
  is how two of these tests were vacuous until mutation testing said so.

- **An advanced header names more than the side** (2026-12-22): `{ Desecrated Suffix Modifier … }`, `Fractured`,
  `Crafted`. The parser wanted exactly one word before "Modifier", so such a header fell into the group above and
  its flags spread over the whole of it. Any `{ … }` line now ends the group, known or not. The format is Exiled
  Exchange 2's reading, not a live paste of ours: **if a real one differs, fix `GROUP`, not the caller**.
- **An Essence's modifier on the item is the rolled one the player asks for** (`src/lib/heldTwins.ts`, 2026-12-30). The planners compare ids and the data has two for one line, so a Helmet with
  Rarity fractured from an Essence was told plain Rarity "can't be made" (three tries by one player). Fractured, or rolled where the Essence's was asked: the wanted id is swapped for the held one.
  **Loose from an Essence it is offered beside the plain one, never swapped:** a Rare can't take that Essence again, so a plan that loses it must be free to roll. A loose one can cost more than a
  rolled one, and that is right: an item holds one crafted modifier, so it leaves no room for the Mark of the Abyssal Lord; without that move both cost the same to the last digit.
- **`(crafted)` is evidence** (2026-12-22): 361 Essence modifiers print exactly as their rolled twin, and
  `resolveMods` prefers the rolled one. The mark, and the side an advanced header states, narrow the candidates
  first; when nothing agrees with them the plain reading stands.

- **A paste reads rune pools only where no ordinary modifier fits** (2026-12-24): `resolveMods` takes `runes`, the runes the text
  names, and tries those first. The text can settle it for the rune: side, `(crafted)`, tier name, or a roll no ordinary
  modifier reaches. The item then carries the runes named, plus those a read modifier needs, plus those its count of
  modifiers needs (a fourth suffix, a second crafted one). No real copied item with a pool rune's own line was at hand, so
  `namedRunes` matches the game data's wording; if the game prints it differently only that hint is lost.

- **A paste in another language is put back into English first** (2026-12-31, TODO 57). `toEnglish` (`pasteLanguage.ts`) rebuilds the text the English client copies, then the parser, the resolver and the data
  run unchanged. Each language is one file, `data/languages/<code>.json`, from `tools/refresh/paste_languages.mjs` (**run it after a data refresh**; `src/lib/pasteLanguage.test.ts` fails when a shipped line is in none).
  Lines pair by modifier id in RePoE's per-language dumps; headings are Exiled Exchange 2's. What real items showed:
  - `(rune)` and `(desecrated)` stay English everywhere; names can stay English beside translated modifiers; Chinese copies a Normal item as `稀有度: 中`.
  - Numbers can change order, and lines can break elsewhere: which number is which comes from the tiers' ranges, and a modifier that breaks elsewhere is one entry.
  - One foreign line can stand for two English ones (weapons "Leeches", gloves "Leech"): the item's base decides.
  - Simplified Chinese has the same word for rarity as Traditional, so only the first heading names the language.
- **A last word can be singular or plural** (2026-12-31): a mod keeps one tier's text, and the game prints `+1 Cooldown Use` but `+2 Cooldown Uses`. `resolveMods` takes both; a pasted Crossbow's +2 was read as the desecrated modifier.
- **A Perfect Essence's modifier is read above the item's level** (2026-12-31): a player's level 71 Belt holds *28% of Fire Damage taken Recouped as Life*, which RePoE puts at 72. Only the reading changed;
  the planners still hold a Perfect Essence to the item's level (TODO 71).

- **What players reported as read wrong, 2026-12-30** (nine items through *Report this item*). A line "You cannot use this item. Its stats will be ignored" stands above the name, which then has a
  section of its own. A base the shipped patch dropped is still held: `data/former-base-names.json` maps each to its row, and `formerBaseNames.test.ts` fails when a new patch drops more. Three were in
  another language: the text is in the game's own, and every modifier here is matched on its English words. Two came from a website's tooltip, with no `Rarity:` line, and are still refused: which
  lines are the rune's cannot be told. "of Blood" on a fractured suffix is a Bloodvial's (TODO 54), and reads as not recognised.

## The MDP solver (true expected cost)

`packages/optimizer/src/markov*.ts`. The model first, then what makes it fast, then how its answers are read.

- **One phase per file, and a refactor is held to byte-identical** (2026-11-12). `markovFromItem` was one
  ~1,480-line function; it is now four calls, each phase a module that takes the last one's output as one
  object: `markovProblem.ts` (targets → positions; every refusal by name; an already-finished item
  answered there), `markovLattice.ts` (states, goals, compiled actions, `prob1`), `markovSolve.ts`
  (phases A and B, `bound`) and `markovReadout.ts` (`RouteTable`, route, holdings, replay). The offer
  rule (`keepWeights`, `valueOf`) is `markovOffer.ts`, because the solve and the published plan must read
  the SAME one — its `last.throw`/`last.bar` are what the call just made threw back, read straight after.
  Any phase may answer outright (`{ answer }`); the orchestrator returns it. The split MOVED code and
  rewrote none, and `markovSplit.test.ts` is what says so: 26 crafts recorded before it (every solver
  path — value and policy iteration, closed-form, iterative and exact evaluation, seeded, ceiling, floor,
  fill-on-finish, replay, refusals), each hashed whole with its progress events, must come back
  identical. Medians timed the same or faster. A change MEANT to move an answer re-records it
  (`RECORD_SPLIT=1`) and says why; a refactor never does.

- **The MDP now models rarity, so a craft can start from a white base or a Magic item.** State is
  `(present, blocked, jp, js, flagged, rarity)` — the rarity really is in the KEY (`0:0:0:0:0:1` for
  Magic against `:2` for Rare), so the two never collapse onto one another; a Magic start solves
  exactly over both rungs and costs more, which is the direction that makes sense since the item has to
  be opened first. TODO 4 claimed the opposite for weeks — "the state key has no rarity" and
  "`stateLabel` would render both identically", the latter naming a function that does not exist —
  because the note was copied through a rewrite rather than checked. Pinned by tests now. `enumerateStates` takes the rungs a craft occupies and
  DEFAULTS to Rare alone, which is what keeps every from-item solve exactly as fast as before. Transmute
  / Augment / Regal are actions with the same Greater/Perfect strengths an Exalt has; Exalt, Chaos,
  Desecrate and Perfect Essence are absent below Rare because the game says so.

- **A from-white MDP MUST have the restart action or its numbers are nonsense.** A white base is free,
  so the real strategy includes binning a bad roll — and without the action the policy is trapped (once
  Transmuted there is no way back to Normal) and digs out with a 158.7ex Annulment instead of discarding
  0.18ex. Measured: 3607ex against 43ex, an **83x overestimate**. `restartCost` is offered only where
  starting over is real — a white base yes, a held Rare no, a carved item no — and `WHITE_BASE_COST`
  in `solve.ts` names the 0 explicitly rather than letting an absent price key silently become one.

- **A from-white solve is TWO value-iteration passes, and the order is load-bearing.** VI 0-initialises
  and climbs, so with a near-free `restart` every state ties with `restartCost + V(start)` on the early
  sweeps and a truncated solve returns "start over" as the optimal move EVERYWHERE — a graph that does
  not contain the goal. Phase A therefore solves push-forward only (no restart) and must CONVERGE; phase
  B seeds from that value and adds restart back. The seed is a proper policy's value, so `V0 >= V*` and
  `T(V0) <= V0` — phase B descends, every iterate stays an upper bound, and the greedy policy is sensible
  from the first sweep. If phase A does not converge there is no valid seed and the solve returns
  `feasible: false` with a reason; it must never quote a number it cannot bound.

- **Reachability means ALMOST SURELY, not "with some chance"** (`prob1` in `markovLattice.ts`), and is
  computed BEFORE value iteration, per phase, with dead states pinned at Infinity. The weak reading let
  states with no route to the goal be backed up forever — E grew 11.4M → 113.6M ex as the sweep cap rose
  10x, and `converged` was being poisoned by states the answer never depended on.

- **The goal is indifferent to axes it does not care about.** `goalKeys` is a SET: a finished item is
  finished whether or not a Desecration placed one of its mods. Keying it to one flag value made every
  craft that ended on a bone unable to reach the goal, leaving value iteration no terminal to work back
  from. They are folded to one node for display (`canonical`), or the graph draws several identical
  "✓ target" boxes.

- **A DIFFERENT MOD OF A TARGET'S FAMILY BLOCKS IT** (2026-09-21, `markovSiblings.ts`). A family can
  hold different mods — a Wand's five damage-type prefixes, its six "+level to … spell skills" suffixes,
  a tablet's "additional Essence" prefix and "chance to contain Essences" suffix — and rolling any of
  them blocks the target until it is removed. The lattice counted them as junk that blocks nothing, so
  the true expected cost came out LOW. Now: a sibling on the target's SIDE that blocks only that target
  is `blocked` (same slot, same removal as an off-tier roll — its weight simply joins the below-tier
  share); anything else — the other side, or two targets at once — is an OBSTACLE position appended
  after the targets, in no slot, counted as junk by `isAccepting`. Carved siblings are only looked for
  when a Desecration is in play. Crafts with no sibling are byte-identical (`siblings.test.ts`).
  The junk family was then still NOT removed from the next roll's pool — the lattice cannot know which
  junk landed — so the model OVERSTATED cost; the next entry is how that was fixed. `markovReplay.ts`
  measures both: it plays the policy on real items. Crafts with no sibling stay byte-identical on the
  model they were recorded with (`junkFamilies: false`).

  - **Two families, two blockers** (2026-12-31, `canBlockTwice`). "+Dexterity and Intelligence" shares one family with Dexterity and the other with Intelligence, and an item can hold both. As one `blocked` they
    took one place: the plan saw a free place that was not there, played an Exalt nothing could land, and on a held Ring found no cost at all. Each sibling of such a target is an obstacle now. On the shipped
    data that is the three carved pairs of attributes. It takes up to four of the nine positions, so where they do not fit the old reading stays (a cost up to 0.4% low beats a refusal), and an Essence's
    alternative keeps its place first (`fitTwins` counts without them).

- **A junk mod's family comes out of the next roll's pool ON AVERAGE** (2026-09-24, TODO 23,
  `createJunk` in markovJunk.ts; on unless `junkFamilies: false`). The lattice counts junk, not
  which junk, so each junk mod on a side takes out the family it holds on average — SIZE-BIASED, Σw²/Σw
  over the families no position holds, because a junk mod that landed was drawn in proportion to its
  family's weight — never more than the side's junk share. In `addOutcomes` (Exalts, Transmutes,
  Augments, Regals, a Chaos's add) and the unconstrained Desecration's normal pool. Measured on 18 crafts
  against the replay (validation.md): from 2–12% high (tablets the worst, their pools are small) to
  within 2% and 2.4 standard errors on all (since then, tablets against an independent exact enumeration of 150
  crafts: never low, 145 of 149 within 1%, the worst 3.0% high, from a Magic tablet; 2026-12-22). The first cut covered the rolls only; the two crafts it left
  outside the gate both used Desecration, and correcting that draw too brought them in. Still an
  average: it gets two junk mods of a two-family pool exactly and one of them slightly short
  (junkFamilies.test.ts), which is the residue left on the gear crafts.

- **The average is of the ODDS, and a bone's junk is drawn from two pools** (2026-12-22, TODO 41). Two errors that
  hid each other. (1) Junk a bone landed was read as ordinary junk, but it is often a desecrated modifier
  and a desecrated family takes nothing out of an Exalt, so the odds after a bone's miss read too good. The
  state already says which junk is the bone's (`FLAG_JUNK_*`), so only that one is averaged over both pools. (2) The
  correction took out the average WEIGHT; the odds divide by what is left, and the average of 1/x is above 1/average,
  so every roll with junk read slightly too poor. Fixing (1) alone moved the Staff it was found on from 8.6% low to
  4.2% high and pushed three other crafts 2% further out, which is how (2) showed. Numbers in validation.md.

- **On a HELD item the junk is what the clean-up loop leaves** (2026-12-24, `looped` in markovJunk.ts). The average above
  reads junk as fresh: each one drawn in proportion to its family's weight. True from white, where a bad item is thrown
  away. An item that can't be started over on (`restart` absent) and is Rare is instead rolled to two junk modifiers, one
  is annulled at random, and it is rolled again. The pair never holds a family twice, so a heavy family is at most half of
  it, and the one left is that family less often. The loop settles exactly on w_a·(W − w_a) for one junk and w_a·w_b for
  two (detailed balance; `junkFamilies.test.ts` plays the chain out). Found by the nightly random crafts: a held fire Wand
  whose Increased Mana is 62% of its unwanted weight at a Greater Orb's level; it sat on the item 42% of the time, the loop
  says 40%, and the shown cost was 8% low. **Tried and turned down:** weighing junk at the weakest roll's level (fixed the
  Wand by accident, moved a from-white Staff from 2.8% to 5.7% high); the loop on every Rare (same Staff, 5.5%: it always
  starts over); tracking Increased Mana as an obstacle position (exact, −0.1%, and the plan plays 2.4% cheaper, but the
  solve went from 20 s to 64 s).

- **Which junk is on the item is a matter of what PUT it there, not of the roll that asks** (2026-12-27). Four places read it wrong.
  (1) What a bone left was weighed at the NEXT orb's level floor. On a lightning Staff, Increased Mana is 37% of the unwanted prefix weight at a plain bone's levels and 63% at a Perfect Exalt's, so the Exalt after a
  bone looked better than it was: shown 47,902 ex, played 3.9 to 6.5% over. It is now weighed at a plain bone's levels (`familiesOn`, `landed`); an Ancient bone's, 52%, are not told apart, since the state does not say which bone it was.
  Weighing ALL junk at one level was tried in 2026-12-24 and turned down (above): only the bone's is known to have come from one kind of roll.
  (2) A Chaos Orb's add on a held item read the junk by the one-to-two-to-one loop. A Chaos never changes how many there are: what its removal left is the product of the weights times the weight still outside
  (`refill`). `junkFamilies.test.ts` plays the orbs out and gets the same number to twelve digits. From white nothing moves by (2): there junk is read as fresh.

  (3) What a Forgemark's marks leave (2026-12-31, `leftBy`). Two left of three fresh ones are not two fresh ones: the light families stay more often, so more of the pool does. A Staff has eight prefix families, one
  of them a third of the weight, and its mark was read as landing the wanted one 17.5% of the time for 14.7 on the dice. `leftBy` goes through every set there can have been before the marks. The reveal's own action space also
  had no `restart`, so it read every item as a held one's (`looped`), from white too. `revealJunk.test.ts` counts every way there by hand and gets the same number to twelve digits.

  (4) The ones a held item came with (2026-12-31, `markovOwn.ts`). They are known, so for as long as each is on the item the plan says which: a capital letter for each after the state (`0:0:2:2:0:2ABCD`). There every move is worked out with
  them as part of the base, their families out and their places taken. **Remembering only whether ALL were still there was not enough:** a Chaos Orb takes one and leaves three as known as before, and the Dagger it was found on went from 3.9% to
  2.8% off, against 0.2% with each told apart. A bone on a full side takes one off first and is dealt once for each it could take (`joinDraws`): leaving that one to the average was most of a Wand's 7%. The pass is seeded from the first plan
  and adds up to 5,000 states and 5 to 12% of the time.
  **The page draws one box for what reads alike** (`foldAlike`, markovFold.ts), odds and cost weighed by visits: the Dagger's six boxes had become 66. Following the plan reads the states themselves, and names the modifier that went.
  **Two buttons in the same words are a wrong turn** (TODO 69): *Craft along* goes on from the one picked. Every difference between two states a step can lead to has to be in `outcomeWords`, and a new field of the state needs its words there.

- **A Magic item can be the finished one** (`magicCounts`, 2026-12-22, the maintainer's call). A craft of one prefix and
  one suffix used to go on through a Regal and pay to clear what the Regal added, while its step route stopped at the
  Augment. The rule for "finished" is built once, `isGoal` in markovProblem.ts, and read by the lattice, the replay and
  Check my method. It is an option, off unless the request asks, so no recording moved. The graph draws a finished Magic
  item as its own box (`magicGoalIdx`): folded into one box with the Rare, a plan that ends on a Rare read as Magic.
  Not asked for on tablets, which are run with four modifiers, nor by the starter recipes.

- **A FRACTURED MOD NO TARGET NAMES IS PART OF THE BASE, NOT JUNK** (2026-11-10, TODO 28). `classifyStart`
  counted it in `jp`/`js`, so `removeOutcomes` could take it off — which the game never does — and with
  no free slot the model priced a craft it could only finish by removing it. `markovFromItem` now folds it
  into the craft before the lattice exists: its side's cap drops by one (`limits`, while `baseLimits` stays
  for the replay's finish cost on real items, which still carry it), it uses a free slot of that side
  (`spare`; none ⇒ refused by name), and its family comes out of every pool — exact, unlike the junk the
  lattice counts, whose families are only known on average. `classifyStart` skips it, which keeps the
  replay consistent. Proved by equivalence, not argued: `fracturedJunk.test.ts` solves the same craft on a
  twin base with one prefix fewer and that family gone, and gets the same cost to 9 decimals.

- **A FREE SLOT IS A COUNT PER SIDE, NEVER A TARGET** (2026-09-17). "Any prefix / any suffix" is
  `Spare { prefixes, suffixes }` in `slots.ts`, and the ONE place it does anything is `isAccepting`
  (markovState.ts), which is also the one place "finished" is defined: zero `blocked`, Rare, and no more
  `jp`/`js` than the allowance. `NO_SPARE` is every craft that predates it, which is why the whole suite
  passed unchanged. Keep it a count. A wildcard TARGET would cost a bit in `present`/`blocked` and
  double the lattice — nine candidates is ~20,952 states against ~2,916 at six, and `MAX_CANDIDATES`
  refuses past that — where the junk counters are state axes `enumerateStates` already fills in, so a
  free slot adds **no** states and only widens the accepting set. It makes solves cheaper and faster
  (Sceptres, five named mods from white: 366.84 ex / 4.5s strict → 191.27 ex / 3.7s with one free
  suffix). Nothing validates `spare` against the item's limits, deliberately: an over-cap free slot is
  inert because `enumerateStates` never emits the state. The PICKER refuses it anyway (`roomOnSide`),
  because inert-and-silent is the wrong answer to a player who just added something.
  **"Zero `blocked`" was wrong for an alternative whose slot is already met** (2026-12-22). A Ring wanting
  Strength or Dexterity T3 with one free suffix, held with Strength T1: finished with that suffix empty or
  holding Dexterity T1, and 569.5 ex away with Dexterity T9. A blocked bit in a met slot now counts against the
  free slots of its side (`ObstacleMasks.onPrefix`); in an unmet slot the slot test refuses it, as before.
  **`optimizePareto` does not read it and that is not a bug** — a fixed sequence names a mod at every
  step, so an "anything" step costs an orb and absorbs nothing, and a miss on a named step is still a
  miss. `optimizeFromItem` DOES: which junk to leave is chosen before any orb is spent, so it becomes
  one more expansion dimension crossed with slot alternatives and merged by `mergeParetoRuns`.
- **"OTHER MODIFIERS ARE FINE" IS EVERY UNNAMED PLACE AS A FREE SLOT** (2026-12-26). Players named one to three modifiers and got the
  price of an item holding nothing else, which is rarely what they meant. `othersOk` is a flag, and the counts are worked out from the target at
  each solve (`unnamedSlots`), so they follow as modifiers come and go. Ticking clears the places picked one by one: two settings for one thing would disagree.
  Off by default, so an old link or saved craft keeps its meaning; ticked, a link is version 5, for the reason free slots got version 4.
  A base change keeps it, Reset and a ready craft clear it. A starter recipe brings its own free places, so the box is not drawn there.
  The Plan tab's cheaper-cost button is a background solve after the spread, like the Item tab's from-scratch one: not counted, 15 s at most (`backgroundLimits`).
  At half the cost or less it is a wide button led by the saving (`OthersOffer.tsx`, 2026-12-26): a player asked for a Wand with one Essence modifier, read 126 ex, and the 0.88 ex was a
  small line under it. 20 of 78 player crafts are past that mark. The percent is rounded down, and left out where the dear cost is itself a ceiling (`percentCheaper`).
  On the Item tab it is the same item with every unnamed place free (`looserReq`), solved after the spread and before the from-scratch comparison: players name the one modifier they want to
  add, and 13 of the 22 such crafts of 2026-12-26 cost over 1,000 ex.

- **The MDP models Chaos at BASE STRENGTH ONLY, and that is measured rather than missed.** The linear
  planner searches `chaos_greater` / `chaos_perfect` (real listings; the engine has always honoured the
  floor). Giving the MDP a matching `strength` axis was built and reverted on 2026-09-01: interleaved
  over six crafts it cost **1.2–1.5x the solve time and changed NO answer** — identical `expectedCost`
  and `bound` on every one. The MDP is the slowest component and its headline number, so slower means
  more crafts return a ceiling; that is a real loss against a measured-zero benefit. The prices say why:
  a Greater Chaos is 2.95x the price for at most ~2.6x the odds, a Perfect 61.6x for at most ~4.5x.
  **It is the PRICES that decide this, not the mechanics** — re-measure if they move. `pusher` cannot
  absorb these: it folds only IDENTICAL distributions, and these differ in distribution while losing on
  price. Note also that a strength axis is an EXCLUSION surface — "exclude chaos" stopped meaning
  "exclude every chaos" the moment one existed, which the exclusions regression test caught.
  Two dead ends recorded so they are not re-walked: `exactQuantum` does NOT fail on the live sheet (it
  returns 0.001 at d=3 — `exact` is false because `budget/quantum` is then 5,000,000 cells, 25x over
  the cap), and lowering `DEFAULT_COST_CELLS` does not work either, because the bracket has to stay
  narrow enough for `fmtPct(lower)` and `fmtPct(upper)` to render the same string or the panel prints
  a range where it printed a number.

- **The average cost plays the Omen of Whittling in a second pass, by level BANDS** (2026-12-26, TODO 12b; `markovWhittled.ts`,
  `markovLevels.ts`). A first attempt (2026-11-22) kept no level in the state and drew every level afresh at each whittle. It failed its
  replay by up to 279%: what a whittle leaves on the item is by that fact a high-level modifier, and the plan went on whittling into the
  modifiers it wanted. What a plan asks of a level is only whether it is below, among or above the wanted ones, so levels are cut
  at the wanted modifiers' own levels into at most `MAX_BANDS` = 3 bands, and a state remembers the band of each unwanted modifier (`seen`, spelt `:w…` at
  the end of its key). A fourth band took 0.1% off a Dagger for twice the time, and nothing off two other crafts.
  - **A held item can ask for a cut of its own** (2026-12-29, `Held`, `cutsOf`, `pass`). The cuts sit at the lowest and the highest wanted level. On a player's Amulet that was 40 and 77, so Cold
    Resistance (50), to lose, shared a band with Critical Hit (72) and Melee (75), to keep. The omen was costed as taking those, saved 0.05%, and was dropped: the plan opened on a bare Annulment, 1,942,659 ex
    where 1,413,322 is right (634 play-outs: 1,392,430 ± 49,978). Now, where something to lose hides under the lowest level to keep, the pass is made a second time with the highest cut moved there, on a
    clock of its own (twice the usual), and the cheaper plan is given. Not instead of the usual cut: alone, it left three of 22 held items dearer, out of time. Not as a fourth band either: slower, and given the time no cheaper. Of 24 such items the two passes made 15 cheaper, by up to 27%, and none dearer.
    `markovUses` had to follow: loops over 1,000 states were swept, 54 s on one such plan. `loopVisits` (`markovLoop.ts`) takes the states out one at a time, as the solve does.
  - **What the bands leave open is costed at its WORST, never averaged** (`offLowest`, `doubts`). The first version of this averaged inside a band. It passed its gate on 28 crafts
    from white, and on a held Wand it promised 99,711 where playing it cost four times that. It is the same mistake as in November, one band wide: what survives a whittle is what sits high, whether
    it is wanted or only filling a place the plan counts on. So the solver solves, picks the worst removal again at those costs, and solves again until neither moves (up to a
    handful of rounds, each from the last plan). The cost can then be a little high, never low, and a round cut short is no answer.
  - **What a bone leaves has no known level either** (2026-12-27, `boneBands`, `boneDoubts`). A bone's hands name PLACES, and a place does not say whether an ordinary modifier or a desecrated one
    (65) took it. The first version read every one as desecrated. A wanted modifier then sat out of the omen's reach when it was in fact a low roll, and a desecrated one in the way of a wanted one was
    read off the levels of the ordinary modifiers that could stand there: at the bottom of its band, so sure to go. The nightly random crafts caught both, +7.5% and +10.2%; the gate had never played a bone. Now each place
    lists every state it could be, and the worst of them is played, like a whittle. `odd` adds the levels no roll gives (the held item's own modifiers, a remover's essence).
    What found it: summing, at each move played, what it cost plus the value of where it led less the value of where it stood. That is nil on average at every state the model has right, so the total gap falls on the state and move that are wrong.
    One case stays: a bone whose only desecrated modifier is not plain junk, where what is kept is an ordinary unwanted one. It is counted at 65, and the real item is then played without its bands.
  - **…and where no desecrated modifier can land, what it leaves is an ordinary one** (2026-12-31, TODO 67, `boned`, `boneShares`): a prefix on armour, or anything under item level 65. It was still read at 65, a state no real
    item was ever in, and the plan ran 5 to 8% over its cost. Now the state says which band that modifier is in, and the places of the hands are told apart by band, each card on its own (`splitHands`), so the player still keeps the
    best of three. Listing the bands and playing the worst, as for a wanted modifier, would have thrown that choice away. On the other sides nothing changed: naming the ordinary ones there too made a
    Wand play 1.7% over instead of 0.4%, because the states it named were never built.
  - **The first pass is the solve without the omen, untouched.** `bestCase` then lets the player NAME what the omen removes; where even that saves
    under 0.2% (`WORTH`) the pass stops there, and most crafts do. Otherwise `whittledLattice` lays the banded states over the first lattice and the
    solver runs again from the first plan.
  - **It can only lower the cost.** A banded state that is not built is played as its untagged one, whose best plan is a real plan without the omen. So the
    pass may stop at `MAX_BANDED` states.
  - **It is handed the first plan's costs, not only its moves** (`KnownPlan`). What a player keeps of a bone's three offers is read off the costs, and handed the
    moves alone it opened on a dearer plan: a Dagger of 415,454 exact read "at most 519,295".
  - **Cut short with nothing cheaper found, the first answer stands as `exact`, marked `omenUntried`** ("Whittling not tried" on screen). As "at most" it lost the player the tables
    drawn from an exact plan. Above `MAX_FIRST` states the pass is not started: a Ring of 224,776 ran out of memory at 2 GB.
  - A one-second estimate that skips the pass where the omen will not pay was tried and dropped: it averaged the levels, and said 0.1% on a Dagger that saves
    2.2%. So a big craft can wait up to 15 s more at Standard (the solve's own clock, `whittlingMillis`) to learn that nothing changes.
  - **Greater and Perfect Chaos exist only with the omen.** Their floor takes the low levels out of what the orb can add, so a wanted top
    tier is likelier, and beside the price of the omen a Greater Chaos costs little. A stronger Chaos without the omen stays not offered (it moved no answer).
  - **Check my method compares without the omen** (`bestValues` reads `routes.without`): a player's fixed rules cannot name a level. The panel says so.
  - Not played: a whittle on a Forgemarked item, and with an Erasure omen (TODO 12c). An item whose wanted modifier is accepted at tiers in several bands, with
    nothing unwanted on it, is priced from its untagged state, which can only read high.
  - **On screen the odds of such a move are the worst case**, chip and all (`PolicyNode.worst`). `RouteTable.others` holds what else it could do, so Craft along lists it as "possible": the real
    item often goes that way.
  - **Do not change the bands, or what a banded state remembers, without `scripts/whittling.mts` ending GATE PASSED, its held items included.** From white, starting over hides a
    wrong guess; an item there is only one of does not.
- **"Any elemental resistance" is a shortcut, not a rule of the solver** (2026-12-30, TODO 53, `src/lib/modGroups.ts`): it names the three in one slot at one tier, so a share link, a saved craft and every
  planner read what they always read, and `anyResistanceSlot` recognises the slot to draw it as one row. A catalyst for each resistance keeps the three apart in the solver (below), so the plan's states name
  one of them: `mainLine` puts back together the outcomes that differ only in which one landed (`EngineMarkovResult.places`), or the steps said "aims for Fire Resistance, about 1 in 16" for a 1 in 5.
- **"Any two of" is the same choice in two slots** (2026-12-31, TODO 53, `packages/optimizer/src/repeats.ts`): the same modifiers at the same tiers. Nothing new is stored, and whatever counts slots is
  right as it was. The solver keeps the choice once and writes "2 of these 3" as "one of every pair" (`goalMasksOf`), so `isAccepting` did not change. `slotMasks` keeps one mask per slot AS ASKED, so a repeat
  is the same mask twice: count what fills it with `sameBefore`, never with "is one there". Two slots that share a modifier without asking the same stay refused.
  - Whatever reads targets one by one sees each modifier twice. That would have put a fractured Fire Resistance on the base two times, and counted six modifiers where there are three.
  - On the trade site it is one group that takes two. As two groups, one resistance answers both.
  - "Any one" can cost the same as "any two": from white with nothing else wanted, the cheapest way to one is a Magic item with one and an Essence for another. That is not a bug.
- **A slot's alternatives are made cheap TWO different ways, and they are not interchangeable.**
  `markovSymmetry.ts` decides which. **Same-family** alternatives (`increased Fire / Cold / Lightning`
  are one family) can never be on the item together and behave identically once any of them lands, so
  they MERGE into one `McTarget` holding several `mods` — one bit, weights summed on arrival. Exact
  regardless of their weights or tier floors, because individual weights stop mattering the moment the
  family is occupied. **Cross-family** ones (`Gain % as Extra Cold` / `… Lightning`) must keep separate
  bits — both can land, and each takes a different mod out of the pool — so only the LABELLING goes: a
  canonicalising `StateEncoder` picks one spelling of `(Cold present, Lightning blocked)` and the
  lattice carries only that. Measured on a 4-slot Wands craft from white, interleaved, 4 reps each:
  same-family 3-way **5.19s → 2.04s** (`256.959615 exact` in all 8 runs), cross-family 3-way
  **13.91s → 4.33s** (`217.990477 exact` in all 8). The merge is unconditional; the quotient is
  MEASURED against the data every solve (weights at every `REACHABLE_FLOORS` floor, pool exclusion,
  boss-pool counts, no family shared with another position) and silently does not apply when the data
  says so. **Asking different tiers of two cross-family alternatives switches it off** — that is the
  one cause a player controls, and `MIXED_TIER_NOTE` says so on the group row.

- **The solver never sees two spellings of one move, and that fold is where 23-31% of its work went.**
  `pusher` in `markovActions.ts` keeps only the cheapest action per outcome distribution, because with
  the distribution fixed a value `(cost + Σ p·V)/(1 − pStay)` is monotone in cost. Four causes, all
  measured on real 0.5.0 data: a side omen where the other side is already full (`addOutcomes` uses
  `constrainTo` ONLY to close the other side, so the two are the same computation at 20-27x the price);
  a Greater/Perfect strength whose floor excludes nothing; a boss whose pool is the whole legal pool; an
  Omen of Light where the flagged mod is the only thing an Annulment could take. Interleaved over six
  crafts and 60 runs: **1.18-1.51x**, with every craft returning exactly ONE `(cost, bound)` fold on and
  off. It reproduces the same POLICY, not merely the same cost — a cheaper duplicate already won the
  argmin, and equal costs keep the first, which is the order `bestAction`'s strict `<` resolved in.
  **`isRestart` must stay in the signature**: an Annulment emptying a one-mod item lands on the start
  state with P=1 just as a restart does, and phase A skips restarts — folding them leaves phase A with
  no action there at all. `offer` must stay too, though no craft can exercise it: only a Desecration has
  `offer > 1` and only a Desecration flags what it placed, so the collision cannot arise. The test is on
  that invariant, not on the unreachable guard.

- **Merging DEFEATS three checks if its key is wrong, and the checks run afterwards.** "All prefixes or
  all suffixes", "one mod per family across slots" and "at most one essence modifier" all count
  POSITIONS, so anything the merge swallowed reports as one and sails through. That is why `mergeKey`
  carries side, source and lock state, and refuses family-less and perfect-essence mods — and why each
  of those is reachable in the shipped data rather than theoretical: ten families span both sides on
  one base (`Bows/Desecrated_CompanionDamage` is a prefix, `…_2` a suffix), and six bases carry two or
  more perfect-essence mods of one family. Mutation testing found four of these guards untested.

- **The VI stopping rule is scale-aware, so a test that asserts many decimals must ask for precision.**
  `tolerance` defaults to a thousandth of the craft's cheapest action, not a flat 1e-9 — these values
  span ten orders of magnitude between crafts. Worth a measured 1.77x, at a relative error of ~1e-3 that
  was taken to be ONE-DIRECTIONAL: the sequence stops above its limit, so a number overstates a craft's
  cost and never flatters it. **Measured 2026-11-13, the app's numbers go the other way**: under policy
  iteration every cost measured at `tolerance: 1e-9` came out a little HIGHER than at the default (Rings
  ×6 T2 163,469.79 → 163,487.96; Amulets ×6 T2 674,492.78 → 674,705.54; Wands ×4 T2 5,952.14 →
  5,952.36), so the default read slightly low there: a plan's cost was swept up from zero and stopped short. Since plans are costed
  outright (2026-12-25) the default agrees with value iteration at 1e-12 to about 1e-13 (TODO 29; `scripts/exact-check.mts`).
  The hand-computed tests pass `EXACT = { tolerance: 1e-12 }`; they pin the model's
  arithmetic, not the stopping rule. Note the residual is NOT the error — a descending sequence stopping
  at Δ < tol still sits `tol/(1−r)` above its limit, and r is near 1 here.

- **The top effort preset runs POLICY iteration, and it ends on a proof rather than a tolerance.**
  Value iteration stops when the residual falls under `tolerance`; on a long-odds craft it never does,
  so the app prints a ceiling. Policy iteration keeps the argmin VI computes and discards every sweep,
  then alternates evaluate (sweep V with the policy FIXED — no inner max) and improve (recompute the
  argmin). **When the policy stops changing it is optimal**, exactly, and `bound` becomes `'exact'`.
  Measured against VI at a 240s budget: `2p+1s T1` exact at 10,661 where VI could only bound ≤14,588
  (37% high); `3p+1s T1` exact at 93,204 against ≤117,120 (26% high); on the craft neither settles,
  PI's ceiling is 16% tighter. Where both converge they agree to **1e-6**, which is the licence for
  the swap. **EVERY effort preset runs it as of 2026-08-28**, and there are THREE of them as of 2026-08-29 —
  Quick / Standard / Exhaustive. Thorough and Patient were retired because they overlapped, not because
  effort stopped mattering: the gradient is real (Quick resolved 10 of 18 measured crafts exactly,
  Standard 14, Thorough 16, Patient 18), but Patient and Exhaustive returned BYTE-IDENTICAL costs on
  every hard craft and Thorough sat between neighbours that bracketed it. `RETIRED_EFFORT` maps a stored
  `thorough`/`patient` UPWARD to `exhaustive`, in both `read()` and `limitsFor` — the plain unknown-id
  fallback would have moved someone who deliberately chose Patient to a SHORTER search and a worse
  answer without telling them. The comparison that decided it: a campaign over 18
  realistic crafts and 108 solves found PI did not lose a single cell, and produced a ceiling ZERO
  times — it either answers exactly or says it could not start.

  |                | exact | ceiling | no number |
  |---|---|---|---|
  | Quick / VI     | 6 | 4 | 8 |
  | Quick / **PI** | **10** | **0** | 8 |
  | Standard / VI  | 9 | 5 | 4 |
  | Standard / **PI** | **14** | **0** | 4 |
  | Thorough / VI  | 10 | 6 | 2 |
  | Thorough / **PI** | **16** | **0** | 2 |

  **Waiting does not rescue VI**, which was the question that prompted the campaign. Given Patient's
  full 300s it still returned a ceiling on 7 of 8 hard crafts — up to 2.45x high — where PI was exact
  on 8 of 8, mostly under 22s. Switching solver beats raising effort outright: a 4-target T2 Wand is
  `≤110,585` under VI at Thorough (60s) and the exact `50,934` under PI at STANDARD (6.7s).
  **It cannot regress a number into a refusal**, and that is what makes it safe rather than merely
  better on average: "no number" comes from PHASE A failing, and phase A is plain VI on both paths —
  `markovFromItem` returns `fail(...)` before it reads the solver choice. A phase B that runs out
  under PI still yields `bound: 'upper'`. The measured no-number counts are identical at every rung.
  (Since 2026-11-13 a built-up craft skips phase A when its seed holds, so PI can now answer where phase A
  would refuse — still never the other way round.)
  The old reason for holding it back — `standard` reproducing pre-setting behaviour — now holds only
  for the ORB SEARCH (which is all `searchEffort.test.ts` ever pinned); the MDP half deliberately
  changed, and every move is toward the exact answer.
  **Phase B only**: PI on a stochastic shortest path is safe only from a PROPER policy, and phase B is
  seeded from phase A's converged value, which is one. Phase A 0-initialises and keeps plain VI.

- **Policy iteration starts from a guessed plan, not from phase A (2026-12-25).** Phase A computes the optimal push-forward
  value where phase B only needs `T(V0) <= V0`, which any plan that finishes satisfies, so `heuristicPolicy` guesses one and
  `evaluateClosedForm` costs it. It was built in August and left off: a worse start takes more rounds, a round swept the whole
  plan, and a six-target craft went 264 s → 445 s. With a plan costed in milliseconds the rounds are cheap and phase A is the
  slow part: a Dagger's three T1 damage modifiers spent 12 to 17 s there and take 0.5 s without it. None of the fourteen crafts of up to
  three modifiers measured is slower, and no cost moved. Bigger ones started from smaller crafts until 2026-12-31 (below).
  `heuristicSeed: false` keeps the two-phase solve runnable, to compare against. A guess that never finishes falls back to it.
- **Out of time part-way down from a guess, the answer is a ceiling.** V is only ever written whole, from a plan that
  finishes (`costed`), so it is one. Before, it was thrown away for a phase A with no clock left, and the craft gave no number.

- **A fixed policy is costed in CLOSED FORM, not iterated to.** Iterating it was the whole cost of a
  solve, structurally: with a free base ~98% of states restart, so `V(s) = restartCost + V(start)`
  almost everywhere and the chain contracts at r ≈ 1, where a residual under `tol` still leaves an
  error of `tol/(1−r)` and `1/(1−r)` is the expected attempt count. Loosening `tolerance` is NOT the
  escape — measured, it moved one craft 74.4s → 0.8s and its answer 4,753 → 35,417. Instead
  `evaluateClosedForm` solves the renewal on the restart-ABSORBING chain: `c(s)` = cost until
  goal-or-restart, `q(s)` = P(restart first), then `V(start) = c/(1−q)` and `V(s) = c(s) + q(s)·V(start)`.
  Restart states are TERMINAL there, and they are 98% of the lattice, so the chain that actually
  propagates is the thin spine. Measured: 3-target T1 60.1s → **2.3s**, 4-target T2 74.4s → **4.8s**,
  and a 6-target T2 craft that ran ~1,000s to a ceiling now returns `bound: 'exact'` in **292s**.
  Offer actions (a Desecration's three draws) reorder by V, so their ordering is FROZEN per evaluation
  and re-sorted by the next improvement round — otherwise c and q are not linear. `iterativeEval: true`
  keeps the old path runnable, and the differential test against it is what licenses the fast one.

- **What a big craft holds in memory is its moves, so each is stored once (2026-12-25, `markovCompile.ts`).** A six-modifier Amulet took 3 GB for 80 MB of numbers:
  every move kept a string-keyed table beside its arrays. Tables are dropped as each state is compiled, and `def` and `prob` are shared between all moves with the
  same ones, so **never write to them**. Every state is numbered before any move is compiled: a move into a state with no number yet had to keep its table.
  **Never spread a move either** (`{ ...a }`, 2026-12-31): it is a small class now, whose price, odds and share of "nothing changed" are read off what it shares, and a spread leaves those behind.
  `redirected` and `renamed` make one from another.

- **A page out of memory is not a solve that fails: the browser closes the tab (2026-12-31, `markovRoom.ts`, `src/lib/memoryRoom.ts`).** Nothing catches it, and a worker of its own changes nothing: it
  takes the page down with it. So the solver counts what its states and moves take and stops at `MarkovOptions.room`, marked `outOfRoom`, then falls back on what a solve out of time falls back on.
  - **Only the page can ask how much there is** (`performance.memory.jsHeapSizeLimit`; the worker has no such thing), so `engineClient` sends it with each solve. Chromium's worker dies at about 85% of the
    figure; a third of it goes to states and moves, the rest is the solver's own tables. Safari and Firefox say nothing: a phone is taken for a small Android one, a computer for 2 GB. **A guess, not measured.**
  - **`outOfRoom` changes the advice**: "Raise Search effort" stops at the same place, so every spot that says it asks this first (`OutOfRoom.tsx`).
  - No `room` means no limit: tests, scripts and the engine alone answer as before.
- **The route is solved, not iterated (2026-12-31, `toGoal` in `policyPath.ts`).** It asked how often each state finishes by going round the plan until the numbers settled. A plan with a loop left once in a
  million turns needs millions of rounds, on the page's own thread: 50 seconds frozen. `solveChain`, which the solver already had, answers directly, and `mainLine` keeps its answer per result.

- **Building the moves is the solve now, so a roll is worked out once (2026-12-25, `markovRoll.ts`).** With each plan costed outright, about three quarters of a big craft's
  time goes to building its moves. Where a weighted roll lands depends on which positions are taken, the junk beside them and which sides have room; not on whether a
  position is filled or blocked, nor on what is locked. So it is remembered by exactly that and shared with every forged class (`ActionSpaceParams.rolls`). Add to
  the key anything new a roll reads: `markovRoll.test.ts` compares every state with rolls worked out afresh. Two more things paid: two moves are compared by their
  outcomes, not by a sorted string of them (`sameMove`), and a state's key is read by hand. The biggest crafts take half the time, every answer the same.

- **The bar is weighted by how a craft is solved (2026-12-25, `MDP_SPAN` in solve.ts).** A craft that can be started over is nearly all building; a held item that
  cannot be is mostly sweeping, and follows its clock when nothing else moves. One old set of weights for both, and no report at all from the locked items, left
  the bar at 91% for 21 of a six-modifier Amulet's 37 seconds. Measure the shares again whenever a phase gets much faster.

- **The chain is solved loop by loop, outright (2026-12-25, `markovChain.ts`).** The restart-absorbing chain was still swept until it
  stopped moving: 5,000 to 10,000 passes a round, 86% of a five-modifier Amulet's solve, because an Annul and an Exalt that undo each other form a
  loop left once in a thousand turns. Its strongly connected groups are few and small, and each is eliminated exactly: about 7 ms for the whole chain.
  Three things had to come with it:
  - **The elimination never subtracts** (Grassmann, Taksar and Heyman). `1 − P(stay)` loses every digit on a loop left once in a million turns.
  - **Two equal moves swap forever.** With exact costs they differ in the last digit, and which looks cheaper changes each round: the
    minion Amulet ran 190 rounds with nothing left to gain. `isCheaper` asks for a real gain.
  - **"No move changed" is not the end.** The ranking of what a Desecration offers is frozen per round, so a round can improve the cost with every
    move the same: a craft stopped at 3,717.85, "exact", where 3,715.75 is right. The last round checks the costs too (`SETTLED`).
    This was also the cause of TODO 29, found six weeks before: put into that day's code, the check alone takes the Body Armour from 2,462.31 to the right
    2,454.80. No test failed without it, bar a recording that saw the last digits move, until `markovExact.test.ts` (2026-12-31).
  - **A held item's second way in ended on a tolerance.** Where the guessed plan does not hold, phase A's values were the answer, up to 5e-5 low and called
    `exact`. They are now a start for policy iteration, as from white. None of 91 random crafts went that way.
  Loops over `LOOP_MAX_STATES` (3,000 then, 30,000 since 2026-12-26: see "An item there is only one of") are swept as before. The largest seen has 1,291 states, a Bow's five best modifiers, and
  20,000 sweeps did not settle it. A sweep that runs out now says so; it used to count as settled.

- **A plan on the way may be costed a hair too high, the answer never (2026-12-31, `markovRough.ts`).** Where nothing can start over, a few plans between the first and the best have loops so tangled that
  taking their states out joins nearly all to all: on TODO 63's Amulet three of them took 19 of the first solve's 24 seconds, while the best plan's own loops take a tenth of a second. Such a loop goes to GMRES instead,
  7.8 s down to 0.06.
  - **Its error is proven, not assumed.** I - P has an inverse with nothing negative in it, so if what is missing at every state is under a share `e` of that state's own `b`, the answer is within `e`. It is
    raised by twice that, so V still comes down from above and "at most" stays true. Where it cannot be shown (a free move, a way that starts over, too many digits lost) the loop is solved exactly.
  - **"Exact" still means every loop taken out exactly**: once no move gains more than that hair, the plan is costed the old way and the last rounds go on from there (`landing`).
  - **Only a loop that proves tangled** (`TANGLED`, counted in additions, not seconds, so the same craft always goes the same way). Used on every big loop, it cost ordinary crafts a round for nothing: 10%.
  - Tried first and wrong: not costing those plans at all and sweeping on. 60 s instead of 19. They are what brings the cost down.
- **A craft with no "or" and nothing to lock is not its own smaller craft** (2026-12-31, `hasLocks`): `markovNarrowed` solved it a second time, 15 s at Standard for the same answer.

- **`maxIters` is on the effort ladder as `maxSweeps`, and must reach BOTH solve paths.** It was a
  hardcoded 100,000 the ladder could not touch, which made the top preset a lie — on a craft that
  exhausts its sweeps the clock never binds, so "several minutes" bought nothing (measured: a 6-target
  T1 craft ran 1,035s and stopped on sweeps). `withSweepLimit` in `solve.ts` is a helper, not a spread
  at each call site, because the first version wired only the lab path and every test stayed green;
  only the behavioural test in `solve.test.ts` (one sweep must NOT converge) catches that.

- **Value iteration can fail to converge, and the result says so.** `MarkovResult.converged` is false when VI hit `maxIters` (100k sweeps). Because VI 0-initialises and climbs, an unconverged `expectedCost` is a strict **lower bound** — render it as "≥ x", never as a point value. This is not hypothetical: an unomened armour desecration lands one specific mod about 1 in 121,510 times, and VI's convergence rate is governed by exactly that probability, so it exhausts the cap and takes ~6s.

- **Read `bound`, never infer the inequality from `converged`.** A from-item solve truncates UPWARD
  (render "≥ x"); a from-white solve truncates DOWNWARD (render "≤ x"). `formatBoundedCost` in
  `src/lib/currency.ts` is the only place that turns the field into a sign. Guessing the direction
  prints the most precise-looking wrong figure in the app.

- **An unconverged MDP's policy GRAPH is not just imprecise — it may not reach the target at all.**
  The graph is the state closure under whatever policy VI had when it stopped. At the Standard effort
  a 5-target craft yielded 14 states spanning depths 7→4 with the goal (depth 0) absent. `converged`
  covers the *number*; `PolicyGraph` separately checks `nodes.some(isGoal)` and refuses to draw a dead
  end as "the optimal policy". Thorough reaches the goal on the same craft. See docs/validation.md.

- **`visitRate` ranks a state by SUCCESS, not by frequency — plain visit counts rank the failures.**
  With a free base ~98% of states choose "start over", so they are entered constantly while all
  showing the same action and the same cost (they share V(start)). Ranked by raw frequency, a real
  6-target T2 craft filled its default view with ten boxes, nine reading "Start over with a new base ·
  2,132 div" — faithful and useless; the spine sat below 99% behind 89 boxes. So `markovFromItem`
  multiplies expected visits by P(reach the goal from here): a restart-only state has no route onward,
  scores 0, and leaves. Restart edges are still DRAWN from surviving states — they are the back-arrows,
  and how often a step throws you back is the thing a player most needs. Don't "simplify" this back to
  one pass.

- **`distanceToGoal` lives on the node now, not in engineMap.** There were two copies of that
  expression and they disagreed the moment rarity entered it, which would have drawn the solver's
  forward steps as steps backwards. And the route walk only steps to states the craft can be FINISHED
  from: a from-white policy scraps and restarts for most outcomes, so plenty of states have no forward
  move at all, and following the likeliest edge walked into one and stalled.

- **EVERY GRAPH IS `routeFrom(table, root)`** (markovRoute.ts, 2026-09-11). The solve ends with ONE pass
  that settles the move, its average cost and its realized outcomes for every state into a
  `RouteTable` — plain data, so it survives the worker's structured clone — and the craft's own graph
  is the walk from its start. Proven equal to the walk it replaced, node for node, on five crafts
  (restart, offers with Echoes, 7 goal states, Magic) before that walk was deleted. From any OTHER root
  the route ENDS where the policy starts over: the white base is one `isRestart` terminal carrying
  V(white), never walked, always kept by `pruneToCoverage` (its visit rate is zero by construction, and
  every start-over arrow lands on it). **The visit-rate cut is "restart edges, or edges INTO the restart
  state"** — identical to the old rule from the craft's own start, and it keeps an edge back into a
  BOUGHT root (annulling junk off again), which is a revisit, not a restart; with restart priced out a
  real Wand route returns to its root and must count above one. `keepRoutes` attaches the table only to
  an EXACT solve (a bound's policy is not the optimal one), and solve.ts asks for it on from-white Lab
  solves only. **No worker session instead**, deliberately: cancelling is `terminate()`, both tabs share
  one worker, so cancelling any later solve would kill the session behind the Lab result on screen and
  a route click would queue behind a running solve. If the table ever gets too heavy to ship, that is
  the fallback — same table, same `routeFrom`, only where it lives changes. **`routeFrom` runs its visit-
  rate passes over typed position arrays**, every sum in the order the Map version took it: the first
  build took 3.0 s per route on fubgun's staff, now 175 ms median / 228 ms max across all 77 of its
  starting items, bit-identical on 188 roots. Every staff route runs the full 1,000-sweep cap — the
  "settle in tens" claim was wrong for big routes — and converging them properly was measured and
  rejected: it changes nothing drawn (TODO 22).

- **"WHICH OF THESE SHOULD I ALREADY HAVE?" IS A TABLE LOOKUP, NOT 2^n SOLVES** (2026-09-09). Value
  iteration solves every state in the lattice, and "a clean item holding exactly these targets" is one
  cell of it — `bareCost` had been reading out a single cell that way since it shipped. `holdings`
  reads out ALL of them, so a six-target craft answers 64 shopping questions for free and `bareCost`
  is now literally the empty entry rather than a second computation that could drift from it.
  Differentially tested: each single-modifier row equals an actual `markovFromItem` solve from an item
  holding that modifier, to 6 decimals. Without that check it is a plausible-looking number nobody
  computed.
  **A modifier already on the item CAN leave you worse off than an empty base — by 0.03% to 0.20%.**
  It happens on most crafts (6 of 7 synthetic, every one of fubgun's real items), because the mod
  occupies a slot the rest of the craft needs and is cheap enough to roll that having it saves
  nothing. The first version of this panel called that a TRAP and the commit called it "the difference
  between paying for a head start and paying for a handicap"; the measurement said two orders of
  magnitude less than that, so the panel prints the percentage instead of the adjective and the copy
  is "worth nothing, don't pay extra", not "avoid". See docs/validation.md 2026-09-09.
  **The effect that IS large is the back-loading**, which docs/validation.md already found on
  2026-09-03: five of six modifiers already on the item saved 97% on one real Helm and 27% on a real
  Ring, so "the last mod is everything" is a property of which mod is rare on that base rather than a
  rule. That spread is exactly why the table shows the best set at each SIZE.
  **Two positions in one holding can print identically** — 8 base/text collisions in 0.5.0, all the
  `ItemFoundRarity` prefix/suffix pair, which an item can carry at once. `mapMarkov` appends the side
  on collision only; a policy-graph box shows one position at a time and never had to care.
  **The best PAIR is not the best single plus the next best** — they compete for the same three slots
  — so `buyAdvice` picks the cheapest set at each SIZE rather than ranking modifiers and stacking
  them. `startingItem.test.ts` pins that with a fixture where the two disagree.
  **WHICH CELL A SET OF MODS IS READ FROM is `startCandidates` (markovStarts.ts), and each rule was a
  wrong read first** (2026-09-11). Reading `s0.rarity` was a shipped bug — a from-WHITE craft got ONE row
  (a Normal item holds nothing) and the panel never appeared on the Lab. Rows now come from the Magic AND
  Rare rungs; **Magic rows hold only normal-pool targets** (below Rare only Transmutation, Augmentation
  and Regal add a mod, and an Essence converts to Rare as it adds). **Size counts SLOTS**, at most one
  member per slot — a Cold-or-Lightning slot plus Cast Speed read as 8 rows, including "Cold + Lightning"
  as a two-mod step and Cold and Lightning as two items at one cost; there are 4. **A desecrated-pool
  target is read at its own FLAG cell** (`flagTarget(i)`): only a Desecration places one, and it marks
  what it places, so the unmarked cell is unreachable and priced an item that could still take a bone.
  Two such targets on one item are skipped — the lattice carries those states (see the `conflicts`
  note in markovFromItem.ts), no route reaches them. `buyAdvice` reads the RARE rows only. `bareCost`
  keeps its own read at `s0.rarity` — different question, and `ItemWorth` is built on that meaning; it
  equals the empty Rare row only on a Rare start. Pinning that split needs `restartCost > 0`: at the
  default FREE base the two reads agree to the exalt, so the obvious test passes against the wrong code.
  **TWO PANELS, TWO QUESTIONS, TWO SOLVES.** `WhatToBuy` stays on the Item tab: what holding some
  targets saves on an item you KEEP, from a solve with no restart. The Lab's `StartFromItem` asks what an
  item is worth to BUY INSTEAD of a white base, from the from-white solve, which may bin it and start
  over — **the player's call on 2026-09-11**, because a bought item's price is spent either way, so the
  cheapest honest plan still starts over when repairing costs more than a fresh craft. Restart makes
  the rows smaller (measured on a 4-target Wand: three-of-four saves 18% there against a held Rare's
  37%); both are right for their own question. **The first white base is NOT in `expectedCost`** — only
  the restart action charges `restartCost`, for ANOTHER base — so crafting from scratch costs
  `restartCost + V(white)` and **worth up to = `restartCost + V(white) − V(item)`, never below zero**
  because restart is a move in every state. `restartCost` is echoed on the RESULT, since the Base cost
  field can change after the solve. poe.ninja prices no item with specific mods, so the panel takes a
  typed trade price per row; changing k or a price re-reads the one solve. **Rows stay in finishing
  order — never re-sort on a typed price** (it sent the row to the top on its first digit and the price
  seemed to vanish, reported 2026-09-11); `bestStart` tags the cheapest total instead. **Price boxes are
  `type="text"` read by `parsePrice`**, not `type="number"`: Chrome's number box dropped the comma of
  "0,5" and read 5.
  **It is the fold "Buy a head start" under the answer, one card an item** (since 2026-12-22; before, its own
  Card, open by default, with a remembered Hide), and **when the solve is not exact it SAYS SO rather than
  vanishing**, with a one-click **Compute again at {`nextEffort(ranAt)`}** — stepped from the effort the
  solve RAN at, not the dropdown, and passed into `compute(effortId)` rather than read from its closure.
  A solve that ran out of clock or sweeps before it had any number carries `stoppedEarly`, so the panel
  never string-matches `reason`. One refused for naming more modifiers than the solver takes (`MAX_CANDIDATES`) carries `tooMany`
  (2026-12-25): the craft counts filed it under "Can't be made", which was false of 2 of the first 3. Every other failure is about
  the target, and the panel stays silent.
  The case is common: three T1 prefixes on a Wand returns `bound: 'lower'` at Standard. Raising effort
  IS the fix — that craft needs **~2.3M value-iteration sweeps and ~262 s**, inside Exhaustive's
  20M/900s cap and far outside Standard's 100k. And the floor is not a usable estimate: **5.08e6
  against a true 2.33e7, out by 4.6x**, which is why no table is drawn from it.
  **The list takes ONE unit for the whole view** (`pickUnit` over its largest value, then `formatIn`).
  `formatCost` picks per value and its own comment says it is for "a single number with no sibling
  values to stay comparable with" — used per row it printed a real table as "123K div / 120.6K div /
  4,781 chaos". Percentages under 0.01% render as `<0.01%` rather than `0.00%`, which looked like a
  bug beside the claim it was supporting.
  **A MEASUREMENT THAT SAID OTHERWISE WAS MY OWN BUG.** `MarkovOptions` takes `maxIters`; the effort
  ladder calls it `maxSweeps` and `withSweepLimit` (solve.ts) maps one to the other. A probe passing
  `maxSweeps` straight to `markovFromItem` silently got the default 100,000 at every rung, which
  looked exactly like "more effort changes nothing" — and was written up as such before the option
  name was checked. When a sweep over a limit returns identical numbers, suspect the knob first.
  `WhatToBuy` and `StartFromItem` both refuse to draw the TABLE unless `bound === 'exact'`: a table of
  bounds compared against each other is worse than one bound, because the differences between them are
  not bounded by anything (the `ItemWorth` rule). Every row assumes NO junk in the other slots, so a
  real listing costs at least that to finish — both panels say so.

- **A from-white craft with a bone priced is solved WITHOUT bones first, and that plan seeds the solve
  with them** (2026-09-24, `markovBoneFree.ts`, `markovSeed.ts`, TODO 20). Any plan without Desecration
  is proper in the lattice with it (the flag gates only bones), so its closed-form value is a valid
  phase-B seed, and policy iteration then only has to find where a bone pays — the same door
  `heuristicSeed` opens, with a far better guess behind it. `projectPlan` reads the other plan in this
  lattice's states: positions matched on the mod ids they hold (carved-pool siblings exist only with
  bones, and order may differ), a flagged state or one with an extra position filled left to the
  guessed policy. Measured interleaved (validation.md): identical exact costs, 2.5–9x faster on the bone
  table, ~4x on the Aldur staff, and Amulets / Rings / Wands 5×T2 settle at Standard. Only where the
  craft can start over (a held item's solve climbs and stops on a floor; nothing to seed).
  **A carved TARGET (`required` bones) is seeded too, from the craft with it dropped** (2026-11-12,
  `boneFreeCraft`). That craft's plan stops where the rest is done, so the full lattice's states with
  the carved position filled — or not filled while everything else is — have no counterpart, and the
  guessed policy plays them (the Desecration). The seed only ever has to be PROPER; the closed form
  checks it is, and an improper or slow seed falls back to the two-phase solve as before. Measured:
  identical exact costs on every craft both settle, 3–20x faster, and a six-mod Ring with a carved
  suffix that gave nothing in 2,400 s settles in ~8 s (validation.md). Not for a lone carved target
  (nothing left to seed from) nor an item already carrying a carved mod. Its plan is a CEILING only
  where it finishes this craft: when every slot keeps a member that is not carved (a carved mod named as
  an alternative). Otherwise it never places the carved mod, and the answer is the solve's own. **The guessed seed alone does NOT do this**: `heuristicSeed` on the same crafts
  was never faster and lost Body Armour and Wands 5×T2 outright. If the seeded solve still runs out, the
  plan without bones answers as a CEILING (`lowerCeiling`, `withoutBones`): playable, so bones can only
  lower it. Its clock is its own, the same as the solve with bones, and the bar gives it the first 18%
  of the model's span ("Solving it without Desecration first…").
  **The solve with bones gets a longer clock, but only with that ceiling in hand** (2026-12-10, TODO 34,
  `BoneFreeOptions.withBonesMillis`, `EffortLimits.withBonesMillis`): the five-top-tier Wand needs ~15 s
  for it, so at Standard's 15 s it landed on the margin and sometimes answered the ceiling, 23.5x too
  high (970,749 ex exact; ≤ 22.8M). Standard now gives that solve 60 s, counted from the start of the
  compute like `clockLeft`, and only when the plan without bones settled exactly and finishes the craft
  — then waiting costs the player nothing worse than a wait, since the ceiling still answers if it runs
  out. Without a ceiling (no plan to fall back on) the normal clock stands: a longer wait there could
  end in no number after a minute. A craft that settles sooner is not slowed: the solver stops when it
  settles. The sweep cap does not bind (Standard's 100,000 sweeps; the Wand settles in 6,557 states with
  the same answer at 20 M). Quick and Exhaustive keep their clocks (`withBonesMillis` = `maxMillis`).
  The bar follows the moves built and the rounds of plans here, not the clock, so it keeps its meaning when the clock is longer.

- **A lock is only built where it can pay** (2026-12-30, `markovLockFree.ts`). Each modifier a Forgemark or a Fracturing Orb can lock is a class of states as large as the rest of the craft, so on a Ring
  wanting any one of three resistances 127,000 of 144,000 states were locked items, and 14 of its 16 seconds; the lock it could buy cost 721 ex and the craft 195. Taking one currency off the sheet
  at a time never showed it, since the other kind of lock rebuilds the same classes: take both off when measuring. The cut is exact, not a guess: with a start over, no state costs more to finish than
  the craft plus a new base (`lockCeiling`), so a move whose own price is that much cannot beat starting over. The ceiling comes from the same craft without locks and without bones, which also seeds
  the next solve. **Not for a craft with a desecrated target**: its plan without bones is of a smaller craft, and says nothing of this one's cost. **The plan carries its ceiling**
  (`RouteTable.locate.lockCeiling`), or "Check my method" would rebuild a craft with other states and solve it again.
- **A big craft was built up from its smaller ones, and no longer is** (2026-11-13 to 2026-12-31, TODO 20 and 70). Each slot group was solved alone, then two together, three, and so on, cheapest first,
  each plan seeding the next. It replaced phase A, which took minutes on a big craft, and gave six-target crafts their first number. Since every plan is costed outright a guessed start does the
  same: one cost and one time in 129 of 133 comparisons (validation.md). What was left was a clock spent before the real solve began, which lost a held Helmet its answer (8,425 ex exact without the build-up).
  **Measure an old speed-up again when the thing it avoided gets fast.**
- **When two solves disagree, value iteration at a tight tolerance is the referee, not either solve's `exact`** (2026-11-13): the built-up and plain numbers of one craft parted by 0.3%, both `exact`,
  and value iteration at 1e-12 sided with the build-up. The OLD two-phase solve had stopped on a dearer policy (TODO 29, since fixed).

### An item that can be bought again (2026-12-24)

"Another like it costs" on the item tab sends `another`, which is `restartCost` on a held start: a start over buys the same
item. Off by default, because an only item must never be thrown away, and because a reveal that can fracture a wanted
modifier below its tier is offered only where a restart exists.

- **Phase A was the slow part, and it answers a question nobody asked.** The two-phase solve first settles the craft with
  no restart, which on a held item means never giving it up. Several Amulet crafts ran out of clock there and gave no
  number. Built up from smaller crafts they settled; the guessed start has done as much since 2026-12-25, and more on a Helmet the build-up lost.
- **The solve without bones first runs only through `markovBoneFreeFirst`**, so `solve.ts` must pass the `first` options on the item path;
  without them the solve is silently the old one.
- **The figure leaves out the item in hand and counts every one bought after it**, so the spread adds no first base
  (`held` on `TrueCostCard` and `CostSpread`).
- **"A new base" was the wrong instruction.** The plan prices another item like theirs; the words would send the player to buy a
  white base. `HeldItem` / `useMoveText` (`heldItem.ts`) reword the move wherever it is shown. The label itself stays: code
  compares it (`START_OVER`).

### An item there is only one of (2026-12-26)

With no restart, only value iteration from zero was left (phase A). It climbs, so out of time it gives "at least", and on the crafts players asked for
that was as little as a twentieth of the truth. Policy iteration needs a plan that surely finishes to start from, and gets one now:

- **A plan that surely finishes** (`surePlan`, `markovSure.ts`; costed outright until 2026-12-30). `canReachPushForward` holds the states some plan finishes from with certainty. Every one of them has a move that never leaves them and may
  come closer to a goal; a plan made of such moves ends. It is absurdly dear (2e10 ex on an Amulet) and right after one or two rounds. The moves that could strand the item have to be
  left out: a Forgemark reveal is the shortest way to a goal and can lock an unwanted modifier in.
- **Its loops are huge.** Every miss is undone by hand, so 14,000 states of an Amulet lead back to one another, where a craft with a restart has at most 1,300. A full
  table of them is 1.5 GB. `markovLoop.ts` keeps rows sparse and takes out the state with the fewest ways in and out first, until what is left is dense enough for a table (under
  1,100 states): 0.1 to 3 s a loop. Rows as `Map`s were ten times slower.
- **Ten sweeps DOWN between two costings** (`sweepDown`): 14 rounds became 8, 18 s became 6. They start from a real plan's cost, so V stays a ceiling and the greedy plan stays one that
  finishes. With a restart they gain nothing (seven crafts, same times), so they are not played there.
- **What failed:** sweeping up from zero first and taking the greedy plan from there. That plan strands itself in a loop, its cost is Infinity, and the time is lost.
- **Cut short, it says "at most"**, once one plan has been costed. The two paths agree: with "another" for a billion, which is solved the old way, a Gloves craft reads 208,681.84 both times.
- **Smaller crafts when even that runs out** (`markovNarrowed.ts`, 2026-12-30). Boots with six modifiers, a fourth suffix from Serle's Triumph and an "or" for it are 250,000 states: over a
  minute of building, then no number, where one Ancient bone after another does it. Each "or" choice alone, without Forgemarks or a Fracturing Orb, is a plan of the full craft, so the cheapest is
  "at most" (52,439 ex, 103 s in all). At most three are tried. The building is given up early once its pace says it will not end in time (`hopeless`), which only a slow machine sees here.
- **Big held Rings, 2026-12-30 (TODO 60).** The backlog blamed the sweeps. A profile blamed other things first, in this order:
  - *Costing the first plan.* It is absurdly dear and replaced at once, yet its loop is the biggest of all: 42 s of a 95 s solve, against 8 s for the seven rounds after it. `surePlan` now gives
    a ceiling read off the plan level by level, and V comes down from that. Where the ceiling does not hold, the plan is costed as before.
  - *Copies of the craft that cannot finish.* With locks, the model holds one copy of the craft per modifier that can be locked. For an only item many of them, or most of their states, lead
    nowhere. A lock that may land there is not offered (`strands`), and a big craft is laid out only as far as the item can go (`fromTheItem`). Under 20,000 states it is still laid out whole:
    recordings are byte-identical there, and it costs nothing.
  - *The craft without locks first* (`markovStages.ts`), from 15,000 states. It settles where the full one runs out of time, so the answer is a whole plan of the craft instead of one choice per
    "or". The full craft then starts from its moves. If the locks do not settle, the cheaper of the lock-free plan and the one reached with
    locks is "at most" (`MarkovResult.underLockFree`): no smaller craft can beat it, so none is tried.
  - *The sweeps*, 2.7 times faster from flat arrays (`markovFlat.ts`), bit for bit the same.
- **Two stages cost twice where the first runs out.** The biggest Ring went from 71 s to 153: the craft without locks ran out of its clock, the one with locks (three times the states) got a whole
  clock of its own, and the twins' second solve did both again. So the locks are not tried after a first stage that ran out, and that second solve is skipped where they are far out of reach (`FAR`).
- **A state's value can be Infinity in a plan that works.** Whatever reads the table must ask: Craft along broke on an item the plan has no move for (`keyOfItem` refuses it now).
- **A solve that carries over a lock-free answer must carry its `lockCeiling` too** (0): "Check my method" rebuilds the craft from it.
- **Sweeps stop short.** A held test item read 18,416.53 `exact` by sweeps at the default tolerance and is 18,419.68 (sweeps at 1e-7 say so too).

**A test chain whose states all leave at one rate and cost the same tests nothing**: every state then costs one constant, and the elimination passed with a step taken out. Give each its own.

### The Orb of Alchemy (2026-12-23)

`markovAlchemy.ts`: four draws onto an empty Rare item, offered from every Normal and Magic state. poe2db's text gives the
rule ("Current modifiers are not retained"), and Maxroll's patch 1.0 guide uses it on bad Magic tablets, which no official text says.

- **It pays on tablets, by a quarter, and almost nowhere else** (validation.md). A tablet's pool is small enough for four
  draws to land the wanted modifier, and a bad Magic tablet gets a second try for one orb. On gear a pinned tier is too
  rare for four floorless draws.
- **It is on everywhere, not only on tablets.** Every state shares one distribution, so it costs no solve time, and a craft
  with other currency excluded can gain a lot from it.
- **Never on a fractured item**: the draw starts from an empty one, which would drop the locked modifier. Such an item is
  Rare in the game, so nothing is lost.
- **The recorded crafts exclude it** rather than being re-recorded: byte-identical there means nothing else moved.
- The step planner still opens with it from white only, and only for four "any tier" targets.

## The ladder planner (never risk a locked mod)

Built 2026-12-10 (TODO 27, phase 2). The design, its proofs and the worked numbers are in
`docs/ladder-design.md`; this is the part that has to survive a refactor. Files: `ladderState.ts` (state and
legality), `ladderLattice.ts` (forward search), `ladderReadout.ts` (rungs, the no-ladder witness),
`ladderReplay.ts` (Monte Carlo), `ladder.ts` (`ladderFromItem`). No UI and no `solve.ts` request yet.

- **The ladder is the MDP with a legality rule, solved exactly.** Same craft (`resolveProblem`), same moves
  and odds (`createActionSpace`), same prices; only which moves a state may play differs. With today's moves
  (Exalts at every strength and side omen, Annulments with a side omen, plain Chaos) a ladder policy is an
  MDP policy that reads history, so V_ladder >= V_MDP; it is 28/3 against 7 on the worked example and equal
  on a craft with no spare slot (20/3). The renewal form of TODO 27 (`(c + f E) / p` per rung) is the value
  of one policy and is wrong whenever a failed attempt does not return to the same state (5.5 where the
  exact answer is 19/3); it is not used.
- **The state carries the ORDER of the locked mods**, not (L, Y): after a fall the new "last" is the mod
  locked before the lost one, and (L, Y) forgets who that is. State = (stack, blocked, jp, js, obstacles);
  `(mask(stack) | fractured | obstacles, blocked, jp, js)` is an MDP `McState`, which is how the ladder asks
  `actionsOf` what a move does. The ladder builds its action space WITHOUT the canonicalising encoder: a
  relabelling inside the stack changes which mod is last.
- **Legality is net effect:** a move is legal iff every outcome with positive probability loses no locked mod
  except the last. A Chaos that removes a locked mod and re-adds it at its tier is the same key, hence no
  loss; one that removes it and adds something else loses it. Without Whittling or Erasure a plain Annulment
  or Chaos is legal only with one locked mod (or none); a side Annulment only when that side holds no locked
  mod but the last. Exalts never remove anything.
- **A landing pushes, a loss pops.** Any target that lands is pushed (not only the one aimed at), so the
  lattice holds every order the dice can produce. Only states reachable under legal moves exist: a state is
  found by forward search from the start, never enumerated (12,040 states for six targets at 3/3 against
  the MDP's 2,916).
- **No legal ladder is an answer, not an error:** `feasible: false`, the reason, and a witness listing each
  move of the start with why it is out ("could remove A, locked and not the last"; "never changes the item").
  Measured 2026-12-10 on the 2026-11-26 sheet: 5 and 6 target Wands at T2 have none. The likely cause is
  the legality rule itself (a junk mod on a side holding two locked mods is removed only by a move that could
  take a locked one); the witness names it per craft, and no craft was traced by hand. Removing that
  limit is what phase 3 (Whittling, Erasure) is for.
- **Held targets: the order is a free choice.** With k >= 2 target mods already on the item the lattice has
  k! start states and the best one is reported (`startOrders` lists all, at most 720).
- **Refuses, by name:** below Rare, a craft that needs a Desecration or carries a bone-placed mod, a target
  only an essence or a bone can place, more than six held targets, and everything `resolveProblem` refuses.
  Past `maxStates` (400,000) it refuses rather than approximate.
- **The solver is the MDP's value iteration, unchanged** (`solveLattice` on a lattice built by
  `ladderLattice.ts`, which needed only `SolveProblem`, a `Pick` of the three problem fields it reads). A
  dedicated solver (`ladderSolve.ts`, policy iteration with exact evaluation) was weighed against the
  measurement and not built: the time is the sweeps of the unchanged solver (the same behaviour the MDP's
  value iteration has on a craft that costs ~1e6 ex), not the lattice. Measured 2026-12-10, alone, 2026-11-26 sheet: 314 states 0.5 s
  (3-target Wand T2), 1,016 states 1.3 s (Rings x4 T2) to 8.8 s (Wands x4 T1), the same answer at 1e-8 and
  1e-12 to 2e-11 relative; a state-order flip (goal side to the low indices) changed nothing. Revisit if
  phase 3's class lattice makes a feasible craft slow.
- **The replay checks supports, not just means** (`ladderReplay.ts`, the MDP replay's own dice through
  `createItemDraws`): `lockedLostBeyondLast`, `unmodelled` and `offPlan` must be 0, and every (state, move)
  pair seen 1,000 times must match the model's outcome odds within 4 SE. The table is what localises a
  disagreement to a state and a move; a mean 3% off does not. The `junkFamilies` mean-field is inherited
  (exact when the craft has one junk family, as in the fixtures; the real-data craft agrees within 3 SE).
- **The two byte-identical extractions** that made this possible: `prob1` out of `buildLattice`
  (`markovLattice.ts`) and `createItemDraws` out of `replayPolicy` (`markovReplay.ts`). Both were held by
  `markovSplit.test.ts`, `markovReplay.test.ts` and the siblings and throwaway fixtures, unchanged.

## The step planners

`optimize.ts`, `fromItem.ts`, `alternatives.ts`, `leverDp.ts`.

- **A held item's routes are searched by ITEM, never by order** (2026-12-25, `routeStates.ts`). The planner wrote out every order of the
  removals and adds: over 20 million for a full Rare with six modifiers to take off and four to put on, 2 GB before the search (and its clock) began,
  so the browser tab died. What is left to pay depends only on what is on the item now, so each item is solved once: about a thousand of them. Same routes,
  same plan count, 4 to 15 times faster on small crafts. **A new kind of step must put in the key (`solve`) anything it leaves on the item that the modifiers left to
  remove and add do not say**, as a Forgemark does (it locks what it reveals). From white the orders are still listed: six modifiers at most, 720 orders.
- **An alternative that cannot start is dropped, not thrown** (2026-12-22). `withEssenceTwins` offers a rolled
  target's Essence in the same slot, and `optimizePareto` runs one search per combination. The one that takes the
  Essence alone has no rolled mod to make the item Magic, so `paretoForOneCraft` throws, and the merge let that
  throw take the good combination's routes with it: all 370 single targets with a twin showed no route. The
  combinations are filtered first; the message stays for a player who asked for an Essence mod alone.
- **With a bone next and nothing left to roll, the second mod is a Regal** (2026-12-22). The add chain always
  Augmented the free side, so the item was still Magic at the bone and every ordering scored 0. Kept to that case:
  elsewhere a cheaper Augment then Regal reaches the same item, and more skeletons only cost time.
- **Exact budget odds round to the nearest cell** (2026-12-22). `planCostCdf` divides each cost by its quantum;
  3.242 + 680.454 comes out one float step under 683.696, and rounding down made a whole run cost nothing. The
  grid that is not exact still brackets with floor and ceil.
- **BOTH step planners search orb strength by DECOMPOSING it, not by enumerating it** (2026-09-01).
  It used to set no `tier` on any add and report `currencyDepth: 'base-only'`, which was honest and was
  a real gap: the axis is worth up to **322x** the success chance per attempt on a 5-target craft.
  Enumerating it is a `3^m` product on a search already at 295,680 plans, and the from-white
  estimate-then-reduce throttle would have made it *worse than slow*: at the default `maxPlans` it picks
  `strongest-only` on every craft big enough to need it, and `reduceOrbTiers` at that rung **drops base
  entirely** — deleting the cheap end of the frontier rather than widening the search.
  **The move that dissolves it**: `applyStep` reads only `currency`/`remove`/`add`/`adds`/`essenceTier`,
  so orb strength and omens change a step's price and odds and *nothing else* — the item trajectory is
  fixed by the sequence SKELETON. That makes the cost separable: `planExpectedCost`'s
  `Σ c_k·S_{k−1}/S_n` rewrites as `Σ_k c_k / T_k` over the SUFFIX product `T_k = Π_{i≥k} p_i`, so
  `T_k = p_k·T_{k+1}` and `E_k = E_{k+1} + c_k/T_k` — a backward DP (`leverDp.ts`) that also subsumes
  `withOmenVariants`'s `2^k` power set. Pruning it is EXACT: for `T_a ≥ T_b`, `E_a ≤ E_b`, extending
  both by `(p, c)` preserves both inequalities, so a dominated point can never come back. Needs
  `c ≥ 0` and `p > 0`; `leverOptions` guarantees both. Measured: **3.3–3.5x FASTER** on the big crafts
  while searching 192x more assignments (295,680 → 56,687,040), 0.86–0.93x on small ones where there
  was no power set to delete. `currencyDepth` is now `'full'` and earned.
  **Do NOT reuse `legalOrbTiers` for this.** It reads `tiers[minTierIndex].ilvl` — about 1 for an
  any-tier target — finds every strength floor above it and concludes `['base']`. A Greater orb IS legal
  there (a better tier still satisfies "any tier or better"), and it moves the odds 0.36x–1.79x across
  real targets. Reusing it would have shipped the axis as a no-op for the commonest from-item target.
  `leverOptions` filters on `p > 0`, which is exact because it computes the probability before deciding.
  `legalOrbTiers` is DELETED as of the from-white adoption below, which is what closed that hole.
  **`CurrencyDepth` is gone too** (2026-09-01): with every craft searching every strength there was one
  reachable value left, so a four-way field and its badge could only ever say one thing. The claim
  survives as static text on the "checked N plans" line, still gated on a search having run — a planner
  that DECLINED reports 0 plans and makes no claim about orbs it never looked at.
  The invariant is a property of today's `applyStep`, not a law, so `levers.test.ts` asserts it
  directly: every option must leave the same item behind. An Omen of Greater Exaltation adds TWO mods
  and could never be a lever here; `essenceTier` IS read by `applyStep`, which is why an essence level
  is chosen per craft by `cheapestEssenceLevel` instead.
  **The FROM-WHITE planner adopted it the same day**, and both planners now share `searchSkeletons`.
  Measured 19-66x faster on tiered crafts — and the answers moved, because the old `maxPlans` throttle
  did not merely slow the search down, it DELETED ROWS: `strongest-only` drops base strength, so a
  6-target T1 craft's cheapest plan was 42.7 billion ex where the real answer is 2.47 billion (−94%),
  and a 5-target T1 craft's was 54.2M against 18.3M (−66%). Deleted with it: `orbAssignments`,
  `reduceOrbTiers`, `legalOrbTiers`, `strengthUsable`, `ORB_TIERS`, `ADD_CURRENCIES`,
  `withOmenVariants`, the `estimate`/depth ternary — 113 lines — and **`maxPlans` off the effort
  ladder**, because a dial that moves nothing does not belong on a control that promises it will.
  Two things fell out: `OptimizeParetoOptions.maxMillis` had been declared and read by NO CODE on the
  from-white path, so the lab step planner has a clock for the first time (a ceiling, not a
  reservation — the model still takes the remainder via `clockLeft()`); and `CurrencyDepth` now has one
  reachable value, kept only because `DEPTH_RANK` still merges runs.
  **A GREATER ORB CAN BE CHEAPER THAN A PLAIN ONE, AND WHETHER IT IS CHANGES WEEK TO WEEK.** On the
  2026-08-22 sheet it was: Transmute 0.1333 against 0.1775, Augmentation 0.07389 against 0.2699, so
  the stronger orb was strictly better on a tiered craft and base was genuinely dominated. **The
  2026-09-01 refresh INVERTED it** — Transmute 0.06552 against a Greater 0.3995 (6.1x DEARER),
  Augmentation 0.06029 against 0.1575 (2.6x) — because plain Transmute and Augmentation both fell
  about 4x while their Greater versions rose. Nothing in the engine changed; this is the market.
  So do not read either direction as a fact about the game, and do not "fix" a frontier that stops
  naming Greater orbs. A frontier with no base-strength step is the DATA talking, not a throttle, and
  the converse is equally true; `pareto.test.ts` pins that base survives on a craft where it earns its
  place, which is the assertion that tells a throttle from a price. Anything downstream that quotes
  these numbers is quoting a snapshot — the shipped sheet now refreshes HOURLY (see Prices).
  **A test had pinned the bug with a false reason attached**: `it('an any-tier target uses only a base
  orb (stronger orbs would reject tiers you accept)')`. The parenthetical is the error — a stronger orb
  raises the ilvl FLOOR, and a higher tier still satisfies "any tier or better". Written from the
  implementation's reasoning rather than the game's, it passed for as long as the bug existed.

- **The budget search screens before it settles, and the asymmetry IS the correctness argument.**
  `searchAlternatives` picks each node's best plan by `P(finish in budget)` over its whole frontier —
  necessary, because the cheapest plan is not automatically the likeliest to land inside a budget. But
  `planCostCdf` costs ~7ms per plan and that ran on **1,447 plans across 200 nodes**: 86% of a
  from-item alternatives run, almost all of it proving that plans LOSE. `bestByBudget` brackets each
  plan on a grid a tenth as fine and settles only the plans that could still win — **3.4-3.7x**, rows
  byte-identical. The skip is exact with no assumption about the grids lining up, because
  `planCostCdf` returns a bracket AROUND the truth at any cell count: `settle(x).lower <= truth(x) <=
  screen(x).upper`. **Prune on the screen's `upper`, never its `lower`** — two bounds that do not
  bracket each other can cut the true winner. That mutation survived every end-to-end test, because on
  real data the screening bracket is a few parts in ten thousand and the wrong comparison picks the
  same plans anyway; the rule was extracted into `bestByBudget` so a test can inject a deliberately
  useless screen. A guarantee that cannot be made to fail on real data has to be tested where it can.

- **A Chaos Orb has strengths, and they were free.** `currencyKey` gated its `_greater`/`_perfect`
  suffix on transmute/augment/regal/exalt and chaos was not on the list, while `chaosProbability` had
  forwarded the ilvl floor to `exaltProbability` since it was written. So a tiered chaos landed at
  better odds and billed at the base price — 33.39ex instead of 2,058ex, a **62x underquote** — and
  `allowsStep` reads the same key, so excluding Perfect Chaos Orbs (a row the UI offers) did nothing.
  Latent until the from-item axis started emitting them, which is why it shipped first and alone.

- **The restart cost model is fiction for a held item.** `planExpectedCost` restarts to the STARTING
  item free on every miss — fair for a white base, false for the Rare in your stash. Since an Annul is
  158.7 ex against an Exalt's 1 ex, it ranks "bury the Annuls behind a 0.1% gate" ~65x cheapest and
  hands back a plan no player would run. `FrontierView`'s `freeRestart={false}` makes a from-item
  panel lead with the likeliest route instead. Do NOT "fix" this in `planExpectedCost` — the
  from-white planner depends on the assumption being true there.

- **Rarity on the Item tab describes the item you HOLD, not the item you want.** The from-item planner
  used to throw "supports Rare items (use the currency check for Magic)" on a Magic start — turning the
  commonest starting point in the game into an error, and inviting the player to misdescribe their item
  to get past it. A Magic item is opened with a **Regal** (converts to Rare while adding one mod) or an
  **Augmentation** (fills the second slot and leaves it Magic), and the openers cover
  augment-then-regal too. The Augmentation is a real cost↔probability trade, not a cheaper Regal: on a
  Magic item holding one prefix it must land a SUFFIX, so it draws from one side's pool where a Regal
  draws from both — likelier, and DEARER for it (0.2699 against 0.1977). TODO 4 claimed the opposite
  ("an Augment would be cheaper") and its pinning test used a two-PREFIX target, which a Magic item
  cannot hold at all — so on that craft the Regal is a GAME RULE and no Augmentation could have helped.
  The gap was real; the example demonstrated something else. Both halves of the copy rule, in one bug. (This bullet used to end "the MDP still models Rare only and
  says so in `reason`" — that was FALSE and stayed for weeks. `markovFromItem` gives a Magic start the
  rungs `['magic','rare']` and no such reason string exists anywhere. `ItemActions` renders whatever
  reason does come back rather than dropping the panel in silence.)

- **A held item's step-route card shows no expected-cost total.** `planExpectedCost` divides a real
  per-run cost by the plan's success chance, and at ~7e-13 that is billions of divine — right, and not
  a budget. `FrontierView`'s `freeRestart={false}` drops `expected` and `expectedAttempts` and shows
  chance-per-attempt plus what one run costs, which still expresses the cost↔probability trade (more
  orb strength = dearer run, likelier landing). Don't reinstate the total "for completeness": it was
  the single most-complained-about number in the app. The from-white path keeps it — a white base
  really is replaceable for free.

- **Once the MDP has answered, the step routes collapse.** Measured on a five-target craft they read
  ~5,000,000x above the true cost, and orb strength (worth 1,116x) would still leave ~68,000x — the
  remainder is the model, not a gap. Orb strength has since been ADDED (2026-09-01, worth up to 322x
  measured on the frontier's best row), so the multiple is smaller; the conclusion is not, because a
  step plan is one fixed sequence naming every mod and can never adapt to what the game hands you.
  `trueCostAnswered` in `ItemActions` is the single predicate for
  both that collapse and the "No true expected cost" card; keep it single, or the panel can end up
  hiding the routes AND explaining their absence at the same time.

- **Neither planner's failure may delete the other's answer, and the guard runs BOTH ways.**
  `markovOrReason` in `solve.ts` turns an MDP throw into a `reason` the panel renders; it exists because
  an unmocked `optimizeItemMarkov` in a test took the whole lab result down. `frontierOrReason` is its
  mirror, added 2026-08-29: the STEP planner throws on shapes it cannot express, and a craft naming only
  an essence mod ("an essence-only mod needs a Magic item first") was taking down a compute the MDP
  answers perfectly well — reachable from the day the model learned to buy an Essence. Neither is a
  blanket catch; both carry the message through. `EngineResult.reason` outranks `FrontierView`'s generic
  "nothing this search tried worked", because a planner that DECLINED and a search that RAN and found
  nothing are different answers — telling the second reader to lower a tier is advice, telling the first
  is a wrong diagnosis. **It outranks the caller's `emptyHint` too** (2026-09-18): every hint a tab
  passes explains a search that RAN, and the Item tab passes one on EVERY render, so while the hint came
  first a declined craft could never say why there. Reported on a Magic Sceptre with two Alloys to add
  — 1,733 div of true expected cost above, and below it "every path scored 0%" plus "a tier gated above
  the item level", neither true. A declined planner gets its own heading and points at the model.

- **The policy route says "aims for X", never "add X".** The MDP chooses the ORB, never the outcome — an
  Exalt is a slam, and phrasing it as an instruction would tell the player to do something the game gives
  them no way to do. `StepChanges` (`src/lib/policyPath.ts`) names the mod on the edge the route follows,
  which since 2026-09-23 is the way most crafts that FINISH go — often not the step's likeliest outcome.
  So it read "most likely lands X" until 2026-11-10, beside odds like "0.6% onward · 91% back" that
  contradicted it; "aims for" stays true at any odds.
- **Every omen a step can take is offered, named and charged** (2026-12-30; `stepOmens.test.ts`). A player saw an Annulment at 1 in 4 in a list where an omen makes it certain. `withOmen` (levers.ts) gave each step at
  most one omen, and for an Annulment that was Light. `annulProbability`, `stepOmenIds` and the true cost all knew the side omens. The same look at every other step found four more: Erasure on a Chaos Orb (left as "phase 1"
  of the ladder plan), a Necromancy omen without a boss omen ("left alone so this change stays one change"), a desecrated modifier's bone without its boss omen, and the Omen of Light missing from its label.
  Each was known to the odds and the prices, and no test could see it, as each test asked about an omen somebody had thought of. The new one plays random crafts at three omen prices and asks: is what is paid named; does every omen of
  `OMEN_GROUP` turn up; does any other omen or strength, read off the step's TYPE, beat the likeliest or the cheapest list. What stays out is listed there with its reason.
  - Greater Exaltation beside a side omen is not offered anywhere: how the two act together is untraced.
- **Ancient bones, catalysts and Abyssal Echoes in the lists** (2026-12-30): three more levers, `ancient` and `echoes` on a bone and `catalyst` on an Exalt. The random crafts then never bought an Ancient bone, and
  that showed the larger gap: a list aimed a bone only at a desecrated modifier, which an Ancient one changes nothing for, while the true cost had always played one for any modifier. A bone shows three and an Exalt gives one.
  - `boneAdds.ts` puts a bone in an Exalt's place, once a route: it leaves the modifier desecrated, so it is no lever. A held item's search (`routeStates.ts`) carries "the bone is still to play" as it carries the fused Exalts.
  - **An Echoes omen is spent only when the three are thrown back**, so a step has a price up front (`stepCost`) and one on average (`averageStepCost`, with `BoneReroll.spent` from `boneOdds`). The chance of finishing within a
    budget needs both ends of each bone, omen spent or not (`attemptBranches`), not the average.
  - Each step's options are worked out once per item, not once per order (`offerOn`, leverDp.ts): without it the lists from white took eight times as long. Its key once left out the side a throwaway is on, and a list lost half its chance.
  - Not offered: catalysts on a throwaway (a side omen makes it certain), and catalysts in *Odds of one orb*.
- **Erasure in the average cost** (`side` on a Chaos Orb, markovActions.ts): not built where one side holds nothing to lose, as it is then the plain orb. Beside Whittling it takes the lowest of its side (a ruling, `ChaosOmen`), built in the
  second pass only where the other side could hold the lowest. The best case (`bestCase`) needs no sided choice: it already names what goes, for less.

## Prices

`data/patches/0.5.0/prices.json`, `tools/refresh/prices.mjs` (its verdict: `priceDepth.mjs`), `packages/optimizer/src/cost.ts`.

- **The player's own prices are laid over the SHEET, never handed to a planner beside it** (2026-12-23, asked for: "if it
  has changed in the last hour, that I can modify it"). `withOwnPrices` (`ownPrices.ts`) runs once at the top of
  `runSolve` and once in `useEngine`, so the worker and the page read one sheet and a step keeps one price. They are
  stored by LISTING (`bone:jawbone`, `mark:iron_greater`), because after `pricesForBase` the key `desecrate` is whichever
  bone the base takes: a price typed on a Wand would have come back on a Body Armour. A `kind: 'method'` request must
  carry them too, or the player's rules are costed on another market than the plan they are compared with. The Exalted
  Orb cannot be typed: it is the unit. Left out of `craftSig`, as a sheet refresh is.
- **Prices is the last fold, open, and its unit is the player's** (2026-12-23, the maintainer's call: "at the bottom after
  the other foldables", "in ex chaos or divs, not just my prices"). `priceUnit.ts` holds the choice for every price of ONE
  orb (the list, the steps, the next move). Costs of a craft stay on `pickUnit`. The market's column converts on the market's
  own rates, never the player's: a Chaos Orb they price higher would otherwise read as under one Chaos Orb.
- **A trade solve now counts what the plan uses** (`SolveRequest.uses`, asked by both gear tabs and Tablets), for the
  Prices list. The count is the cheap read measured in `markovUses.ts`; no plan or cost moves.
- **`updatedAt` is written only with a moved price.** Like `updated`, it is left out of the "nothing moved" comparison:
  compared, it would redeploy the site every hour for a timestamp.

- **The hourly sheet is on the `prices` branch, not on `main`** (2026-12-23). Someone asked why the history is full of price
  commits and why not a proxy to poe.ninja. The count since the bot went hourly: 271 of 365 commits on `main`, though only 4 MB for every
  version of the file. The deploys cost more: each one renamed every asset and left open tabs stale. **Not a proxy**, because the hourly
  job does more than fetch: it compares with the last sheet (thin markets, `holdJumps`, the new-league hold) and runs the whole suite, and
  a proxy would hand a bad quote straight to the planners, which rank by cost.
  - **The bot** (`refresh-prices.yml`, decided by `tools/refresh/liveSheet.mjs`) goes on from the newer of `main`'s sheet and the
    branch's, and publishes a clean sheet as ONE parentless commit, force-pushed. `main` gets a copy on the first run of each UTC day,
    or whenever a held pull request is open (it would otherwise stay open after its hold ended). A held sheet goes to neither; merged by
    hand it wins, because it is newer, and the next run publishes it. That is also how to overrule a bad live sheet.
  - **The site** asks `/live/prices.json`, which `vercel.json` rewrites to GitHub's raw file: same origin, so no CSP change and no
    server code. GitHub limits unauthenticated raw downloads (since 2025-05), so the CDN must hold it: `CDN-Cache-Control`, plus
    `x-vercel-enable-rewrite-caching`, which Vercel needs on projects created before 2026-04-06. A price can take about ten
    minutes to appear (five in GitHub's cache, five in Vercel's).
  - **It can only improve on the shipped copy** (`livePrices.ts`): any failure, another patch's sheet, or an older one leaves the shipped
    prices, at most about a day old. The page waits for it 1.5 s past everything else, never from the start: on a slow line every
    file is late, and a fixed clock would have thrown the live prices away exactly there.
  - **One sheet for the page and the worker.** Each used to fetch its own copy of one hashed file; a file that moves between two fetches
    would price the steps on screen differently from the solve, so the page sends its sheet with every solve (`loadedSheet`).
  - **A new block in the sheet** (as `forgemarks` was) is missing from the live one until the bot's next run after the release: run
    `npm run update-prices` in the same change, so the shipped sheet is the newer one until then.
  - The branch carries a `vercel.json` with `deploymentEnabled: false`: there is no site in it to build.

- **The sheet refreshes ITSELF — daily until 2026-12-11, hourly now (see below).** `.github/workflows/refresh-prices.yml` ran the script at 06:00 UTC, and **merges its own PR** when the data passes BOTH gates; failing either leaves the PR open, titled `REVIEW NEEDED`. The gates are market depth (the script's `DEPTH-VERDICT:` line) and **the whole test suite** run against the new sheet. Hardened 2026-09-08, after a league rollover shipped collapsed Alloy prices through a green guard: it ran `priceResolution` + `costConsistency` only, and those pass on data wrong in ways they were never asked about — `src/lib/alloys.test.ts` catches exactly that and was not in the list. Curating a list only defers the problem to the next test nobody adds to it. Two more silences closed the same day: the league check was an EVENT (`prev.league !== league`), so it fired on the changeover day and then never again because merging that day's PR makes `prev.league` the new league — it is now an AGE (`DEPTH.leagueHoldDays`, 7; hours since 2026-12-11) measured from a `leagueSince` field the sheet records, since poe.ninja's `/leagues` serves no start date; and a refused merge logged a `::warning::` and exited 0, leaving an ordinary-looking unmerged PR and a green job. `deployConfig.test.ts` pins all of it, because nothing else in the suite executes that file. **Pinning its text was not enough**: on 2026-09-11, the first run after that hardening, the PR step died silently between the branch push and `gh pr create` — vitest COLOURS its output whenever `CI` is set, so a `grep '^\s+Tests'` over the log matched nothing and `pipefail` made that fatal. The step now strips escape codes, never lets the body's decoration stop the PR, and traps `ERR` to name the failing line; `deployConfig.test.ts` also EXECUTES that step's script under bash with `git`/`gh` stubbed, against captured coloured output. Vitest turns colours OFF when it detects an AI agent, so a local run will never show this. Depth is **units traded per day = `volumePrimaryValue / primaryValue`**, never the raw volume field — that is denominated in divine, so it ranks liquidity backwards (measured 2026-09-01: raw volume calls plain Transmute the 4th-thinnest currency at 0.42 and the Mirror the deepest market at 48,400; by units it is Transmute 2,548/day and Mirror **7**). Currency and bones are deep, so one going thin-and-moving is abnormal — since 2026-11-18 it keeps its previous price rather than holding the PR (next bullet); essences are not a market at all (median **2** units/day, 72 of 78 lines under 50) and are handled at the SOURCE instead — `priceEssences` ignores any quote under 1 unit/day and infers that price from the same essence's other levels, which is why `caveat` now names ~51 inferred variants rather than ~21. Without that filter the sheet took `essence-of-command` at **+16,567% in a week on zero units traded**.

- **Hourly, and a new league is held one hour, not seven days (2026-12-11, the maintainer's ruling).** The league *Forbidden Rites* ended around 2026-12-08, poe.ninja's `/leagues` then listed only Standard and Hardcore, and the bot — which took `leagues[0]` — followed it to Standard and held PR #91 as `LEAGUE CHANGED`. Four changes, and the reason for each. (1) **Cron `0 * * * *`** (seven requests an hour from one runner; `workflow_dispatch` stays), under `concurrency: refresh-prices` with **`cancel-in-progress: false`**: cancelling would kill a run between its force-push and its merge and leave a clean PR unmerged with no failure to show, so the next run waits instead (GitHub keeps only the newest waiting run). A run with no price change still does nothing — and `prices.mjs` now leaves the file byte-identical when only the `updated` date would change, or the date alone would open a PR every midnight. (2) **Between leagues the sheet is not followed to Standard.** `/leagues` serves only `id` and `name` (checked 2026-12-11), so the test is the name: a league whose every word is a permanent-league word (Standard, Hardcore, HC, SSF, Ruthless, Early Access) is not a challenge league (`challengeLeague`, `priceDepth.mjs`); with none left the script prints `between leagues: no challenge league, sheet unchanged` and exits 0, so no PR. `--league` given explicitly still prices what it names. A league that is *listed before it launches* (its Currency overview has no lines) while the sheet is on another league is likewise left alone; an empty feed for the league the sheet is already on, or for an explicit `--league`, still fails loudly. (3) **The hold is hours** (`DEPTH.leagueHoldHours: 1`, was `leagueHoldDays: 7`) from `leagueSince`, now an ISO timestamp (an older date-only value is still read, as midnight UTC). The 7-day rule's reason stands as history: the first week is when the economy reprices, and the alloy collapse of 2026-09-05 shipped inside it; what replaces the week of hand-reading is the per-line depth rules, the quarter-thin blocker and the whole suite, and the site tells players prices are updated about 8 hours after launch (the maintainer's expectation of when a market has depth — not something the code measures). **The trap:** a held PR never lands on main and each run reads main's sheet, so `leagueSince` would reset every hour and the hold would never end. The workflow therefore fetches the bot's own PR branch `chore/refresh-prices` first and passes its sheet as `--carry-from`; `leagueSinceFor` takes main's own record, else the branch's if it is for the same league, else now. A scheduled run that starts late can make the hold one run longer (0.97 h is still held); it can never make it shorter. (4) **What happens to thin lines on the first runs of a league** is open, below.
- **A line without a price above zero is not listed, and a thin omen keeps its previous price** (2026-12-22, from
  running the script offline against broken feeds). A 0 was written as 0 (free) and a missing price as null, both
  under a clean verdict: `getJson` now drops such lines, so the missing-line rules apply. A thin omen skipped its previous
  price and took `omenQuotes`, which can be the last league's (Abyssal Echoes: 701 ex live, 7.4 ex saved);
  `priceOmens.mjs` keeps the previous price first, like any thin currency. An empty Forgemarks feed keeps the block,
  as a failed one does. A deep line that jumped
  x1000 in an hour was then taken at face value: next bullet.
- **A price that moves more than x10 between two refreshes waits for the next one to agree** (`holdJumps`,
  priceDepth.mjs, 2026-12-22). The sheet keeps the previous price and records the quote in `pendingJumps`; a second
  refresh still over the factor the same way takes the new quote, one that is back in range forgets it. In 190
  hourly sheets no orb, bone, Forgemark or omen ever moved that much, but Essences did 29 times, most of them one
  essence flipping between about 1 ex and 80 ex within hours. Not applied on a league change, where every price is a jump. A
  waiting price counts as a change, so the sheet is always written and the wait always ends.
- **On a league change a thin line takes the NEW league's quote** (2026-12-11, the maintainer's ruling). `keepPreviousIfThin` keeps `prev.prices[key]`, and on the first run of a new league `prev` is the old league's sheet: a thin line would have kept a price from a dead economy, often 5-50x off, while the right market's quote was discarded. Now, while `prev.league !== league`, currency and bones pass no previous prices (`newLeaguePrevious`, priceDepth.mjs), so the thin quote is taken and listed as unbacked, and a thin omen with a live line takes it rather than the old league's `omenQuotes`. The quarter-thin blocker still holds a feed that is thin across the board. Not changed: an essence or omen ABSENT from the new feed still keeps its previous price (dropping it would make it unavailable, or free for essences), and the omen path has no unit test (prices.mjs fetches on import).

- **One thin price no longer holds the refresh (2026-11-18, the maintainer's ruling: poe.ninja is the reference, and a normal day merges by itself).** From 2026-11-10 to 2026-11-18 the bot merged nothing and the live site kept an eight-day-old sheet, held every day by blockers that were never about the feed. (1) *Essence keys with no live quote* — 26, 8, 2, 1, 20 across the week. Those keys already keep their previous value (a deleted one prices the essence at 0), which is correct; but essences are thin every day by nature (median 2 units/day), so some go unlisted on most days, and a blocker that fires on most days is a bot that never merges. It is now reported in the PR body and holds nothing. (2) *One currency or bone thin-and-moving* held ~1,500 good prices hostage to one bad quote. That price now **keeps its previous value**, exactly as a too-thin omen keeps its stored quote, decided in `keepPreviousIfThin` BEFORE the sheet is written — the old code took the thin quote into the sheet and only then held the PR, so a by-hand merge shipped it. A key with no previous price keeps the thin quote and is named, never 0. What still holds the PR (`depthBlockers`, `tools/refresh/priceDepth.mjs`): the first `leagueHoldDays` of a league (since 2026-12-11 the first `leagueHoldHours`, 1), since a league start was handled by hand; 90% of essence lines moving at once; and, new, **more than a quarter of the sheet's 25 currency and bone lines thin-and-moving in one run** (`DEPTH.thinShareToBlock`) — those lines are deep, so that many going thin at once is the feed serving partial or reset volumes, not a market, and every kept price would be a guess. The verdict moved into `priceDepth.mjs` because `prices.mjs` fetches on import; `priceDepth.test.mjs` runs it (each case mutation-checked), where before only `deployConfig.test.ts` pinned its text.

- **`main` went red on 2026-09-10 through the OLD guard.** The bot's #19 ran main's pre-hardening
  workflow (`priceResolution` + `costConsistency` only), and its sheet fails `alternativesFromWhite …
  never starves the swap/drop classes` — best in-budget 0.81 against `> 0.9`. That test pins the SEARCH
  (mutation-checked: skipping the per-edit-class exploration turns it red), so it now reads
  `loadFrozenPrices()`. #19 also LOST all five `rune:*` keys, because main's older `prices.mjs` does not
  read the Runes feed and a missing key prices at 0. Merging it into `beta` therefore took beta's sheet
  and REGENERATED it with the merged script rather than picking a side of generated data. Both halves
  are why the hardened guard matters: under it #19 is held for review, and without the frozen fix every
  hourly price PR would have been.

- **A test that asserts an EXACT cost must read `loadFrozenPrices()`**, not the shipped sheet — `packages/optimizer/src/frozenPrices.ts`, a snapshot of the 2026-08-22 sheet that is never refreshed. Those tests pin the MODEL (lattice reduction is cost-invariant to 15 figures; the unit ladder's output string; how tight the budget bracket is), and a daily refresh made 8 of them fail across 3 files with nothing wrong. The fixture is deliberately the sheet those numbers were DERIVED from: re-freezing a newer one and updating the expectations to match would re-baseline them to whatever came out. Everything else keeps reading what ships, and since 2026-09-08 the refresh workflow runs the WHOLE suite as its guard — so a live-sheet test is the thing standing between a bad feed and `main`, and freezing one silently removes it from that guard. `priceResolution.test.ts` and `costConsistency.test.ts` are the sheet's own contract; `alloys.test.ts` is the one that caught a real collapse.

- `data/patches/0.5.0/prices.json` is **live poe.ninja data**, not hand-authored: currency, Abyss bones (`bones`), and 1288 per-essence `essence:<level>:<modId>` keys. The `caveat` field names exactly what is still inferred (currently 29 untraded essence variants) — `PriceBasisNote` renders it, so keep it a complete sentence.

- **Omens ARE served by poe.ninja, under `type=Ritual`** (found 2026-09-02). The long-standing note here said they had no endpoint, and it was half right: `type=Omens` really does return byte-identical output to an invalid type, and the Omens *page* really is client-rendered with no embedded payload. But omens are RITUAL content in PoE2, and that feed carries 36 of them — every key this sheet uses, plus Whittling — with volume and a sparkline like any other line. Only the name was wrong; the conclusion "hand-transcribe them" stood for months on one untried guess. Independently confirmed against poe2db (11.7 divine vs 11.4 for Whittling). This mattered more than a chore: omens are an ADDITIVE surcharge 20-27x the orb they modify, so a stale omen:orb ratio changes which plans are recommended — measured against the 11-day-old transcription the live feed moved Greater Exaltation **0.20x** and Sinistral Necromancy 1.77x.
  `omenQuotes` survives as a FALLBACK, still in native units and re-converted, for any omen the feed cannot price. The same units/day depth gate applies: 2 of 14 fall back today (the Blackblooded at 23/day, the Sovereign at 7), and the staleness warning is scoped to those rather than fired unconditionally.

- `pricesForBase(prices, base)` resolves the sheet once per solve for the base's bone. Don't thread a base through every step.

- **There is a SECOND sheet, the found sheet, and it is never merged with the first (2026-11-15, TODO 32).** `data/found/prices.json` → `FOUND_PRICES` (`packages/optimizer/src/foundPrices.ts`): a scarcity weight per currency a new player picks up, for starter recipes. It exists because trade prices answer "what would this cost to BUY", and late in a league that is useless to a beginner — a level-12 Quarterstaff with two modifiers read 80–108 ex. It lives outside `data/patches/` so the price bot, which stages only that folder, cannot touch it, and it is a static import, not a fetch. Use it WHOLE: spread over the trade sheet it would inherit that sheet's omens and bones, and `pricesForBase` would re-create `desecrate`. What it leaves out is unavailable by the rule above, not free. The weights are a judgement and the file says so (`estimated: true`, `source`, `caveat`).

- **A found-basis number is not an amount of anything.** A Lab request with `priceBasis: 'found'` (`solve.ts`) runs every planner on the found sheet, restarts at the sheet's base weight, and runs nothing that only means something on a market (no budget search, no replay, no `holdings`). Its result carries `basis.found` and NO exchange rates — `priceBasis()` would otherwise read `currency.chaos` as "1 chaos = 8 ex". The UI shows counts (`markov.uses`, `markov.restarts`) and never passes a found-basis cost through `pickUnit` / `formatCost`; `StarterRecipes.test.tsx` and e2e 2e assert no currency figure reaches the result.

- **`markovUses` counts what a plan uses, exactly.** From the published `RouteTable`, not from a re-solve or a sample: expected visits per attempt on the chain where a start-over state is terminal, scaled by 1/(1−q), solved piece by piece in topological order. Each charge is attributed through `stepPriceParts`, which shares `orbPrice` with `stepCost`, so the bill read line by line cannot disagree with the step's one price. The identity Σ price × count + restart cost × restarts = `expectedCost` is the test (3e-13 on the found sheet). Opt-in on a trade solve (`uses: true`), so trade results are unchanged.

- **`cheapestEssenceLevel` only considers a level the planner may OFFER** (priced, and not excluded by the policy). `stepCost` reads an absent key as 0; before 2026-11-15 an unpriced or excluded level therefore won the comparison as free, the availability gate dropped the action, and the levels still on offer were never tried — no plan at all with Greater Essences excluded on an item level that allows them. A caller that has a policy must pass it.

- **Costs are computed in exalt-equivalents and DISPLAYED on a unit ladder.** `src/lib/currency.ts` is the only place that formats one — there were four formatters and they had already drifted on rounding. `pickUnit` chooses one unit for a whole view from its largest value (a frontier is read by comparing rows, so mixing "9,800 ex" with "300 chaos" defeats it), escalating exalt → chaos → divine only above 10,000, since players think in exalts below that. Rates come from the sheet (`priceBasis().rates`), never hardcoded. The exact exalt figure always stays in a `title`.

- **The optimizer ranks plans BY cost**, so a wrong *relative* price changes the recommendation, not just the total. Omens are 20–27× the orb they modify — an earlier sheet had this inverted and made chaos-heavy routes look cheap.

- **A missing price means UNAVAILABLE, not free (since 2026-11-10, TODO 12d).** `stepCost` still does `prices.currency[key] ?? 0`, so on its own an omitted key would mint a free orb that wins every plan. `stepIsPriced` (`cost.ts`) asks whether the sheet prices the step's orb (an essence may fall back to its level's key, as `stepCost` does) and every omen it spends; `leverOptions` (both step planners) and `createActionSpace`'s `push` (the MDP) drop any step that fails it, which is what finally gates the boss omens. A price of `0` counts as priced — "free on purpose" is a statement the sheet can make. The orb-strength filters in `levers.ts` and `markovActions.ts` stay: they also save building distributions that would be thrown away. Re-landing it needed two things the first attempt found: 17 synthetic fixtures that had relied on unpriced = free now list those keys at 0 (same arithmetic, stated), and a goal state holding two carved mods — in the lattice, unreachable, but drawn as the goal box once the free orbs it had been routed past disappeared — is excluded from `goalKeys` (`markovFromItem.ts`). Measured on the five example crafts and a carved-target Wand against the live sheet: every true cost, bound and route identical to the last digit.

## The app

`src/`.

- **Wanted items: a drop against the player's own list** (2026-12-30, a player's idea; `wantedItems.ts`, `WantedItems.tsx`). The idea came as "a tab with best in slot items". The app has no
  such list: what is best depends on the build, and poe.ninja's builds are closed to third parties. So the player saves theirs (the maintainer's call), in `localStorage` only.
  - **Read like a share link**: every field checked on load, a renamed base carried over, a lost modifier left out, nothing deleted from the browser for it.
  - **One write, one press.** `craftWantedItem` puts the drop and the target in the store together; `craftWanted` (`useItemCraft.ts`) lands them with `flushSync` and then runs the main
    button's own `compute` through a ref, so the request is built from what the fields show. Calling the `compute` of the render before it solved the item that was there.
  - **Closest is by modifiers, not by cost.** A cost is a solve of seconds each. The guide says so.
  - **A drop with a question left on a line can't be planned or saved**: half an item is another item.
  - The list is the last card of the tab, so the main button stays where it was.

- **The planner cannot run inside Google Translate's web proxy — `WorkerBlocked` (2026-12-11).** Sentry,
  Chrome 159 / Windows: `SecurityError: Failed to construct 'Worker': Script at
  'https://poe2htc.com/static/js/engine.worker-CuONO74U.js' cannot be accessed from origin
  'https://poe2htc-com.translate.goog'`, thrown from `spawn` ← `prewarm` ← `useEngine`'s effect. The proxy
  serves the page from Google's origin while the worker script stays on poe2htc.com, and a browser refuses
  a cross-origin worker. Decided against making it run (a blob worker would also need the worker's data
  fetches to cross the proxy — untestable here — and widening CORS on the site is not wanted). Instead
  `engineClient.spawn` catches the construction failure whatever its host, remembers it (`workerBlocked()`),
  `prewarm` returns quietly and `solve` rejects with `WorkerBlocked`; `useEngine` returns `blocked` and
  `EngineLab` shows `WorkerBlockedNotice` above every state, up front. The caught error is the source of
  truth, not the hostname: `translate.goog` only picks the wording (`workerBlocked.ts`). Not sent to Sentry,
  like `AppUpdated`: nothing the app does fixes it, and no breadcrumb was added — the report's URL already
  says where it happened. The built-in browser Translate (same origin) is the supported path
  (`translateGuard.ts`). Tests: `workerBlocked.test.ts`, `WorkerBlockedNotice.test.tsx`.
- **A translated page must not crash on React's next update — `src/lib/translateGuard.ts` (2026-11-26).**
  Chrome and Edge translate by replacing text nodes with `<font>` elements, so React later removes (or
  inserts before) a node that is no longer a child, the DOM throws `NotFoundError`, and the error boundary
  takes the page down. Reported twice from Chinese-reading players: 2026-09-04 (the loading placeholder,
  fixed in that component, `translateSafety.test.tsx`) and 2026-11-25 (opening the step-by-step routes).
  Per-component fixes do not hold, so `main.tsx` installs a guard on `Node.prototype` before React renders:
  such a removal or insertion is skipped with a `console.warn` (a Sentry breadcrumb) instead of thrown.
  Cost: on a translated page a stale translated word can stay until that area renders again. Do not
  remove it, and do not "fix" a translation report by adding `translate="no"`: those players read the
  app through the translation.

- **The Search-effort control must be rendered on every tab that obeys it.** `ItemActions` passed
  `limitsFor(effort)` to the solver while the picker lived inside EngineLab's lab-mode branch, so a
  from-item craft ran under a setting its own tab could not show. It is `SearchEffort.tsx` now, with
  two call sites.

- **A progress report is not free — it is a `postMessage` plus a React re-render.** Value iteration
  reported once per sweep, so a non-converging craft fired ~100,001 messages to describe at most 1001
  distinct permille values; in the browser that turned a 24-second solve into a ten-minute wait while
  node measured 24 seconds. Solvers must emit only when the number the UI would *display* changes
  (`markovSolve.ts`'s `lastPermille`), or stride like `optimizePareto`'s `PROGRESS_REPORTS`. The
  worker adapter deliberately adds no buffering, so this stays the solver's property.

- **An `aria-label` REPLACES a visible label, it does not add to it.** `SearchEffort`'s select read
  "How hard the solver should look before giving up" and contained none of the "Search effort" next to
  it — WCAG 2.5.3 Label in Name, and a concrete break for voice control, where saying the visible
  words matched nothing. The accessible name now leads with them. Found by a Playwright selector that
  should have worked; `accessibility.test.tsx` pins the rule.

- **Trade links are links, never requests** (2026-09-23). `tradeUrl` (`src/lib/tradeLink.ts`) builds a
  pathofexile.com/trade2 search the PLAYER opens; nothing in the app fetches the trade site — GGG's terms
  (§7(c)/(f)) forbid scraping it, and its API takes no cross-origin calls anyway. Stat ids come from
  Exiled Exchange 2's MIT `stats.ndjson` at one pinned commit (`EE2_COMMIT` in
  `tools/refresh/gear_trade_stats.mjs` and `tablet_trade_stats.mjs`), mapped per modifier line into
  `data/trade/gear-stats.json` and `data/tablets/trade-stats.json`. The gear map is a lazy import
  (`loadGearTrade`), downloaded the first time a link is drawn. A single-roll minimum is the tier's own;
  an "Adds # to #" line searches its average, floored.

- **Craft along reads the solved table one move at a time** (2026-09-24, `CraftAlong.tsx`). No new solve:
  `stepFor` → `stepFrom` returns a state, its move and its realized outcomes, built by the SAME reader as
  `routeFrom` (`tableReader`), so a state reads the same in the panel as in the graph — a test holds every
  state of five crafts to that. Spend is Σ `actCost` of the moves picked, which for an Echoes-omened
  Desecration already includes the omen's expected spend, so "spent" is an average per move, not what
  the player paid, and the copy says so. A Desecration's outcomes are the odds of what is KEPT, so the
  panel ranks them by V (the solver keeps the cheapest to finish from), and the route table carries
  `rerollAbove` — the line `keepWeights` rerolls below — because odds that assume a reroll rule are only
  followable with the rule in hand. Sessions are per tab, keyed by the solve request less its effort,
  budget and play-out fields (`craftSig`): the same request builds the same states, so a saved place survives a price
  refresh and the next move is read from the new plan. Every solve now keeps the route table (it used to
  be from-white Lab solves only), and the panel appears wherever the solve is exact. Named "Craft along" because the Item tab
  already calls its fixed sequences "Step-by-step routes".

- **A pasted item is placed by the solve's own classifier, on the main thread** (2026-11-11,
  `markovLocate.ts`). The route table carries `locate` — each position's tier floors and fractured flag,
  the sibling map, the symmetry classes, the locked fractured mods, base and level — so `keyOfItem` can
  rebuild the target list and run `classifyStart` + `encoderFor` exactly as the solve placed its start.
  That is the whole correctness argument, and `markovLocate.test.ts` checks it against the solve itself:
  every `holdings[].key` and the start key, on a plain craft and on interchangeable alternatives. It
  refuses rather than guesses: another base, different locked fractured mods (another craft — TODO 28),
  a key the table does not hold. Craft along's paste needs every line SETTLED (`requireSettled`): the
  Item tab can take an item with a line left off, but here a dropped line is an unseen mod, so the wrong
  state. A jump adds nothing to "spent" — what happened in between was not reported.

- **A ceiling's plan is followable; a floor's is not** (2026-11-11). `markovFromItem` attaches `routes`
  on `bound: 'upper'` too, once `finishesFrom` (markovRoute.ts) has checked on the table itself that
  every state the plan can reach still has a way to a goal. The argument for why it would: phase B
  descends from a proper policy's value, `evaluateClosedForm` writes V only whole, and the plan is
  greedy on that V. It is CHECKED rather than trusted because a closed-form evaluation that hits its
  sweep cap still writes its values, so V can sit a little low. `ceilingRoutes.test.ts` solves the
  attached plan's chain outright and finds it no dearer than the ceiling. A FLOOR (`bound: 'lower'`, a
  held item whose phase A did not settle) gets no table. Every other reader of `routes` already refused a
  bound (`StartFromItem`, `WhatToBuy`, `TabletResult`, `markovBoneFree`'s seed); only Craft along follows
  one, saying so and rendering its costs through `formatBoundedCost`.

- **Each gear tab is a hook plus a few cards** (2026-09-24). `EngineLab` and `ItemActions` had grown to
  1,129 and 1,242 lines, one component each. Their state and handlers moved, as written, into
  `useLabCraft` / `useItemCraft`, and the markup into `LabSetup` / `LabTargets` / `LabResults` and
  `YourItemCard` / `ItemFullPlan` / `ItemResults`. **Where the Lab's hook is CALLED is load-bearing**:
  `EngineLab` never unmounts, so `useLabCraft` runs there and the Plan tab keeps its result while another
  tab is open — state moved into a component drawn only on the Plan tab would be dropped on every switch
  (the Item tab lost its result that way until 2026-12-22, when `useItemCraft` moved up beside it). `useSolveRunner` replaced three copies of the
  run-id guard (Lab, Item, Tablets): without a stamp per run, a superseded solve's `finally` clears
  `computing` while its replacement is still running. `useEngine` replaced three copies of the load.
  Two tests read component SOURCE by file name (`UserGuide.test.tsx`, `responsive.test.tsx`), so moving
  markup between files means updating them.

- **The rework of 2026-12-22, and the three earlier choices it changed.** Measured on a solved three-modifier
  craft before it: the first orb 1,606 px down on a desktop and 2,660 on a phone, about 92 controls and 22
  numbers on screen, 71% of the text styles at 12 px or under, the main button's label at 2.91:1. The layout,
  words and colours are in `ui-design.md`. What it changed on purpose, all the maintainer's call:
  - "Play it out" runs by itself (below: "The play-out runs by itself").
  - "Start from an item you buy instead" folds, its best saving on the closed line. It had been open since
    2026-09-11, when it sat hidden behind the steps; the line now says what opening it is worth.
  - The header's links sit in a menu, Discord and the guide left out of it. They had been one row of chips.

- **An outdated answer is a comparison of requests, not a set of flags** (`outdated` in both craft hooks). The
  fields are turned into the request they would send and compared with the one that was solved, so whatever
  changes an answer marks it and nothing else does. Before, most edits on the Item tab dropped the answer and the
  rest (item level, a target's tier) left it standing unmarked. Search effort is left out: a longer search of the
  same craft is not another craft.

- **The phone bar needs `IntersectionObserver` and stays away without it** (`workbench.tsx`), so a test in jsdom
  never meets a second copy of the main button. `answerFirst` swaps two KEYED boxes: React moves them and keeps
  the setup half in place, so a field being typed in keeps its focus when the first target lands.
- **The step lists and the graph are tabs beside the plan, not folds under it** (2026-12-23, the maintainer: they are
  worth as much as the average cost). The Best plan view is hidden, never unmounted, so Craft along and the spread
  keep their place; the graph is drawn only while it is on screen. The lists' tab shows a chance, never a price: "2.86 ex"
  beside "3,908 ex average" would read as the cheaper craft, and it lands 1 run in 19,240.
- **A button that goes disabled or away takes the keyboard's focus with it** (2026-12-23). A keyboard-only walk lost its
  place after every solve and every Craft along move. `RunButton` (workbench.tsx) is `aria-disabled` while a solve
  runs, never `disabled`, and `CraftAlong` puts the focus on the move it now shows. Only a real browser shows the
  first one: `e2e/features.spec.ts`, "keyboard only".

- **A held item is compared with a white base by itself** (2026-12-26, `compare` in `useStartOver.ts`): a second quiet solve, after the play-out's, of the same modifiers as the Plan tab would ask for them.
  On its own short clock (15 s at most), never counted, replaced by any new solve, silent when it fails. It runs after a slow answer too: those are the items it matters for. It is kept with the very run it was for, so it never stands beside
  another craft's cost. Since 2026-12-27 it is a box above the answer (`KeepOrStart.tsx`), there from the first moment so nothing moves when the second cost lands; a play-out that cut the comparison short asks for it again.
  "Plan it from white" (`openFromWhite` in `useLabCraft.ts`) opens the craft of the ANSWER, not of the fields, sets the Plan tab's Base cost to the one typed in the box, blank included (one typed there for another base would change the cost the button stood beside) and offers
  Undo when it replaced a craft. Its solve is not counted as another wish (`ready`).
  **What a white base costs is asked in the box** (`useStartOver.ts`): a one-modifier Gloves craft is 81 ex with bases free and 796 ex at 5 ex each, so "99% cheaper" could be wrong for the player reading it. The cost
  then holds every base, the first included. A price typed waits for whatever solve is running (`solving` in `engineClient.ts`), on any tab: starting one would cancel it without a word. "Cheaper" is said only where the held cost is exact or a floor: one that is "at most" may still end under it.
  **What follows a quiet solve must not run when another solve cut that one short** (`runQuietly`'s `then`): each tab has its own runner, so its run id does not
  move when another tab starts a solve. The follow-up then cancelled the Tablets solve the player had just started, without a word. The browser tests caught it, not the unit tests.
- **The play-out runs by itself after a quick exact answer** (2026-12-22, `spreadsItself` in `useLabCraft.ts`,
  `runQuietly` in `useSolveRunner.ts`). It re-solves the craft first, so it starts only when the solve took 5 s or
  less, only on an exact cost, and any solve the player starts replaces it. Only `replay` is taken from its answer:
  the plan on screen stays the same object, so nothing typed or opened beside it is reset. Past 5 s the button
  below stays.

- **The risk is asked both ways under the cost, and neither way solves anything** (2026-12-27, `RiskLines.tsx`, `riskChoice.ts`). "To finish 80% of the time, have X ready" and "with X you finish P%
  of the time" are both read off the percentiles the play-out already has. The plan never changes with the pick, and the ⓘ says so. No finish in the sample reads "less than 1%" and every finish "more than 99%":
  a sample cannot say never or always. The share is remembered between visits; the money typed is not, since yesterday's stash would read as today's. The box starts from the Budget, and a Budget changed since then wins (`Purse.over`).

- **"Play it out" is a button there, and it replays the request on screen** (2026-09-24, `CostSpread.tsx`,
  `CraftToSell.tsx`). Every exact gear plan can be played now — the replay learned a Desecration's offer
  (three draws, the cheapest to finish kept, an Echoes reroll once above `rerollAbove` with the omen
  charged only then), Essences, the Perfect Essence and the Omen of Light — but a play-out spends its whole
  4 s clock on any craft past two modifiers and fits a few hundred crafts into it (validation.md), so it
  runs when asked rather than on every solve (since 2026-12-22 it starts by itself after an answer of 5 s or
  less, above; the button is for slower ones). It solves the stored request again (`LabRun` / `ItemRun`:
  the request and what its result describes, which replaced five separate pieces of state) rather than
  the fields as they stand, so the spread always sits beside the numbers it describes — and it does not
  re-key the start panel (`markovRun`), being the same craft. The per-move bill (`spendByMove`) is
  tallied where the replay spends, so on gear it sums to the replay mean exactly; tablets keep
  `spendBreakdown`, whose fill-to-four Exalts are charged at the finish rather than as moves. Craft to
  sell reuses the Tablets tab's verdict, run plan and breakdown (`src/features/profit/`) and counts the
  white base as a tablet craft counts its first tablet. Gear sale prices have their own storage key
  (`gearPrices`), keyed by base + each slot's modifiers at their tiers — exactly what the trade search asks.

- **A position that stands for a permutation class is named by ALL its members (2026-11-15).** The solver
  re-spells interchangeable positions to one canonical state (`permutationClasses` / `encoderFor`,
  markovSymmetry.ts; the classes ride on the route table as `routes.locate.classes`) — flat Fire and flat
  Cold Damage weigh the same on a Bow, so "holds Cold" is stored as "holds Fire". The plan and the paste
  matching were always right; the WORDS named the first member alone, so a player who rolled Cold read
  "Fire Damage" in Craft along. `namerFor` (engineMap.ts) is the one place a canonical state is worded:
  a class reads "X or Y", as a same-family merge already did. Do not word a state from `modId` directly.

- **Starter recipes hand the solve their free slots, and that is what "the others can be anything" IS.**
  `targetsAt` (starterRecipes.ts) returns the two slots and every other slot of the base as `spare`.
  Solved clean, the goal wants zero unwanted modifiers: the plan bins a finished weapon, and the first
  build shipped a card whose sentence the solve contradicted. The one case left to wording is a Magic
  weapon holding both modifiers — not the solve's goal, which is a Rare — and Craft along's
  `holdsEverySlot` exists for exactly that. The basis of the craft on screen is Lab state (`basis`,
  useLabCraft.ts), never saved and never in a share link; Reset, a build-type example and a share link all
  put it back on trade.

- **"Check my method" costs a player's rules over the solve's own states (2026-11-26,
  `packages/optimizer/src/markovMethod.ts`, `CheckMyMethod.tsx`).** A method is rules read top to bottom —
  tests on the item, then a move — and an Otherwise row; it is plain JSON (worker message, localStorage).
  The check rebuilds the Plan-tab solve's lattice from the same request (`methodRequest`), walks the states
  the method reaches, and finds each move among that state's compiled moves: exactly, through a fold alias
  (`pusher` records the dearer spelling of an identical outcome distribution; costed at the player's price),
  or — where the solve offers every Desecration with an Omen of Abyssal Echoes — as that move never thrown
  back. **The stop rule (the maintainer's ruling, 2026-11-26): a move that is not there, or a method that
  cannot finish from a state it reaches, STOPS the check, in one sentence. Never fill in the best move** — a
  check that quietly repaired the method would cost a method nobody wrote. A move that is not there stops
  at the first such state. **A method that never finishes is reported where it LOSES ITS PROGRESS, never
  at the first stuck state** (2026-11-26): when nothing finishes, the first state reached is always the
  start, so a player who took the best plan's rules and changed Rule 4 was told "never finishes from: A
  white base (Rule 1 plays Transmute …)". `stuckIn` names, of the reached states that cannot finish, the
  one with the lowest V* — nearest the finished item — and the rule playing there; every outcome of that
  move is stuck and no nearer, so it is the move the craft never gets past. Measured on the best plan's
  rules with one rule's move changed (to Chaos, Annul, Exalt, a side Exalt, Start over): every stop named
  the changed rule. The same report covers a method that finishes on some paths and is trapped on others
  ("Some crafts never finish"). **"Start from the best plan" writes SHORT rules, on the worker**
  (`methodFromBest`, markovMethodPrefill.ts; `method: 'best'` on the request): one exact rule per state the
  plan reaches was the best plan but read as eight tests on every rule. It is shortened greedily — drop a
  test, merge the junk counts, widen "= n" to "≥ n", remove a rule — each step kept only if at every state
  the method THEN reaches its move is as good as the best (Q* ≤ the best move's) and it finishes, so the
  gap stays zero. That judgement needs the lattice, hence the worker. Two drop orders (counts first, slots
  first) are tried and the shorter kept: the 3-mod frozen-sheet Wand goes from 7 rules / 49 tests to 4 / 10.
  Where two states the plan plays differently read alike to every rule (an Essence twin present while the
  rolled mod below tier blocks the same slot) no rule set is exact (`faithful` false). Since 2026-11-30 such
  a plan is never filled in whole: see "fills in the whole plan only when it is short and exact" below.
  Visits are exact (`markovVisits`), so V^π = Σ visits × cost per play, and "where it costs you" is
  visits(s) × (Q*(s, a_π) − V*(s)): by the performance-difference identity these sum to V^π − V*(start),
  asserted to 1e-9. That needs an exact V*: against a bound the panel shows the method's cost alone.
  **Tests are per SLOT, never per alternative or per junk mod,** because the state cannot tell them apart —
  same-family alternatives share a bit, interchangeable ones keep one spelling (markovSymmetry.ts), junk is
  a count — so a rule naming one alternative would read the same at states the plan treats alike. A
  Desecration's offer is kept as V* keeps it; choosing among offers is not a rule yet. One solve at a
  time: the worker terminates the solve in flight for a new one, and `cancel` stops WHATEVER is in flight,
  so the check is disabled while the Plan tab's solve runs, a Compute during a check simply supersedes it,
  a check is shown only beside the solve it was made for (`markovRun`), and leaving the tab cancels only a
  check still in flight (the runner's `cancel` is a no-op once its own run settled). **An offer's TIES must
  be kept the way the replay keeps them** (2026-11-26). Every state the best plan starts over from is worth
  `restartCost + V(start)` to the bit, so a Desecration's offer routinely holds several outcomes V* values
  exactly alike. The best plan is indifferent among them; a method is not (bone junk → start over, a bone on
  a target → carry on). `keepWeights` split a tie by outcome INDEX (a flagged target before any junk), the
  replay keeps the FIRST tied draw — i.e. in proportion to draw odds — and a method that Annuls around a
  bone read 12,837.6 against a replay of ~10,500 ± 170 on every seed. It was never the Annulment: measured
  per (state, move), every Annul, Exalt and Regal matched the replay; only the Desecrations' kept odds
  differed (from a clean Rare: junk kept 51% in the lattice, 67% on real items). The check now splits a
  tie by draw odds (`keepWeights`' `splitTies`); the value cannot move. The best plan's published odds
  still split by index: its cost cannot depend on a tie, and changing them re-hashes the recorded results
  in `markovSplit.test.ts` / `siblings.test.ts` (costs bit-identical) — the maintainer's call. Regression:
  markovMethod.test.ts, "a method that desecrates … costs what its replay does".

- **A rule can fracture (2027-01-01, `markovMethodLocks.ts`).** A Fracturing Orb, a Forgemark, and the orb between mark and reveal. A rule says what to mark in words the
  state can answer: an unwanted prefix or suffix, the desecrated modifier, what blocks a slot. Two marks without an orb (the essence loop's) stay unnamed.
  - **A lock can leave an item nothing finishes** (the `BRICK`, or a class with no finished item). The solve builds one move there, starting over, so no rule is read: the method
    starts over (`lostFor`) and the result says so (`MethodChecked.lost`). It is not a filled-in move: there is no other.
  - **The solve leaves out a lock that cannot pay** (`lockCeiling`), so on most crafts the orb is not in the lattice at all. The check says why in the player's terms: it costs as
    much as starting over and finishing (`never-pays`, compared with V* + the base), or the solve ran out of time with it (`without-locks`).
  - **What a rule reads**: "fractured" beside "on the item" for a slot, and none / unwanted / wanted for the item. An unwanted modifier that got locked counts as unwanted, as the
    player counts it; before, the count skipped it.
- **"Check my method" answers in seconds on a five-target T1 craft: the shortening is incremental and on a
  clock, and a ceiling without bones is read off its own table (2026-11-26).** A maintainer pressed "Start
  from the best plan" on a white Wand, item level 82, five T1 targets (Chaos Damage, the Spell Damage +
  Mana hybrid, Spell Damage, Cast Speed, Critical Hit Chance for Spells) and the panel sat at "Preparing the
  solver… 23%" past 101 s. Two causes, measured headless through `runSolve` with the requests the UI sends
  (`scripts/method-check.mts`):
  - **The prefill walked every step from scratch.** On the exact best plan (6,557 states; the best plan
    reaches ~3,800) the exact method has 1,255 rules / 11,295 tests, and the shortening tries ~18,000
    steps; each walked every reached state through every rule. It had not finished after six minutes. The
    bar sat still because nothing between the rebuild and the play-out reported. Now a JUDGE keeps which
    rule each state picks and reads a step's effect off it: a state before the rule keeps its pick, a state
    after it moves only where the new tests hold (for a wider rule, found among the reached states every
    new test holds at — one bit set per test over the walk). A step that changes no reached state's move is
    kept without a walk; a changed state whose ancestors on the walk's breadth-first tree all kept their
    moves is still reached, so a move there it may not play rejects the step without a walk (most of the
    ~13,000 rejections); anything else is walked once, picks read in constant time, stopping at the first
    loss. Tests are read off two integers packed per state (`markovMethodReading.ts`). **It keeps exactly
    the steps the full walk kept** — same rules, compared on six crafts and pinned against the old judge
    (`byWalking`, markovMethodPrefill.test.ts) — and it is on a clock (`SHORTEN_MILLIS`, 8 s): every kept
    step is exact, so where the clock runs out the rules so far stand and the panel says they may keep
    tests they do not need (`complete`). The five-target prefill: >6 min → 1.1–1.5 s; a four-target T3
    Wand with bones 13 s → 0.13 s.
  - **A ceiling without bones re-solved the best plan for the whole clock.** At Standard this craft answers
    with the plan WITHOUT Desecration as a ceiling (`withoutBones`, ≤ 22.8M ex on the live sheet of the
    day; Exhaustive settles it exactly at 970,749 ex in 21 s). That table is the craft without bones; the
    check rebuilt the craft with them, found other states, and solved the best plan from nothing on the
    request's 15-s clock — then answered "raise Search effort". The request now says `withoutBones`
    (`methodRequest`), and `checkItemMethod` rebuilds the crafts the solve could have settled on — with or
    without the essence twins, without bones as `markovBoneFreeFirst` built it — keeping the first whose
    states are the table's. The best plan's values are then always read, never solved, when the Plan tab
    gave a table. A Desecration in a method on that craft stops with its own reason ("the best plan above is
    the one without Desecration"), not "your currency I don't have" list. A craft that drops a carved
    target is used only when its slots number as the Plan tab's rows (`sameSlots`).
  - **The panel names the stage** (Rebuilding the craft / Reading the best plan / Shortening the rules /
    Checking your method / Playing your method out — METHOD_SPANS, solve.ts) and the bar only moves forward.
    Cancel terminates the worker (engineClient.ts), so it stops at once; the panel's runner clears and the
    Plan tab's result, held on the main thread, is untouched (CheckMyMethod.test.tsx).

  Medians of three, interleaved, before → after (seconds; the play-out is 2–3 s of its 4-s clock in each):

  | Request | Before | After (rebuild · read · shorten · check · play-out) |
  |---|---|---|
  | Five T1, Standard (ceiling), Start from the best plan | 16.5, "raise Search effort" | 2.7 (0.3 · 0.05 · 0.25 · 0.04 · 2.1), 181 rules, faithful |
  | Five T1, Standard (ceiling), a hand-written method | 16.0, "raise Search effort" | 3.6 (0.3 · 0 · — · 0.02 · 3.1) |
  | Five T1, Exhaustive (exact), Start from the best plan | > 360, never answered | 5.5 (1.2 · 0.3 · 1.5 · 0.1 · 2.2) |
  | Five T1, Exhaustive (exact), a hand-written method | 4.5 | 4.5 |
  | Three T1 (Spell Damage, Cast Speed, Spell Crit), Standard, Start from the best plan | 2.1 | 2.5 |
  | The same, a hand-written method | 2.6 | 3.1 |

  The three-target rows are the play-out's clock either way (single runs spread ~40%). On the exact
  five-target plan the shortened rules were long (457 rules, 2,694 tests) and only in part the best plan
  (+409,617 ex, 42%): many of its states read alike to every rule. That is what rules can say, not the
  speed — settled by the next entry.

- **"Start from the best plan" fills in the whole plan only when it is short and exact; otherwise its first
  moves, unchecked (the maintainer's call, 2026-11-30; `prefillFromBest`, markovMethodFirstMoves.ts).** The
  five-target T1 Wand above filled in ~180 rules at Standard and 457 at Exhaustive, the latter still +42%
  over the best plan — nobody reads or edits that. So the whole plan is filled in, and checked at once, only
  when its shortened rules number at most `RULE_CAP` (20) AND are exact (`faithful`). Otherwise the worker
  writes the plan's FIRST MOVES — at most `FIRST_MOVES_MAX` (6) rules — and does NOT check them: first moves
  alone rarely finish a craft, and an automatic red "never finishes" would read as a verdict on the plan.
  The panel says one sentence (too intricate / cannot be written exactly as rules, then "Here are its first
  moves: add your own rules from there, then press Check my method"); `prefilled.kind` says which case, and
  the result then carries no `method`. A small plan that is only in part the best plan gets first moves
  too: no list of rules says it exactly, so the old "only in part" whole list is gone from the panel.
  **What "first moves" are, as built:** the plan's items in order of its expected visits over a whole craft
  (`markovVisits` on the best plan's own moves, start overs included) — the white base, then the Magic items
  one Transmutation makes, then the first Rare items — taken while their rules, shortened, fit in six; the
  first item that would need a seventh ends the list (an item the rules or Otherwise already play well costs
  nothing). Each starts as an exact rule in the order the plan first meets it and is shortened by the same
  steps as the whole plan (`shorten`), but judged differently, since a partial method cannot finish: at
  EVERY item the best plan reaches where a rule applies, its move must be as good as the best plan's, and
  every chosen item must still be played well — by a rule or by Otherwise. So a rule is never wrong on the
  plan's items however short; what no rule reads falls to Otherwise. Otherwise is the whole plan's (a start
  over where the craft can start over — the plan's own move wherever it gives up, so "Magic with a junk
  modifier" needs no rule). A start over never counts as playing the white base well: with a free base it
  ties the best move and goes nowhere (as in `methodFromBest`). The judge is bitsets over the plan's items;
  the whole step adds milliseconds after the whole-plan shortening it starts from. On the five-target Wand
  at Standard (the ceiling without Desecration, 181 rules over the cap) it gives: Normal → Transmute
  (Greater); Magic with Chaos Damage, no Cast Speed, no Spell Crit, nothing unasked → Augment (Greater);
  Magic with the Spell Damage + Mana hybrid → Regal; Magic with Spell Damage, no Spell Crit → Regal; Magic
  with only Spell Crit, nothing unasked → Augment (Greater); Rare without Chaos Damage, Spell Damage or Cast
  Speed and no unasked prefix → Exalt; Otherwise start over. On the exact plan (Exhaustive, 457 rules, only
  in part) "Magic with only Cast Speed, nothing unasked → Augment (Greater)" replaces the Spell Damage
  Regal, the hybrid's Regal also asks for no Cast Speed and no Spell Crit, and the Rare rule for no Spell Crit
  (`scripts/method-check.mts` prints them; "Start from the best plan" ≈ 2 s either way, unchecked). Tests:
  markovMethodFirstMoves.test.ts (the cap to the rule, through a `ruleCap` option only tests pass; first
  moves right wherever they apply, read without the bitsets; most visited first), the five-mod craft over
  the real cap in markovMethodPrefill.test.ts, methodCheck.test.ts and CheckMyMethod.test.tsx.

## Tablets

`src/features/tablets/`, `src/lib/tablet*.ts`. The tablet DATA — bases, weights, the curated watch list —
is under Data pipeline and what ships.

- **A tablet is solved exactly, with no Search effort to pick** (2026-09-23). Its lattice is a few hundred
  states. Each plan is costed exactly, as everywhere since 2026-12-25 (`markovChain.ts`); before, sweeping alternated forever between two values on a tablet's four
  rarest modifiers (598M ↔ 324M ex).
- **Never an Annulment Orb on a tablet** (the maintainer's call, 2026-09-23): the tab adds `annul` to the
  exclusions on every solve. At ~7 Chaos Orbs apiece it pays only on the rarest pairs with dear plain
  tablets — crafts that lose hundreds of div anyway.
- **Profit = the sale + what sold on the way − what the craft spent, plain tablets included.** The replay
  sells a watched tablet whenever its typed price beats carrying on (`sell`), filling it to four
  modifiers first. `plainBreakEven` is the plain-tablet price at which the solved policy breaks even — a
  linear floor for that policy, not a re-solve per price. The run plan (`planRuns`, profit.ts) resamples the
  replay's cost percentiles — 2,000 runs of up to 500 crafts — and reports the shortest run that ends
  ahead 9 times in 10, with the bankroll it needs.
- **Stand-ins are Magic only: one prefix, or one suffix** (2026-09-23). A Rare with a single modifier is
  too rare to shop for. Each is worth `plain + V(plain) − V(this one)`, read off the same solve
  (`standIns`). On the trade site the filter is one pseudo stat on the OTHER side —
  `pseudo.pseudo_number_of_empty_<other>_mods` at most 1 (`standInFilters`, checked on the site).
- **Every tablet trade link is instant buyout with at least 10 uses left** (`securable` + `FULL_USES`,
  `tradeLink.ts`).
- **The watch list is the curated tiers plus the player's own sets** (`tabletWatch.ts`, per browser, every
  read in try/catch). A curated set can be hidden, never edited. A row shows its tier only — never a
  remembered price, never a person's name.
- **Tablets are priced in chaos by default** (`tabletPrices.ts`) — that is what they trade in. A price
  can be typed in ex, chaos or div, and the shown unit is remembered per browser.
- **Never average sales over every craft** (2026-12-22). `planRuns` gave each craft of a run the mean revenue, so a
  set that sells for 10,000 ex in half the crafts had a run ahead 100% of the time. The replay now returns the
  spread of cost less that craft's own sales (`sales.netPercentiles`), with what it spent beside it for the money
  to have on hand.
- **Bill moves from `spendByMove`, never `movesPerCraft` times the orb's price** (2026-12-22): the count drops the
  omen. A remainder line then swallows the difference in silence, as "41.61 Exalts filling the finished tablet".

- **A missed tablet's price lowers `restartCost`, and nothing else** (`missSells`, 2026-12-24): a start over costs a fresh tablet
  less what the miss fetched, clamped at 0. A watched set sold on the way was not also sold as a miss, so the replay charges
  its replacement in full (`replaceCost`). One price stands for Magic and Rare misses, and the screen says so.

## Deploy, monitoring and security

- **`/guide` is a page of its own, written at build time** (2026-12-23, `src/lib/guide/guideHtml.ts`). In the app the
  guide sits behind `#guide`, and nothing after a `#` is a page to a search engine. The build writes the same parsed
  `USER_GUIDE.md` to `dist/guide/index.html` as plain HTML with no script, so there is one source, no router and
  no rewrite: Vercel serves a folder's `index.html` at its bare path. The header's Guide is a real link to it, because a crawler
  follows links and not buttons; a plain click is still kept in the app, where a running solve survives it. A new page
  of this kind also needs its line in `public/sitemap.xml` and a link from a page that is already indexed.
- **The short pages** (2026-12-23, `docs/pages/*.md`, listed in `src/lib/guide/pages.ts`) go the same way. Two kinds
  of number, kept apart: an orb's price is a token (`{{omens.OmenofLight}}`, `pagePrices.ts`) filled at the build,
  which the price bot triggers, and a missing one reads "no price today" rather than failing the bot's deploy; a
  craft's average cost takes seconds to solve, so it is typed in with its date. `scripts/page-costs.mts` prints those
  costs, the odds and the "Open this craft" links: run it again when prices have moved a lot. A sentence that would
  turn false when a price moves names no price.

- **Work lands on `beta`, production is `main`, and the gap between them is the point** (2026-09-02,
  replacing `revival`). Vercel builds every branch, so `beta` has its own preview URL — which is the
  first deploy anything gets. Before 1.0 there was no such gap: `revival` and `main` were pushed in the
  same breath, so poe2htc.com WAS the first deploy of every change, and "the build is fine but the
  deployed page is not" had nowhere to show up but in front of users.
  The loop: commit to `beta` → push → CI plus the preview build → look at the preview → fast-forward
  `main`. Direct pushes to `main` are still sanctioned despite branch protection, and
  `remote: Bypassed rule violations` is expected output rather than an error — the gate is the preview,
  not a PR.
  **The price copy (hourly from 2026-12-11 to 2026-12-23, daily otherwise) is a deliberate exception and merges straight to `main`.** It is data, not
  code; it is guarded by the whole test suite plus a market-depth check running in its own job
  before it merges; and routing it through `beta` would mean prices never reach players without a human, which is
  exactly what "automatic without me doing nothing" ruled out. The consequence to remember: after the
  bot merges, `main` is AHEAD of `beta`, and the next `beta`→`main` push is rejected as a
  non-fast-forward. Merge `main` into `beta` then — never force, which is blocked separately anyway.
  `revival` and a stale `test` branch were deleted at 1.0; both were byte-identical to `main` with zero
  unique commits. `C` (abandoned C/WASM engine, 29 unique commits) and `static` (37 unique commits from
  April 2026) still hold history that is on no other branch — do not delete either without asking.

- **EVERY PRICE COPY ON `main` IS A DEPLOY, so an open tab goes stale** (daily again since 2026-12-23, see Prices; what follows was
  written 2026-09-18 and is still how it fails, only less often; hourly from
  2026-12-11 — a deploy happens only in an hour when a price moved, so *up to* hourly). All assets are
  content-hashed; `refresh-prices.yml` (cron `0 * * * *`) rewrites `prices.json`, which renames it AND
  every chunk that names it — the entry and the solver worker included. Vercel's new deployment serves
  none of the old names; a missing file is the plain-text 404 "The page could not be found". So a tab
  opened before a refresh that fetches anything lazily afterwards gets a 404 — an hour is now enough to
  go stale, so players see the Reload notice (`AppUpdatedNotice`) more often than the daily bot did.
  Nothing here assumed a daily cadence (re-read 2026-12-11): `servesNewerBuild` asks whether the live
  `index.html` still loads this tab's entry script, with no clock in it, and `failureOf` runs it first. Three consequences are
  load-bearing: (1) the worker calls `loadPatchData()` at module load, not on its first message, so its
  data arrives while page and files are one build — the reported failure (`Unexpected token 'T', "The
  page c"...`, a tab opened 00:10, first Compute 07:26) was exactly that gap; (2) a Cancel respawns the
  worker from its hashed URL, which 404s on a stale tab, so `onerror` DROPS a worker that fails while
  idle — keeping it made every later solve post into a dead worker and spin forever; (3) worker failures
  go through `failureOf`, which asks `servesNewerBuild` (does the live `index.html` still load this
  tab's hashed entry?) before reporting — a yes is `AppUpdated`, shown as a Reload notice and NOT sent to
  Sentry, where it would otherwise arrive as often as hourly as a "solver crash". Any new lazy fetch or chunk is
  subject to the same skew; route its failure through the same check.

- **`vercel.json` holds the cache headers, and JSON has no comments.** `/static/*` is content-hashed by Vite so it is cached `immutable` for a year; `/` is not hashed (it is how a new deploy is discovered) so it is `max-age=0, must-revalidate`. Getting those backwards either re-downloads the whole patch payload every visit or pins users to a stale build. Vercel's schema **rejects unknown properties** — a `"//"` key added to explain each rule failed the build outright ("headers[0] should NOT have additional property //"), so the headers never shipped. Explanations go here; `src/lib/deployConfig.test.ts` enforces the schema locally so the next mistake fails in the suite rather than in a deploy.

- **The CSP is a real response header in `vercel.json`, never a `<meta>` tag.** A meta CSP silently
  ignores `frame-ancestors`, and being part of the document it applies in dev too — which is why the
  old one had to allow `ws://localhost:*` for Vite HMR and shipped those allowances to production.
  `src/lib/deployConfig.test.ts` pins the header and fails if a meta tag reappears to shadow it.
  `'unsafe-inline'` stays in `script-src` deliberately: `preloadPatchData` injects an inline script
  whose content changes with every data refresh, so a hash would need regenerating each time. The app
  has no XSS sink for it to matter — no `innerHTML`, no `eval`, no `dangerouslySetInnerHTML`.
  **`worker-src 'self'` is explicit, not load-bearing** — measured 2026-09-02: deleting it breaks
  nothing, because `worker-src` falls back through `child-src` to `script-src 'self'`. Keep it (an
  explicit directive is the right documentation of intent), but a mutation test that deletes it proves
  nothing. Use `worker-src 'none'` — that genuinely forbids the solver and takes four of the five
  browser smoke tests down with it.

- **A share link is untrusted input, and `parsed as Wire` is a cast, not a check.** `?s=` is the app's
  only attack surface — a public URL any stranger can craft. Two failure modes, and they need
  different defences. A bad SHAPE throws inside the decoder, so `decodeWorkspace`'s try/catch converts
  it to the documented `null` (before that guard existed, one malformed link white-screened the app).
  A wrong TYPE does not throw there at all: it decodes cleanly and escapes into app state, where
  `budget.trim()` throws on Compute. `clampLevel` fixed `lv` and missed `bg`/`bc` two lines below it,
  which is why the decoder now reads `WireIn` — the same shape with the escaping leaves typed
  `unknown`, so the compiler refuses to pass one through unvalidated. `Wire` stays strict; it is the
  encoder's contract. Add a field to the wire and it needs a `clamp*`, or it will not build.

- **Sentry is OFF unless `VITE_SENTRY_DSN` is set at BUILD time, and it loads lazily when it is.**
  Vite inlines `import.meta.env.*` as a literal, so with the variable unset the init in
  `src/lib/sentry.ts` is provably dead and Rollup deletes it — the build succeeds, the site works, and
  no error reaches anybody. That shipped undetected; `warnIfUnmonitored` in `vite.config.ts` now says
  so in the build log. The SDK is a DYNAMIC import because a static one takes the entry chunk from
  111 kB gzip to 202 kB (+82%), which would undo the startup work `preloadPatchData` exists to do —
  errors thrown before the chunk lands are queued and flushed. `ErrorBoundary` is ours, not
  `Sentry.ErrorBoundary`, precisely because that component forced the SDK into the entry bundle.
  Vercel Analytics is unconditional and same-origin (`/_vercel/insights`), so it needs no CSP entry.
  **Source maps ship publicly** (`build.sourcemap: true`) — ~2.2 MB of deploy, zero page weight (a
  browser fetches a `.map` only with devtools open), and fine because the repo is public and AGPL; a
  private repo would want `'hidden'` plus `@sentry/vite-plugin` and a `SENTRY_AUTH_TOKEN`, which
  unlike a DSN IS a real secret. **Worker errors report from the MAIN thread.** The solver's worker
  carries no SDK — 158 kB gzip on a thread built to stay light and respawned on every cancel — so it
  sends `message` + `stack` across the error channel it already had, and `engineClient` calls
  `reportError` tagged `origin: worker-solve` / `worker-fatal`. Without that the hardest code in the
  app reported nothing and a crash was just a progress bar that stopped. **Tags must be
  `captureException`'s SECOND ARGUMENT** — hanging them off the Error type-checks, runs, reports, and
  silently drops them; `sentry.test.ts` mutation-pins that, the queue's copy of it, and the queue cap.

- **`api/craft.ts` counts which crafts are looked for** (2026-12-24, the maintainer's wish: to know what to improve).
  `useSolveRunner` is the one place every search passes, and it knows a solve the player asked for from the ones the
  page runs by itself, so the hook is there: a tab passes `countAs`, and `runQuietly` never counts. The note leaves
  after the answer and every failure is silent. **Totals, not a log**: one Redis hash a day, one field a total, so there is no
  record of a player to leak, ask for or delete. A visit counts a craft once, on its FIRST ending: solving it again harder
  does not turn a "ran out" into a "solved". A craft another replaced before it ended is not counted; one the player cancels is.
  - **One switch, `VITE_CRAFT_COUNTS`, for both ends**: Vite inlines it in the page, the function reads it at run time.
    Unset, the page sends nothing, so an off site costs no function calls. Vercel can pause a free project that goes over
    its calls, and this route is the one a crowd reaches: hence once a craft a visit, and a page that stops asking
    after the first refusal.
  - **No SDK and no import between functions**: the store is two headers and a JSON body over REST, and a relative import
    in `api/` depends on how Vercel compiles each file. So the ranges and the outcome names exist twice, pinned by
    `craftFunction.test.ts`. That test is not in `api/` because Vercel builds every file there.
  - **They are read as a page on the maintainer's own disk** (`npm run craft-counts`, `craftCountsPage.ts`, 2026-12-25), not at an
    address of the site: that would need a login to keep it private. The page has no script and a policy that forbids any request,
    because its rows come from a route anybody can post to. The totals of full days are kept beside it, past the store's 90 days.
  - **`ask:tab:base:band:outcome:cost:time:craft` holds a whole craft in one total** (2026-12-25). The first day kept its base,
    modifiers and craft in separate ones, which could say that a fifth of crafts are slow and that Bows are popular, never that
    Bows are the slow ones. One field is also five commands a craft at the store instead of about ten, and its free plan counts
    commands (500K a month; Vercel's free plan pauses a site past 1M function calls). `readTotals` still reads the first day's fields.
  - **What is wanted together is the point of the page** (the maintainer, 2026-12-25). A combination is its modifiers' words on a
    kind of item (`craftCountsCombos.ts`), without tier, source or base: with them, nearly every craft is the only one of its kind.
    *What combinations share* lists groups held by several combinations, the longest where a shorter one is in the same crafts.
  - **Latest crafts, by day, each with a link** (`latestView`, `craftCountsLinks.ts`, 2026-12-25). The day is as fine as it goes: no time
    of day is kept (`docs/SECURITY.md` and the guide say what is), so the crafts of one day are in no order of time. A link is the site's own share link
    (`encodeWorkspace`), at the top item level of the band, with the runes the modifiers cannot do without. An item somebody held opens on *I have an item* (before 2026-12-27 its
    modifiers were not counted: those open from scratch), and a tablet opens the Tablets tab alone: a share link carries no tablet.
  - **An item already held is counted with its craft** (2026-12-27, the maintainer's wish: to solve those crafts again). It follows the craft in the same
    field, after a "~", so a craft still costs five commands: `…:Mana@3~r~Life@2f+Fire@1d` is a Rare with a fractured Life and a Fire from a bone. **Never its name, its rolls or
    its text**: tiers leave many items alike, where the exact rolls would find one on trade, and its owner. A visit counts a craft once whatever
    is on the item, or *Craft along* with a paste after each orb would count a craft per orb. A share link does not say a bone placed a modifier, so the page says it in words.
    A paste the app cannot read never reaches the counts, so *Report this item* (`ReportItem.tsx`) sends that text to the feedback inbox, shown first, on Send only.
  - **Parts of the site used** (`countUse`): ten names, each once a visit, in one note sent when the page is hidden, so a visit costs
    one call however much it does. A new one goes in both `USES` lists and in the guide's FAQ, which says how many there are.
  - **The page concludes only what the count carries** (`findingsOf`, `craftCountsStats.ts`): nothing under 30 crafts, nothing of
    one base under 10, and "worse than the others" or "more than before" only past what chance does 95 times in 100. The days
    before are compared only when they were counted from start to end. The figures themselves are always drawn.
  - **The server cannot tell a real modifier from an invented one** (the data would have to ship with it), so the
    report drops what the data does not know, and a day holds at most `MAX_FIELDS` different totals: past it, only the
    fixed few are added to, and the database cannot be filled.
  - Beta writes under its own key (`crafts:beta:…`).
- **`api/feedback.ts` was the site's first server function ("Rate the app" and, since 2026-09-24, "What do
  you want next?" — `topic: 'next'`, words only, tagged apart; the two panels share `feedbackForm.tsx`
  for the route, bot check, honeypot and refusals), and its order is the
  security.** A static page cannot tell a person from a script, so the page never talks to the inbox:
  it posts to `/api/feedback`, which runs **Vercel BotID (Basic, free, invisible) FIRST**, before the
  body is read, then checks the inbox is configured, a strict body (1–5 stars and/or ≤ 1,000
  characters; control and direction-flipping characters dropped), a hidden honeypot field (answered
  "ok", kept nowhere), and a per-address limit that is per-instance and best effort. **The inbox is a
  SEPARATE Sentry project** whose DSN is `FEEDBACK_SENTRY_DSN`, a server-only secret — never a `VITE_`
  variable. The app's own DSN is public by design, so forwarding there would let a bot skip every
  check by posting to Sentry directly. The function builds the `feedback` envelope itself rather than
  carrying an SDK, and forwards nothing identifying (the envelope test pins that). Unset, it answers
  503 and the panel points at Discord. **BotID needs the project's OIDC option on**: `checkBotId()`
  THROWS without the token, which the function turns into 503 `check-unavailable` rather than a crash.
  BotID only verifies in production (locally it always answers "human") and its `vercel.json`
  rewrites apply only in production, so the real check is observable only on the live site — curl
  must get 403, the panel in a real browser must get past it. The rewrite paths are fixed by the
  `botid` package; `deployConfig.test.ts` reads them from the installed client. **Basic only**: Deep
  Analysis loads a script that frames the proxy path, which the site's `frame-ancestors 'none'`
  forbids — enabling it needs a CSP change first. The client (`botid/client/core`) is a dynamic
  import started when the panel OPENS, and it patches `window.fetch` for that one route only.

- **Five browser tests exist, and they are the only ones that run in a browser.** `e2e/smoke.spec.ts`
  under Playwright/Chromium, in CI after Build. Cold load with zero console errors, a Lab compute, an
  Item compute, a share-link round trip in a fresh context, and a 390x844 mobile pass asserting no
  horizontal overflow. **They never assert a cost VALUE** — those move with the hourly price sheet and
  with every solver change, and a smoke test that pinned one would fail for reasons that are not
  defects. They assert a number APPEARS. Correctness of the number is the unit suite's job.
  They run against `dist/` served by `e2e/serve-dist.mjs`, **never `vite preview`**, which does not
  read `vercel.json` and therefore serves no CSP at all — a suite behind it would pass on exactly the
  deploy that breaks. The server READS the headers from `vercel.json` so the two cannot drift, 404s a
  missing file rather than SPA-falling-back to `index.html` (the fallback served HTML for a missing
  `.js` and Chromium's MIME refusal then broke the no-console-errors test), and stubs
  `/_vercel/insights/*`, which the Vercel platform serves and a local `dist/` has not — filtering that
  error out in the test instead would have started an exception list, which is where a real error
  eventually hides.

- **One `overrides` entry in `package.json`, and when to delete it** (2026-11-15). `npm audit` listed 16
  findings, all in build and test tooling (`npm audit --omit=dev` was 0 before and after). Fifteen went
  with in-range updates: Vite 7.3.8, Vitest 4.1.12, ESLint 10.15 and what they pull in. The last was
  `minimatch` 10.x (GHSA-g3hv-75wg-m249), which `@typescript-eslint/typescript-estree` 8.72.2 — the
  latest stable — still asks for as `^10.2.2`; its own next version asks for `^11.0.1`. The override
  gives it that one release early, scoped to that package so nothing else is forced. **Remove it once
  `typescript-eslint` 8.73 or later is installed**, then check `npm ls minimatch` shows no 10.x.
  An override does not rewrite an entry already in the lockfile: the nested 10.2.6 had to be deleted
  from `package-lock.json` by hand before `npm install` resolved it again. Major upgrades (Vite 8,
  Vitest 5, Tailwind 4, TypeScript 7) were left out on purpose; each is its own piece of work.

## Testing and measuring

- Unit tests per currency rule on tiny synthetic pools (3–5 fake mods) with hand-computed expected probabilities.

- **`ruleOracle.test.ts` is a second reading of the rules** (2026-12-21). `ruleOracleRules.ts` reads the raw
  JSON and calls nothing from `probability.ts`, `pool.ts` or `item.ts`; the test compares every odds of every
  currency on seeded-random items across all bases, and checks each move leaves a legal item. The replay cannot
  do this job: it shares the engine's pool code, so a wrong rule passes both sides. Five bugs fell out of its
  first run. `ORACLE_ITEMS` and `ORACLE_SEED` widen it. A new rule goes in both files, from its source each time,
  never copied from one to the other.

- **Random crafts, every night** (2026-12-23, `src/test/randomCrafts.ts`, `scripts/random-crafts.mts`,
  `random-crafts.yml`). Every other test asks about a craft somebody chose; the bone bug sat in a Staff nobody had,
  with the whole suite green. The night draws 300 crafts from the shipped data (white bases and held items, a fractured
  modifier, Essences, a free slot, a base cost, ending Magic), solves each as the site does, plays the plan and
  compares. The seed is the date, so a flagged craft can be played again on the same commit.
  - **It draws from what the TABS list, not from one list** (2026-12-31). One wanted modifier in ten was meant to be crafted, drawn from `listMods`, which has no Perfect Essence and no Alloy: the draw found nothing and
    fell back on a rolled one, for eight days, in silence. Desecrated ones were never drawn at all. Now one in ten wanted is crafted, one in ten desecrated, a held item can carry a desecrated one nobody asked for, and
    each base has its own number of places. The test asks which kinds came up, by tab: **a draw that can fall back needs one.**
  - **Two plays, judged on the second.** A gap past 3% and 3 standard errors, or a play too rough to say anything
    (standard error over 1.5% of the cost), earns a longer play on other dice. It is reported past 4.5% and 4 standard
    errors. Counting the first play would lean the verdict its way: it is what drew attention to the craft.
  - **Where the line sits is measured.** The first one was 6%, and it let the bone bug through: on the code from before
    that fix, one random craft of 63 (a held Wand) was +5.0%, six standard errors out. Today that Wand is +0.9%, and
    no craft of 85 was past 2.5%. The solver's own averages cost 1 to 4% on hard crafts, so a line under 4% would be red
    every night.
  - **Half are held items**, with more targets and a one-minute clock. A wrong odd is paid on every loop of an item that
    cannot be restarted, and hardly shows from white. **A quiet night is no proof**: one craft in 63 is rare, and new
    seeds every night are the point.
  - **What it cannot see**: a wrong game rule. The replay shares the engine's pool code, so both sides agree on it
    (`ruleOracle.test.ts` is the check for that). It also skips crafts with no plan, out of time or too long to play,
    and fails if fewer than a third could be compared, so a night that proves nothing is not green.
  - ***Check my method* too, since 2027-01-01** (`src/test/randomMethods.ts`), on the crafts from white, the only ones that have it. The best plan is written as rules, then six altered ones: a detail left out of one of its
    moves, or a random rule put in. Each is compared with the right best plan, costs no less, has rows that add up to the gap, and plays at its cost. An impossible move is no fault, except in the best plan's own rules.
  - **A check is tried on the bug it is written for.** That one was the missing catalyst loss. Put back, it got past 48 altered methods on 15 Ring and Amulet crafts: a rule seldom plays a plain Exalt exactly where the best plan
    uses a catalyst. What finds it is asking for the cause: no two different moves of a plan share a name (`sharedName`, on every craft). It costs nothing, and was red on two such crafts of nine.
  - It is no part of a push's checks: it takes minutes, and what it finds was wrong before that push. A scheduled
    workflow runs only from `main`.

- **CI in parallel** (2026-12-23). The unit tests were 334 s of a 7.5-minute run, so they run in four parts by file
  (`--shard`) beside the rest. The job named "Type-check, test, build" only waits for the others: that name is the one
  `main`'s rules may ask for, and it needs `always()` because GitHub counts a skipped check as passed.
  `deployConfig.test.ts` pins that the parts add up. The price bot still runs the whole suite in one go.

- Optimizer self-check: 100k MC runs of recommended plan match analytic success % / cost within tolerance.

- Cross-validate vs craftofexile.com/?game=poe2; log divergences in `docs/validation.md`.

- **Mutation-check a regression test**: revert the fix and confirm the test actually fails. A tab-switch test once passed against the wrong component because `EngineLab` never unmounts — only `ItemActions` does.

- React tests that assert on a mock in the same tick as a click are flaky by construction (green on a laptop, red in CI). Use `waitFor`, and keep the deliberate small delay in the test shims that makes the race deterministic.

- **`markovReplay.ts` checks the ABSTRACTION** (2026-09-21), which `policy-vs-mc` cannot: that one
  samples the solver's own edges, so it agrees with V by construction on anything the lattice gets
  wrong. The replay plays the policy on CONCRETE items — real mods at real tiers, the game's family
  exclusion — and classifies each item as a held one is (`classifyStart`). Where every pool mod is a
  target or a sibling (no junk to mis-model) it must match V within sampling error; that is how the
  sibling fix is tested. It declines, never guesses, on a Desecration, an Essence or an Omen of Light.

- **`scripts/policy-vs-mc.mts` checks the SOLVE, not the pools.** It walks `markovFromItem`'s own
  policy graph, samples its edges and averages real spend; mean → V, so a persistent gap is a defect
  in value iteration, self-loop handling or policy extraction — none of which the hand-computed unit
  tests exercise at the scale of a real craft. **Read the SIGN COUNT across seeds, never the z from
  one.** The cost distribution is heavy-tailed, and for heavy tails the sample variance understates
  the true variance, so the SE comes out too small and |z| is inflated; a bias keeps its sign across
  independent seeds and noise does not. As of 2026-09-09 the heavy-tail explanation is CONFIRMED —
  SD/mean is about 1.0 on every item, the worst single run is 5-9x V, and every item flips sign
  across 6 seeds — so those z values were inflated. **One item stays open**: Pain Collar came out
  -1.33% over 6 seeds against -1.29% on an independent 50,000-run pass, same sign and magnitude,
  which this sample size (about +/-1.6% on the mean of means) cannot separate from zero. Suggestive,
  not evidence. docs/validation.md carries the two ways to settle it; do not record it as a pass
  before one of them is done.

- **No test may fail because the MARKET moved (2026-11-18).** The price bot runs the whole suite
  against each run's poe.ninja sheet and holds the update on any failure, so a test asserting a market
  fact on the live sheet keeps stale prices on the site in an hour when nothing is broken. It happened on
  2026-11-13 (the Alloys' max/min spread fell to 16.4 against `> 20`) and again on the 2026-11-18 sheet
  (Chaos 66 → 42 ex): a tablet's rarest four settled under the usual solve, and a Magic tablet's worth
  left a band drawn around one day's ratio. The maintainer's ruling: poe.ninja is the reference, and
  only a sheet that is actually BROKEN — a price missing, zero, collapsed onto one value — may fail a
  test. Three pieces hold it:
  - a test that pins a price-derived number reads `loadFrozenPrices()`;
  - every test file that still reads the live sheet is listed with its reason in
    `src/test/liveSheetReaders.test.ts` — the sheet is its SUBJECT, or it is PRICE-INDEPENDENT — and
    that test fails on a reader nobody listed. Its detector (`src/test/liveSheet.ts`) reads source with
    comments stripped, follows local imports into helpers, and counts any `loadPrices` argument it
    cannot resolve to the frozen fixture or the `0.5` anchor as live: a false flag costs one line, a
    missed reader a red bot;
  - `scripts/market-sweep.mts` proves the second kind. It runs exactly those files against every sheet
    `main` has shipped, any sheet passed with `--sheet` (the bot's held one), and four synthetic markets
    (×0.3, ×3, two seeded per-key ×0.5–2 shuffles), each in a temporary copy of the tree so nothing in
    `data/patches/` is touched. Every failure is re-run alone (load is not the market), and on a sheet
    that predates a key today's has, re-run again with that key filled in: passing then is "older
    shape", never gating. It ends `GATE PASSED` only if nothing fails on the last 60 days, the extra
    sheets or the synthetics. About 40 minutes on 16 cores for ~70 sheets, most of it `solve.test.ts`;
    `--only <file>` sweeps one file in a minute.

  Run the sweep before adding a file to the allowlist and after restating a live-sheet test, and
  mutation-check the restatement: "holds at any price" must still mean "fails on the defect". A uniform
  ×0.3 or ×3 is not a no-op — a test's own typed prices (a tablet's `baseCost`) stay put while the orbs
  move, so both failed the old Magic-tablet band as the 2026-11-18 sheet did. And the market is more
  than prices: a literal league name in `TabletsTab.test.tsx` failed every sheet from before the
  2026-09-05 rollover, and would have held the bot on the next one — it now reads the sheet's league.

- **Measure these solves interleaved, and take medians.** Single runs have a **~40% spread**: unchanged
  code has been timed at 103.8s and 145.6s for identical work. Two opposite conclusions about sweep
  ordering were drawn from single runs before the method was fixed — see docs/validation.md, which also
  records the ordering itself as a measured NEGATIVE result (most transitions are bricks, so information
  does not flow purely backward from the goal, and goal-first ordering buys nothing).

- **An MDP invariant test can pass by ACCIDENT of the policy's route.** `never finishes on an item holding two carved mods` (markovEssenceDesecrate.test.ts) iterates `r.nodes` — the states the POLICY visits — not the lattice. On 2026-09-02 a change that merely removed some free actions re-routed the policy and a two-carved goal state (`3:0:0:0:0:2`) appeared, having been in the lattice all along. So that test guards a path, not a state space. Before trusting it, or any `r.nodes` sweep, ask whether the property is enforced by `goalKeys` / the action space or merely unvisited. See TODO 12d.
