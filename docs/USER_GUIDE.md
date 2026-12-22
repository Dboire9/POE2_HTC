# User Guide — POE2 How To Craft

This guide covers the app as it runs at **[poe2htc.com](https://poe2htc.com)**. It explains every panel,
what each number means, and — just as importantly — what each number *doesn't* mean.

If you want the maths rather than the buttons, read [ALGORITHM.md](ALGORITHM.md) instead. This guide and
that one are meant to agree; if they ever don't, ALGORITHM.md is the one that's right.

## Table of Contents

- [Getting started](#getting-started)
- [Your first weapon](#your-first-weapon)
- [The tabs](#the-tabs)
- [Plan from scratch](#plan-from-scratch)
  - [1. Pick a base and item level](#1-pick-a-base-and-item-level)
  - [2. Choose the mods you want](#2-choose-the-mods-you-want)
  - [3. Tiers, alternatives, free slots and pins](#3-tiers-alternatives-free-slots-and-pins)
  - [4. Find plans](#4-find-plans)
- [Reading the results](#reading-the-results)
  - [Your options — the plan cards](#your-options--the-plan-cards)
  - [True expected cost — and why it's lower](#true-expected-cost--and-why-its-lower)
  - [The bound markers: "≥ x" and "≤ x"](#the-bound-markers--x-and--x)
  - [The policy graph](#the-policy-graph)
  - [Craft along](#craft-along)
  - [What a craft can cost](#what-a-craft-can-cost)
  - [Craft to sell](#craft-to-sell)
  - [Check my method](#check-my-method)
  - [Start from an item you buy instead](#start-from-an-item-you-buy-instead)
- [I have an item](#i-have-an-item)
  - [Quick currency check](#quick-currency-check)
  - [Full plan to a target](#full-plan-to-a-target)
  - [Why the cards carry no total](#why-the-cards-carry-no-total)
- [Budget mode](#budget-mode)
- [Search effort](#search-effort)
- [Currency I don't have](#currency-i-dont-have)
- [Sharing a workspace](#sharing-a-workspace)
- [Tablets](#tablets)
- [Where the numbers come from](#where-the-numbers-come-from)
- [Troubleshooting](#troubleshooting)
- [PoE2 crafting, briefly](#poe2-crafting-briefly)
- [FAQ](#faq)
- [Glossary](#glossary)
- [Getting help](#getting-help)

---

## Getting started

Open **[poe2htc.com](https://poe2htc.com)**. That's it — there is nothing to download and no account.
The whole engine is JavaScript running in your browser; nothing you type leaves your machine, except a
rating or a "What next?" message you choose to send (see [Getting help](#getting-help)).

Not sure where to start? The **Plan from scratch** tab opens with **New here? Start with a ready craft**
at the top, above the base and modifier pickers. It opens on **Starter**: a first weapon made from currency you find, with no trading — see
[Your first weapon](#your-first-weapon). The other chips hold 15 ready crafts, filed by build type —
**Caster**, **Attack**, **Minion**, **Defence**. Each is cut from an item a real build wore (gear read
on 2026-09-16) and says which class: "From an Invoker build". One click loads a
craft and solves it, so you see what the app answers before you pick your own modifiers. Already know
the planner? **Hide** folds the card to one line, **Crafts to try**, and it stays folded on your next
visit in this browser; click that line to open it again. The card also steps aside by itself once your
craft has a modifier.

The first load pulls the modifier data for patch 1.0.0 — about 1.7 MB, and about 130 kB over the wire
once compressed (measured 2026-12-13). After that the page works offline.

Running it yourself instead? `npm run dev` serves it at `http://localhost:5173` — see
[DEVELOPMENT.md](DEVELOPMENT.md).

---

## Your first weapon

New to crafting? The **Starter** chip on the ready-crafts card at the top of the Plan tab makes a first weapon from what you pick
up while you play. You buy nothing.

1. Find a white (Normal) base of the weapon you use.
2. Type its item level in **Item level of your base**.
3. Pick your weapon under **Your weapon**. Its recipes show below.
4. Pick a recipe. The app loads it and works out the plan.

**A recipe is two modifiers.** The weapon is done when it has them — the others can be anything. Each is
asked at the best tier your base's item level can roll, or up to two tiers below it, so the same recipe
works on a level 8 base and a level 60 one.

| Weapon | Recipe | It is done with | Item levels | Bases it uses, on average |
|---|---|---|---|---|
| Bow, Crossbow | A hard-hitting … (**Easy**) | Adds Physical Damage, and any one of: increased Physical Damage, increased Physical Damage and Accuracy, Adds Fire, Cold or Lightning Damage | 8–64 | 1–4 |
| Bow, Crossbow | A fast-attacking … (**Better**) | Adds Physical Damage and increased Attack Speed | 8–64 | 3–12 |
| Quarterstaff, Spear, One Hand Mace, Two Hand Mace | A hard-hitting … (**Easy**) | as the easy Bow | 8–64 | 1–4 |
| Quarterstaff, Spear, One Hand Mace, Two Hand Mace | A fast-attacking … (**Better**) | as the better Bow | 8–59 | 3–10 |
| Wand, Staff | A fast-casting … | more Spell Damage (or more Spell Damage and Mana) and increased Cast Speed | 8–65 | 2–10 |
| Sceptre | An ally-boosting Sceptre | increased Spirit (or Spirit and Mana) and Allies in your Presence deal increased Damage | 8–65 | 3–17 |

Start with the **Easy** recipe if you have few bases. The **Better** one makes a stronger weapon and takes
more of them. A recipe outside its item levels is greyed out, with the reason. Above item level 65 no
starter recipe is offered: pick a build type instead.

**What you'll use.** A starter recipe has no cost in Exalted Orbs. The result lists each orb and Essence
with how many the plan uses on average, and how many bases. A hard-hitting Bow on a level 16 base reads:
Orb of Transmutation about 1, Lesser Essence of Abrasion about 1, Orb of Augmentation about 1 for every 2
crafts, Lesser Essence of Flames about 1 for every 5 crafts, bases about 1. These are averages: one weapon
can take more, or fewer.

**How the plan goes.** Every recipe works the same way. Use an Orb of Transmutation on the base. If it
shows one of the two modifiers, an Essence adds the other and the weapon is done. If it shows something
else, an Orb of Augmentation gets another try at a recipe modifier. If that misses too, the plan starts
over on a new base. Open **Craft along** under the list and it walks you through it: it names the next
orb, you pick what happened.

**Why no prices.** Late in a league nobody trades low-level Essences, so trade prices make a first weapon
look expensive: a level 12 Quarterstaff with two modifiers read 80–108 Exalted Orbs on 2026-11-10. So a
starter recipe is planned on what a new player finds instead — the app's own estimate of how common each
orb and Essence is, not trade data. Only what you find is used: Orbs of Transmutation, Augmentation and
Alchemy, Regal, Exalted and Chaos Orbs, and Lesser and plain Essences. Nothing Greater or Perfect, no
omens, no bones, no Orb of Annulment. The switch above the result, **Counted in what drops** / **Priced on
the trade market**, shows the same craft both ways.

---

## The tabs

At the top of the page:

| Tab | Use it when |
|---|---|
| **Plan from scratch** | You have (or can buy) a white base and want to know how to craft it up |
| **I have an item** | You're mid-craft, holding something with mods already on it, and want the best move from *here* |
| **Tablets** | You're rolling a Ritual, Overseer or Temple Precursor Tablet — see [Tablets](#tablets) |

The first two are genuinely different questions and the app answers them differently. Most of the confusion
people report comes from reading a "Plan from scratch" number as though it applied to the Rare in their
stash — see [Why the cards carry no total](#why-the-cards-carry-no-total).

---

## Plan from scratch

### 1. Pick a base and item level

- **Base** — the item type, e.g. *Attuned Wand*. Available mods change completely with the base.
- **Variant** — appears next to **Base** only when a category splits, and it splits on one of two
  axes. Armour splits by attribute (*Str/Int · Armour + ES*), because the Str/Dex/Int bases genuinely
  roll different pools. Wands and staves split by **spell element** (*Cold only · Frigid Wand*): a
  Frigid Wand cannot roll fire spell modifiers at all, so picking the wrong variant hides mods you
  were looking for — and picking the right one stops the planner offering a craft your base can't do.
  Categories with one shared pool show no Variant menu, which is why every belt is a single entry.
- **Item level** — the ilvl of the white base you'll start from. This is a hard gate: a tier that
  requires ilvl 82 simply cannot roll on an ilvl 75 base, and the planner will tell you so rather than
  pretending otherwise.
- **Base cost** *(optional)* — what another white base costs you. Leave it blank for the default. Type
  `0` and you're telling the planner bases are free, so it will happily bin a nearly-finished item and
  start over; that's the right answer if you're farming your own bases and the wrong one if you're
  buying them. A typed `0` is a real answer and a blank field is "no opinion" — they aren't the same.

### 2. Choose the mods you want

Mods are listed in two columns, **Prefixes** and **Suffixes**. A Rare can hold at most 3 of each. Click
a mod to add it to your target.

The list shows what can roll on the chosen base; if a mod you expect isn't there, the base is why. A tier your
item level is too low for can still be picked: the plan then says it can't be made.

**Sources.** Most mods roll from the normal pool and need no special currency. The rest are labelled in
the picker, because what places them changes the whole route:

| Label | What places it |
|---|---|
| *(none)* | The normal pool — any orb that adds a mod |
| **· Essence only** | A regular Essence. Needs a **Magic** item; forces its mod and turns the item Rare |
| **· Perfect Essence** | A Perfect Essence, on a **Rare**. Forces its mod on and removes one existing mod at random |
| **· Alloy** | An Alloy — same mechanic as a Perfect Essence, different currency ([see below](#alloys)) |
| **· Desecrated** | A Bone offering (a Desecration) |

The app routes accordingly, and tells you when a mod is out of reach rather than quietly dropping it.

### 3. Tiers, alternatives, free slots and pins

- **Target tier** — every target mod carries a tier selector. It means *"this tier **or better**"*, not
  "exactly this tier". Tier 1 is the best roll. Asking for T1 on six mods at once is what makes a craft
  cost billions; asking for "T3 or better" is usually the same item for a tiny fraction of the money.
- **Or / alternatives** — the `or` button on a target row adds an alternative to that slot. The slot
  counts as filled by *whichever one lands*. Use this when you'd be happy with any of several mods —
  it can cut the cost by orders of magnitude and costs you nothing.
- **Any prefix / Any suffix** — at the top of each mod list. This is a position on the finished item
  whose contents you don't care about: the craft is finished with *anything* in it, and equally with
  *nothing* in it — you can Exalt or Desecrate the last slot afterwards and whatever lands counts.
  It is the opposite of an alternative. An alternative lists what would satisfy you; a free slot says
  nothing has to. Reach for it whenever a mod or two short of a full item is already the item you want.
  Two things to know:
  - It **uses up a position**, so three named suffixes plus a free one is four suffixes and the picker
    will refuse it.
  - The **plan cards don't use it**, and say so where you'd otherwise wonder. Every step in a route
    names the mod it aims at, so a route cannot decide after a roll which one was the spare. The
    **true expected cost** underneath can, and is where the saving shows. On the **I have an item** tab
    the step plan *does* use it — there the choice (leave that junk mod alone, or annul it) is made
    before any orb is spent, so a fixed sequence can express it.
  - No plan uses an **Essence just to fill it**. Where a cheap Essence gives any modifier on that side, naming
    that modifier as a target can come out cheaper than leaving the position free.
- **Fractured** — mark a mod as fractured if it's already locked on your base. A fractured mod can't be
  removed or rerolled, so this changes the whole route; the planner starts from a Rare rather than white.
  Mark every one the base has: a Fracturing Orb locks one modifier, a [Forgemark](#forgemarks) reveal can lock
  several.
- **Pin** — pin a target as non-negotiable so budget mode may not relax it. Only relevant with a budget.

### 4. Find plans

Press **Find plans**. The solve runs in a Web Worker, so the page stays responsive; you get a progress
bar and a **Cancel** button. Long solves are normal — see [Search effort](#search-effort).

---

## Reading the results

### Your options — the plan cards

When the true expected cost has answered, these cards are folded under it behind a **Step-by-step
routes** button with their count — open it to see them, and **Hide step-by-step routes** to fold them
again. They stay open when there is no true cost to read instead, or when there is no route at all (the
note there says why). Open, the heading reads **"Step-by-step routes (per-plan view)"**; with no true
cost it reads **"Your options — likeliest first"**. Each card is one plan: a fixed sequence of
currencies, with per-step odds. The set of cards is a **Pareto frontier** — every plan on it is either
cheaper per run or likelier than every other, so none of them is strictly worse than another. There is
no single "best"; there's a trade: cheap runs that rarely land, or dear runs that often do.

On each card:

| Figure | What it means |
|---|---|
| **chance per attempt** | Probability that one run of this exact sequence produces the item. Long shots are written as odds — "1 in 5.3 million" — because a percentage that small is read by counting zeros |
| **what one run costs** | What a single run costs you, whether or not it works |

**There is no expected-cost total here, by design.** It divided one run's price by the chance it lands,
which prices binning your item and buying a fresh base after every miss — something nobody does six
steps into a craft. [True expected cost](#true-expected-cost--and-why-its-lower) answers the same
question properly, and it is allowed to start over when starting over really is cheapest.

There is no attempt count either: it was `1 ÷ chance per attempt`, the same number twice.

Cards are listed **likeliest first**, and every card is one you could reasonably pick — a route beaten
on *both* numbers by another route in the same list is not shown at all.

One badge: **likeliest** — the top card, the route with the best chance of landing in one clean run.

A **very** low chance per attempt (say 1 in 100 million) is the app telling you this craft is not
realistic as a fixed recipe. That's information, not a bug — and it's exactly the case where the
**True expected cost** panel will show something far more manageable, because a real crafter repairs
the item instead of restarting from white every time.

### True expected cost — and why it's lower

Below the plan cards sits a single figure: **True expected cost**.

The plan cards price a *script*: do these steps, and if any step misses, throw the item away and start
again. That's a fair model of crafting from a white base you can rebuy, and it's how nearly every
crafting calculator works.

It's also not how anyone actually crafts. If you Exalt onto a Rare and get the wrong mod, you don't bin
it — you look at what you're holding and pick the best move *from there*: annul it off, chaos it, or
accept it and carry on.

The **True expected cost** is the cost of doing that optimally. The engine builds the full set of item
states you can reach, works out every legal move from each one, and solves for the policy that minimises
expected cost — a Markov decision process, solved by policy iteration. The number it produces is the
real one, and it is the only cost total the app shows, because recovering in place beats restarting —
and where it does not, the policy simply restarts, so it is never the worse answer.

**Which should you follow?** The policy, when it's available — it's a better strategy. The plan cards
are the readable version: a sequence you can follow without consulting the app after every orb. Use the
cards to understand the route, the true cost to understand the price.

Under the true expected cost sit the tools that read it: [Craft along](#craft-along) follows the plan move by
move, [What a craft can cost](#what-a-craft-can-cost) shows the spread, [Craft to sell](#craft-to-sell) says
whether crafting pays, and — on the Plan tab — [Check my method](#check-my-method) costs your own way of
crafting against the plan.

### The bound markers: "≥ x" and "≤ x"

Sometimes the cost is printed as **"≥ 480 ex"** or **"≤ 480 ex"** rather than a bare number. This is
deliberate and it matters.

The policy solver iterates until the answer stops moving. If it hits its time or sweep limit first, it
stops with a value that hasn't settled — and the app knows *which side of the truth* that value is on:

- **≥ x** — the true cost is at least this. The solve was still finding improvements.
- **≤ x** — the true cost is at most this. The solver had a working policy but hadn't proved it optimal.
- **no marker** — the solve converged. This is the exact answer.

Raise **Search effort** and run it again to turn a bound into an exact figure. The app will never print
a confident number it hasn't earned.

**"≤ x" without Desecration.** With a bone priced, every craft from a white base may also Desecrate, which
makes the model several times bigger. So the Plan tab solves such a craft **without Desecration first**,
and starts the solve with bones from that plan — which is what lets big crafts settle in time. If even so
the solve with bones runs out, you get the plan without Desecration's exact cost as a ceiling: bones can
only make the craft cheaper — by 40 to 70% on the big crafts measured. The route shown is that plan, with
no bones in it, and it is one you can follow. Raise Search effort to find out how much the bones save.

### The policy graph

**Full graph** draws the whole policy. Each node is an item state; each
edge is a move. Click a state to highlight its route and dim the rest; the ⓘ beside the legend says how
to read the arrows.

**The route** lists one line through it: the way most crafts that finish go. Each step says what it
usually changes — *adds a junk suffix (51%) or a junk prefix (49%)* — and, beside the chance it moves you
on, the chance it **finishes the item** outright, the chance **nothing changes** and you play it again,
and the chance it sets you **back**. On a craft that starts over (a white base, a tablet) the line
follows the rolls the finishing crafts actually come through, so a plan that Chaos-rerolls a stuck
Rare shows the Chaos; on an item you hold, it follows the likeliest roll that moves you closer.

A state shows:

| Field | Meaning |
|---|---|
| **Target mods held** | Which of your targets this item already has |
| **Blocked** | Target mods whose family another roll already holds — the mod itself rolled too low, or a different mod of the same family (Cold spell damage where you want Fire). Annul it before rolling again |
| **In the way** | A modifier you didn't ask for that still blocks a target — from the other side of the item, or blocking two targets at once. Rare on gear; common on tablets |
| **Junk to clear** | Non-target mods occupying slots you need |
| **Placed by a Desecration** | Desecrated mods, which behave differently under Annulment |
| **Cost to finish** | Expected cost from *this* state onward |
| **Best move** | What the optimal policy does here |

If it says *"No route to show yet"*, the solve stopped before the policy settled — same fix as above,
raise Search effort.

### Craft along

**Craft along** follows the plan with the game open, one move at a time. Open it under the true expected
cost: it shows your item as the plan sees it and the **next move**. Use that orb in game, then pick
**what happened** from the list — each outcome with its chance — and the next move comes up, with no new
solve. It keeps count of what you have spent, each move at the plan's average price for it, beside what
finishing still costs on average.

- **A Desecration** offers three modifiers and you keep one, so there it lists what to keep, best first:
  keep the first one on the list that is on offer. When the plan uses an **Omen of Abyssal Echoes**, a
  line marks where to reroll — if all three offered are below it, throw them back once and keep the best
  of the new three.
- **Start over** means the plan bins the item: finishing it would cost more than a new base.
- **Undo** takes back a mis-click, and **Start again** goes back to the start. Your place is kept in this
  browser: solve the same craft again and Craft along picks up where you left off.
- **Lost your place?** After a mis-click, a break, or a few orbs used without clicking, copy the item in
  game (Ctrl+C) and paste it under **Paste your item** in the panel, then **This is my item now**: Craft
  along moves to that item and shows its next move. Every line has to be read first — answer any question
  the panel asks — because a modifier left off would put the item in the wrong place. What happened since
  your last click is not added to what you have spent. It refuses, and says why, an item of another kind
  of base, one with a fractured modifier the plan was not worked out with, or one the plan never holds (a
  Magic item in a plan that only works on Rares, or more modifiers than it has room for).

On a result shown as **"≤ x"** — the solver stopped before it settled — Craft along still follows the plan
it reached, once that plan is checked to finish: it says the plan is not proven cheapest, and every cost to
finish reads "≤". Raise Search effort for the cheapest plan. A result shown as **"≥ x"** (a held item whose
solve stopped early) has no plan known to finish, so there is no Craft along there. The Item tab has it
too, starting from the item you hold.

### What a craft can cost

The true expected cost is an average, and one craft is a draw: most crafts cost less than the average, and
a few cost several times it. **Play it out**, under the true expected cost, plays the plan on real items
for a few seconds and shows the spread:

- **Half the crafts cost less than** a figure — the middle craft.
- **The luckiest 1 in 10** costs under one figure, **the unluckiest 1 in 10** more than another.
- A curve of **how often a craft finishes within a budget**, for any budget. With a **Budget** typed on
  the Plan tab, it also says what share of crafts that budget covers.

From a white base, every craft counts the base it starts from (your **Base cost**). A long craft fits only
a few hundred crafts into those seconds, and the panel says so — *a rough read*. A result shown as "≥ x"
or "≤ x" is not played out: its plan has not settled, so it is not one to follow yet. The Item tab has it
too, for finishing the item you hold.

### Craft to sell

On the Plan tab, beside the finished item's **Search on trade**, type what it sells for, and the tab says
whether crafting it pays:

- **Profit per item** or **Loss per item** — the price, less the white base and the true expected cost.
- Once the plan is played out: **how often one craft pays for itself** (how often a craft costs less than
  the price), and **Plan a run** — how many items to craft to come out ahead 9 times in 10, what that run
  makes, and what to have on hand before its sales pay you back.
- **How is this worked out?** takes the verdict apart: every move the crafts played — Greater and Perfect
  orbs and omens named — how often, at what price, against the sale.

The price is kept in this browser for that item, so solving the same craft again finds it. On a carved
base, what the base cost you is not counted: add it yourself. A cost shown as "≥ x" or "≤ x" gets no
verdict — a bound is not a cost to subtract — so raise Search effort first.

### Check my method

You already craft a certain way — "Transmute, Regal, Exalt; annul a bad suffix; bin it on two junk mods".
**Check my method**, under the true expected cost on the Plan tab, prices that way exactly and shows where
it loses money against the best plan.

Open it and write your method as **rules**, read top to bottom. Each rule is one or more tests on the item
and a move: *if* the tests all hold, play that move. The first rule whose tests all hold wins; the
**Otherwise** row, always last, plays where no rule does. A test reads:

- a **modifier you want** — on the item, missing, or blocked (rolled below your tier, or its family taken);
- how many **prefixes / suffixes / modifiers you did not ask for**, or how many **open** prefixes or
  suffixes, compared with = ≥ ≤ and a number;
- the **rarity**; and, on a craft with Desecration, whether a **Desecrated modifier** is on the item and
  whether it is one you asked for.

A move is any orb the true cost plays — Transmutation, Augmentation, Regal and Exalted Orbs at each strength,
Exalts and Annulments with their side omens or the Omen of Light, Chaos, an Essence or Perfect Essence for a
modifier you want, a Desecration with its omens — or **Start over with a new base**. Only what you have is
offered: anything ticked in [Currency I don't have](#currency-i-dont-have) is left out. Add rules, move them
with ↑ ↓, remove them with ✕. Your rules are kept in this browser for that craft; another craft starts empty.

Not sure where to begin? **Start from the best plan** fills in the best plan as rules and checks them
straight away — then change what you would do differently. Each rule keeps only the tests it needs, and
together they cost exactly what the best plan costs. That is for a plan that fits in 20 rules or fewer:
on a big craft the best plan can take hundreds (a five-modifier top-tier Wand took 457), which nobody
can read. Then — and on the few crafts where no rules can say the plan exactly, because two of its items
read alike to every rule (a test reads a slot, not which of its alternatives is on the item) — it fills in
only the plan's **first moves**: up to six rules for the items the plan passes most often, the white base
first. Wherever one of them applies on the way the best plan goes, it plays a move as good as the best
plan's (where two items read alike, the move for the first of them). Everything else falls to Otherwise. It does not check them on its own — a few first moves rarely finish a
craft. Add your own rules from there, then press **Check my method**.

Press **Check my method**:

- **Your method: X · Best plan: Y · +Z (N%) per finished item.** When the best plan is only a bound, it is
  marked **bound · no gap**: the gap cannot be measured until a higher Search effort settles it.
- **What a craft can cost with your method** — the spread, as in [What a craft can cost](#what-a-craft-can-cost).
- **Where it costs you** — up to five items your method reaches where its move is not the best plan's, each
  with your move, the best move, and what that costs you per finished item. Each figure is how often your
  method reaches that item times what your move there costs over the best move, both played on from there
  the best way, so the rows add up to the whole gap (the rest is summed in one **Elsewhere** line).

**When the check stops.** If a rule asks for a move the item cannot take there — a Regal on a Rare, an
Exalt with no room left — the check stops at the first item where that happens. If your rules can go round
in circles and never finish, it stops where they lose their progress: the item nearest to finished that
your method reaches — the one the best plan could finish most cheaply — and the rule that plays there,
whose move never gets any closer. Either way it says so in one sentence, with the rule marked. It never
fills in a move for you: fix the rule and check again.

**What it cannot do (yet).** A test reads a modifier you want as a whole slot — any of its alternatives —
and junk only as a count: the true cost cannot tell those apart, so neither can a rule. Where your method
Desecrates, it keeps the offered modifier the best plan would keep. It is on the Plan tab only, and on
trade-market prices only — not on a starter recipe counted in what drops. When the best plan is shown as
"≤ x", your method's cost is shown alone: the gap cannot be measured against a bound.

### Start from an item you buy instead

Every craft planned from scratch has its own section, under the true expected cost, listing every item
you could **buy** that already carries some of your targets, and what finishing from it costs. It is
the answer to *"which item should I start from?"* It is open by default; **Hide** folds it away, and it stays folded on later
crafts until you click **Show**.

- **Targets already on it** — how many of your targets the item carries (2 to start with).
  Magic and Rare items are both listed, each tagged. A Magic item holds at most one prefix and one
  suffix, and its rows only ever carry modifiers an orb rolls — the planner has no other way to put a
  modifier on a Magic item.
- **Cost to finish** — the true expected cost from that item, playing the same optimal plan. That plan
  still drops the item and starts over from a white base when that is cheaper than repairing it: what
  you paid for it is spent either way.
- **Pay at most** — crafting from scratch (a white base plus the craft) minus the cost to finish. Pay
  less than this for the item and you come out ahead. *not worth buying* means finishing from it costs
  as much as starting over.
- **Search on trade** — under each price box: the official trade site, opened on that item — its
  class, Magic or Rare, each modifier it carries at the tier your craft asks or better — instant buyout,
  cheapest first. The finished item has one too, beside the true expected cost: **Or buy it already
  made** — and so does the target itself, beside the target list on both tabs, before you compute. A **≈** means the search is looser than the item — a modifier the trade site has no stat for,
  or one whose local and global versions share a search — so glance at the listings. The app only
  builds the link; your browser opens it.
- **Trade price** — the price sheet has no prices for items with specific modifiers, so type what you
  find on trade, in ex, chaos or div (pick the unit above the table). A dot or a comma both work: 0.5
  or 0,5. A box turns red when it cannot read what you typed.
- **Total** — the price plus the cost to finish, and under it what that saves against crafting from
  scratch, or how much more it costs. The rows stay where they are while you type; the cheapest item
  you priced is tagged **best buy**, and a line under the table says whether it beats crafting from
  scratch.
- **From scratch** — the figure every row is held against, with a chip saying what it includes:
  **incl. base** and its price, or **base free** when the Base cost field is empty. The longer notes on
  this section — what each row assumes, and how a bought item can still be dropped — are behind its ⓘ.

Click **Route** on an item to see the route from it: the same graph, starting at *the item you buy* and ending,
where a roll goes wrong badly enough, at **↺ start over**. Nothing is solved again — switching the
number of modifiers, typing prices and drawing routes all read the one solve you already ran.

Each row assumes the **rest of the item is empty**; a listing that also carries modifiers you do not
want costs more to finish, because they have to come off first.

The list needs the solve's costs to have settled. When the solve stopped before they did — common on
five- and six-mod crafts at Standard — the section says so and offers **Compute again at …**: the next
Search effort up, in one click. At Exhaustive, the top, it says the craft is beyond what the solver can
settle. It is not available on a craft that starts from fractured modifiers, which has no white base
for a bought item to replace. The *I have an item* tab's **What to look for when you buy one** answers
a different question: there you keep the item, so it never starts over. Its rows, and its finished item, have the
same **Search on trade**.

---

## I have an item

Enter the base, the item level, the rarity, and the mods currently on it, or let **Paste your item** read them:
in game, hover the item, press Ctrl+Alt+C and paste. Then pick one of two sub-modes.

**Give each mod the tier it is actually rolled at.** Every mod you add to your item carries a tier
selector, and it defaults to T1 — so an item entered without touching them is described as better than
it is. The tiers matter twice over: a mod already at or above the tier you are targeting is **kept**,
where one below it has to come off and be re-rolled, and that is often the difference between a cheap
finish and starting the slot again.

**Rarity describes the item you hold**, not the one you want. A **Magic (1 + 1)** item is a perfectly
good starting point — it is opened with a Regal (which converts to Rare while adding a mod) or an
Augmentation (which fills the second slot and leaves it Magic), and the planner covers both.

**Flag the mods that aren't ordinary.** Two toggles sit on each mod you add, and both change what your
orbs are allowed to touch — so leaving them off doesn't just lose detail, it gets the plan wrong.

| | What it means |
|---|---|
| **🔒 Fractured** | Locked on the item. Never removed, never re-rolled, and excluded from what an Annulment, Chaos or Essence can take at random — which *raises* the odds those orbs hit something you did want gone. Mark every one your item has: a Fracturing Orb locks one modifier, a [Forgemark](#forgemarks) reveal can lock several |
| **💀 Desecrated** | A Desecration placed this mod. The flag follows the **mod, not the pool** — a bone that happened to place an ordinary mod flags it just the same. While an item carries a flagged mod the Well of Souls won't touch it again, so removing that mod is what buys you a second Desecration |

Neither is guesswork you should skip. A fractured mod you didn't mark will be planned as though it
could be annulled away, and a desecrated flag you didn't set will have the planner offering a bone the
game would refuse.

### Quick currency check

*"I'm holding this. What does one orb do?"*

Choose a **Mod to add** and/or a **Mod to sacrifice (Chaos / Annul / Forgemark)**, and the **Currency options** list
shows the chance a **single orb** does exactly what you asked, and what that orb costs.

**Which currencies it checks**, exactly — this list is the whole list:

| | when |
|---|---|
| **Exalted Orb** | Rare, you named a mod to add |
| **Chaos Orb** | Rare, you named both an add and a sacrifice |
| **Desecration** | Rare, you named a mod to add |
| **Desecration (Ancient bone)** | …where the price sheet prices one |
| **Desecration + a boss omen** | …and that mod is a desecrated one |
| **Desecration, replacing your sacrifice** (alone, + a Necromancy omen, + a boss omen) | …you also named a sacrifice, and the side (or the whole item) is full |
| **…+ Omen of Abyssal Echoes** | each Desecration row that adds, again, where the sheet prices the omen |
| **Perfect Essence** | Rare, and the mod you want is a Perfect-Essence one |
| **Perfect Essence + a Crystallisation omen** | …and you named a sacrifice, on the side that omen can reach |
| **Orb of Augmentation** | Magic, you named a mod to add |
| **Regal Orb** | Magic, you named a mod to add |
| **Essence** | Magic, and the mod you want is an Essence-only one |
| **Forgemark** (each grade the sheet prices) | Rare, you named both: it marks the sacrifice, and the odds are that the reveal lands your add |
| **Orb of Annulment** | you named a mod to sacrifice |
| **Annulment + Omen of Light** | …and a bone placed that mod |

Every orb that adds a mod also appears at **Greater** and **Perfect** strength, when the price sheet
lists one and it can actually land the mod you asked for.

**A stronger orb is not automatically a better one**, and this is the main thing the strength rows are
for. A Greater or Perfect orb rolls only the *better* tiers — which raises your odds when you want a
top-tier mod, and *lowers* them when any tier would have done, because the low tiers that also counted
have been cut out of the pool. On a Wand wanting `#% increased chance to Shock` at any tier:

| | chance | cost |
|---|---|---|
| Exalted Orb | 4.17% | 1 ex |
| **Greater** Exalted Orb | **4.91%** | 8.79 ex |
| **Perfect** Exalted Orb | 4.03% | 1023 ex |

The Perfect orb is worse *and* a thousand times the price. A strength that cannot land the mod at all
is not listed rather than shown crossed out — the plain row above it already explains anything that
rules the mod out entirely.

**About the Essence rows.** A Perfect Essence adds its mod **for certain** and takes one of your
existing mods at random in exchange, so the only thing worth quoting is *which* mod it eats — name a
sacrifice and the row gives you the odds it takes that one. The Sinistral and Dextral Crystallisation
omens restrict it to prefixes or to suffixes, and only the omen that can actually reach your sacrifice
is offered. A regular Essence is a Magic-item move: it forces its mod and turns the item Rare, at 100%.
**Essence of the Infinite** is the one exception: it gives a random attribute among those the base can roll, so it
is certain on a pure base, one in two on a two-attribute armour and one in three on an Amulet.

**An Essence can stand in for a rolled modifier.** An Essence's modifier is the rolled one at a fixed
tier — a Greater Essence of Insulation gives exactly the 31–35% Fire Resistance a T3 roll does. So when
you ask for a modifier at a tier an Essence reaches, the planner may force it with that Essence instead
of rolling for it, and it does whenever that is cheaper: on nine of the fifteen build-type ready crafts it
costs 5–96% less. You don't need to add the Essence yourself. It works from a white base or a Magic item (a Rare
can't take a regular Essence), and it uses the item's one crafted modifier. On most modifiers the
Greater Essence is a T3, so a T1 or T2 ask is usually still rolled — but where an Essence does reach
higher (the Greater Essence of Opulence is the T1 Item Rarity), it is offered there too. Tick the Essence
levels under *Currency I don't have* and the planner leaves them out.

**About the Desecration rows.** A bone **offers three modifiers and you keep one**, so the number
shown is the chance one of the three is what you asked for — roughly three times the chance of a
single draw, and the same number the planner uses. A plain bone draws from the normal **and**
desecrated pools together, so it can land an ordinary mod too. The row is priced by the bone your item
actually consumes (jawbone for a weapon or quiver, rib for armour, collarbone for jewellery and belts).

An **Ancient bone** reads *"Minimum Modifier Level: 40"*: its three offers skip every ordinary tier
below modifier level 40, which is better odds for a high tier at a much dearer bone. The **Omen of
Abyssal Echoes** lets you throw all three offers back once for a fresh three, which can repeat the first.
Wanting one mod, you do that exactly when none of the three is it, so its row shows the chance the mod
turns up in either set — six draws. The omen is spent only when you reroll, so the row's price is the
bone plus the omen times the chance you'll need it.

**A bone on a full side replaces a modifier.** With an *Omen of Sinistral Necromancy* (prefixes) or *Dextral
Necromancy* (suffixes) and that side full, the bone first removes one modifier of that side at random, never a
fractured one, then offers its three. With no omen it does this only when the whole item is full, and can take
from either side. Name a **Mod to sacrifice** and the row counts both halves: the chance it takes that one, and
the chance your mod is among the three. poe2db says a full item loses a random modifier; that the omen keeps the
removal on its own side is the maintainer's reading.

Two rules it will tell you about rather than hide: an item holds **at most one desecrated mod**, so
the row is refused while a carved mod is still on the item; and the boss omens read *"your next
**Weapon or Jewellery** Desecration attempt"*, so on armour there is no way to target a boss's pool at
all — the row says that instead of disappearing.

This is a per-orb number, not a plan. How many orbs it takes overall depends on what you do after a
miss — that's the other sub-mode.

Where a currency can't apply, the row says why rather than hiding.

### Full plan to a target

*"I'm holding this. Get me to that."*

Set **What should the item end up as?** — the **final** mods you want. **Copy my current mods** seeds it
from what you have, at the tiers those mods are rolled at. Anything on your item that isn't in the
target list is treated as junk and will be removed.

**Every target row says where it stands against the item you hold**, which is the fastest way to see
what a craft actually costs you from here:

| Row reads | Meaning |
|---|---|
| **✓ on your item** *(with its tier)* | Already there, at the tier you asked for or better. Kept, not re-rolled |
| **↻ yours is T…  — must re-roll** | The mod is there but rolled too low. The slot has to be cleared and rolled again |
| **+ to add** | Not on the item yet |

A tally above the rows counts the three — *"5 slots: 2 already on your item · 1 to re-roll · 2 to add"* —
so a target you thought was nearly done shows itself before you spend anything on it.

**Your item has done N% of this craft.** Above the plan sits a progress figure, and it is measured in
**currency, not in mod count**. Those are wildly different numbers and the mod count is the flattering
one: holding four of six target mods is not 67% of the work, because the last mod is by far the hardest.
On one measured Wand craft, four of six came to **4.4%** — the final mod alone was 53% of the cost. The
panel will also tell you when your item is *behind* a clean start, which happens when junk mods are
occupying slots and families you need: a Wand with three junk mods measured 489 ex worse than a bare base.

Then **Compute plan**. You get the same two views as the Lab: plan cards, and the true expected cost with
its policy.

### Why the cards carry no total

The plan cards on both tabs show **chance per attempt** and **what one run costs**, and no
expected-cost total. That is honest bookkeeping rather than a missing feature.

An expected-cost total assumes a failure costs you nothing but a restart — you buy another white base.
It is plainly **fiction** for the Rare in your stash: you only have one of it. Under that fiction the
ranking inverts and produces nonsense. An Orb of Annulment costs about 159 ex against an Exalt's 1 ex,
so a plan that hides its Annulments behind a 0.1% gate you rarely reach "saves" roughly 65× on paper —
and the "cheapest" plan becomes one no player would ever run.

It was barely better from a white base. Nobody bins an item six steps in holding five of their six
target mods; they annul the bad one and carry on. That is the model **True expected cost** uses — and
it is *allowed* to bin the item and start again when starting again really is the cheapest move, so
wherever the restart assumption was right, it already agrees. It can only ever come out the same or
lower, which is why the total added nothing worth the confusion.

The **True expected cost** panel is the number to trust.

---

## Budget mode

Type a number into **Budget (ex, optional)** and a new panel appears: **Closest crafts for N ex**.

This answers *"what is the best item this money can actually finish?"* — not *"what's the average cost
of my dream item"*, which busts about half the time by definition.

Each row is a real, craftable item, ranked **closest to what you asked for first**, with the probability
you **finish it for ≤ your budget** following one route. Every miss buys another base, at your Base cost. A base
with a fractured modifier can't be bought again, so there each row is the chance of a single run (**one run**). Because the rows get easier as you read down, the odds rise down the
list, and the last row is the surest thing you can afford.

Row 0 is always your exact target, however hopeless — that's the point of the panel. Use **pin** on a
target mod to forbid the search from relaxing it.

If the panel says *"No craftable alternative found"*, that is **not** about your budget: the closest item
is always listed, whatever the odds. It means nothing in the target's neighbourhood could be planned at
all — usually a tier gated above your item level, or a mod that can't roll on that base.

---

## Search effort

A dropdown next to the compute button, with three settings:

| Setting | Time | Use |
|---|---|---|
| **Quick** | a couple of seconds | Likeliest to come back asking for longer instead of an answer |
| **Standard** | ~25 s on a big budgeted craft; a minute or two on the biggest crafts with Desecration | The default |
| **Exhaustive** | minutes | For crafts nothing shorter can finish — every one measured settled inside five |

Effort is not about accuracy of the maths — every probability shown is exact at every setting. It's about
whether the search finishes. A higher setting turns "≥ x" bounds into exact answers and finds routes a
shorter search missed. If a result says it stopped early, this is the control to reach for. When you're
already on Exhaustive the app says so instead of pointing you at a setting with nothing above it.

---

## Currency I don't have

Don't own Perfect Exalts? Refuse to buy Omens? Expand **Currency I don't have** and mark them. The
planner then routes around them entirely, rather than quoting you a plan you can't run.

The rule has two levels, and it's worth reading once:

- **Mark a row** — e.g. *Exalted Orbs* — and the **whole group** is excluded: Basic, Greater and Perfect.
- **Then tick members inside it** — e.g. just *Perfect* — and the exclusion **narrows** to only those.
  So "I have Basic and Greater Exalts but not Perfect" is: mark *Exalted Orbs*, tick *Perfect*.

Because ticking members narrows rather than widens, unticking your last member widens the exclusion back
out to the whole group. Every marked row states its effect in words underneath, so you can always read
what you've actually said.

Groups available: *Chaos Orbs*, *Exalted Orbs*, *Orbs of Annulment*, *Orbs of Alchemy*, *Regal Orbs*,
*Orbs of Transmutation*, *Orbs of Augmentation*, *Essences* (Lesser / Normal / Greater / Perfect),
*Desecration (bones)* (Preserved / Ancient), *Forgemarks* (Basic / Greater / Perfect), *Greater and Perfect orbs and essences* (every strength in one row), and *Omens*
— all of which are listed individually by name.

Excluding something removes it from both solvers, so the true expected cost respects your exclusions too.

---

## Sharing a workspace

**Copy link**, on the Plan tab, puts a URL on your clipboard that reproduces your current setup: the base, item
level, targets and their tiers, alternatives, fractured marks, pins, budget and base cost. It also carries the
item you entered on the *I have an item* tab, though it opens on the Plan tab. Paste it in Discord to ask someone about a
craft, or keep it as a bookmark. Nothing is uploaded; the whole workspace is encoded in the link itself.

Two settings are deliberately **not** in the link: **Search effort** and **Currency I don't have**. Those
describe *your* machine and *your* stash, not the craft — a link that silently imposed the sender's
patience or the sender's missing currency on the recipient would answer a different question than the one
they thought they were opening.

---

## Tablets

Precursor Tablets are crafted with the same orbs as gear, so the same solver prices them — but almost
nothing else on the gear tabs applies, and the market works the other way round. They get their own tab.

**Pick a tablet and add up to four modifiers**: click a modifier to add it — it stays where it is,
highlighted with a tick — and click it again to take it off (or use its **✕** in *Your tablet* at the
top). The search box narrows both lists. Two
prefixes and two suffixes is what a Rare tablet holds. Each modifier shows how often it lands: *1 in 7 rolls on this side*. Modifiers that can't share a
tablet grey out with the reason; on a tablet that can cross sides, because "Map contains an additional
Essence" (a prefix) and "increased chance to contain Essences" (a suffix) are one family.

**Say what a plain tablet costs you** and the tab gives the true expected cost of crafting yours, with
the same policy graph the other tabs use. A tablet is always run with all four modifiers, so the cost is
for a full one: whatever lands beside the modifiers you picked is fine and never annulled, and any slot
still empty at the end is filled with an Exalt, which the cost includes. Plans never use an Annulment
Orb on a tablet — at roughly seven Chaos Orbs apiece it only pays on the rarest pairs, which lose far
more than it saves — as it does the plain tablet you
start from. (Two picked modifiers on a Ritual tablet: ~95 ex this way, against ~257 ex when the other
two slots had to stay empty.) Nobody lists plain tablets on poe.ninja, so that price is yours to type —
**Find a plain one on trade**, beside the box, opens the cheapest Normal tablets of the kind you picked
(10 uses left, instant buyout).
The tab shows every number in **chaos** unless you switch it — **ex / chaos / div**, top right of the
result — and remembers your pick. Every price box on the tab — this one and each **Search on trade** row — has a unit menu: type the price
in **ex**, **chaos** or **div**, as the listing shows it, and the tab converts at the price sheet's rates.
A price you typed reads back in the unit you typed it in.

**Then the market half, which you drive.** No price feed lists tablets — poe.ninja doesn't carry them and
the trade site can't be read from a web page — so every price on this tab is one you typed. Each row has
a **Search on trade** button that opens the official site with the search already filled in — instant
buyout listings of unused tablets (all 10 uses left), cheapest first, so the price you see is one you can actually buy at; you read the
listings and type the price back in. It's kept in your browser, with the day you typed it.

**Why this plan.** Under the cost, the tab says in a sentence or two how the plan gets there and why that
way: starting a fresh tablet whenever a roll misses, rerolling one tablet with Chaos Orbs, or a mix —
whichever is cheaper at these prices — and what an average craft uses (*72 plain tablets · 72
Transmutations · …*). It is read off the plan played out, not a rule of thumb.

**Price what can land, and sell it.** Type what one of the watch-list sets sells for and the craft is
recounted straight away with you selling it whenever that beats carrying on — the price against what
starting a fresh tablet puts back on the bill. A tablet is always filled to four modifiers before it is
sold (a Regal if it is Magic, then Exalts), since a third or fourth good modifier can only raise its
price; it sells at the best set it then holds. A box then says what that brings back per craft and what
the craft costs net, and each priced row says how often you'd sell one. Hunting an extra reroll plus two
extra modifiers on Ritual with plain tablets at 100 ex, selling at typical prices brings back ~62 div a
craft — still far short of the ~1,000 div it costs, but it counts.

**Is it worth crafting?** Type what the tablet sells for and the tab answers as an investment — two
bars set what you spend against what you get, in amber and green, with the profit or loss above them,
and a chart shows how often a craft finishes within any budget, shaded green up to the sale price:

- **Profit (or loss) per tablet, on average** — the sale price minus what crafting costs, net of what
  you sell on the way (below).
- **How risky it is** — the average hides a wide spread, so the tab also says what half the crafts cost
  less than, what 1 craft in 10 costs more than, and how often you finish if you spend no more than the
  tablet sells for. These come from playing the plan out thousands of times; a very long craft fits fewer
  in, and the tab says so.
- **Your own watch list** — under *What else can land*, **Add your own**: one modifier,
  or two that have to land together, joins the list as **Yours**, with its own search and price box, and
  **Remove** takes it off. **Hide** takes a built-in row off the list; *N hidden — show them again* brings
  them back. Both are kept in your browser, per tablet, and every change recounts the craft — its odds, and
  what it sells on the way.
- **What to do with each tablet** — the plan's next move for every tablet a roll can leave you holding,
  the ones that went wrong included: *Magic · one prefix → Regal*, *Rare · one prefix + one suffix →
  Exalt*, *Rare · two junk suffixes → Stop*. Stop means the plan starts a fresh tablet instead; the one
  you hold can still be run or sold — the plan just counts it at nothing.
- **Start from** — plan from a **plain tablet**, or from a **Magic** one off the market holding one
  prefix, or one suffix, you don't want; each start over then buys another of the same, at the price you
  type beside it (each choice keeps its own price), and **Find one on trade** searches for it. The whole
  result — cost, profit, the run plan, where it stops paying — is then for that plan. The Magic tablet is
  planned as holding the commonest modifier on its side that you did not ask for and that blocks nothing
  you did.
- **Tip · buy a Magic one instead** — a Magic tablet with one modifier you don't want can stand in for a
  plain one. Both kinds are listed — one prefix and no suffix, one suffix and no prefix — with the most to
  pay for each, priced from the same solve, and a **Search on trade** for it (10 uses; at most one empty
  slot on the other side, which is how the trade site lists Magic tablets holding only that side). Fishing a Ritual reroll (a suffix), the prefix one is worth about a plain
  tablet — buy it only if it is cheaper — and the suffix one about half.
- **Where it stops paying** — the dearest plain tablet the craft still pays at, and the cheapest the
  tablet can sell for, each beside what you typed. The plain-tablet line holds the plan fixed, so it is a
  floor: at a different price the plan adapts and can only do better. On the Ritual reroll it is
  ~154 ex (2.44 chaos), and solving again at exactly that price comes out even.
- **How is this worked out?** — opens the verdict's arithmetic: every orb and plain tablet one craft uses on
  average, how many and at what price; what it gets — the tablet at your price, and each set sold on the
  way, times how often it sold; the difference; and how sure the average is from the crafts played out,
  saying so when a thin profit sits inside that margin. On the Ritual reroll at 130 ex a plain tablet,
  the plain tablets themselves are ~120 of the ~152 chaos a craft spends.
- **Plan a run** — how many tablets to craft to come out ahead **9 times in 10**, what that run should make,
  and how much to **have on hand**: the deepest a run that long goes before its sales pay you back. One
  craft is a gamble; several even it out. The shortest run that is safe leads, beside 1, 10 and 100 for
  scale. On Ritual tablets at 130 ex a plain one, fishing for the extra Favour reroll: one tablet is ahead
  about 69% of the time; **94 tablets** are ahead 9 times in 10, make about 2,050 chaos, and need about
  1,430 chaos on hand. A craft that loses on average says so — no number of crafts fixes that.

Worked through on Ritual tablets with a plain one at 100 ex: fishing for an extra Favour reroll costs ~16
div on average for a tablet that sells for ~20, and finishes within 20 div about 3 times in 4; asking for
the reroll *and* an extra Rare modifier on Unique monsters costs ~825 div for a ~22 div tablet. The price
of a plain tablet moves every one of these numbers the most — check it before you start.

**While you roll for what you asked for, other things land.** Some are worth more than the tablet you
were aiming at. The watch list shows those in four tiers — **super jackpot**, **jackpot**, **very good**
and **good** — sorted by what each set sells for on the trade site. The same set can be worth very
different amounts on each tablet, so each is listed for the tablets where it earns its tier: an extra
Rare modifier on Unique monsters alone is a jackpot on a Temple tablet and only good on the other two. Where the roll matters, the row names it — an extra
Favour reroll **3** times is its own row, apart from **1–2** — and the odds count only that roll, taking
every value in a range as equally likely.

Each row says how often it turns up on the way to your craft, worked out by playing the plan out
thousands of times, and has its own search and price box — prices move, so the tier says how good a
set is and today's price is yours to read. When one you priced beats
your own craft, the tab says so: that's the tablet to stop on and sell. Pairs turn up rarely — a cheap
plan still bins plenty of tablets early — so the singles are the ones to watch for before you bin.

A cost shown as a bound (**≤**) has no settled plan behind it, so there is nothing to play out and the
rows say so. Any tablet you pick gets a settled number, whatever the Search effort — even the four rarest
modifiers on one tablet, in well under a second. It can read up to 3% high: the plan counts the modifiers you did
not want, not which ones they are. At that rarity (hundreds of millions of exalts) a
craft takes too many orbs to play out, so the tab says so and shows the cost alone.

**Where the odds come from.** Nobody publishes tablet weights — the game files and poe2db both say 1 for
every modifier. **Morce Faster** rolled three tablets and counted 19,147 modifiers, and that data is what
every number here rests on. A modifier seen only a few dozen times says so beside its odds.

A trade search marked **≈** covers more than one wording of the same stat, so it can list a
near-identical modifier as well as the one you asked for.

---

## Where the numbers come from

**The odds are exact where the data is.** They're analytic weight-pool calculations over the real 1.0.0 modifier data —
the same arithmetic the game does, not a simulation. They're differential-tested, cross-checked against
Craft of Exile, and independently validated by a Monte-Carlo simulator. There is no sampling noise
because there is no sampling.

**The costs are those odds multiplied by a price sheet.** Currency and omen prices come from
[poe.ninja](https://poe.ninja) for the live league; the date is printed under every cost figure. Some
prices — desecration and essences — are still hand-authored estimates, and where that's true the app
says so in amber rather than quietly.

This matters more than it looks: because the optimizer *ranks plans by cost*, a stale **relative** price
changes which route it recommends, not just the total on it. Use costs to compare plans; don't budget to
the last exalt off them.

**Some 1.0.0 weights are estimates, and the app says so.** Path of Exile 2 1.0.0 added One and Two Hand
Swords and Daggers and split Shields into Tower Shields, Targes and Crest Shields, and poe2db had not
published every weight for them (or for some rewritten modifiers on other bases) when the data was taken.
Where the data does not have a weight, the app takes the same modifier's weight from 0.5.0 or from other
weapons, or — if there is nothing to take — counts it at 1. A craft on a base that has any of these says
an amber chip **odds estimated** beside the cost and above the routes; its ⓘ says **"Odds on this base are
estimated"** and where the estimates come from. If the modifier you are aiming at is one whose weight could
not be estimated, the chip reads **cost not meaningful** and its ⓘ says **"The weight of … is unknown … so
the cost of this craft is not meaningful yet"**: that cost should not be believed. The notes disappear by themselves
when the data is refreshed with weights poe2db has published.

**One probability is not exact, and the app flags it.** A Desecration used **without** a boss omen draws
by weight from the combined normal and desecrated pool, and no data source publishes weights for
desecrated mods. The shipped value is measured in game (40 bone offerings on one base) rather than
guessed, but one base can't rule out per-category variation. Plans that use an unomened Desecration carry
a warning; a boss-omened one is count-uniform, ignores weights entirely, and stays exact.

---

## Troubleshooting

### "No plans found" / empty results

In rough order of likelihood:

1. **A tier is gated above your item level.** T1 mods commonly need ilvl 80+. Lower the tier or raise
   the level.
2. **A mod can't roll on that base.** Check the mod list — if it isn't offered, it can't roll.
3. **Two targets are in the same family.** PoE2 allows only one mod per family; two targets from the
   same family are mutually exclusive.
4. **You asked for more than 3 prefixes or 3 suffixes.**
5. **An exclusion closed the only route.** Clear **Currency I don't have** and retry to check.
6. **The planner genuinely doesn't model that route.** It has no concept of "roll filler and annul it
   off", so a few real routes are outside its search. The policy solver may still find one.

### A cost is shown as "≥ x" or "≤ x"

The solve didn't converge. Raise **Search effort**. See
[The bound markers](#the-bound-markers--x-and--x) — the marker tells you which side of the truth you're
on, so a "≤" figure is still a usable ceiling. If it says the ceiling is the plan **without Desecration**,
the solve with bones ran out even starting from that plan — see the same section.

### It says "stopped early"

The search hit its node cap. The ends of the list are solid; the middle is sampled. Raise Search effort
for a complete list.

### It's taking a long time

Big targets are genuinely expensive to solve — six T1 mods is an enormous state space. The solve runs off
the main thread, so you can keep using the page, and **Cancel** always works. Lower Search effort, or
relax a tier, or add alternatives with `or`.

### The numbers changed since last time

Prices are refreshed from poe.ninja periodically and the engine itself improves. The date under every
cost figure tells you which sheet you're looking at.

### The plan cards don't show a total cost

Deliberate — see [Why the cards carry no total](#why-the-cards-carry-no-total). The only total is
**True expected cost**, which is the one worth budgeting against.

---

## PoE2 crafting, briefly

Enough to read the app; not a crafting guide.

### Rarity

| Rarity | Mods |
|---|---|
| **Normal** (white) | none |
| **Magic** (blue) | up to 1 prefix + 1 suffix |
| **Rare** (yellow) | up to 3 prefixes + 3 suffixes |

Rarity goes up, not down — a Transmutation makes white into Magic, a Regal makes Magic into Rare. An
Orb of Annulment removes a mod but does **not** downgrade rarity, which is what makes several recovery
routes possible.

### Currencies the engine models

| Currency | What it does |
|---|---|
| **Orb of Transmutation** | White → Magic, with one random mod |
| **Orb of Augmentation** | Adds the second mod to a Magic item |
| **Regal Orb** | Magic → Rare, adding one mod |
| **Exalted Orb** | Adds a mod to a Rare with a free slot |
| **Chaos Orb** | Removes a random mod and adds a new one |
| **Orb of Annulment** | Removes a random mod |
| **Orb of Alchemy** | White → Rare with a full set of mods |
| **Essences** | Guarantee a specific mod. Lesser / Normal / Greater / Perfect |
| **Alloys** | Guarantee a specific mod on a Rare, like a Perfect Essence ([below](#alloys)) |
| **Bone offerings (Desecration)** | Place a desecrated mod |
| **Forgemarks (reforging)** | Mark mods, then reveal them all as new **fractured** mods ([below](#forgemarks)) |

**Strengths.** Transmutation, Augmentation, Regal, Exalted and Chaos all come in **Basic**, **Greater**
and **Perfect**. A stronger orb raises the *minimum modifier level* the roll draws from: 35 for a Greater
orb and 50 for a Perfect one — except Transmutation and Augmentation, whose Greater and Perfect orbs roll
at **55** and **70**. That is not always an improvement: raising the floor also deletes low tiers from the pool, so a Perfect orb can be
*worse* for a mod whose good tiers sit low. The engine searches all three and picks per step.

**Omens** modify the currency used with them — the ones the engine models are Sinistral (prefix side),
Dextral (suffix side), Light, Crystallisation, Necromancy, the Blackblooded, the Liege, the Sovereign,
**Abyssal Echoes** (reroll a Desecration's three offered mods once — spent only if you do), **Whittling** (a Chaos Orb removes your lowest-level mod instead of a random one) and **Greater
Exaltation** (one Exalted Orb adds two mods).
A *Dextral Exaltation* constrains an Exalt to add a **suffix**; a *Dextral Annulment* constrains an
Annulment to remove one; a *Dextral Crystallisation* constrains a Perfect Essence's removal. They are
different omens for different currencies — check what the plan step actually names before buying.

### Alloys

Alloys are Runes of Aldur currency, and there are thirteen of them — *Runic Alloy*, *Sovereign Alloy*,
*Celestial Alloy* and so on. They carry their own names, and the picker labels their mods **· Alloy**
rather than folding them in with essences.

**Mechanically they behave as a Perfect Essence does**: used on a **Rare**, an Alloy forces its modifier
on and removes one of your existing modifiers at random in exchange. That is why they sit beside the
Perfect Essence rows rather than in a category of their own — the route the planner builds around one is
the same shape.

**Their prices are not remotely alike, though**, and that is the reason to pay attention to the label.
Alloys trade from a few exalts to a few thousand — a Swift Alloy is small change and a Celestial Alloy
is one of the most expensive things a craft can call for. They are priced from their own poe.ninja feed,
like every other currency here. Since the app **ranks plans by cost**, an Alloy step is worth reading
twice before you buy: two plans that look alike can differ by three orders of magnitude on that one line.

**On a full side, an Alloy or Perfect Essence takes from that side only.** If the side its modifier goes on has
room, it can remove any modifier on the item. If that side is full, it removes one from there. Fractured
modifiers are never taken, so on a side with two of them there is only one it can remove.

On some bases they are the majority of what is on offer — on a Wand, most of the guaranteed-mod targets
are Alloys rather than Perfect Essences.

> **One crafted modifier per item, Alloys included — and this is now the game's rule, not the app's
> caution.** The 0.5.0 patch notes say items "can only have 1 crafted modifier at a time", and the
> game's own item data files every Essence, Perfect Essence and Alloy modifier as *crafted*, so all
> three count toward the same one. This paragraph used to say the Alloy half was unverified; it has
> been verified, and the app's behaviour was right all along.
>
> **A socketed *Astrid's Creativity* allows a second** ([Runes](#runes)), which is how a real item
> carries two Alloys at once. Tick it and the planner will aim at both.

### Forgemarks

The Conquerors of Wraeclast reforging currency. You mark modifiers on a Rare, then reveal them at the
Reforging Bench: each mark becomes a new modifier rolled from the item's normal pool, and every revealed
modifier is **fractured**, locked on the item for good.

| Material | Basic | Greater | Perfect | Bases |
|---|---|---|---|---|
| Iron | Crimson Iron | Sanguine Iron | Sovereign Iron | Weapons, Quivers |
| Hide | Scarlet Hide | Incurable Hide | Undying Hide | Armour (incl. Shields, Bucklers, Foci), Belts |
| Gold | Vermilion Gold | Auric Gold | Eternal Gold | Amulets, Rings |

Greater and Perfect raise the minimum modifier level to 35 and 50, as the orbs do.

**The rules the app plays by.** poe2db states two of them: an item that already holds a fractured
modifier cannot be Forgemarked, and what is revealed is fractured. The rest are the maintainer's
reading, not yet confirmed in game:
- the item must be Rare with at least 4 modifiers;
- a desecrated modifier cannot be marked;
- a revealed modifier lands on either side with room;
- it never repeats a family still on the item, but it can bring back the family of the modifier it replaced.

**How the planners use it.**
- **True expected cost.** A Forgemark is offered where it is cheaper. Marking and revealing count as one
  move, so the app never crafts between them. It marks one modifier at a time, or two on one side to set up
  [the essence cycle](#the-essence-cycle).
- **Bricks.** A reveal can fracture a modifier you want *below* the tier you asked for, and nothing can
  remove it. From a white base the plan simply starts over. On an item you hold, the app never offers a
  reveal that risks it.
- **Step routes for an item you hold.** A route can include one Forgemark step that marks one or two
  unwanted modifiers and aims each reveal at a modifier you still need.
- **Step routes from a white base** don't use Forgemarks: on the crafts we measured they never made one cheaper.
- **Gold** (the bench's fee) is not counted.

### The essence cycle

A way to hunt one modifier with bones, on an item whose side holds two **fractured** modifiers and one free
slot:

1. Desecrate the free slot and look for your modifier.
2. Missed? Use an Alloy or Perfect Essence that adds to that side. The side is full, and the desecrated modifier
   is the only one it can remove. This does the job of an Omen of Light, usually for far less.
3. Desecrate again with that side's Necromancy omen: the bone replaces the Alloy's modifier.
4. Repeat 2 and 3 until it lands.

You don't have to ask for it: the true expected cost plays it wherever it is cheapest. It can also set it up:
one [Forgemark](#forgemarks) that marks two unwanted modifiers on that side leaves the two fractured ones. For
that, add **Any prefix** (or **Any suffix**) twice to your target, so the junk may stay. [Craft along](#craft-along) follows it move by move. The loop's
Alloy adds a crafted modifier and an item holds one, so the app doesn't play it when your target includes a
crafted modifier (Essence, Perfect Essence or Alloy) or the item holds one on the other side, or a fractured one.

### Runes

Most runes simply add a modifier and change nothing about how an item is crafted. Two change the
**rules**, and the app plans with them:

| Rune | What it allows |
|---|---|
| **Astrid's Creativity** | a **second crafted modifier** — a second Essence, Perfect Essence or Alloy |
| **Serle's Triumph** | a **fourth suffix** |

Tick the ones you have socketed in the **Runes** row, on either tab. Every planner sees them, so a
craft that is otherwise refused outright becomes plannable — an item wanting four rolled modifiers and
two Alloys is impossible without Astrid's Creativity and ordinary with it. Runes are saved in a shared
workspace link too.

**The item keeps what the rune allowed after the rune comes out.** So a rune is a step in the craft
rather than a permanent passenger, and a plan may end by swapping it for whatever you actually want in
that socket.

**A rune costs a socket, and sockets are not modelled here.** The plan assumes you have a free one;
Artificer's Orbs are not priced, so budget for them yourself.

Six more runes each **add a pool of modifiers** the base cannot otherwise roll. Tick one and its
modifiers appear in the pickers and in every plan; untick it and they leave again.

| Rune | Where it fits | What it adds |
|---|---|---|
| **Thrud's Might** | weapons | Destruction modifiers |
| **Uhtred's Sidereus** | boots | Chronomancy modifiers |
| **Kolr's Hunt** | gloves | Marksman modifiers |
| **Katla's Gloom** | gloves | Decay modifiers |
| **Vorana's Carnage** | helmets | Berserking modifiers |
| **Medved's Tending** | body armour | Soul modifiers |

> **The odds on a pool modifier are an estimate, not a measurement.** The game's data publishes no
> spawn weight for any of these — it reports a placeholder for all 128 — so the app assumes one that
> puts them on roughly the footing of an ordinary modifier. Their *probabilities* are therefore
> ballpark in a way the rest of the app's are not, and any plan that rolls one says so.

The **Aldur** runes are a different thing again: they convert every modifier of one element on the
item into another. The app suggests one by itself when your targets make it worthwhile — you do not
tick those.

### Families

Mods belong to families and an item can hold only one mod per family. This is why "increased Physical
Damage" and "increased Physical Damage and Accuracy" can't coexist. The engine enforces it everywhere,
including in the policy solver's state space.

---

## FAQ

**Do I need to install anything?** No. It's a web page.

**Does it send my data anywhere?** Your crafts are worked out in your browser, not on a server. The site does
send three things: visit counts (Vercel Web Analytics); when something breaks, an error report with a recording
of what was on the page, and page-load timings from about one visit in ten (Sentry); and what you type under
**Rate the app** or **What next**, when you press Send.

**Which patch does it model?** Path of Exile 2 1.0.0 (Conquerors of Wraeclast). Some of its odds are estimates for now — see [Where the numbers come from](#where-the-numbers-come-from).

**Are the probabilities accurate?** They are exact, with one flagged exception (unomened Desecration —
see [Where the numbers come from](#where-the-numbers-come-from)). They're cross-checked against Craft of
Exile and a Monte-Carlo simulator.

**Are the costs accurate?** They're as accurate as the price sheet, whose date is printed under every
figure. Currency and omens are live poe.ninja data; desecration and essence prices are estimates. Compare
plans with them; don't budget to the exalt.

**Why do the two cost figures disagree?** They answer different questions — a fixed recipe versus optimal
play. See [True expected cost](#true-expected-cost--and-why-its-lower).

**Can it plan for belts?** Yes, since 2026-09-02 — every equipment slot is supported. Belts appear as
a single base because all 20 of the game's belt bases share one identical craftable mod pool; they
differ only in their implicit, which is fixed on the base and cannot be crafted.

**What about charms and jewels?** No. Charms are flasks in the game's own data and jewels have their
own affix model, so neither is the 3-prefix/3-suffix rare this tool plans for.

**Does it support Omen of Whittling / Greater Exaltation?** Yes, both.

*Whittling* makes a Chaos Orb remove your **lowest-level** modifier rather than a random one, so it
appears as its own row on the frontier beside the plain Chaos route — compare the two and pick.

The step-by-step routes play Whittling; the **true cost** panel does not, because it does not track each
modifier's level and so cannot tell which one the omen would take. On most crafts that changes nothing —
measured, no four-modifier craft gains from it. On the biggest crafts (five or six modifiers, mostly at
the top tier or without Desecration) a player who uses Whittling can pay well below the true cost shown:
a best-case estimate puts it at up to about half on several of them, and more on the very dearest. That
is the most Whittling could save, not what it will — the estimate lets you pick which modifier goes,
where the real omen always takes the lowest-level one.

*Greater Exaltation* makes one Exalted Orb add **two** modifiers. The step routes reach for it when a
craft needs two more mods: a single orb gets both in either order, where two separate Exalts have to
land them in the order the plan wrote down. It shows up most on expensive orbs, because the omen is a
flat surcharge — one omened Greater Exalt costs less than two of them.

The **true cost** panel does not use Greater Exaltation, and that is deliberate rather than missing:
that model re-chooses after every single orb, so committing to two draws in advance costs it more
flexibility than the omen saves. Both behaviours were measured; see `docs/validation.md`.

**What's an Alloy, and why does the picker call some mods that?** It's Runes of Aldur currency that
forces a mod onto a Rare exactly as a Perfect Essence does, but with its own name and its own price —
anywhere from a few exalts to a few thousand. See [Alloys](#alloys).

**Why does my wand not offer fire mods?** Because it's a cold wand. Wand and staff bases lock to a spell
element, and the **Variant** menu next to **Base** is where you say which one you're holding.

**Why does a step route say "any suffix — a throwaway for the next step to remove"?** A Perfect Essence
or Alloy removes one of the item's modifiers, at random, as it adds its own. When nothing on the item is
a modifier you don't want, the route rolls one on purpose — a *throwaway*, anything on that side — and
the essence on the very next step removes it. Which modifier lands never matters, so the odds stay
exact. Before, a route from scratch let the essence eat one of your *targets* and rolled it again, and a
route from an item holding only mods you want had no route at all.

---

## Glossary

| Term | Meaning |
|---|---|
| **Affix** | A prefix or suffix |
| **Tier** | Quality band of a roll. T1 is best; higher tiers need higher item level |
| **Family** | Group of mutually exclusive mods; one per item |
| **Pareto frontier** | The set of plans where none is both cheaper per run and likelier than another |
| **True expected cost** | Expected cost under *optimal play*, recovering after bad rolls instead of restarting |
| **Policy** | The rule "in this state, do this" — what the MDP solves for |
| **ex** | Exalted Orb, the unit costs are quoted in |
| **ilvl** | Item level; gates which tiers can roll |
| **Fractured** | A mod locked onto the item; can't be removed or rerolled |
| **Desecrated** | A mod a bone placed: one from the desecrated pool, or an ordinary one |
| **Alloy** | A Runes of Aldur currency that forces a mod onto a Rare, as a Perfect Essence does |
| **Variant** | The sub-choice within a base category — attribute for armour, spell element for wands and staves |

---

## Getting help

- **[Discord](https://discord.gg/RvxCWyFF3D)** — fastest, and the best place for "is this craft sane?"
- **[GitHub Issues](https://github.com/Dboire9/POE2_HTC/issues)** — bugs, with the **Copy link** URL for
  the workspace that shows the problem
- **[GitHub Discussions](https://github.com/Dboire9/POE2_HTC/discussions)** — feature ideas

The app also has a **Report a problem** control. It builds a complete report — app version, patch,
price basis, and the craft you were running — as a block you copy and paste wherever you like: Discord,
a GitHub issue, a message to a friend. It doesn't file anything for you.

**Rate the app** (the 💛 button in the header) is the quickest way to say how it's going: pick 1–5
stars, say what's good and what isn't if you like, and send. No email, no name, no account — only the
stars, your words and the app version are sent. An invisible check keeps bots out; you never see a
puzzle.

**What next?** (the 💡 button beside it) asks the other question: what should the app do next? Write it
in your own words — a feature, a tab, an item class it should plan — and send. It goes to the same place
as ratings, kept apart from them, with the same privacy: only your words and the app version.

---

*This is a third-party tool and is not affiliated with or endorsed by Grinding Gear Games.*
