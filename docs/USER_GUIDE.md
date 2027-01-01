# User Guide — POE2 How To Craft

This guide covers the app as it runs at **[poe2htc.com](https://poe2htc.com)**. It explains every panel,
what each number means, and — just as importantly — what each number *doesn't* mean.

If you want the maths rather than the buttons, read [ALGORITHM.md](ALGORITHM.md) instead. This guide and
that one are meant to agree; if they ever don't, ALGORITHM.md is the one that's right.

Short pages on one subject: [a craft step by step](https://poe2htc.com/how-to-craft), [what a craft costs](https://poe2htc.com/crafting-cost),
[Desecration and omens](https://poe2htc.com/desecration), [Forgemarks](https://poe2htc.com/forgemarks),
[a first weapon without trading](https://poe2htc.com/first-weapon) and [what the site can do](https://poe2htc.com/what-it-does).

## Table of Contents

- [Getting started](#getting-started)
- [Your first weapon](#your-first-weapon)
- [The screen](#the-screen)
- [Plan from scratch](#plan-from-scratch)
  - [1. The base and the item level](#1-the-base-and-the-item-level)
  - [2. The modifiers you want](#2-the-modifiers-you-want)
  - [3. Options](#3-options)
  - [4. Find the cheapest craft](#4-find-the-cheapest-craft)
- [Reading the answer](#reading-the-answer)
  - [Average cost](#average-cost)
  - [The spread](#the-spread)
  - [Craft along](#craft-along)
  - [The steps](#the-steps)
  - [Prices](#prices)
  - [Closest crafts for your budget](#closest-crafts-for-your-budget)
- [More about this craft](#more-about-this-craft)
  - [Buy a head start](#buy-a-head-start)
  - [Sell it](#sell-it)
  - [Check my method](#check-my-method)
  - [Every situation](#every-situation)
  - [Fixed step lists](#fixed-step-lists)
- [I have an item](#i-have-an-item)
  - [Finish this item](#finish-this-item)
  - [Odds of one orb](#odds-of-one-orb)
  - [Reforge odds](#reforge-odds)
  - [Wanted items](#wanted-items)
- [Search effort](#search-effort)
- [Currency I don't have](#currency-i-dont-have)
- [Sharing a workspace](#sharing-a-workspace)
- [Tablets](#tablets)
- [Where the numbers come from](#where-the-numbers-come-from)
  - [Videos that helped](#videos-that-helped)
- [Troubleshooting](#troubleshooting)
- [PoE2 crafting, briefly](#poe2-crafting-briefly)
- [FAQ](#faq)
- [Glossary](#glossary)
- [Getting help](#getting-help)

---

## Getting started

Open **[poe2htc.com](https://poe2htc.com)**. There is nothing to download and no account. Your crafts are
worked out in your browser. The site counts which crafts people look for, never who looks for them, and you can switch
that off (see [the FAQ](#faq)). What you type leaves your machine only if you send a rating or a "What next?"
message (see [Getting help](#getting-help)).

Four things to do:

1. Pick your base.
2. Add the modifiers you want.
3. Press **Find the cheapest craft**.
4. Use the orb under **Next move**.

Not sure what to ask for? An empty **Plan from scratch** tab shows **New here? Start with a ready craft**
beside your choices (first, on a phone). It opens on **Starter**, a first weapon made from currency you find
(see [Your first weapon](#your-first-weapon)). The other chips hold 15 ready crafts by build type:
**Caster**, **Attack**, **Minion**, **Defence**. Each is cut from an item a real build wore (gear read on
2026-09-16) and says which class. One click loads a craft and works it out. **Hide** folds the card to one
line, **Crafts to try**, and it stays folded on your next visit in this browser.

The first load fetches the modifier data for game version 1.0.1: about 1.7 MB, about 130 kB once compressed
(measured 2026-12-13). After that the page works offline.

Running it yourself? `npm run dev` serves it at `http://localhost:5173`; see [DEVELOPMENT.md](DEVELOPMENT.md).

---

## Your first weapon

The **Starter** chip makes a first weapon from what you pick up while you play. You buy nothing.

1. Find a white (Normal) base of the weapon you use.
2. Type its item level in **Item level of your base**.
3. Pick your weapon under **Your weapon**. Its recipes show below.
4. Pick a recipe. The app loads it and works out the plan.

**A recipe is two modifiers.** The weapon is done when it has them; the others can be anything. Each is asked
at the best tier your base's item level can roll, or up to two tiers below it, so the same recipe works on a
level 8 base and a level 60 one.

| Weapon | Recipe | It is done with | Item levels | Bases it uses, on average |
|---|---|---|---|---|
| Bow, Crossbow | A hard-hitting … (**Easy**) | Adds Physical Damage, and any one of: increased Physical Damage, increased Physical Damage and Accuracy, Adds Fire, Cold or Lightning Damage | 8–64 | 1–4 |
| Bow, Crossbow | A fast-attacking … (**Better**) | Adds Physical Damage and increased Attack Speed | 8–64 | 3–12 |
| Quarterstaff, Spear, One Hand Mace, Two Hand Mace | A hard-hitting … (**Easy**) | as the easy Bow | 8–64 | 1–4 |
| Quarterstaff, Spear, One Hand Mace, Two Hand Mace | A fast-attacking … (**Better**) | as the better Bow | 8–59 | 3–11 |
| Wand, Staff | A fast-casting … | more Spell Damage (or more Spell Damage and Mana) and increased Cast Speed | 8–65 | 2–10 |
| Sceptre | An ally-boosting Sceptre | increased Spirit (or Spirit and Mana) and Allies in your Presence deal increased Damage | 8–65 | 3–17 |

Start with the **Easy** recipe if you have few bases. The **Better** one makes a stronger weapon and takes
more of them. A recipe outside its item levels is greyed out, with the reason. Above item level 65 no
starter recipe is offered: pick a build type instead.

**What you'll use.** A starter recipe has no cost in Exalted Orbs. The result is headed **What you'll use**
and lists each orb and Essence with how many the plan uses on average, and how many bases. A hard-hitting Bow
on a level 16 base reads: Orb of Transmutation about 1, Lesser Essence of Abrasion about 1, Orb of
Augmentation about 1 for every 2 crafts, Lesser Essence of Flames about 1 for every 5 crafts, bases about 1.
These are averages: one weapon can take more, or fewer.

**How the plan goes.** Use an Orb of Transmutation on the base. If it shows one of the two modifiers, an
Essence adds the other and the weapon is done. If it shows something else, an Orb of Augmentation gets another
try. If that misses too, the plan starts over on a new base. **Craft along** walks you through it: it names
the next orb, you say what happened.

**Why no prices.** Late in a league nobody trades low-level Essences, so trade prices make a first weapon look
expensive: a level 12 Quarterstaff with two modifiers read 80–108 Exalted Orbs on 2026-11-10. So a starter
recipe is planned on what a new player finds, using the app's own estimate of how common each orb and Essence
is, not trade data. Only what you find is used: Orbs of Transmutation, Augmentation and Alchemy, Regal,
Exalted and Chaos Orbs, and Lesser and plain Essences. Nothing Greater or Perfect, no omens, no bones, no Orb
of Annulment. The switch above the result, **Counted in what drops** / **Priced on the trade market**, shows
the same craft both ways.

---

## The screen

The tabs are at the top:

| Tab | Use it when |
|---|---|
| **Plan from scratch** | You have (or can buy) a white base and want to craft it up |
| **I have an item** | You hold an item with modifiers on it and want the best move from *here* |
| **Tablets** | You're rolling a Precursor Tablet (see [Tablets](#tablets)) |

Beside them are **Guide**, **Discord** and **Feedback and links** (rating, ideas, problem reports).

On a wide screen, what you want is on the left and the answer on the right. On a phone it is one column, with
a bar at the bottom holding the main button, then the progress with **Cancel**, then the cost, the first orb
and **See the plan**.

If you change anything after an answer, the old answer stays, dimmed, marked **for your previous choices**,
with an **Update** button.

---

## Plan from scratch

### 1. The base and the item level

The top line says the base and item level, for example "Wand, any element, item level 82". Press **Change** to
pick another.

- **Base**: the item type. The modifiers on offer change completely with the base.
- **Variant**: shown only when a base splits. Armour splits by attribute (the Str/Dex/Int bases roll
  different modifiers). Wands and staves split by spell element: a Frigid Wand cannot roll fire spell
  modifiers, so picking the wrong variant hides what you were looking for. Amulets and Rings split by how many
  modifiers they hold: most take 3 prefixes and 3 suffixes, a Dusk Amulet 4 and 2.
- **Item level**: of the white base you start from. A tier that needs item level 82 cannot roll on an
  item level 75 base.

A base whose odds are partly estimated says **odds estimated** on that line.

### 2. The modifiers you want

Press **+ Prefix** or **+ Suffix**. A list opens with a search box that looks on both sides. A Rare holds at
most 3 of each, and the buttons count them ("2 of 3"). Pick a modifier and it is added at the best tier your
item level can roll.

**Any elemental resistance**, on top of the suffixes of armour and jewellery, asks for Fire, Cold or Lightning, whichever lands, at one
tier for the three. It is often half the price of asking for one of them. Its **⋯** has **Set each on its own**, for a tier or a mark of
one alone. Chaos Resistance is not in it, because its tiers roll other values.

Change **any one** to **any two** for two different ones, whichever land. It takes two of the suffix places.

A modifier that cannot be added says why: **Needs item level N**, or **Can’t be on one item with** another
one you already chose. PoE2 allows one modifier per family on an item. A modifier marked **odds unknown** has
no published weight yet: a cost or a chance worked out with it means nothing.

Modifiers that no plain orb rolls carry a tag, because what places them changes the whole route:

| Tag | What places it |
|---|---|
| **Essence** | A regular Essence. Needs a **Magic** item; forces its modifier and turns the item Rare |
| **Perfect Essence** | A Perfect Essence, on a **Rare**. Forces its modifier on and removes one at random |
| **Alloy** | An Alloy: works like a Perfect Essence, a different currency (see [Alloys](#alloys)) |
| **Desecrated** | A bone (a Desecration) |

Each row then has:

- **A tier list.** It means *this tier **or better***, so "tier 3 or better" accepts tiers 3, 2 and 1. A tier
  your item level cannot roll is not offered; one you had already chosen stays, marked **needs item level N**.
  Asking for the best tier on six modifiers is what makes a craft cost billions.
- **✕** removes it.
- **⋯** opens three choices:

| Choice | What it does |
|---|---|
| **Already fractured on my base** | The base has this modifier locked on. It is never removed or rerolled, and the plan starts from a Rare. Tick every one your base has: a Fracturing Orb locks one modifier, a [Forgemark](#forgemarks) reveal can lock several |
| **Must have (for the budget)** | Shown once you type a Budget. The budget search never swaps or drops it |
| **Or another modifier…** | Adds an alternative: the place counts as filled by whichever one lands. It can cut the cost by a lot. The average cost takes 9 modifiers at most, alternatives included; past that a tag says so beside the button |

**Other modifiers are fine**, a tick box under your modifiers, says you only care about the ones you picked. The craft is then done
as soon as the item holds them, whatever else is on it, and the places you did not name may also end empty. Unticked, every other modifier
has to come off, which is often most of the cost: of 78 crafts players asked for, half were at least a third cheaper ticked. While it is
unticked, a button beside the average cost says what the ticked craft costs, when that is clearly less ("146 ex if other modifiers are
fine"): press it to switch. It comes a moment after the answer. The box and the button are on **I have an item** too. There, the rest of your item
may stay or go, whichever is cheaper: to be sure a modifier stays, press **Keep** on it.

**Any prefix will do / Any suffix will do** says the same for one place at a time; ticking the box above replaces it. It is the last line of each list. It is a place on the finished item
whose content you do not care about: the craft is done with *anything* in it, and equally with *nothing* in it
(you can Exalt or Desecrate it afterwards). Two things to know:

- It takes up a place, so three named suffixes plus a free one is four, and the list refuses it.
- The fixed step lists cannot use it, because every step names the modifier it aims for. The average cost can.
  On **I have an item**, the step lists do use it: there the choice is made before any orb is spent.
- The average cost may spend a cheap **Essence just to fill it**: the Essence makes a Magic item Rare and its
  modifier is certain to land on that side. The fixed step lists never do.

### 3. Options

**Options** is open under the button; press its title to fold it to one line that lists what is set. Inside:

- **Budget** (ex, optional): adds [Closest crafts for your budget](#closest-crafts-for-your-budget).
- **Base cost** (ex, optional): what another white base costs you. At 0 (or blank) the plan throws a
  nearly-finished item away rather than pay to fix it. That is right if you farm your bases and wrong if you
  buy them.
- **Search effort**: see [Search effort](#search-effort).
- **Must end as a Rare**: shown only when everything you want fits on a Magic item (one prefix and one suffix
  at most, on most bases). Without it, the plan may stop on a Magic item.
- **Runes** you have socketed (see [Runes](#runes)).
- **Currency I don't have** (see [below](#currency-i-dont-have)).
- **Copy link** and **Reset**.

A price can be typed with a dot or a comma. A value that is not a price turns red and holds the button.

### 4. Find the cheapest craft

Press **Find the cheapest craft**. The page stays usable while it works; you get a progress bar and a
**Cancel** button. If the button is greyed, the line under it says why. Long solves are normal (see
[Search effort](#search-effort)).

---

## Reading the answer

The answer has three tabs, each with its key number: **Best plan** (the average cost), **Fixed step lists** (the
chance of a clean run) and **Every situation** (the whole plan drawn). The site reopens on the one you last used.
**More about this craft** is under all three.

**Best plan** reads from the top: the average cost, how far one craft can run past it, the next move, the steps.

### Average cost

The **Average cost** is what the craft costs on average if you follow the best plan. The plan does what a
careful crafter does: after a miss it looks at what you are holding and picks the best move *from there*
(annul it, chaos it, carry on, or bin the item and start again when that is cheapest). It weighs orb strengths
and omens too. It is solved exactly, not simulated. The same cost follows in the other two orbs, at the price sheet's rates.

The tags beside it say what to be careful about. Each has an ⓘ:

| Tag | Meaning |
|---|---|
| **odds estimated** | Some weights behind the odds are estimates (see [Where the numbers come from](#where-the-numbers-come-from)) |
| **cost not meaningful** | One of your modifiers has no published weight: do not read the figure |
| **at most** / **at least** | The solver stopped before the number settled: the real cost is at most (≤), or at least (≥), this |
| **base free**, or **+ X base** | The first white base is not in this figure. "+ X base" counts it in the spread |
| **some prices estimated** / **prices** *date* | What the price sheet rests on, and its date |
| **ends as a Magic item** / **can end as a Magic item** | Everything you asked for fits on a Magic item, so the plan stops there. Tick **Must end as a Rare** if you need a Rare |

A figure never looks more certain than it is. With no tag saying "at most" or "at least", it is settled; raise
**Search effort** and run again to turn a bound into a settled figure.

**"At most" without Desecration.** With a bone priced, a craft from a white base may also Desecrate, which
makes the problem several times bigger. So such a craft is solved **without Desecration first**. If the solve
with bones then runs out of time, you get the plan without them: its cost is "at most", because bones can only
make the craft cheaper (by 40 to 70% on the big crafts measured). Raise Search effort to find out how much
they save.

### The spread

One craft is a draw: most cost less than the average, a few cost several times it. So under the cost you choose your risk, either way round:

- **To finish 50%, 80% or 90% of the time**, it says about how much to have ready. Your pick is remembered.
- **With what you have**, it says how often you finish. Type it in ex, chaos or div; a **Budget** typed under Options fills it in.

Both follow the same plan, the one that costs least on average, start overs included. **Show the spread** adds the median, the
luckiest and unluckiest 1 in 10, and a curve of how often a craft finishes within a budget.

It appears by itself after a quick answer. After a slow one, press **Play it out**. From a white base, every
craft counts the base it starts from. A long craft fits only a few hundred tries, and is marked **rough**. A bound ("at most", "at least") has no spread.

### Craft along

**Next move** names the orb to use now, the omens to have active, and what it **aims for**. No orb lets you
pick the result.

**Craft along** follows the plan with the game open. It shows your item as the plan sees it and the next move.
Use that orb, then pick **what happened** from the list (each with its chance), and the next move comes up. It
keeps count of what you have spent, at the plan's average price per move, beside what finishing still costs on
average.

- **A Desecration** offers three modifiers and you keep one, so it lists what to keep, best first. When the
  plan uses an **Omen of Abyssal Echoes**, a line marks where to reroll: if all three are below it, throw them
  back once and keep the best of the new three. The new three are on the same side, so prefixes and suffixes can
  each have their own line.
- **Start over** means the plan bins the item: finishing it would cost more than a new base.
- **Undo** takes back a mis-click; **Start again** goes back to the start. Your place is kept in this browser.
- **Lost your place?** Copy the item in game (Ctrl+C), paste it in the panel, press **This is my item now**.
  Every line has to be read first. It refuses, and says why, an item the plan never holds (another kind of
  base, a fractured modifier it was not worked out with, a Magic item in a Rare-only plan).

On a cost shown as "at most", Craft along still follows a plan that finishes, and every cost to finish reads
"at most". A cost shown as "at least" has no plan known to finish, so there is no Craft along.

### The steps

The way most crafts that finish go, one row per orb. Each row says:

- the orb, with its omens;
- how often it does what it is played for ("about 1 in 12");
- what it **aims for**, or what it usually changes (for example "adds an unwanted suffix");
- **can finish the item outright**, where it can;
- **On a miss**: what to do next. Play it again, start over on a new base, or use another orb. "usually" means
  other misses lead elsewhere.

The first five rows show; **Show all N steps** opens the rest. No row carries a cost, and there is no total:
the average cost above is the total.

### Prices

Beside each orb is what using it once costs, its omens included. **Prices**, the last fold of the answer, lists every
currency the craft uses: how many on average, and what one costs on poe.ninja. The chip at the top of the list says when
a price last moved; the site looks every hour.

Pick **ex**, **chaos** or **div** at the top of the list to read every price that way, beside the orbs too. The average
cost keeps its own unit.

If you see another price in game, type it in the box beside that currency, in ex, chaos or div, and press **Update**.
The whole plan is worked out again, so the steps can change as well as the cost. The cost then says how many of your
prices it counts.

- **0** counts a currency as free: one you already have plenty of.
- Your prices are kept in your browser and count on every tab, for every craft, until you clear the box or press **Use
  market prices**. One this craft does not use still shows in the list, marked "not in this plan".
- The Exalted Orb has no box: every price is counted in it.
- A share link does not carry your prices. Starter recipes ignore them, since they count what drops.

### Closest crafts for your budget

With a **Budget** typed, this shows above **More about this craft**: *"what is the best item this money can
actually finish?"*. Each card is a real item with your **chance within** the budget following one fixed step
list, the modifiers on it, what **you give up** against your target, what **one run costs**, and **Show the
steps**. They run from closest to what you asked for, so the odds rise as you read down. The first three and
the **best fit** show; **Show all N** opens the rest. Every miss buys another base, at your Base cost. A base
with a fractured modifier can't be bought again, so there each chance is for a single run (**one run**).

The first card is always **your target**, however hopeless. **Must have** (under ⋯) stops the search from swapping or
dropping a modifier. "No craftable alternative found" is **not** about your budget: nothing near the target
could be planned at all, usually a tier above your item level or a modifier that cannot roll on the base.

---

## More about this craft

Each line opens. Its right side answers on its own (for example "pay at most 317 ex").

### Buy a head start

Every item you could **buy** that already carries some of your modifiers, one card each, and what finishing
from it costs. **From scratch** at the top is the figure they are compared with.

- **Pay at most** is crafting from scratch (a white base plus the craft) minus the cost to finish from that
  item. Pay less and you come out ahead. *not worth buying* means finishing from it costs as much as starting
  over.
- **Then finishing it costs** follows the best plan. It still drops the item for a white base when that is
  cheaper than repairing it: what you paid is spent either way.
- You choose **Modifiers already on it** (2 to start with). Magic and Rare items are both listed. A Magic item
  only carries modifiers an orb rolls, because the plan has no other way to put one on it.
- **Show the steps** draws how to finish from that card.
- The trade link opens the official trade site on that item. A **≈** means the search is looser than the item,
  so look at the listings. The app only builds the link; your browser opens it.
- Type the **Trade price** you find (**Prices in** ex, chaos or div). The **best buy** is marked, and a line
  says whether it beats crafting from scratch. The cards stay where they are while you type.

Each card assumes the **rest of the item is empty**: a listing with other modifiers costs more to finish. The
list needs a settled cost; when the solve stopped early it offers **Compute again** at the next Search effort.
It is not available from a fractured base, which has no white base for a bought item to replace.

### Sell it

Type what the finished item **sells for**. A trade link beside the box finds what it goes for.

- **Profit** or **loss per item**: the price, less the white base and the average cost, with what you spend
  and what it sells for under it.
- Once the spread is known: **Will one craft pay?** says how often. Open it for **Plan a run** (how many items
  to craft to come out ahead 9 times in 10, what that run makes, and what to have on hand before sales pay you
  back) and **How is this worked out?** (every move the played crafts used, how often and at what price).

The price is kept in this browser. On a fractured base, what the base cost you is not counted. A bound gets no
verdict: raise Search effort first.

### Check my method

You already craft a certain way — "Transmute, Regal, Exalt; annul a bad suffix; bin it on two unwanted modifiers".
**Check my method**, a line under **More about this craft** on the Plan tab, prices that way exactly and
shows where it loses money against the best plan.

Open it and write your method as **rules**, read top to bottom. A rule reads **When** … **and** … **use** …:
one or more tests on the item, then a move. The first rule whose tests all hold wins; the **Otherwise** row,
always last, plays where no rule does. **+ Add a rule** adds one and **+ Add a test** adds to it. A test reads:

- a **modifier you want** — on the item, missing, blocked (rolled below your tier, or its family taken), or on the item and fractured;
- how many **prefixes / suffixes / modifiers you did not ask for**, or how many **open** prefixes or
  suffixes, **exactly**, **at least** or **at most** a number;
- the **rarity**; whether a **Fractured modifier** is on the item and whether it is one you asked for; and, on a craft
  with Desecration, the same for a **Desecrated modifier**, or whether the **Mark of the Abyssal Lord** is there, and on which side.

A move is any orb the average cost plays — Transmutation, Augmentation, Regal and Exalted Orbs at each strength,
an Orb of Alchemy, Exalts and Annulments with their side omens or the Omen of Light, an Exalt with catalysts on a Ring or an Amulet, Chaos, an Essence or Perfect Essence for a
modifier you want, the **Essence of the Abyss** (on an item with its Mark, a rule's Desecration is the bone that replaces it), an Essence that only fills a free place,
a Desecration with its omens, a Fracturing Orb, a Forgemark on the modifier you name — or **Start over with a new base**. Only what you have is
offered: anything ticked in [Currency I don't have](#currency-i-dont-have) is left out. Add rules, move them
with ↑ ↓, remove them with ✕. Your rules are kept in this browser for that craft; another craft starts empty.

Not sure where to begin? **Start from the best plan** fills in the best plan as rules and checks them
straight away — then change what you would do differently. Each rule keeps only the tests it needs, and
together they cost exactly what the best plan costs. That is for a plan that fits in 20 rules or fewer:
on a big craft the best plan can take hundreds (a five-modifier top-tier Wand took 457), which nobody
can read. Then — and on crafts where no rules can say the plan exactly, because two of its items
read alike to every rule (a test reads a slot, not which of its alternatives is on the item), or because it plays a move no rule names — it fills in
only the plan's **first moves**: up to six rules for the items the plan passes most often, the white base
first. Wherever one of them applies on the way the best plan goes, it plays a move as good as the best
plan's (where two items read alike, the move for the first of them). Everything else falls to Otherwise. It does not check them on its own — a few first moves rarely finish a
craft. Add your own rules from there, then press **Check my method**.

Press **Check my method**:

- **Your rules**, **The plan** and the **Difference**, per finished item. When the plan is only known as
  "at most", the difference cannot be measured until a higher Search effort settles it.
- **What a craft can cost with your method**: the spread, as in [The spread](#the-spread).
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

**What it cannot do (yet).** A test reads a modifier you want as a whole slot (any of its alternatives)
and unwanted modifiers only as a count: the average cost cannot tell them apart, so neither can a rule. Where your method
Desecrates, it keeps the offered modifier the best plan would keep. It is on the Plan tab only, and on
trade-market prices only — not on a starter recipe counted in what drops. When the best plan is shown as
"at most", your method's cost is shown alone: the gap cannot be measured against a bound.

**Fracturing Orbs and Forgemarks.** A Forgemark marks and reveals in one move: say what it goes on, such as *a prefix you did not ask for* or *what
blocks Life*. Tick **with a Fracturing Orb before the reveal** to use the orb in between, and name a second mark if you like. When the wrong
modifier gets fractured and the item can't be finished any more, your method starts over whatever its rules say, and the result tells you so. On a cheap craft the
check answers that the orb can never pay: it costs as much as the whole craft.

### Every situation

The third tab of the answer. The whole plan as a graph: every item state you can reach, and each move. Click a box to see its **Best move**
and its **cost to finish**, and to highlight its route. It can name:

| In the box detail | Meaning |
|---|---|
| **Target modifiers held** | Which of your modifiers the item already has |
| **Blocked** | A modifier of yours whose family another roll holds. The roll came too low, or it is another modifier of the family. Annul it first |
| **In the way** | A modifier you didn't ask for that blocks one of yours |
| **Unwanted to clear** | Modifiers you didn't ask for that take room you need |
| **Placed by a Desecration** | Desecrated modifiers, which behave differently under Annulment |

A dashed red line is a miss. "No steps to show yet" means the solve stopped before the plan settled: raise
Search effort.

### Fixed step lists

The second tab of the answer; its line is the likeliest list's chance. A fixed step list is a sequence of orbs you
follow without checking back, each step aimed at a named modifier.
Each list shows its **chance per run** and **what one run costs**, never a total (see below), then its
steps: the orb, the chance that step lands, and what it **aims for**. One miss on any step and the run is
over. The lists shown are the ones nothing else beats on both cost and chance, the likeliest first: three of
them, then **Show all N lists**. They read higher than the
average cost because a step must hit a named modifier, where the best plan takes whatever lands.

A list may use a bone instead of an Exalted Orb, for any modifier: a bone shows three and you keep one. With an **Omen of Abyssal Echoes**, throw the three back
if yours isn't there. The omen is spent only then, so the step's price counts it as often as that happens.

When there is no average cost to show, the panel says why, offers **Compute again** at the next Search effort
if time ran out, and puts these lists under it by themselves.

**Why no total.** A total for a fixed list would assume that every miss costs only a new white base. You only
have one of the Rare in your stash, and nobody bins an item holding five of six wanted modifiers: they annul
the bad one and carry on. That is what **Average cost** works out, and it may still start again when that
really is cheapest.

---

## I have an item

For an item you already hold. Paste it, or **build it by hand** just below: both are
open on the page.

1. **Your item.** In game, hover the item and press **Ctrl+Alt+C** (it includes tiers), then paste it.
   The game can be in any language but Simplified Chinese; the modifiers show in English.
   Or set its base, item level and rarity under **Or build it by hand**, and add its modifiers with **+ Prefix**
   and **+ Suffix**. Its modifiers show as rows, each with an **✕**. Pasting again swaps the item.
   A modifier from a rune's pool is marked **from** that rune, and the rune is ticked for you.
2. **Check each tier.** Each row has a list showing the tier your item is rolled at. A modifier at or above the
   tier you ask for is **kept**; one below it has to come off and be rerolled.
3. **Mark fractured and desecrated modifiers** under a row's **⋯**, because they change what your orbs may
   touch:
   - **Fractured (locked on the item)**: never removed or rerolled, and left out of what an Annulment, Chaos or
     Essence can take at random, which *raises* the odds those orbs hit something you did want gone. Mark every
     one your item has.
   - **Placed by a Desecration**: the mark follows the **modifier, not the pool**: a bone that happened to
     place an ordinary one marks it just the same. While an item carries a marked modifier another bone won't
     touch it, so removing that modifier is what buys you a second Desecration.

**Rarity** is the item you hold, not the one you want. A **Magic** item (1 prefix, 1 suffix) is a good start:
it is opened with a Regal or an Augmentation.

Then pick **Finish this item** (the default) or **Odds of one orb**.

### Finish this item

Under **What it should become**, say what the item should end up as:

- Each modifier already on it has a **Keep** button; **Keep all** takes them all while you have asked for
  nothing.
- **+ Prefix** and **+ Suffix** add others, and a row's **⋯** adds **Or another modifier…**.
- Each row says **on your item**, or **needs a better tier than yours**. A line above counts what is there, what
  has to be rolled again and what has to be added.
- Anything on your item that you did not ask for is unwanted and gets removed, unless a free place may keep it or you tick **Other modifiers are fine**.

**Another like it costs** (optional): type a price if you can buy more items like this one. The plan may then give yours
up and buy the next where that is cheaper than fixing it, and it may take a reforge that can lock in the wrong modifier.
The average cost counts every item it buys, not the one you hold. Leave it empty if yours is the only one.

**Options** holds Search effort, **Must end as a Rare** (for a Magic item whose target fits on a Magic item),
runes, currency you don't have, **Copy link** and **Reset**.

Then press **Find the cheapest craft**. The answer reads as on the Plan tab: average cost, spread, next move,
Craft along, the steps, then **More about this craft**.

At the top, **Start over or keep going?** puts two costs side by side: finishing your item, and the same modifiers on a white base. The second comes a
moment after the first, and the cheaper one is marked. When that is the white base, your item costs more to fix than to replace, usually because of modifiers that have to
come off first. When a cost is only "at most" or "at least" and could still go either way, neither is marked. White bases
are counted as free until you type what one costs in **A white base costs**: a plan that starts over often uses many, so even a cheap base can change which side wins.
**Plan it from white** opens that craft on
**Plan from scratch**, filled in and solved. If you had another craft there, **Undo** brings it back.

**More about this craft** holds:

- **What to buy instead**: a trade search for the finished item, and **What to look for when you buy one**: the
  best modifiers to already have on a bare base, and what finishing costs from there. Unlike **Buy a head
  start**, you keep the item, so the plan starts over only if you said what another like it costs.
- **How far along your item is**: **Your item has done N% of this craft**, measured in **currency, not in modifier
  count**. Holding four of six modifiers is not 67% of the work, because the last is by far the hardest: on one
  measured Wand craft, four of six came to **4.4%**, and the last one was 53% of the cost. When your item is
  *behind* a clean start, unwanted modifiers taking places and families you need, the panel says so without
  opening anything: a Wand with three of them measured 489 ex worse than a bare base.

**Fixed step lists** and **Every situation** have their own tabs, as on the Plan tab.

### Odds of one orb

*"I'm holding this. What does one orb do?"* Pick the **Modifier to add** (**+ Prefix** or **+ Suffix**), the
**Modifier to remove or fracture**, or both. **Odds with each orb** then lists every currency that could do it: the chance
**one orb** does exactly that, as "about 1 in N" with the percentage, and the price of one orb.

**Which currencies it checks**, exactly — this list is the whole list:

| | when |
|---|---|
| **Exalted Orb** | Rare, you named a modifier to add |
| **Chaos Orb** | Rare, you named a modifier to add and one to remove |
| **Desecration** | Rare, you named a modifier to add |
| **Desecration (Ancient bone)** | …where the price sheet prices one |
| **Desecration + a boss omen** | …and that modifier is a desecrated one |
| **Desecration, replacing the modifier to remove** (alone, + a Necromancy omen, + a boss omen) | …you also named one to remove, and the side (or the whole item) is full |
| **…+ Omen of Abyssal Echoes** | each Desecration row that adds, again, where the sheet prices the omen |
| **Perfect Essence** | Rare, and the modifier you want is a Perfect-Essence one |
| **Perfect Essence + a Crystallisation omen** | …and you named one to remove, on the side that omen can reach |
| **Orb of Augmentation** | Magic, you named a modifier to add |
| **Regal Orb** | Magic, you named a modifier to add |
| **Essence** | Magic, and the modifier you want is an Essence-only one |
| **Forgemark** (each grade the sheet prices) | Magic or Rare, you named both: it marks the one to remove, and the odds are that the reveal lands your add |
| **Orb of Annulment** | you named a modifier to remove |
| **Annulment + Omen of Light** | …and a bone placed that modifier |
| **Fracturing Orb** | Rare, you named a modifier of yours: the odds it locks that one |
| **Exalted, Chaos, Annulment or Desecration + its omens** (a side omen, Whittling, or both) | …where that is surer than the orb alone, and nothing as sure costs less |

Every orb that adds a modifier also appears at **Greater** and **Perfect** strength, when the price sheet
lists one and it can actually land the modifier you asked for.

**A stronger orb is not automatically a better one**, and this is the main thing the strength rows are
for. A Greater or Perfect orb rolls only the *better* tiers — which raises your odds when you want a
top-tier modifier, and *lowers* them when any tier would have done, because the low tiers that also counted
have been cut out of the pool. On a Wand wanting `#% increased chance to Shock` at any tier:

| | chance | cost |
|---|---|---|
| Exalted Orb | 3.96% | 1 ex |
| **Greater** Exalted Orb | **4.54%** | 7.1 ex |
| **Perfect** Exalted Orb | 3.70% | 814 ex |

The Perfect orb is worse *and* 800 times the price. A strength that cannot land the modifier at all
is not listed rather than shown crossed out — the plain row above it already explains anything that
rules the modifier out entirely.

**About the Essence rows.** A Perfect Essence adds its modifier **for certain** and takes one of your
existing modifiers at random in exchange, so the only thing worth quoting is *which* modifier it eats — name the
one to remove and the row gives you the odds it takes that one. The Sinistral and Dextral Crystallisation
omens restrict it to prefixes or to suffixes, and only the omen that can actually reach that modifier
is offered. A regular Essence is a Magic-item move: it forces its modifier and turns the item Rare, at 100%.
**Essence of the Infinite** is the one exception: it gives a random attribute among those the base can roll, so it
is certain on a pure base, one in two on a two-attribute armour and one in three on an Amulet.

**An Essence can stand in for a rolled modifier.** An Essence's modifier is the rolled one at a fixed
tier — a Greater Essence of Insulation gives exactly the 31–35% Fire Resistance a T3 roll does. So when
you ask for a modifier at a tier an Essence reaches, the planner may force it with that Essence instead
of rolling for it, and it does whenever that is cheaper: on nine of the fifteen build-type ready crafts it
costs 5–96% less. You don't need to add the Essence yourself. A **Perfect Essence** can stand in the same way, on a Rare
you hold too: the Essence of Hysteria gives a T2 *increased Damage with Bow Skills* on a Quiver, and one modifier on Amulets,
Belts, Body Armours, shields and Rings. The planner tries it where the craft costs at least twice the Essence.
A regular Essence works from a white base or a Magic item (a Rare
can't take a regular Essence), and it uses the item's one crafted modifier. On most modifiers the
Greater Essence is a T3, so a T1 or T2 ask is usually still rolled — but where an Essence does reach
higher (the Greater Essence of Opulence is the T1 Item Rarity), it is offered there too. Tick the Essence
levels under *Currency I don't have* and the planner leaves them out. An item never holds both the rolled
modifier and the Essence's: one modifier per family.

**About the Desecration rows.** A bone **offers three modifiers and you keep one**, so the number
shown is the chance one of the three is what you asked for, the same number the planner uses. The three are all
prefixes or all suffixes. Where that side has desecrated modifiers, one of the three is one for certain, and each
of the other two is one 8% of the time; the rest are ordinary modifiers. The row is priced by the bone your item
actually consumes (jawbone for a weapon or quiver, rib for armour, collarbone for jewellery and belts).

An **Ancient bone** reads *"Minimum Modifier Level: 40"*: its three offers skip every ordinary tier
below modifier level 40 (a modifier with none that high is offered at its best tier), which is better odds for a high tier at a much dearer bone. The **Omen of
Abyssal Echoes** lets you throw all three offers back once for a fresh three, which can repeat the first.
Wanting one modifier, you do that exactly when none of the three is it, so its row shows the chance the modifier
turns up in either set. The fresh three are on the same side as the first. The omen is spent only when you reroll, so the row's price is the
bone plus the omen times the chance you'll need it.

**A bone on a full side replaces a modifier.** With an *Omen of Sinistral Necromancy* (prefixes) or *Dextral
Necromancy* (suffixes) and that side full, the bone first removes one modifier of that side at random, never a
fractured one, then offers its three. With no omen it does this only when the whole item is full, and can take
from either side. Say which modifier you want removed and the row counts both halves: the chance it takes that one, and
the chance your modifier is among the three. poe2db says a full item loses a random modifier; that the omen keeps the
removal on its own side is the maintainer's reading.

**The Mark of the Abyssal Lord makes a bone better.** An *Essence of the Abyss* removes a random modifier and puts the Mark
on, as a prefix or a suffix. The next bone always replaces the Mark, and its three offers leave out low modifiers: those under 40% of the item's
level, so under level 33 on an item of level 82. The game refuses the essence on an item that already has a desecrated modifier, so after a miss that modifier has to come off first. The average cost plays the two together where that is cheaper. The Mark lands on either side equally often; if that side is full, it
takes one of its modifiers. The app takes the bone to offer modifiers of the side the Mark was on.

Two rules it will tell you about rather than hide: an item holds **at most one desecrated modifier**, so
the row is refused while a carved modifier is still on the item; and the boss omens read *"your next
**Weapon or Jewellery** Desecration attempt"*, so on armour there is no way to target a boss's pool at
all — the row says that instead of disappearing.

This is a per-orb number, not a plan. How many orbs it takes depends on what you do after a miss: that is
**Finish this item**. A currency that can't apply stays listed, last, with the reason.

### Reforge odds

Under **Odds of one orb**, open **Reforge odds** to see what Forgemarks can bring out. Tick the modifiers to mark and pick the grade:
the list shows everything that can come out, with its chance. Then tick what you want, with a worst tier if it matters, to
get the chance that every mark lands on one of them, and that at least one does.

Type what a base like yours costs to get the average spend until every mark hits: one base and its marks, divided by that
chance. An item is reforged once. What comes out is locked, so a miss means another base.

### Wanted items

Is this drop close to something good? Keep a list of the items you would like to own, and hold every drop against it.

1. **Save the items you want.** Press **Save as a wanted item** on **Plan from scratch** or on **I have an item**, under the main button, once the
   modifiers are in. Or paste a finished item, one you saw for sale for example, and press it there: every modifier on it is saved at the tier it is rolled.
2. **Paste a drop.** Under it, your wanted items for that base show, the closest first: **✓** is on it, **↻** is on it at too low a tier, **+** is still to add.
3. **Craft it** puts the drop and the wanted item on the tab and works out the plan, in one press.

**Wanted items**, at the bottom of the tab, is the whole list. **Craft it** there starts from the item on the tab, **Open** shows an item of another base, **✕** takes
one off. The closest item is not always the cheapest to finish: only the plan says what it costs.

The list stays in this browser. Clearing the site's data removes it, and another computer has its own. To send one item, use
[a link](#sharing-a-workspace).

---

## Search effort

Under **Options**, with three settings:

| Setting | Time | Use |
|---|---|---|
| **Quick** | a couple of seconds | Likeliest to come back asking for longer instead of an answer |
| **Standard** | seconds for most crafts; up to a minute for the biggest, or one with a budget | To wait less on a big craft |
| **Exhaustive** | seconds for most crafts; minutes for the hardest, over ten at worst | The default |

Effort is not about accuracy of the maths: every probability shown is exact at every setting. It is about
whether the search finishes. A higher setting turns "at most" and "at least" into settled figures and finds
routes a shorter search missed. On **Exhaustive** the app says there is nothing higher to try.

---

## Currency I don't have

Don't own Perfect Exalts? Refuse to buy Omens? Open **Options**, then **Currency I don't have**, and mark them. The
planner then routes around them entirely, rather than quoting you a plan you can't run.

The rule has two levels, and it's worth reading once:

- **Mark a row** — e.g. *Exalted Orbs* — and the **whole group** is excluded: Basic, Greater and Perfect.
- **Then tick members inside it** — e.g. just *Perfect* — and the exclusion **narrows** to only those.
  So "I have Basic and Greater Exalts but not Perfect" is: mark *Exalted Orbs*, tick *Perfect*.

Because ticking members narrows rather than widens, unticking your last member widens the exclusion back
out to the whole group. Every marked row states its effect in words underneath, so you can always read
what you've actually said.

Groups available: *Chaos Orbs*, *Exalted Orbs*, *Orbs of Annulment*, *Orbs of Alchemy*, *Fracturing Orbs*, *Catalysts*, *Regal Orbs*,
*Orbs of Transmutation*, *Orbs of Augmentation*, *Essences* (Lesser / Normal / Greater / Perfect),
*Desecration (bones)* (Preserved / Ancient), *Forgemarks* (Basic / Greater / Perfect), *Greater and Perfect orbs and essences* (every strength in one row), and *Omens*
— all of which are listed individually by name.

Excluding something removes it from every planner, so the average cost respects your exclusions too.

---

## Sharing a workspace

**Copy link**, under **Options**, puts a link on your clipboard that reproduces your setup: the base, item
level, modifiers and tiers, alternatives, fractured marks, must-haves, budget and base cost. It also carries
the item you entered on **I have an item**. Paste it in Discord to ask about a craft, or keep it as a bookmark.
Nothing is uploaded: the whole setup is in the link.

**Search effort** and **Currency I don't have** are not in the link. They describe *your* machine and *your*
stash, not the craft.

---

## Tablets

Precursor Tablets are crafted with the same orbs as gear, so the same solver prices them — but almost
nothing else on the gear tabs applies, and the market works the other way round. They get their own tab.

**Pick a tablet type, then up to four modifiers**: two prefixes and two suffixes is what a Rare tablet holds.
Click a modifier to add it and again to take it off (or use its **✕** in the list above). The search box
narrows both lists. Each modifier shows how often it lands: *1 in 7 rolls on this side*. Modifiers that can't
share a tablet grey out with the reason; on a tablet that can cross sides, "Map contains an additional
Essence" (a prefix) and "increased chance to contain Essences" (a suffix) are one family.

**Say what a plain tablet costs you**, then press **Find the cheapest craft**. Nobody lists plain tablets on
poe.ninja, so that price is yours to type; **Find a plain one on trade**, beside the box, opens the cheapest
Normal tablets of that kind (10 uses left, instant buyout). Until you type one, 1 is filled in and marked
**assumed**.

**A missed tablet sells for** (optional): what a tablet the plan gives up on brings back, sold as it is. Type what the
cheapest Rare ones go for; **Find cheap Rare ones on trade** opens them. The plan then starts over sooner where that pays,
and the cost has the money taken off. One price stands for every miss, Magic or Rare, and never counts for more than a
fresh tablet costs.

The answer is the **average cost** of crafting yours. A tablet is always run with all four modifiers, so the
cost is for a full one: whatever lands beside the modifiers you picked is fine and never annulled, and any slot
still empty at the end is filled with an Exalt, which the cost includes. Plans never use an Annulment Orb on a
tablet (at roughly seven Chaos Orbs apiece it only pays on the rarest pairs, which lose far more than it
saves). (Two picked modifiers on a Ritual tablet: ~95 ex this way, against ~257 ex when the other two slots had
to stay empty.) Under it: **Half the crafts cost less than X; 1 in 10 more than Y**, and how many crafts were
played out.

Under the cost, **What to do with each tablet** gives the plan's next move for every tablet a roll can leave
you holding, the ones that went wrong included: what you hold, the orb, and why (what it aims for and what is
still to spend). *Stop, start a new plain tablet* means the plan counts the one you hold at nothing, or at what you said
a missed one sells for; you can still run or sell it. The first six show; **Show all** opens the rest.

Prices are shown in **chaos** unless you switch it (**Options**, **Show prices in**: ex, chaos or div), and the
tab remembers your pick. Every price box has a unit menu: type the price as the listing shows it and the tab
converts at the price sheet's rates. A price you typed reads back in the unit you typed it in.

**Then the market half, which you drive.** No price feed lists tablets — poe.ninja doesn't carry them and
the trade site can't be read from a web page — so every price on this tab is one you typed. Each row has
a **Search on trade** button that opens the official site with the search already filled in — instant
buyout listings of unused tablets (all 10 uses left), cheapest first, so the price you see is one you can actually buy at; you read the
listings and type the price back in. It's kept in your browser, with the day you typed it.

**Where the money goes**, one line further down, holds **Why this plan**: how the plan gets there and why that
way, whether that is starting a fresh tablet whenever a roll misses, rerolling one tablet with Chaos Orbs, or a mix —
whichever is cheaper at these prices — and what an average craft uses (*72 plain tablets · 72
Transmutations · …*). It is read off the plan played out, not a rule of thumb.

**Price what can land, and sell it** (**What else can land**). Type what one of the watch-list sets sells for and the craft is
recounted straight away with you selling it whenever that beats carrying on — the price against what
starting a fresh tablet puts back on the bill. A tablet is always filled to four modifiers before it is
sold (a Regal if it is Magic, then Exalts), since a third or fourth good modifier can only raise its
price; it sells at the best set it then holds. A box under **What it sells for** then says what that brings back per craft and what
the craft costs net, and each priced row says how often you'd sell one. Hunting an extra reroll plus two
extra modifiers on Ritual with plain tablets at 100 ex, selling at typical prices brings back ~62 div a
craft — still far short of the ~1,000 div it costs, but it counts.

**Is it worth crafting?** Type what the tablet sells for and the tab answers as an investment — two
bars set what you spend against what you get, in red and green, with the profit or loss above them,
and a chart shows how often a craft finishes within any budget, shaded green up to the sale price:

- **Profit (or loss) per tablet, on average** — the sale price minus what crafting costs, net of what
  you sell on the way (below).
- **The spread** (its own line) — a curve of how often a craft finishes within any budget, and how often you
  finish if you spend no more than the tablet sells for. It comes from playing the plan out thousands of times;
  a very long craft fits fewer in, and the tab says so.
- **Your own watch list** — under *What else can land*, **Add your own**: one modifier,
  or two that have to land together, joins the list as **Yours**, with its own search and price box, and
  **Remove** takes it off. **Hide** takes a built-in row off the list; *N hidden — show them again* brings
  them back. Both are kept in your browser, per tablet, and every change recounts the craft — its odds, and
  what it sells on the way.
- **Start from** (under **Options**) — plan from a **plain tablet**, or from a **Magic** one off the market holding one
  prefix, or one suffix, you don't want; each start over then buys another of the same, at the price you
  type beside it (each choice keeps its own price), and **Find one on trade** searches for it. The whole
  result — cost, profit, the run plan, where it stops paying — is then for that plan. The Magic tablet is
  planned as holding the commonest modifier on its side that you did not ask for and that blocks nothing
  you did.
- **Buy a Magic one instead** (its own line) — a Magic tablet with one modifier you don't want can stand in for a
  plain one. Both kinds are listed — one prefix and no suffix, one suffix and no prefix — with the most to
  pay for each, priced from the same solve, and a **Search on trade** for it (10 uses; at most one empty
  slot on the other side, which is how the trade site lists Magic tablets holding only that side). Fishing a Ritual reroll (a suffix), the prefix one is worth about a plain
  tablet — buy it only if it is cheaper — and the suffix one about half.
- **Where it stops paying** (under **What it sells for**) — the dearest plain tablet the craft still pays at, and the cheapest the
  tablet can sell for, each beside what you typed. The plain-tablet line holds the plan fixed, so it is a
  floor: at a different price the plan adapts and can only do better. On the Ritual reroll it is
  ~154 ex (2.44 chaos), and solving again at exactly that price comes out even.
- **How is this worked out?** (under **Where the money goes**) — opens the verdict's arithmetic: every orb and plain tablet one craft uses on
  average, how many and at what price; what it gets — the tablet at your price, and each set sold on the
  way, times how often it sold; the difference; and how sure the average is from the crafts played out,
  saying so when a thin profit sits inside that margin. On the Ritual reroll at 130 ex a plain tablet,
  the plain tablets themselves are ~120 of the ~152 chaos a craft spends.
- **A run of tablets** (its own line) — how many tablets to craft to come out ahead **9 times in 10**, what that run should make,
  and how much to **have on hand**: the deepest a run that long goes before its sales pay you back. One
  craft is a gamble; several even it out. The shortest run that is safe leads, beside 1, 10 and 100 for
  scale. On Ritual tablets at 130 ex a plain one, fishing for the extra Favour reroll: one tablet is ahead
  about 69% of the time; **94 tablets** are ahead 9 times in 10, make about 2,050 chaos, and need about
  1,430 chaos on hand. A craft that loses on average says so — no number of crafts fixes that.

Worked through on Ritual tablets with a plain one at 100 ex, at the sale prices of September 2026: fishing for an extra Favour reroll costs ~16
div on average for a tablet that sells for ~20, and finishes within 20 div about 3 times in 4; asking for
the reroll *and* an extra Rare modifier on Unique monsters costs ~825 div for a ~22 div tablet. The price
of a plain tablet moves every one of these numbers the most — check it before you start.

**While you roll for what you asked for, other things land.** Some are worth more than the tablet you
were aiming at. The watch list shows those in four tiers — **super jackpot**, **jackpot**, **very good**
and **good** — sorted by what each set sells for on the trade site. The same set can be worth very
different amounts on each tablet, so each is listed for the tablets where it earns its tier: one additional random
Modifier alone is very good on an Irradiated tablet and only good on a Breach one. Where the roll matters, the row names it — an extra
Favour reroll **3** times is its own row, apart from **1–2** — and the odds count only that roll, taking
every value in a range as equally likely.

Each row says how often it turns up on the way to your craft, worked out by playing the plan out
thousands of times, and has its own search and price box — prices move, so the tier says how good a
set is and today's price is yours to read. When one you priced beats
your own craft, the tab says so: that's the tablet to stop on and sell. Pairs turn up rarely — a cheap
plan still bins plenty of tablets early — so the singles are the ones to watch for before you bin.

A cost shown as a bound (**at most**) has no settled plan behind it, so there is nothing to play out and the
rows say so. Any tablet you pick gets a settled number, whatever the Search effort — even the four rarest
modifiers on one tablet, in well under a second. It can read up to 3% high: the plan counts the modifiers you did
not want, not which ones they are. At that rarity (hundreds of millions of exalts) a
craft takes too many orbs to play out, so the tab says so and shows the cost alone.

**Where the odds come from.** Nobody publishes tablet weights — the game files and poe2db both say 1 for
every modifier. **Morce Faster** rolled three tablets and counted 19,147 modifiers, and that data is what
every number here rests on. A modifier seen only a few dozen times says so beside its odds.

The **Irradiated Tablet** is not one of the three he rolled. Every modifier it has also rolls on those three, so the
app reads its odds from them and marks the tablet **odds estimated**.

**Breach, Delirium, Abyss and Expedition Tablets** also have suffixes of their own that nobody has recorded rolls of. Their
odds are read from how many tablets were listed for sale with each on 24 December 2026, measured against modifiers whose
odds are known. They are rougher than the rest, and each says **estimated** in the list. Delirium's rest on the fewest
listings, and Expedition's fit the method least well.

A trade search marked **≈** covers more than one wording of the same stat, so it can list a
near-identical modifier as well as the one you asked for.

---

## Where the numbers come from

**The odds are exact where the data is.** They're analytic weight-pool calculations over the real 1.0.1 modifier data —
the same arithmetic the game does, not a simulation. They're differential-tested, cross-checked against
Craft of Exile, and independently validated by a Monte-Carlo simulator. There is no sampling noise
because there is no sampling.

**The costs are those odds multiplied by a price sheet.** Currency and omen prices come from
[poe.ninja](https://poe.ninja) for the live league; the tag beside each cost says what the prices are, and its ⓘ gives the date. Some
prices — desecration and essences — are still hand-authored estimates, and where that's true the app
says **some prices estimated** beside the cost.

This matters more than it looks: because the optimizer *ranks plans by cost*, a stale **relative** price
changes which route it recommends, not just the total on it. Use costs to compare plans; don't budget to
the last exalt off them.

**Some weights are estimates, and the app says so.** poe2db has not published every weight for the 1.0.0
Swords and Shields, nor for some modifiers on other bases. Where it has none, the app takes the weight from
[Craft of Exile](https://www.craftofexile.com), from the same modifier in 0.5.0 or from other weapons, or — if
there is nothing to take — counts it at 1. The game's 1.0.1 notes also say that some Ring and Amulet modifiers
now appear more or less often, without giving weights: the app moves the old weights by the amount they say. A craft on a base that has any of these says
**odds estimated** beside the cost and above the step lists; its ⓘ says **"Odds on this base are
estimated"** and where the estimates come from. If the modifier you are aiming at is one whose weight could
not be estimated, the chip reads **cost not meaningful** and its ⓘ says **"The weight of … is unknown … so
the cost of this craft is not meaningful yet"**: that cost should not be believed. The notes disappear by themselves
when the data is refreshed with weights poe2db has published.

**What a Desecration offers is counted, not published, and the app flags it.** The 8% was read in the game's
files by a player on a data-mining channel. **Krakenbul**, of the Prohibited Library Discord, then used 200 bones on a bow: 170 offered one desecrated modifier,
30 offered two, and none offered zero or three. With a boss omen all three are that boss's, none twice: 24 of 24 offers in
eight filmed reveals. Nobody has confirmed that a bone lands on either side equally often. On the Mark of the Abyssal Lord, the 40% comes from five
reveals on sceptres of item level 78 to 80; lower levels are not tested. Every plan that uses a Desecration says so.

### Videos that helped

Checking a player's video against the app is one of the best ways to find what the app gets wrong. These led to a fix or a new tool:

- **[xthefarmerx](https://www.youtube.com/@XTheFarmerX_POE2)**, six videos. One showed that Greater and Perfect orbs
  gave odds that were too good. Another, on gloves with +2 to Level of all Projectile Skills, showed that modifiers
  from a rune were read at their worst tier and all counted as equally likely.
  Three more, on taking an item from nothing to a mirror's worth, are why plans can now use a [Fracturing Orb](#fracturing-orb).
  The last, a seven-modifier Greatsword, rolled what our estimated sword odds say it should.
- **[Vascor](https://www.youtube.com/@vasc0r)**, on tablets: what a missed tablet sells for changes how you should craft them.
- **[CaptainLance9](https://www.youtube.com/@CaptainLance9)** and **[SaVeQ](https://www.youtube.com/@saveqm)**, on
  reforging one bought item after another: that is now "Another like it costs", and **Reforge odds**.
- **[nightbreakpoe](https://www.youtube.com/@nightbreakpoe)**, on +4 Melee amulets: the modifier from Essence of the Breach is
  fractured, which the app had missed.
- **[KingPinUwU](https://www.youtube.com/@KingPinUwu)**, on daggers: a Forgemark takes a desecrated modifier off, so the item can be
  desecrated again without an Omen of Light.

Know a video that does something the app can't? Send it on [Discord](https://discord.gg/RvxCWyFF3D).

---

## Troubleshooting

### No average cost, or an empty step list

In rough order of likelihood:

1. **A tier is gated above your item level.** T1 modifiers commonly need ilvl 80+. Lower the tier or raise
   the level.
2. **A modifier can't roll on that base.** Check the list: if it isn't offered, it can't roll.
3. **Two targets are in the same family.** PoE2 allows only one modifier per family; two targets from the
   same family are mutually exclusive.
4. **You asked for more prefixes or suffixes than the base holds**: 3 and 3 on most.
5. **The solve ran out of time.** Press **Compute again** where the panel offers it.
   If it says the craft needs more memory than the browser gives a page, more time will not help: take out one modifier.
6. **An exclusion closed the only route.** Clear **Currency I don't have** (under Options) and retry.
7. **The planner genuinely doesn't model that route.** It has no concept of "roll filler and annul it
   off", so a few real routes are outside its search. The average cost may still find one.

### A cost says "at most" or "at least"

The solve stopped before it settled. Raise **Search effort**. The tag says which side of the truth you're
on, so an "at most" figure is still a usable upper limit. If it is the plan **without Desecration**, the solve
with bones ran out even starting from that plan. See [Average cost](#average-cost).

### It says "stopped early"

The search hit its node cap. The ends of the list are solid; the middle is sampled. Raise Search effort
for a complete list.

### It's taking a long time

Big targets are genuinely expensive to solve — six T1 modifiers is an enormous state space. The solve runs off
the main thread, so you can keep using the page, and **Cancel** always works: it then offers the same craft at a lower Search effort. You can also
relax a tier, or add **Or another modifier…** (under ⋯).

### The numbers changed since last time

Prices are refreshed from poe.ninja about every hour, and the app itself improves. The price tag beside each
cost gives the date of the sheet. A price that jumps more than tenfold in an hour waits for the next refresh
to agree before it is used.

### The step lists don't show a total cost

Deliberate: see [Fixed step lists](#fixed-step-lists). The only total is **Average cost**, the one worth
budgeting against.

---

## PoE2 crafting, briefly

Enough to read the app; not a crafting guide.

### Rarity

| Rarity | Modifiers |
|---|---|
| **Normal** (white) | none |
| **Magic** (blue) | up to 1 prefix + 1 suffix |
| **Rare** (yellow) | up to 3 prefixes + 3 suffixes |

Rarity goes up, not down — a Transmutation makes white into Magic, a Regal makes Magic into Rare. An
Orb of Annulment removes a modifier but does **not** downgrade rarity, which is what makes several recovery
routes possible.

### Currencies the engine models

| Currency | What it does |
|---|---|
| **Orb of Transmutation** | White → Magic, with one random modifier |
| **Orb of Augmentation** | Adds the second modifier to a Magic item |
| **Regal Orb** | Magic → Rare, adding one modifier |
| **Exalted Orb** | Adds a modifier to a Rare with a free slot |
| **Chaos Orb** | Removes a random modifier and adds a new one |
| **Orb of Annulment** | Removes a random modifier |
| **Orb of Alchemy** | Normal or Magic → Rare with four new modifiers. The ones it had are lost |
| **Essences** | Guarantee a specific modifier. Lesser / Normal / Greater / Perfect |
| **Alloys** | Guarantee a specific modifier on a Rare, like a Perfect Essence ([below](#alloys)) |
| **Bone offerings (Desecration)** | Place a desecrated modifier |
| **Forgemarks (reforging)** | Mark modifiers, then reveal them all as new **fractured** modifiers ([below](#forgemarks)) |
| **Fracturing Orb** | Locks one modifier of a Rare for good, picked at random ([below](#fracturing-orb)) |
| **Catalysts** | On a Ring or an Amulet, make the next Exalted Orb likelier to add one kind of modifier ([below](#catalysts)) |

**Not modelled yet:** Bloodvials and Fluxes. A plan never tells you to use
one, so a craft that needs them may cost less than the app says.

**Strengths.** Transmutation, Augmentation, Regal, Exalted and Chaos all come in **Basic**, **Greater**
and **Perfect**. A stronger orb raises the *minimum modifier level* the roll draws from: 35 for a Greater
orb and 50 for a Perfect one — except Transmutation and Augmentation, whose Greater and Perfect orbs roll
at **55** and **70**. A modifier with no tier that high can still
roll, but only at its **best** tier. So a stronger orb is not always better: it can delete the tier you would have
been happy with, or force the best tier of one you don't need. An orb with a minimum level can't be used on an item
below that level. The engine searches all three and picks per step.

**Omens** modify the currency used with them — the ones the engine models are Sinistral (prefix side),
Dextral (suffix side), Light, Crystallisation, Necromancy, the Blackblooded, the Liege, the Sovereign,
**Abyssal Echoes** (reroll a Desecration's three offered modifiers once — spent only if you do), **Whittling** (a Chaos Orb removes your lowest-level modifier instead of a random one), **Greater
Exaltation** (one Exalted Orb adds two modifiers) and **Catalysing Exaltation** ([Catalysts](#catalysts)).
A *Dextral Exaltation* constrains an Exalt to add a **suffix**; a *Dextral Annulment* constrains an
Annulment to remove one; a *Dextral Crystallisation* constrains a Perfect Essence's removal. They are
different omens for different currencies — check what the plan step actually names before buying.

### Alloys

Alloys are Runes of Aldur currency, and there are thirteen of them — *Runic Alloy*, *Sovereign Alloy*,
*Celestial Alloy* and so on. They carry their own names, and the picker tags their modifiers **Alloy**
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

On some bases they are the majority of what is on offer — on a Wand, most of the guaranteed-modifier targets
are Alloys rather than Perfect Essences.

> **One crafted modifier per item, Alloys included — and this is now the game's rule, not the app's
> caution.** The 0.5.0 patch notes say items "can only have 1 crafted modifier at a time", and the
> game's own item data files every Essence, Perfect Essence and Alloy modifier as *crafted*, so all
> three count toward the same one. This paragraph used to say the Alloy half was unverified; it has
> been verified, and the app's behaviour was right all along.
>
> The game looks at the item before it removes anything. So with a crafted modifier on, a second Essence or Alloy is
> refused (players report it). We take that to hold even where it could only take the first one off, so plans remove that one before.
>
> **A socketed *Astrid's Creativity* allows a second** ([Runes](#runes)), which is how a real item
> carries two Alloys at once. Tick it and the planner will aim at both.

### Fracturing Orb

Locks one modifier of a Rare item for good. You don't choose which: with four modifiers on the item, the one you want is locked one
time in four. The game asks for at least four modifiers, not counting a desecrated one, and an item with a fractured modifier takes no other.
No source gives the odds of the pick, so the app takes every modifier as equally likely.

It pays on expensive crafts with one very rare modifier: get that one, fill the item to four, use the orb, and start over on a miss. Once it is locked, no
Chaos Orb or Annulment can take it. **Average cost** plays it where that is cheaper, and a rule in [Check my method](#check-my-method) can use it.
**Odds of one orb** gives the chance it locks the one you pick. The [fixed step lists](#fixed-step-lists) leave it out for now.

**With Forgemarks.** An item with a fractured modifier takes no Forgemark, so the order matters: mark first, use the orb, then reveal. The orb can still lock the
modifier you want, and the marked ones come back as new fractured modifiers. **Average cost** plays it as one move, with one or two marks, where it is cheaper.
The orb can also land on a mark, which then reveals as usual. That last part is our reading: no source spells it out.

If you locked a modifier yourself, tick **Already fractured on my base** and the plan starts from there.

### Catalysts

A catalyst adds quality of one kind to a Ring or an Amulet: Flesh for Life, Adaptive for attributes, Necrotic for minions, and so on, thirteen in all.
With an **Omen of Catalysing Exaltation** active, the next Exalted Orb spends that quality to make modifiers of that kind likelier.

**How much likelier is published nowhere, so treat these steps as an estimate.** The app counts them as 4 times likelier at 20% quality, the lower of the two
figures players report (4 and 5). Each catalyst adds 1% or 2%, so it counts about 14 of them to reach 20%.

**Average cost** plays this where it is cheaper: mostly for the last modifiers of an expensive Ring or Amulet, when a kind of modifier you want is
rare. The [fixed step lists](#fixed-step-lists) play it too. The answer then says *odds assumed* or *odds estimated*. It can use an Omen of Sinistral or Dextral Exaltation on the same orb, to pick the side as
well. The Exalted Orb can still add something else, and all the quality is gone either way.

Some modifiers have no catalyst, such as Spirit and Rarity of Items found. A rule in **Check my method** can put them on an Exalt; **Odds of one orb** leaves them out, since its odds are exact. To plan without them, tick *Catalysts* under *Currency I don't have*.

### Forgemarks

The Conquerors of Wraeclast reforging currency. You mark modifiers on a Magic or Rare item, then reveal them at the
Reforging Bench: each mark becomes a new modifier rolled from the item's normal pool, and every revealed
modifier is **fractured**, locked on the item for good.

| Material | Basic | Greater | Perfect | Bases |
|---|---|---|---|---|
| Iron | Crimson Iron | Sanguine Iron | Sovereign Iron | Weapons, Quivers |
| Hide | Scarlet Hide | Incurable Hide | Undying Hide | Armour (incl. Shields, Bucklers, Foci), Belts |
| Gold | Vermilion Gold | Auric Gold | Eternal Gold | Amulets, Rings |

Greater and Perfect raise the minimum modifier level to 35 and 50, as the orbs do (a modifier with no tier that high
can still appear, at its best tier).

A **basic** Forgemark works on items up to item level 64. Greater and Perfect ones have no limit.

**The rules the app plays by.** poe2db states two of them: an item that already holds a fractured
modifier cannot be Forgemarked, and what is revealed is fractured. The rest are the maintainer's
reading, not yet confirmed in game:
- the item can be Magic or Rare (a player's video shows a Bloodmark on a Magic sword, and poe2db says the two behave the same);
- a desecrated modifier can be marked like any other, and the item can then be desecrated again (a player's video shows it);
- a revealed modifier lands on either side with room;
- it never repeats a family still on the item, but it can bring back the family of the modifier it replaced.

**How the planners use it.**
- **Average cost.** A Forgemark is offered where it is cheaper. Marking and revealing count as one
  move, so the app never crafts between them. It marks Rares only: on a Magic item it never paid on the 62 crafts we tried, except by up to 4% below item level 65. It marks one modifier at a time, or two on one side to set up
  [the essence cycle](#the-essence-cycle), or one or two before a [Fracturing Orb](#fracturing-orb).
- **A bad reveal.** A reveal can fracture a modifier you want *below* the tier you asked for, and nothing can
  remove it. From a white base the plan simply starts over. On an item you hold, the app never offers a
  reveal that risks it, unless you said what another like it costs.
- **Step routes for an item you hold.** A route can include one Forgemark step that marks one or two
  unwanted modifiers and aims each reveal at a modifier you still need.
- **Step routes from a white base** don't use Forgemarks: on the crafts we measured they never made one cheaper.
- **After Essence of the Breach**, never: its "+20% to Maximum Quality" lands fractured, so the item takes no Forgemark.
- **Gold** (the bench's fee) is not counted.

### The essence cycle

A way to hunt one modifier with bones, on an item whose side holds two **fractured** modifiers and one free
slot:

1. Desecrate the free slot and look for your modifier.
2. Missed? Use an Alloy or Perfect Essence that adds to that side. The side is full, and the desecrated modifier
   is the only one it can remove. This does the job of an Omen of Light, usually for far less.
3. Desecrate again with that side's Necromancy omen: the bone replaces the Alloy's modifier.
4. Repeat 2 and 3 until it lands.

You don't have to ask for it: the average cost plays it wherever it is cheapest. It can also set it up:
one [Forgemark](#forgemarks) that marks two unwanted modifiers on that side leaves the two fractured ones. For
that, add **Any prefix will do** (or **Any suffix will do**) twice, so the unwanted ones may stay. [Craft along](#craft-along) follows it move by move. The loop's
Alloy adds a crafted modifier and an item holds one, so the app doesn't play it when your target includes a
crafted modifier (Essence, Perfect Essence or Alloy) or the item holds one on the other side, or a fractured one.

### Runes

Most runes simply add a modifier and change nothing about how an item is crafted. Two change the
**rules**, and the app plans with them:

| Rune | What it allows |
|---|---|
| **Astrid's Creativity** | a **second crafted modifier** — a second Essence, Perfect Essence or Alloy |
| **Serle's Triumph** | **one more suffix**: a fourth, on most bases |

Tick the ones you have socketed in the **Runes** row, under Options. Every planner sees them, so a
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

> **The odds on a rune's modifiers are estimates.** The game's data publishes no spawn weight for any of
> them, so theirs come from a [sheet made by players](https://docs.google.com/spreadsheets/d/1YCzw9csf4xMtLmfT_iUDzt20ASujsGqf4ZKORpf0ROg)
> (“Expedition influence weights”). It doesn't say how many rolls are behind each number, so any plan with one of these
> runes says its odds are estimated.

The **Aldur** runes are a different thing again: they convert every modifier of one element on the
item into another. The app suggests one by itself when your targets make it worthwhile — you do not
tick those.

### Families

Modifiers belong to families and an item can hold only one modifier per family. This is why "increased Physical
Damage" and "increased Physical Damage and Accuracy" can't coexist. An Essence's or an Alloy's modifier counts like
any other: Cast Speed from an Essence never sits beside a rolled Cast Speed. The engine enforces it everywhere,
the average cost included.

---

## FAQ

**Do I need to install anything?** No. It's a web page.

**Does it send my data anywhere?** Your crafts are worked out in your browser, not on a server. The site does
send four things: visit counts (Vercel Web Analytics); when something breaks, an error report with a recording
of what was on the page, and page-load timings from about one visit in ten (Sentry); what you type under
**Rate the app** or **What next**, and the text of an item under **Report this item**, when you press Send; and a count of the crafts people look for, below.

**What is counted about my crafts?** When a craft you asked for ends, the site adds 1 to that day's totals for its
base, item level, modifiers and tiers, for how it ended, and for the range its cost and time fell in ("100 to 1k",
"1 to 5 s"). For an item you already hold, the modifiers on it are in that total too: which ones, their tiers, and whether each is
fractured or came from a bone. Never its name or its exact rolls. When you leave the page, it adds 1 for each of ten parts of the site you used: Craft along, Fixed step lists,
Every situation, Buy a head start, Sell it, Check my method, Search on trade, Copy link, typing a price and pasting an item.
No name, no cookie, no address, no price you typed and no pasted text is kept, and nothing links two crafts
to one player. The totals show which crafts to improve first, and are deleted from the store after 90 days; a
copy of them is kept. To stop it for you, press **Don't count mine** at the bottom of any page: your browser remembers
it. A browser that sends the Global Privacy Control signal is not counted unless you ask.

**Which patch does it model?** Path of Exile 2 1.0.1 (Conquerors of Wraeclast). Some of its odds are estimates for now — see [Where the numbers come from](#where-the-numbers-come-from).

**Are the probabilities accurate?** They are exact where the odds are published. What a Desecration offers is estimated, and flagged (see
[Where the numbers come from](#where-the-numbers-come-from)). They're cross-checked against Craft of
Exile and a Monte-Carlo simulator.

**Are the costs accurate?** They're as accurate as the price sheet, whose date is in the price tag's ⓘ. Currency and omens are live poe.ninja data; desecration and essence prices are estimates. Compare
plans with them; don't budget to the exalt.

**Why do the average cost and a step list disagree?** They answer different questions: the best play versus
one fixed sequence. See [Fixed step lists](#fixed-step-lists).

**Can it plan for belts?** Yes, since 2026-09-02 — every equipment slot is supported. Belts appear as
a single base because all 20 of the game's belt bases share one identical craftable modifier pool; they
differ only in their implicit, which is fixed on the base and cannot be crafted.

**What about charms and jewels?** No. Charms are flasks in the game's own data and jewels have their
own affix model, so neither is the 3-prefix/3-suffix rare this tool plans for.

**Does it support Omen of Whittling / Greater Exaltation?** Yes, both.

*Whittling* makes a Chaos Orb remove your **lowest-level** modifier rather than a random one, so it
appears as its own step list beside the plain Chaos one: compare the two and pick.

The **average cost** plays it too, where it pays: on expensive crafts, and mostly on an item you hold.
It often picks a **Greater** or **Perfect** Chaos Orb to go with it: they add no low-level modifier, so a top tier is likelier. Those plans tell unwanted modifiers apart by **level**, for example "level 75 or higher": the item level that
modifier's tier needs. You don't have to look it up. In *Craft along*, paste the item and the app reads it.
Where the plan can't tell which modifier the omen will take, it counts the worst, and its chances say "worst case". On average the craft then costs no more than shown.

*Greater Exaltation* makes one Exalted Orb add **two** modifiers. The step routes reach for it when a
craft needs two more modifiers: a single orb gets both in either order, where two separate Exalts have to
land them in the order the plan wrote down. It shows up most on expensive orbs, because the omen is a
flat surcharge — one omened Greater Exalt costs less than two of them.

The **average cost** does not use Greater Exaltation, and that is deliberate rather than missing:
that model re-chooses after every single orb, so committing to two draws in advance costs it more
flexibility than the omen saves. Both behaviours were measured; see `docs/validation.md`.

**What's an Alloy, and why does the picker call some modifiers that?** It's Runes of Aldur currency that
forces a modifier onto a Rare exactly as a Perfect Essence does, but with its own name and its own price —
anywhere from a few exalts to a few thousand. See [Alloys](#alloys).

**Why does my wand not offer fire modifiers?** Because it's a cold wand. Wand and staff bases lock to a spell
element, and the **Variant** menu next to **Base** (under **Change**) is where you say which one you're holding.

**Why does a step route say "any suffix — a throwaway for the next step to remove"?** A Perfect Essence
or Alloy removes one of the item's modifiers, at random, as it adds its own. When nothing on the item is
a modifier you don't want, the route rolls one on purpose — a *throwaway*, anything on that side — and
the essence on the very next step removes it. The one thing it can't be is the modifier the essence is about to
add, because an item holds one of each family: the step then says "any suffix except …", and its odds leave that one out. Before, a route from scratch let the essence eat one of your *targets* and rolled it again, and a
route from an item holding only modifiers you want had no route at all.

---

## Glossary

| Term | Meaning |
|---|---|
| **Affix** | A prefix or suffix |
| **Tier** | Quality band of a roll. T1 is best; higher tiers need higher item level |
| **Family** | Group of mutually exclusive modifiers; one per item |
| **Fixed step list** | One set sequence of orbs, each step aimed at a named modifier |
| **Average cost** | What the craft costs on average following the best plan, recovering after a miss |
| **The plan** | For every item you can be holding, which move to make next |
| **A miss** | A roll that did not give what the step aimed for |
| **Unwanted modifier** | One you did not ask for |
| **ex** | Exalted Orb, the unit costs are quoted in |
| **ilvl** | Item level; gates which tiers can roll |
| **Fractured** | A modifier locked onto the item; can't be removed or rerolled |
| **Desecrated** | A modifier a bone placed: one from the desecrated pool, or an ordinary one |
| **Alloy** | A Runes of Aldur currency that forces a modifier onto a Rare, as a Perfect Essence does |
| **Variant** | The sub-choice within a base category — attribute for armour, spell element for wands and staves, the number of modifiers for amulets and rings |

---

## Getting help

- **[Discord](https://discord.gg/RvxCWyFF3D)** — fastest, and the best place for "is this craft sane?"
- **[GitHub Issues](https://github.com/Dboire9/POE2_HTC/issues)** — bugs, with the **Copy link** URL for
  the workspace that shows the problem
- **[GitHub Discussions](https://github.com/Dboire9/POE2_HTC/discussions)** — feature ideas

Under **Feedback and links**, **Report a problem** builds a complete report — app version, patch,
price basis, and the craft you were running — as a block you copy and paste wherever you like: Discord,
a GitHub issue, a message to a friend. It doesn't file anything for you.

**Rate the app** (under **Feedback and links**) is the quickest way to say how it's going: pick 1–5
stars, say what's good and what isn't if you like, and send. No email, no name, no account — only the
stars, your words and the app version are sent. An invisible check keeps bots out; you never see a
puzzle.

**What do you want next?** (same menu) asks the other question: what should the app do next? Write it
in your own words — a feature, a tab, an item class it should plan — and send. It goes to the same place
as ratings, kept apart from them, with the same privacy: only your words and the app version.

---

*This is a third-party tool and is not affiliated with or endorsed by Grinding Gear Games.*
