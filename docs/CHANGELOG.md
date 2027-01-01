# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Talismans can be planned**, on both gear tabs, and pasted. Most odds are poe2db's; seven modifiers, Critical Hit Chance among them, use Craft of Exile's, and the site says
  the odds are estimated. A player asked for them.
- **Wanted items: is this drop close to something good?** Save the items you would like to own, from either gear tab or straight from a pasted item. Then paste what drops: the ones for that base
  show how many of their modifiers it already has, the closest first, and **Craft it** works out the plan in one press. The list stays in your browser. A player's idea.
- **Any elemental resistance, in one press.** The Suffix list opens with it: Fire, Cold or Lightning, whichever lands, at one tier. A Ring with Life, Mana and one of the three at tier 3 costs
  195 ex where Fire alone costs 401. On both gear tabs.
- **Any two elemental resistances.** The same row now has "any one" or "any two", at one tier for both. An Amulet with Life and any two at tier 3 costs 19 ex, where the cheapest two named ones cost 27.
  The trade search, saved wanted items and Check my method read it the same way.
- **Plans can use a Fracturing Orb on a Forgemarked item.** Mark one or two unwanted modifiers, use the orb, then reveal: the modifier you want can end up locked, and so do the revealed ones. The
  average cost plays it where it is cheaper, on expensive crafts only. Of 27 we tried, 10 got 7 to 26% cheaper, and none got dearer. Two players' videos showed us the trick.
- **The planner uses a Perfect Essence in place of a hard roll.** The Essence of Hysteria gives *increased Damage with Bow Skills* on a Quiver, and one modifier each on Amulets, Belts, Body Armours, shields
  and Rings. You no longer have to pick the Essence's own row. A Quiver with two good suffixes gets its Bow Damage for 315 ex on average, where the plan used to cost 9,331. A player asked for it.
- **Paste an item from the game in your language:** French, German, Spanish, Portuguese, Russian, Japanese, Korean, Traditional Chinese or Thai. The app used to read English only. The modifiers show in English.
  Players reported items the app could not read.
- **Check my method knows Fracturing Orbs and Forgemarks.** A rule can use either, or the orb between the marks and the reveal, and can test which modifier is fractured.
  On a cheap craft it tells you the orb can never pay.
- **Odds of one orb has the Fracturing Orb.** Pick a modifier on your Rare item and see the chance the orb locks that one, or why it can't.
- **Check my method can put catalysts on an Exalt**, on a Ring or an Amulet.
- **Check my method knows the Essence of the Abyss** and its Mark, and an Essence that only fills a free place. *Start from the best plan* now fills in the whole plan on about 3 crafts in 4, where it was 1 in 2:
  the rest got a few first moves, and a wrong reason why.

### Changed

- **A hard craft on an item you hold gets its answer sooner, and more often an exact one.** A player's Amulet got "at most 1,900,498 ex" at Standard after 33 seconds, with a first step that could take off a
  modifier to keep. It now gets 510,565 ex, exactly, in 29 seconds, with a first step that cannot miss.
- **Most crafts solve faster.** The app no longer works through a Forgemark or a Fracturing Orb that costs more than the whole craft. The answers are the same. Boots with Movement Speed, Life and any
  elemental resistance went from 11 seconds to 1.
- **Big crafts on an item you hold solve faster.** Seven Rings with four to six modifiers wanted took 33 to 95 seconds, and now take 16 to 48. Two that only got "at most" now get an exact cost, and
  the two biggest get an "at most" about 45% lower.
- **The app now looks for as long as it takes: Search effort starts at Exhaustive.** Most crafts still take seconds; a big one can take minutes, and gets a cheaper plan more often. If you cancel, one
  press tries the same craft at a lower setting. A setting you picked yourself stays.
- **An item you can buy again gets its answer sooner** (*Another like it costs*). Twenty-four crafts we tried took 49 seconds in all instead of 76, and a Helmet that got no number now gets one.
- **A step with a Fracturing Orb says what it aims to fracture,** and an unwanted modifier it locks is no longer said to be cleared.
- **Steps count every modifier that would do.** Where several can fill one place, the steps say "aims for any elemental resistance" with the chance of all three, not of Fire alone.

### Fixed

- **No Essence or Alloy on an item that already has a crafted modifier, even the one it would remove.** The game looks at the item first. Plans could count on the next Perfect Essence of the Infinite to remove a wrong attribute; they
  now take it off first. *Odds of one orb* says so too.
- **The Mark of the Abyssal Lord lands on a prefix or a suffix equally often, even when that side is full.** Of 97 crafts we tried, 14 move, most by less than 1%. An Amulet with room for five prefixes got 29% cheaper.
- **No Essence of the Abyss on an item that already has a desecrated modifier.** The game refuses it, yet plans used it there to take off what a bone had just put on. It looked cheaper than it is, so many
  costs go up: about half of 167 crafts we tried, by 9% for the typical one, and one doubled. The Mark is still worth it in about two plans in three, once the desecrated modifier is off. A player told us.
- **Check my method: a loss was missing from *Where it costs you*.** Where the best plan puts catalysts on before an Exalt and your rules did not, no line said so. Your cost and the
  difference were right.
- **Quick no longer works for minutes on a craft it cannot finish.** A seven-modifier Greatsword took 202 seconds to say it had no number. It now says so after 65, with the button to look for longer.
- **A pasted item under level 72 keeps its Perfect Essence modifier.** The app read the line, then left it off for want of a tier.
- **A pasted Crossbow with *+2 Cooldown Uses* for Grenade Skills** was read as the desecrated modifier. It is the best tier of the ordinary one.
- **A modifier you ruled out the only currency for is named.** With Greater Essences marked as one you don't have, a craft that needs one said only "no route reaches this target". It now says which
  modifier it is and which currency gives it, at once. The same for Perfect Essences, Alloys and Desecration.
- **The page no longer freezes when a big craft's answer arrives.** Working out the route to show took up to 50 seconds on some, with every button dead. It is now worked out at once.
- **A craft too big for the browser no longer closes the tab.** The browser shuts a page that runs out of memory. The app now counts what a craft takes and stops before that: you get an "at most" from
  a smaller version of it, or a line saying it is too big, and no advice to look for longer. Big crafts also take less memory, so more of them fit. Not tried on an iPhone.
- **Amulets and Rings that hold another number of modifiers.** A Dusk Amulet takes 4 prefixes and 2 suffixes, a Lament Amulet 2 and 3: thirteen bases have such a line, and the app planned them
  all as 3 and 3. Pick yours under **Variant**, or paste it. A pasted Dusk Amulet no longer loses its fourth prefix, and *Search trade* looks for that base by name.
- **Serle's Triumph also adds its suffix to a Magic item,** so a Magic item with the rune can hold two. Costs with the rune move both ways. Opening *From an item I have* also no longer drops a
  Rare's fourth suffix.
- **Crafts with a desecrated modifier no longer plan a step that can't work.** Wanting two attributes in one line, such as *+# to Dexterity and Intelligence*, the plan could play an Exalted Orb on a full item, and
  an item you hold could get no cost at all. A Fracturing Orb could also lock an ordinary modifier standing where the desecrated one goes, and the plan did not count that. Costs move by less than half a percent.
- **Plans that use both a bone and an Omen of Whittling cost what they say.** On armour, and on any item under level 65, the plan took what a bone leaves for a higher modifier than it is. On one pair of
  Gloves, following the plan cost 5% more than shown. Few crafts use both, so most don't move.
- **Cheap crafts on an item you hold cost what they say.** The plan used to take the unwanted modifiers on your item for average ones; it now uses the ones you have. A Dagger shown at 290 ex cost 4% more
  to follow, and now says 301. Most crafts don't move. *Craft along* also names which of them came off.
- **Craft along: no two buttons say the same thing.** In about one situation in ten, two outcomes had the same words and led to different moves. It now says when the desecrated modifier is the one that went, when a
  modifier below its tier came off (it said "Nothing that helps"), and which of the two Rarity of Items it is, the prefix or the suffix.
- **A Forgemark's chance is no longer read too high when unwanted modifiers stay on the item.** On two cheap Staffs, following the plan cost 5 and 6% more than shown. It is now 2 to 3%. Most crafts don't move.
- **No Greater or Perfect Chaos Orb on an item below its level.** The game refuses a Greater one under item level 35 and a Perfect one under 50, yet with an Omen of Whittling a plan could use them there.
- **An item you hold gets a cost where it got none.** When a big craft runs out of time, the app now solves smaller versions of it: each "or" choice alone, without Forgemarks. The cheapest shows
  as "at most". Boots with six modifiers and a seventh to add had no answer after a minute and a half, and now say at most 52,439 ex.
- **A fractured modifier you didn't ask for: "Keep it and solve again".** An item keeps it whatever you do, so a target without it has no plan. The page said why; now one press puts it right.
- **A modifier your item has from an Essence counts as the one you ask for.** An Essence's Rarity and a rolled one are the same line, yet a Helmet with the first fractured was told the second
  "can't be made", and one with it loose paid to roll it again. It now shows as "on your item", and the other way round too.
- **"Your item" lists an Essence's modifier.** A pasted one took its place without a row, so you could not see it, keep it or mark it fractured.
- **Fixed step lists try every omen a step can take, and name each one.** Missing were the side omens of an Annulment, the two Omens of Erasure on a Chaos Orb, a bone's side omen without a boss omen,
  and a bone without its boss omen. A list with the Omen of Light also charged for it without saying so. On held items nearly half the crafts tried have a surer list, typically twice as likely.
- **Fixed step lists can use a bone for any modifier, Ancient bones, catalysts and the Omen of Abyssal Echoes.** A bone shows three modifiers where an Exalted Orb gives one, yet a list only used one for a
  desecrated modifier. Two crafts in three now have a surer list, typically three times as likely, and one in three a cheaper one. An Omen of Abyssal Echoes is counted only as often as it is spent.
- **The average cost plays the Omens of Erasure**, alone or beside Whittling. A few crafts on held items cost up to 5% less. *Check my method* and *Currency I don't have* know them too.
- ***Odds of one orb* shows an orb with its omens**, wherever one is surer and nothing cheaper is as sure.
- **Craft along no longer breaks on a pasted item the plan has no way on from.** It says so instead.
- **Copy link keeps the mark of a modifier that came from a bone.** Without it, whoever opened the link could be told to use a Desecration on an item that can't take another.
- **Copy link keeps an Essence's or an Alloy's modifier on the item you hold.** It was left out, so the link planned another item.
- **Items you paste, from your reports.** An item your character can't use is read now. So are bases 1.0 renamed or stopped dropping, like the Rattling Sceptre or the Mail Coat. An item copied in
  another language says to switch the game to English first, and Jewels and Talismans say they can't be planned here yet, where both used to talk about a newer patch.

## [1.8.0] - 2026-12-30

Cheaper plans for high tiers with the Mark of the Abyssal Lord, better odds for boss omens and catalysts, how much to have ready for the risk you accept, and whether to keep an item or start over.

### Added

- **Plans can use the Mark of the Abyssal Lord.** An Essence of the Abyss swaps a modifier for the Mark, and the next bone replaces the Mark with higher modifiers. Good tiers get
  cheaper: a Sceptre with Mana, two Spirit modifiers and a Perfect Essence's went from 28.6 to 17.8 div, a Ring with five modifiers from 18,355 to 15,656 ex, boots with Life and Movement Speed
  from 373 to 322. (Corrected 2027-01-01: this said 16.0 div and 12,401 ex, from plans that used the Essence where the game refuses it.) How high the bone goes comes from five tests in game, so these costs say so. An item you hold that already carries the Mark is planned from there.
- **Choose your risk.** Under the average cost, pick how often you want to finish, 50%, 80% or 90%, and the page says how much to have ready. Or type what you have, in ex, chaos or
  div, and it says how often you finish. On both gear tabs. The median and the unluckiest 1 in 10 moved into *Show the spread*.
- **Start over or keep going?** For an item you hold, the answer now opens with two costs side by side: keep this item, or start from a white base. The cheaper one is marked, by how
  much. *Plan it from white* opens that craft on *Plan from scratch*, filled in and solved. Type what a white base costs and every base the plan uses
  is counted. It replaces the small "cheaper from scratch" tag.
- **Report this item.** When the app can't read all of an item you paste, a button sends us its text, so we can fix it. You see what will be sent first, and nothing goes until you press Send.
- **A page that takes one craft from start to finish:** [poe2htc.com/how-to-craft](https://poe2htc.com/how-to-craft). What to buy, what to do first, and what to do on a miss.
- **A page on what the site can do:** [poe2htc.com/what-it-does](https://poe2htc.com/what-it-does). What it does well, how far to trust the numbers, how long crafts take, and what changed since
  older reviews.

### Changed

- **A boss omen's three choices are never the same modifier twice.** In eight filmed reveals all 24 choices were that boss's and none came twice in a reveal, so plans now count it that way. Most
  crafts with a Sovereign, Liege or Blackblooded get cheaper: a Bow with an additional arrow went from 2,167 to 1,705 ex, a Spear with pierce from 836 to 607. A few get dearer: an Amulet from
  242 to 322 ex.
- **Plans can use a catalyst and a side omen on the same Exalted Orb.** An Omen of Catalysing Exaltation now works beside a Sinistral or Dextral Exaltation. It helps expensive Rings and Amulets:
  together with the change above, two Amulets we tried got 18 and 20% cheaper, a Ring with five modifiers 5%.
- **The count of crafts now includes what is on an item you hold:** its modifiers, their tiers, and whether each is fractured or came from a bone, so a craft that went wrong can be tried again.
  Never its name, its exact rolls or the text you pasted, and still never who you are. *Don't count mine*, at the bottom of every page, turns it all off.
- **The project page and the site's own description are up to date.** They left out *Sell it*, *Craft along*, Tablets and Forgemarks, still said big crafts take "several minutes", and claimed no other
  tool works out the cost of playing well, which is no longer true. The project page's known issues are up to date too.

### Fixed

- **An item you hold: the plan could open by annulling at random when a safe move was there.** The Omen of Whittling takes the modifier with the lowest level. Where one you want to lose sat just
  under those you want to keep, the plan could not tell them apart and gave the omen up. It now looks at your item's own levels. An Amulet that opened on an Annulment, two times in five hitting a
  modifier to keep, now clears its unwanted modifiers safely first, and costs 27% less. Of 24 held items like it, 15 got cheaper, by up to 27%, and none dearer. These crafts can take up to half a minute longer.
- **Some plans for an item you hold had no step list,** only the picture of every situation: those that first swap a modifier with an Essence. The steps are there now.
- **Counting what a big plan uses** no longer takes up to a minute after the cost is found.
- **Some plans that use the Omen of Whittling and a bone were shown too cheap.** The omen takes the modifier with the lowest level, and the plan took the level of what a bone left as known. It now
  counts the worst it can be, as it does everywhere else. Two of 300 random crafts played last night cost more than shown: a Helmet 7.5% more, a Wand 10.2% more. They now show 2.2% and 1.3% more
  than before. The 36 plans without a bone we compared did not change.
- **An item you hold: two small guesses put right.** After a bone, or a Chaos Orb beside free places, the plan has to guess which unwanted modifier is on the item. It now guesses with the odds
  that put it there. A Staff that cost about 5% more to play than shown now shows 2.3% more, and a Wand with free places 3.8% more. Of 163 held items compared, the Staff
  among them, one other moved by 0.6% and the rest by less than half a percent.

## [1.7.0] - 2026-12-26

Plans that use the Omen of Whittling, Fracturing Orbs and catalysts, a cheaper cost when you only care about some modifiers, and bones that follow a real count.

### Added

- **The average cost can use the Omen of Whittling.** It makes a Chaos Orb take the modifier with the lowest level, and until now only the fixed step lists played it. The plan uses it
  where it pays, often with a Greater or Perfect Chaos Orb. At today's price (1,269 ex) that is on expensive crafts, and mostly on an item you hold: six of eight full Rares we tried got 2 to 12%
  cheaper. From a white base, two of 38 crafts players asked for did, by 1 and 4%, and a Body Armour with six top-tier modifiers went from 205,240 to 151,638 ex. No cost went up.
  Where the plan can't tell which modifier the omen will take, it counts the worst and says "worst case". Big crafts can take up to 15 seconds longer, and one that is too big to try the
  omen as well says "Whittling not tried".
- **"Other modifiers are fine".** A tick box under the modifiers you pick, on *Plan from scratch* and *I have an item*: the craft is done as soon as the item
  holds everything you picked, whatever else is on it. Unticked, as before, every other modifier has to come off, and that is often most of the cost. *Plan from
  scratch* now says so by itself: "146 ex if other modifiers are fine", beside the average cost, and one press switches. Where that is half the cost or less,
  a wide button says how much you save: "99% cheaper". Of 78 crafts players asked for, 74 were at least 5% cheaper
  this way and 20 cost half as much or less. *I have an item* says it too: name the one modifier you want to add, and it shows what the craft costs when the rest of your
  item may stay or go.
- **Plans can use catalysts on Rings and Amulets.** Filled to 20% quality and used with an Omen of Catalysing Exaltation, they make an Exalted Orb likelier to
  add one kind of modifier. How much likelier is published nowhere, so the app takes the lower of the two figures players report, 4 times, and marks the
  plan as an estimate. The caster Amulet among the ready crafts fell from 20,373 to 17,221 ex; the other four ready Rings and Amulets did not change. To plan without
  them, tick *Catalysts* under *Currency I don't have*.
- **Plans can use a Fracturing Orb.** It locks one modifier of a Rare with four or more, picked at random. *Average cost* now plays it
  where it pays: mostly on expensive crafts with one very rare modifier. The caster Amulet among the ready crafts fell from 22,269 to 19,942 ex; the other
  fourteen did not change, since the orb itself costs about 840 ex. To plan without it, tick it under *Currency I don't have*.
- **What it costs from scratch, beside your own item.** Fixing an item you hold is often dearer than starting on a white base: that was so for 22 of the 38 items
  players asked about on 26 December, six of them by 20 times or more. *I have an item* now says so by itself, a moment after the answer: "cheaper from scratch: 419 ex".
- **Costs in chaos and div too.** The average cost is written in all three orbs, on every tab: "4,117 ex = 311 chaos = 12.8 div".

### Changed

- **What a bone offers follows a count of 200 real bones, so crafts with a Desecration cost something else.** A bone used to draw its three modifiers from one mixed list. In the game all
  three are on one side, and where that side has desecrated modifiers, one of the three is one for certain and each of the other two is one 8% of the time.
  Of 41 crafts (26 players asked for, and the 15 ready ones), 19 did not change; the other 22 went from 27% cheaper to 14% dearer.
  Counted over 200 bones by **Krakenbul**, of the Prohibited Library Discord; the 8% was read in the game's files by another player.
- **Odds with a boss omen say "estimated".** We take all three offers as that boss's. Nobody has confirmed it.
- **Craft along gives each side its own reroll line.** With an Omen of Abyssal Echoes the new three are on the same side as the first, so "throw these back" can hold for
  prefixes and not for suffixes.
- **An item you have only one of gets an exact cost.** Without a price under *Another like it costs*, most crafts from a held item ended on "at least", often
  far under the truth: an Amulet two modifiers short read "at least 31,014 ex" and costs 225,273. All eighteen we tried, made from crafts players
  asked for, now get an exact cost, most of them in under 10 seconds. On a slow machine a big one can still end early: it then says "at most", which is what a real plan costs.
- **Too many modifiers is said as you pick them.** The average cost takes 9 at most, counting every "or" choice. The page now says so beside the
  button, instead of after 14 seconds of searching. A craft with several "or" choices also stops when its search time is up, not once per choice.
- **Expensive crafts get an exact cost, and sooner.** Crafts that ended on "at most", or on no cost at all, now settle: an Amulet with
  +Minion levels, Spirit, Attributes, Energy Shield and a quality Essence in about 9 seconds instead of a minute, a Bow with its five best modifiers at 774,798 ex instead of
  "at most 2,426,503". Crafts of three rare modifiers take a second instead of up to 17. Costs that were already exact did not change.
- **The biggest crafts take a third of the memory.** A six-modifier Amulet needed 3 GB, which a phone may not have to give; it now needs under 0.9 GB.
- **The biggest crafts take half the time, and the bar keeps moving.** A six-modifier Amulet went from 37 to 17 seconds on our machine. The progress bar used to
  stop at 91% for more than half of that; it now moves the whole way, and so does the one for an item you hold.
- **Big crafts take less time and memory again.** The Ring that took longest among the crafts players asked for (five modifiers, one of them any of four resistances) went from
  89 to 64 seconds and from 2.4 to 1.8 GB, and most crafts take a quarter to a half less. No cost changed on the 27 crafts compared.
- **A very big craft stops on time.** Listing its moves had no time limit. Past a minute (more on Exhaustive), the page now answers with the best plan
  without Desecration, marked "at most".
- **Forgemarks on Magic items.** *Reforge odds* and *Odds of one orb* asked for a Rare. A Magic item takes one too. The average cost still marks only Rares: on 62 crafts players asked
  for, marking a Magic one never paid at their item level.
- **A held item full of modifiers you don't want no longer crashes the page.** With six to take off and four to put on, the fixed step lists tried
  every order at once and ran out of memory. They now take 2 seconds, and a fractured modifier that rules the craft out is said at once.
- **A craft with too many modifiers says what to do.** The average cost takes 9 at most, counting every "or" choice. Past that the page now
  says how many you picked and how many to take out, instead of "target names more than 9 candidate mods".

## [1.6.0] - 2026-12-25

All eight Precursor Tablets, an Essence rule put right, and trade searches that ask for the right modifier.

### Added

- **All eight Precursor Tablets.** Irradiated, Breach, Delirium, Abyss and Expedition join Ritual, Overseer and Temple. Nobody has
  published odds for the modifiers only these tablets roll, so they are read from how many tablets were listed for sale with
  each, checked against modifiers whose odds are known. Each says "estimated" in the list. *What else can land* lists what sells
  on each of them.
- **The site counts which crafts are looked for, never who looks for them,** to know which to improve first: a base, its
  modifiers and how the craft ended add 1 to that day's totals. So does each of ten parts of the site a visit used, such as Craft
  along. No cookie, no name, no typed price. *Don't count mine*, at the bottom of
  every page, stops it for you.

### Changed

- ***What else can land* has this league's prices** for Ritual, Overseer and Temple. On Temple, fifteen pairs that now
  sell for about 1 chaos are gone, one row for the additional Crystal from Vaal Beacons replaces its seven pairs, and
  one additional Rare modifier on Unique monsters is no longer a jackpot.
- **The notice at the top** announces the new tablets. The "new" marks on swords, daggers and shields in the
  Base menu are gone with the old one.
- **A Forgemark can take a desecrated modifier off.** The item can then be desecrated again, with no Omen of Light. Plans use it
  where it is cheaper ("mark the desecrated mod"), and Reforge odds lets you tick it. One held dagger fell from
  6,560 to 4,703 ex; most crafts don't move.

### Fixed

- **An Essence's modifier and a rolled one of the same kind no longer share an item.** The app let an Essence's Cast Speed sit
  beside a rolled Cast Speed. The game keeps one modifier of each family, whatever put it there: the pickers now refuse the pair, and
  the odds and plans leave it out. Of the 15 ready crafts, twelve keep their cost to 0.2%, and three move, from 9% cheaper (the Essence's
  modifier now keeps its kind from landing beside it) to 3% dearer.
- **Search on trade finds more, and the right modifier.** A weapon's Critical Hit Chance was searched as the one rings and amulets
  roll. 315 modifier lines that asked for either of two like-named modifiers now ask for the one the base rolls, and 130 that couldn't be
  searched can be, most of them on swords, daggers and casters' weapons. An Essence's modifier is also searched as a crafted one.
- **The text behind an ⓘ stays on the screen.** Near the bottom of the page it opened below it, where it couldn't be read.
- **Essence of the Breach locks its modifier.** "+20% to Maximum Quality" lands fractured in the game, so nothing removes it and
  the item takes no Forgemark after it. The app treated it as a modifier an Annulment or a Chaos Orb could take off. A
  +3 Melee amulet that needed the essence and Life on top reads about 2% cheaper; from a white base we saw no cost change.
- **"What it can cost" shows for plans that reforge an item with two or three modifiers.** The cost was right, but the
  app couldn't play such a plan out.

## [1.5.0] - 2026-12-24

Three new tools that came from players' videos, game version 1.0.1, and wrong odds put right.

### Added

- **"I can buy another one".** Under **I have an item**, type what **Another like it costs**. The plan may then give a bad
  one up and start over on the next, and take a reforge an only item should never risk. Leave it empty if yours is the
  only one.
- **What a missed tablet sells for.** On **Tablets**, type what the cheap Rare ones go for. The cost counts it, and the plan
  starts over sooner when that pays: a Ritual tablet with an extra reroll goes from about 275 to **156 chaos** if plain ones cost 6
  chaos and misses sell for 3.
- **Reforge odds.** Under **Odds of one orb**, tick the modifiers to mark with Forgemarks and see all that can come out, the
  chance of what you want, and what it costs on average until every mark hits.
- **Pasting an item reads the modifiers a rune adds** (Kolr's Hunt and the others), and ticks the rune for you. A fourth suffix
  is no longer left off.
- **The guide has its own address**, [poe2htc.com/guide](https://poe2htc.com/guide): send someone a link straight to it.
- **Four short pages**: [what a craft costs](https://poe2htc.com/crafting-cost), [Desecration and
  omens](https://poe2htc.com/desecration), [Forgemarks](https://poe2htc.com/forgemarks) and [a first weapon without
  trading](https://poe2htc.com/first-weapon). Their examples open in the calculator with one click, and their orb
  prices follow the market.
- **Videos that helped**, in the guide: the players whose videos led to a fix or a new tool, with a link.

### Changed

- **Tablets cost less to craft than shown before.** The plan can now use an Orb of Alchemy: it turns a Normal or Magic
  tablet into a Rare one with four new modifiers. With plain tablets at 1 to 20 Exalted Orbs, the crafts measured cost
  about **a quarter less**. On weapons, armour and jewellery it almost never changes the cost. You can also use it in **Check my method**,
  and tick it off under **Currency I don't have**.
- **Game version 1.0.1 is in.** Rings and Amulets have their new values and odds: Cast Speed appears 25% more often, increased
  Fire, Cold, Lightning and Chaos Damage on Rings about 50% more often, Life Regeneration 20% less often. The Essence of the
  Sanguar, the Bloodbound Essence and the Sceptre's Puppet Master modifier are in the lists.
- **New prices no longer mean a new version of the site.** They used to replace it as often as every hour, and a page left open
  could ask you to reload. Prices are still checked every hour, and reach you the next time you open the page.

### Fixed

- **Cast Speed on Rings and Amulets had no answer.** The site counted it as almost impossible to roll, so a craft that asked
  for it never finished. A Ring with the best Cast Speed now shows a cost: about 280 Exalted Orbs. The same went for Critical Hit
  Chance on Gloves, Energy Shield Recharge Rate on Body Armours, the extra arrow on Quivers and about 40 other
  modifiers. Their odds now come from Craft of Exile, and the site says they are estimated.
- **Daggers have real odds.** They were estimated from other weapons until poe2db published them.
- **Greater and Perfect orbs gave odds that were too good.** The site thought they removed every modifier with no tier at
  their minimum level. In the game, such a modifier can still roll, at its best tier. The five crafts measured cost **9 to
  23% more** than shown before, and a few now cost less: a Greater orb can be a sure way to a modifier's best tier. The
  same goes for Greater and Perfect Forgemarks and for Ancient bones. Work your craft out again.
- **The modifiers a rune adds are not all equally likely.** The site gave them one flat weight. It now uses the weights players
  worked out: about 4 tiers in 10 are half as likely as before or less, such as +2 to Level of all Projectile Skills. Plans
  with one of these runes still say their odds are estimated.
- **Modifiers from a rune were read at their worst tier.** If you told the site your gloves already had +2 to Level of all
  Projectile Skills (from Kolr's Hunt), it planned as if they had +1 and rolled it again. The same went for every modifier that
  a rune adds. On the gloves measured, a finish that costs about 6 Divine Orbs was shown at **181**.
- **Some items you already hold were shown too cheap.** On an item you can't replace, you roll, remove an unwanted
  modifier and roll again. The site misjudged which unwanted modifier is usually left, and that changes the next roll's
  odds. It mattered most on Wands, where Increased Mana is so common: the two worst crafts measured cost **8% more** to
  play than shown, and are now within 2%. Crafts from a white base don't change.
- **Forgemarks above item level 64.** A basic Forgemark only works up to item level 64, and the site was using them on
  higher items. Some crafts were shown **too cheap** there, by up to about 14% on the ones measured: check yours again.
- **Forgemarks on any Rare.** The site asked for at least 4 modifiers. A Rare is enough.

## [1.4.0] - 2026-12-23

Everything since 1.3.0 (2026-12-21): the screens reworked, the price of every currency with room for your own, and the
essence cycle.

### Changed: the screens, reworked

- **Your choices on the left, the answer on the right.** The cost no longer sits under a page of settings. On a
  phone, a bar at the bottom shows the cost, the first orb and "See the plan".
- **An answer you have moved on from says so.** Change anything after a craft is worked out and the old answer
  stays, dimmed, "for your previous choices", with an Update button.
- **What a craft can cost appears by itself** after a quick answer: half the crafts under this, the unluckiest 1 in
  10 over that.
- **Switching tabs no longer loses your work**: a running craft, its timer and its answer are there when you return.
- **Bigger text, stronger contrast, one gold accent.** Nothing you read is under 14 px.
- **One name for one thing**: "Average cost" (was True expected cost), "Find the cheapest craft" (was Find plans,
  Compute plan and What does it cost?), "Finish this item", "Odds of one orb", "Fixed step lists".
- **Three answers, side by side**: Best plan, Fixed step lists and Every situation are tabs at the top, each with its
  key number, on Plan from scratch and on I have an item. The site reopens on the one you last used.
- **The best plan reads from the top**: the average cost, its spread in one sentence, the next move, the steps with
  what to do on a miss, then "More about this craft", one line each.
- **The modifiers are easier to choose.** "+ Prefix" and "+ Suffix" open a searchable list, and "⋯" on a
  modifier holds "Already fractured on my base", "Must have (for the budget)" and "Or another modifier…" (they
  were 🔒, 📌 and "⊕ or…"). Tier lists offer only what your item level can roll.
- **Tablets** show what to do with each tablet first, then what it sells for; the rest is folded. Your picks are
  kept per tablet type.
- **I have an item** works the same way. The paste box and the controls to build an item by hand are both open, and the
  item's modifiers show as rows. "Keep" takes a modifier into what it should become, "Finish this item" comes first, and "Odds of
  one orb" lists each currency as "about 1 in N" with its price.
- **The extras are easier to read**: a head start is one card per item with "Pay at most" and "Show the steps";
  "Sell it" says profit or loss in one line; "Check my method" reads "When … use …" and compares your rules with
  the plan; fixed step lists show three, then the rest.
- **A modifier with no published weight says "odds unknown"** where you pick it.
- **Plain words throughout**: "unwanted modifier" (was junk), "at most" and "at least", "a miss".
- **The tabs are in the header**, with the guide and Discord; everything else is under "Feedback and links".
- **Try again** when the game data does not load.
- **The keyboard keeps its place**: after a craft is worked out and after each Craft along move, Tab carries on from
  where you were.
- The browser tests also pass in Firefox and in Safari’s engine.

### Added: the price of every currency, and your own

- **Each step says what its orb costs**, its omens included, in the best plan and in the fixed step lists.
- **Prices**, the last fold of the answer, lists every currency the craft uses: how many on average, what one costs, and
  how long ago the market last moved.
- **Read prices in ex, chaos or div.** One switch at the top of Prices, which the price beside each orb follows.
- **Type your own price** when the market has moved since. The plan is worked out again with it, which can change the
  steps as well as the cost, and the cost says how many of your prices it counts. Clear a box, or press "Use market
  prices", to go back. On all three tabs, kept in your browser.

### Added

- **A craft that fits on a Magic item can end there.** When everything you want is at most one prefix and one
  suffix, the plan may stop on a Magic item and says so. Tick **Must end as a Rare** in Options to ask for a Rare.
- **An Essence can fill a place you left free.** The average cost may finish a Magic item with a cheap Essence instead
  of a Regal, whose modifier lands on either side. A Staff with one suffix, "any prefix" and Must end as a Rare:
  207 → 68 ex.
- **The essence cycle.** A player's video showed a cheap way to hunt one modifier: with two fractured modifiers
  on a side, Desecrate the third slot; on a miss, an Alloy or Perfect Essence that adds to that side has to
  remove the desecrated modifier; then a bone with that side's Necromancy omen replaces the Alloy's modifier,
  and so on. The average cost now plays it wherever it is cheapest. On an Amulet holding two fractured
  prefixes and three wanted resistances, aiming for Spirit at tier 2 or better: 21,315 → 5,340 ex on the
  2026-12-21 prices.
- **A Forgemark that sets the essence cycle up.** The average cost can mark two unwanted modifiers on one side at
  once, which leaves the two fractured ones the cycle needs. On an Amulet with three unwanted prefixes and the
  same three resistances and Spirit: 19,460 → 6,525 ex, same prices.
- **Step routes for an item you hold play it too.** Where a side has one slot that isn't fractured, a route can
  aim a bone at the modifier you still need, replace the unwanted modifier sitting there, or take off a desecrated one with
  an Alloy first. A route's bone now names the Necromancy omen it pays for.
- **Odds of one orb: a bone that replaces your sacrifice.** With that side (or the whole item) full, new rows
  show the odds a bone takes the modifier you named and offers the one you want.
- **Craft along says what the bone and the Alloy did**: "The desecrated prefix is removed", "A desecrated prefix
  you did not ask for lands". It said "Nothing that helps" for both.

### Changed: what the planners allow

- **A bone on a full side replaces a modifier** instead of being refused: under a Necromancy omen, one of that
  side's; with no omen on a full item, one from either side. Never a fractured one, and still no bone while the
  item holds a desecrated modifier. poe2db says a full item loses a random modifier; that the omen keeps the
  removal on its side is the maintainer's reading.
- **A Perfect Essence or Alloy adding to a full side removes from that side only.** The odds used to count every
  modifier on the item. With room on that side, nothing changes.
- **A Forgemark reveal can bring back the family of the modifier it replaced.** The app used to rule it out.
- **A step route never uses a bone on an item that still holds a desecrated modifier.** It could plan the bone
  first and remove the old modifier after, which the game refuses.
- **The Omen of Light is offered on any modifier a bone placed**, ordinary ones included, in Odds of one orb and
  in step routes. The average cost already did.

### Fixed

- **Crafts that lean on bones were shown too cheap.** After a bone missed, the odds of the next orb read better than
  they are. On the Staff it was found on, 104,600 ex shown for a craft that costs about 113,000 to play. Checked by
  playing each plan thousands of times. Most crafts move by 1 to 3%.
- **One bad price no longer reaches you.** A price that jumps more than tenfold in an hour waits for the next hourly
  refresh to say the same.
- **Budget mode counts your Base cost.** "Closest crafts" bought a new base after every miss for nothing: with a
  500 ex base and a 100 ex budget it still said 32%. With a fractured base it even assumed a free copy of your item
  after each miss. It now shows the chance of one run there, and says so.
- **The Item level box can be retyped.** Emptying it wrote a 1, and typing 75 after that gave 100.
- **On a phone**, results and the "I have an item" tab no longer make the page scroll sideways,
  and modifier names in the lists are shown whole.
- **Error messages can be read.** Their dark red was almost the colour of the background, and a modifier your item
  level is too low for was named by an internal id.
- **Tablets: a rare set reads "under 1% of crafts"** instead of 0%.
- **An item can hold several fractured modifiers.** A Forgemark reveal can lock two or more, but marking a second
  one 🔒 cleared the first, and a shared link kept only one, so an item ready for the essence cycle could only be
  pasted. Both pickers and links now keep every one you mark.
- **The FAQ says what the site sends.** It said nothing is sent. Visit counts, error reports and the feedback you
  send yourself are; your crafts are still worked out in your browser.
- **A desecrated modifier needs item level 65, with a boss omen too.** Below that level, every tab priced a
  boss-omened bone the game would never let land it. Odds of one orb now says "it needs item level 65".
- **One crafted modifier per item, checked at every step.** An Alloy or Perfect Essence could be planned on an
  item that keeps another crafted modifier. It is offered only where it takes that one, or with Astrid's
  Creativity socketed.
- **A boss omen with a Necromancy omen counts only the modifiers that can land.** Its odds read slightly low
  when one of that boss's families was already on the item.
- **Odds of one orb gives the right reason with Serle's Triumph socketed.** Three suffixes read as a full
  side.
- **Modifiers with two rolls show both of their own numbers.** On 61 of them the text kept the lowest tier's
  number, so a bow's best lightning tier read "Adds 1 to 1–12" (it is 1–12 to 202–234) and the Light Radius and
  Accuracy hybrid showed the wrong roll on each line.
- **Trade searches for those modifiers ask for the right thing.** The Accuracy or Mana Regeneration half was
  searched as Light Radius, and "Adds # to #" asked for far too low a minimum.
- **Rune modifiers that differ are listed apart.** With Thrud's Might, "Explicit Fire Modifier magnitudes" also
  counted Lightning, Cold and Elemental, so its odds read four times too high. The same went for Mark and Projectile
  skill levels (Kolr's Hunt), and Spirit and Mana (Medved's Tending).
- **An omen few people trade today keeps its previous price.** It could fall back to a quote saved in the league
  before.
- **Essence of the Infinite picks its attribute at random.** Every tab counted the attribute you asked for as
  certain. It is one of those the base can roll: always Intelligence on an Energy Shield armour, one in two on a
  two-attribute armour, one in three on an Amulet (Perfect). A wrong one has to come off before the next try. The
  picker now names the attribute each row gives instead of "Strength, Dexterity or Intelligence".
- **Step routes are back for a single modifier that an Essence can also give.** Life on a body armour, a resistance
  on a ring: the Plan tab showed no route and said the craft "needs a Magic item first".
- **A prefix, a suffix and a desecrated modifier get their step routes.** The second modifier is now a Regal, so the
  bone finds a Rare item.
- **Budget mode no longer says 100% for a craft that costs more than the budget.** It happened when two prices
  added up to a hair under a round figure.
- **Odds of one orb shows "no price" when a bone, orb or omen has none**, instead of 0 or the price of the
  other half.
- **Odds of one orb gives the real reason in five more cases**: a fractured sacrifice, a Chaos whose new
  modifier needs a higher item level, a Regal, a Perfect Essence, and an Ancient bone.
- **An Essence-only target on a Magic item you hold** no longer reads as "needs a Magic item" in step routes.
- **A low roll of an alternative you no longer need can stay in a free slot.** A Ring with Strength at tier 1, a
  free suffix, and Dexterity (its alternative) at a low tier read as 569 ex away from finished; it is finished.
- **Adding an Essence as an alternative no longer raises the cost.** It stopped the plan from using the cheaper
  Essence that gives the slot's other modifier: a Bow's Physical Damage went from 32 to 39 ex.
- **An advanced paste (Ctrl+Alt+C) with a desecrated, fractured or crafted modifier is read right.** Its header was
  not recognised, so that modifier joined the one above it and both were marked desecrated and fractured.
- **A paste uses everything the text says.** A line marked (crafted) is read as the Essence's modifier, and a header
  that names the side is no longer asked about.
- **A Mirrored, Sanctified, Unmodifiable or Unidentified item is refused with its reason** instead of being loaded.
- **A saved craft holding a modifier the game removed opens again**, without it and with a note. It used to answer
  every solve with "unknown mod id" until Reset.
- **Budget and Base cost read "0,5" as a half.** A value that is not a price is marked, and the button waits.
- **"1.250,5" is read as 1,250.5** in every price box. It was read as 1.2505.
- **An open tab survives a site update.** Opening the guide or the Tablets tab after one replaced the whole app with
  "Something went wrong"; it now says to reload, and everything else stays.
- **The site opens with browser storage blocked or full.** The page stayed blank.
- **Tablets: a starting tablet with no price is no longer free.** With the box empty or unreadable the craft was
  priced as if tablets cost nothing. It now asks for the price.
- **Tablets: a run counts only the sales it makes.** "Ahead 100%" could show where half the crafts ever hold the set
  you priced, because every craft was given the average sale.
- **Tablets: "What to do with each tablet" tells two look-alike tablets apart.** One whose unwanted modifier blocks a
  wanted one has its own row and its own move.
- **Tablets: the breakdown bills an Exalt with its omen.** The omens were missing and their price showed as dozens of
  Exalts "filling the finished tablet".
- **Tablets: "worth more than the tablet you asked for"** compared with what the craft costs, even when you had typed
  what that tablet sells for. It now uses your price.
- **Tablets: sales worth more than the craft** read as a negative cost. They now read as paying for it.
- **A price typed in exalts reads back in exalts**, and small prices no longer show as "0 div".

### Removed

- **The Streamer gear tab.** poe.ninja's API page says its builds / profiles API is internal and not for
  third-party use: it is costly to serve, and players hide characters or make profiles private on purpose. The
  tab read that API, so it is gone, with its saved gear and the job that refreshed it. A link or a saved
  workspace that opened on it now opens on Plan from scratch. Prices still come from poe.ninja's economy
  endpoints, which they allow. To plan from any item, paste it on **I have an item**.

## [1.3.0] - 2026-12-21

Everything since 1.2.0 (2026-11-15): Forgemarks, and the PoE2 1.0.0 game data.

### Added

- **Forgemarks (Conquerors of Wraeclast reforging).** The planners price the nine Forgemarks from
  poe.ninja: Crimson / Sanguine / Sovereign Iron, Scarlet / Incurable / Undying Hide and Vermilion / Auric /
  Eternal Gold.
  - **True expected cost:** a mark-and-reveal is played wherever it is cheaper (on a Belt with Life and
    three resistances, 5,193 → 4,099 ex on the 2026-12-20 prices). It never risks fracturing a wanted modifier below its tier on
    an item you hold.
  - **Step routes for an item you hold:** a route can mark one or two unwanted modifiers and aim each
    reveal at a modifier still missing. Step routes from a white base don't use Forgemarks yet.
  - **Quick currency check:** one row per grade.
  - **Currency I don't have:** a Forgemarks row.
  - Some of the rules are the maintainer's reading where poe2db is silent (the User Guide lists which).
- **What the 1.0.0 update brought, said on the site.** A notice marked "New" at the top of every tab names the
  new classes — One Hand Swords, Two Hand Swords, Daggers, and Shields split into Tower Shields, Targes and
  Crest Shields — and says that poe2db has not published every 1.0.0 weight, so the odds on the bases
  concerned are estimated. The new classes read "— new" in the Base menu, and a base with estimated weights
  says so as soon as you pick it. Both are switched off with the notice, in `data/notice.json`.

- **A notice while a new league launches.** A line at the top of every tab: "New league: prices will be
  updated about 8 hours after launch, then every hour." You can dismiss it; it is switched on and off in
  `data/notice.json` without a code change. "Every hour" is the price bot's schedule; "about 8 hours" is the
  maintainer's expectation of when a new league's market has depth, not something the app measures.
- **Check my method, on the Plan tab.** Under the true expected cost, write how you craft as rules — if the
  item looks like this, play that orb; otherwise, this one — and the app prices your way exactly against the
  best plan: what it costs per finished item, how much more than the best plan, the spread of one craft, and
  **where it costs you** — the few items where your move is not the best one, and what each costs you.
  **Start from the best plan** fills in the best plan as rules to edit, each keeping only the tests it needs —
  or, where the plan takes more than 20 rules or no rules say it exactly, only its first moves (up to six
  rules) to build on, without checking them.
  A rule asking for a move the item cannot take stops the check at that item; rules that never finish stop
  it where they lose their progress, with the rule that plays there; one sentence says why. Your rules are
  kept per craft in this browser. Trade-market prices only.
- **A market sweep, for contributors.** `scripts/market-sweep.mts` runs every test that reads the live
  price sheet against every sheet the site has shipped and four made-up markets, and must end
  `GATE PASSED`. `src/test/liveSheetReaders.test.ts` lists the tests allowed to read the live sheet, and
  why; any other fails.
- **The Omen of Whittling in the true cost, built and switched off.** A model of the omen's removal by
  item level exists behind an option the app does not pass: played out on real items it cost up to four
  times what it promised, so the true cost still does not use the omen (the step-by-step routes do, as
  before). `scripts/whittling.mts` is the check a next attempt must pass.

### Changed

- **Less text on screen, across the whole site.** A player reported that the app buries its numbers in
  sentences. Every tab now shows the number first, then a short chip for what it includes or how sure it is
  ("base free", "odds estimated", "ceiling", "1,000 played out · rough", "anonymous"). The explanations moved
  behind ⓘ icons, which open on hover, tap or keyboard. Examples: "From scratch **4.04 ex** [base free ⓘ]"
  replaces a sentence; Streamer gear's four notes became three chips; the Plan tab's results lost about a
  dozen paragraphs. Every note that a number is estimated, a bound or credited to a source is still on
  screen, as a chip next to the number.

- **Game data updated to PoE2 1.0.0.** One Hand Swords, Two Hand Swords and Daggers are now bases you can
  plan, with their Desecration (the weapon bone), the weapon runes and trade searches. Shields are now Tower
  Shields, Targes and Crest Shields; a share link or a saved craft made on the old Shields opens on the
  matching new class and says so. Mod texts, tiers and weights follow 1.0.0 (for example the Wand's Spell
  Damage is now "more" Spell Damage, and weapon Critical Hit Chance is now a "% increased" modifier). **Some odds are
  estimated until poe2db publishes 1.0.0 weights:** a craft on a base that has them says "Odds on this base
  are estimated" under its cost, and when the weight of a modifier you aim at could not be estimated it says
  that the cost is not meaningful yet. The Tablets watch list lost its "2 additional random Modifiers"
  entries: a tablet rolls exactly 1 in 1.0.0. The Streamer gear tab still shows the 0.5.0 snapshot (poe.ninja
  no longer serves character gear to scripts) and says so; four of its 213 modifiers no longer exist and are
  left off with a sentence. The starter recipes keep their weapons (no sword or dagger recipe: their weights
  are estimates) and their base counts were re-measured on 1.0.0.
- **Streamer gear is a dated snapshot for now.** poe.ninja no longer serves character gear to scripts, so the
  weekly refresh is paused and the tab shows the gear read on 2026-09-16 (patch 0.5.0), saying so.
- **Prices refresh every hour, not once a day.** The price bot now runs hourly and merges when a price
  moved. When a new league appears it may start merging an hour after it first sees it (it was held for
  the first 7 days), and between leagues, with only Standard and Hardcore listed, it leaves the sheet as it
  is instead of following Standard. On a new league, a price with few trades yet takes the new league's
  quote, never the old league's price. Because the site redeploys when prices move, a tab left open can show
  the "updated since you opened this tab" card more often.

### Fixed

- **Step-by-step routes for targets on one side only.** Two prefixes and no suffix (or the reverse) used to get
  "No achievable plan — every path scored 0%" under a true expected cost that had found one. The routes put an
  Orb of Augmentation second, which on a Magic item holding a prefix can only add a suffix; they now take a
  Regal there.
- **The estimated-odds note is shown once.** It sat under the true expected cost and again above the step
  routes; the routes now point at the one above.
- **The new-league notice is off**, now that the league's prices are in.
- **Opening the site through Google Translate's web page no longer breaks.** The planner cannot run inside that copy of the page, so it now says so at the top and links to the same page on poe2htc.com, where your browser's own Translate works.
- **Big crafts with Desecration no longer show a cost many times too high at the default Search effort.**
  A five-top-tier Wand showed "≤ 22.8M ex" at Standard where Exhaustive settles at 970,749 ex: the solver
  gave up on the Desecration plan after 15 s. At Standard it now waits up to about a minute for it, only
  when it has a plan without Desecration to fall back on; crafts that settle sooner take no longer.
- **A page your browser translates no longer crashes.** With Chrome or Edge translating the site (into
  Chinese, in the report), opening the step-by-step routes ended in "Something went wrong": the
  translator replaces the page's text, and the app's next update tripped over it. The page now carries
  on; at worst a translated word stays on screen a moment longer than it should.
- **Prices refresh every day again.** The daily price update had been held since 2026-11-10 by tests
  that pinned one day's market and by a check that stopped on any essence without a fresh quote. Now
  poe.ninja is the reference: a market move never holds the update. A price too thin to trust keeps its
  previous value and is listed. The update still waits for review on a league change, in a league's first
  week, and when much of the feed goes thin at once.

## [1.2.0] - 2026-11-15

Everything since 1.1.0 (2026-09-16). 1.1.0 itself had no release page: its changes are in the
[changelog](https://github.com/Dboire9/POE2_HTC/blob/main/docs/CHANGELOG.md#110---2026-09-16).

### Added

- **Starter recipes: a first weapon from what you find.** On the **Starter** chip of the ready
  crafts, type the item level of a white base, pick your weapon and a recipe, and the app plans a first Bow,
  Crossbow, Quarterstaff, Spear, Mace, Wand, Staff or Sceptre from currency a new player picks up — no
  trading. A recipe is two modifiers, and the weapon is done when it has them: the others can be
  anything. Attack weapons have an **Easy** recipe (1–4 bases on average) and a **Better** one (3–12).
  The result is a list, *What you'll use* — "Orb of Transmutation about 1, Lesser Essence of Abrasion
  about 1, bases about 1" — not a cost in Exalted Orbs, and **Craft along** walks you through it. A switch
  shows the same craft on trade prices.

- **Ready crafts, first on the Plan tab.** The Plan tab opens with **New here? Start with a ready craft**,
  above the base and modifier pickers, so a first visit gets an answer in one click before it meets the
  full planner. Beside the Starter recipes it has fifteen crafts under Caster, Attack, Minion and Defence
  chips, each loaded and solved in one click. Every one is cut from an item a tracked streamer build
  wears: its modifiers are ones that item rolled, at the tier worn or lower, and the card says which class
  ("From an Invoker build"). Each settles exactly at Standard in about two seconds or less. **Hide** folds
  the card to one line, and it stays folded on your next visit; the line opens it again.

- **Craft along: follow the plan with the game open.** Under the true expected cost, open *Craft along*:
  it shows the next orb for the item you have now; use it in game, pick what happened, and the next move
  comes up — no new solve. It keeps count of what you have spent, says which of a Desecration's three
  modifiers to keep (best first) and, with an Omen of Abyssal Echoes, when to throw them back. Undo takes
  back a mis-click, and your place is kept in this browser. On both gear tabs, for an exact result.

- **Craft along picks up from a pasted item.** Lost your place after a mis-click or a break? Copy the
  item in game (Ctrl+C) and paste it in the Craft along panel: it moves to that item and shows its next
  move. It says why when it cannot — another kind of base, a fractured modifier the plan was not worked
  out with, or an item the plan never holds.

- **Craft along on a craft that did not settle.** A result shown as "≤ x" had no Craft along. Its plan is
  now checked to finish and can be followed, marked as not proven cheapest, with its costs as ceilings.

- **Precursor Tablets have their own tab.** Pick a **Ritual**, **Overseer** or **Temple** tablet, add up
  to four modifiers with the same search-and-add picker as gear, and the same solver that prices gear tells you what rolling it costs —
  for a FULL tablet, since one is always run with all four: whatever lands beside your picks is kept, the
  empty slots are filled with Exalts at the end, and the plain tablet you start from is counted — with the odds
  of each modifier beside it (*1 in 7 rolls on this side*), and the pairs that can never share a tablet
  greyed out with the reason. Nobody publishes tablet weights, so the odds rest on **Morce Faster's**
  rolling data: 19,147 modifiers counted across the three tablets, credited on the tab.
  The market half is yours to drive, because no feed lists tablets: every row has a **Search on trade**
  button that opens the official site with an instant-buyout search for an unused tablet (10 uses left) filled in, and a box for the price you read there.
  The plain-tablet price box has one too: **Find a plain one on trade** lists Normal tablets of the kind picked.
  Every price box takes **ex, chaos or div** — whichever the listing is in — converted at the price sheet's rates.
  The tab shows its numbers in **chaos** by default, the currency tablets trade in; switch to ex or div at the
  top of the result, and the pick is remembered. New price boxes start in the same unit.
  Prices stay in your browser with the day you typed them, and sit next to what crafting costs.
  And while you roll for what you asked for, other things land — the **watch list** shows the valuable
  ones, in four tiers from super jackpot to good, set per tablet from what each sells for (an extra
  Favour reroll plus an extra Rare modifier on Unique monsters is a super jackpot on Ritual). Where the roll matters
  the row names it — rerolling Favours **3** times is its own row. Each says how often it turns up on the
  way (measured by playing your plan out thousands of times, with the progress bar following along), with
  its own search and price box; price one above your own craft and
  the tab says so: that is the tablet to stop on.
  Type what your tablet sells for and the tab answers **is it worth crafting**: the profit or loss per
  tablet on average — net of what you sell on the way: price a set in the watch list and the craft is
  recounted with you selling it whenever that beats carrying on —
  what half the crafts cost less than, what 1 in 10 costs more than, and how often you finish within the
  sale price — drawn, too: spend-against-get bars and a chart of how often a craft finishes within a
  budget, shaded up to the sale price, with each watch-list tier in its own colour. The rarest pairs solve exactly now (the tab uses the app's Search effort). A short **Why
  this plan** says how the plan gets there — fresh tablets, Chaos rerolls, or a mix — why that is cheaper
  at these prices, and what an average craft uses.

- **Plan a tablet craft from a Magic tablet, not only a plain one.** *Start from*: Plain tablet · Magic ·
  one prefix · Magic · one suffix, beside its own price box and trade search. The solve starts from that
  Magic tablet (holding the commonest unwanted modifier on its side that blocks nothing asked for) and buys
  another on every start over (`rebuyable`). Priced at what the Magic tip says it is worth, the plan from it
  costs exactly what the plan from plain tablets does — checked on the Ritual reroll, 10,017.3 ex both ways.

- **Tip: buy a Magic tablet instead of a plain one.** The two a market lists — one prefix and no suffix,
  one suffix and no prefix — each priced from the solve (a plain tablet + V(plain) − V(that tablet)) with
  the most to pay and an exact trade search on the site's empty-prefix / empty-suffix filters. Ritual
  reroll: the prefix one ≈ a plain tablet, the suffix one ≈ half.

- **Where a tablet craft stops paying.** Beside the verdict: *Pays while a plain tablet costs X or less* —
  the plan's plain tablets and orbs per craft, held fixed, solved for the price that breaks even (a
  floor: the plan adapts to any other price) — and *or while it sells for Y or more*. Ritual reroll:
  ~154 ex; re-solved at exactly that price it comes out even (−0.2 ± 5.5 chaos).

- **"How is this worked out?" under the tablet profit.** The verdict taken apart: every orb and plain
  tablet one craft uses on average, count × price; the tablet and each set sold on the way, count ×
  price; the difference; and how sure the average is (±, 19 times in 20, from the crafts played out) —
  flagged when a thin profit is inside that margin.

- **Plan a run, on the Tablets tab.** Once your tablet has a price: how many to craft to come out ahead
  9 times in 10, what that run should make, and how much currency to have on hand before its sales pay
  you back — with 1, 10 and 100 beside it for scale. Played out by resampling the crafts the replay
  measured (tabletRun.ts). The Ritual reroll at 130 ex a plain tablet: 94 tablets, ~2,050 chaos, ~1,430
  chaos on hand.

- **What to do with each tablet.** The route only followed the crafts that go well, so it never said what to
  do with a Magic tablet that rolled a prefix, or a Rare with a junk prefix and suffix.
  A table on the result now lists every tablet the plan can leave you holding and its next move — or *Stop:
  run or sell it, start a new one* — with what finishing still costs, straight from the solved policy.

- **Make the tablet watch list your own.** Add your own sets to *While you roll for that, these can land*
  (one modifier, or two that land together) and hide the built-in ones; both are kept per tablet in your
  browser, and each change recounts the craft with the list as it stands.

- **Ritual's watch list has Omen chance on its own**: *Ritual Favours in Map have #% increased chance to be
  Omens*, *good*, ~1 div at any roll (priced from a real tablet). It lands about one suffix roll in 15,
  so at that price it reshapes Ritual crafting: aiming for it pays ~+11 chaos a tablet at 120 ex a plain
  one, and the reroll craft sells ~10 of them on the way.

- **Temple's watch list has a new pair**: a Vaal Beacon Unique Monster chance with the extra-Crystal
  chance, *very good* (~3 div).

- **A "New" badge on the Tablets tab**, so a returning player sees it is there.

- **Craft to sell.** On the Plan tab, type what the finished item sells for, beside its trade search: the
  verdict (profit or loss per item, the white base counted), and once played out how often one craft
  pays for itself, how many to craft, and every move on the bill — the Tablets tab's tools, shared.

- **What a craft can cost — not only on average.** Under the true expected cost on both gear tabs, *Play
  it out* plays the plan on real items for a few seconds: half the crafts cost less than X, the luckiest
  and unluckiest 1 in 10, and the curve of how often a craft finishes within a budget — with the Plan
  tab's Budget read against it. Every plan can be played out now, a Desecration's offer (and an Omen of
  Abyssal Echoes' reroll), an Essence, a Perfect Essence and an Omen of Light included.

- **Every item the planner shows has a Search on trade button.** The target item — beside the target
  list, before anything is computed — the finished item (*Or buy it already made*, beside the true
  expected cost), every row of *Start from an item you buy instead*, and every row
  of the Item tab's *What to look for when you buy one* open the official trade site on that item: its
  class, its rarity, each modifier at the tier your craft asks or better, instant buyout, cheapest first.
  The trade ids come from Exiled Exchange 2's data, matched to every gear modifier — Essence, Perfect
  Essence and Desecrated ones by their wording — 3,026 of 3,086 modifier lines; a **≈** marks a search
  looser than the item.

- **"Any prefix / any suffix" — a slot you don't care about.** A target list has always meant *these
  modifiers and nothing else*, so anything you had not named had to come off before the app called the
  item finished. The only way to say "three prefixes I want, and whatever lands in the last suffix is
  fine" was to name every remaining suffix as an alternative in one slot — and on a Sceptre that is
  twelve alternatives, seventeen candidates, past the nine the model will enumerate. Pick **Any prefix**
  or **Any suffix** from the mod picker instead. The craft finishes with anything in that position, or
  with nothing in it — you can always Exalt or Desecrate afterwards, and whatever lands counts.
  It is *cheaper* to solve than the workaround rather than dearer, because a free slot adds no states
  and lets a bad roll on that side count as a finish. Measured from white on Sceptres, five named
  modifiers: **366.84 ex strict → 191.27 ex** with one free suffix, and the solve got faster (4.5s →
  3.7s). The workaround — four alternatives in the sixth slot — costs **402.08 ex** and takes 94s.
  On the **Item tab** the step-by-step plan understands it too, and leaves a modifier you tolerate where
  it is instead of annulling it: on a held Sceptre wanting five modifiers, the chance per attempt goes
  from **0.144% to 0.865%**. The Lab's step routes deliberately do not use it, and say so — a route has
  to name the modifier every step aims at, so it cannot decide after a roll which one was the spare.
  That is the true expected cost's job, and it does it.
  Free slots travel in share links under their own link version, so an older build refuses a link
  rather than quoting the strict craft's price for it.

- **Step routes can roll a throwaway for a Perfect Essence or Alloy to eat.** An Alloy or Perfect
  Essence removes one of the item's modifiers at random as it adds its own, and a route could only offer
  it something already on the item. From an item holding only mods you want that meant no route at all
  — a Magic Sceptre with two Alloys to add got *No step-by-step route*. From scratch it was worse than a
  refusal: the essence ate one of your targets and the route rolled it again. A route can now roll a
  **throwaway** — anything, on either side — right before the essence, which removes it. The reported
  Sceptre gets nine routes. From scratch, measured on a fixed price sheet, a Sceptre with one Alloy got
  **6× likelier** (best route 1 in 47,000 → 1 in 7,800) and its cheapest **4.5× cheaper** (11,731 →
  2,595 ex); the six-modifier Spirit Star with two Alloys got **55× likelier**. The odds stay exact: a
  throwaway is always removed on the very next step, so which modifier it was never changes a number.
  Crafts without a Perfect Essence or Alloy get byte-identical routes. Crafts with one take longer to
  plan — the Spirit Star went from 0.4 s to 2 s, well inside the default search effort.

- **What do you want next?** A 💡 button in the header opens a box to say, in your own words, what the
  app should do next. It goes to the same inbox as ratings, marked apart, with the same privacy — only
  your words and the app version are sent.

- **Streamer gear refreshes itself every week.** A Monday job reads each streamer's current gear from
  poe.ninja, runs the whole test suite on it, and merges it when every streamer came back and the suite
  passed — otherwise it opens a pull request marked REVIEW NEEDED. A week with no change opens nothing.

### Changed

- **A rolled modifier can now come from its Essence.** A Greater Essence of Insulation gives exactly the
  Fire Resistance a T3 roll does, so wherever you ask a modifier at a tier an Essence reaches, both the
  true cost and the step routes may force it with that Essence instead of rolling — you no longer have to
  add the Essence yourself. Nine of the fifteen ready crafts cost 5–96% less for it.
  Most T1 and T2 asks are unchanged: on most modifiers the best Essence is a T3.

- **Big crafts from a white base solve several times faster, and six-modifier crafts get a number.** A
  craft of four or more modifiers is now worked up to one modifier at a time, each step starting from the
  last one's plan — the progress bar shows it as *Solving smaller crafts first…*. At Standard a
  five-modifier Wand takes about 1 second instead of 5 and a six-modifier Ring 5 instead of 17, and a
  six-modifier Wand that ran out with no number now gets an exact one in 5 seconds. Wherever the old way
  finished, the cost is the same number.

- **Big crafts with bones settle, and faster.** With a bone priced, a big craft from a white base could
  run past its Search effort with no number at all — at Standard, Amulets and Rings with five modifiers
  did. The Plan tab now solves such a craft without Desecration first and starts the solve with bones
  from that plan: the same exact costs, 2.5 to 9 times faster, and those crafts settle at Standard. If the
  solve with bones still runs out, the plan without Desecration answers as a ceiling — "≤ x", with its
  route — saying that bones can only make it cheaper.

- **Crafts with a desecrated modifier as a target solve several times faster**, and some that ran out
  of time with no number now get one. The craft without that modifier is solved first and its plan is
  the starting point; the answers are the same to the last digit wherever both ways finished.

- **On the Plan tab, the step-by-step routes fold under the true expected cost**, as on the Item tab:
  *Step-by-step routes (N)* opens them. They stay open when there is no true cost to read instead, or no
  route at all.

- **A route step "aims for" a modifier** instead of "most likely lands" it. The route follows the way most
  finished crafts go, which is often a step's less likely outcome — the old wording sat beside odds like
  "0.6% onward · 91% back".

### Fixed

- **Excluding Greater Essences no longer leaves a craft with no plan.** With Greater Essences ticked under
  "Currency I don't have", a craft that would use an Essence on an item level that allows the Greater one
  got no plan at all, though Lesser and plain Essences were still allowed. It now plans with the cheapest
  Essence level you still have.

- **Interchangeable modifiers are named together.** When two modifiers you accept in one slot are equally
  likely — flat Fire and flat Cold Damage on a Bow — the routes, Craft along and the item description named
  only the first, so a player who rolled Cold read "Fire Damage". They now read "Fire Damage or Cold
  Damage".

- **Ticking an Essence level under "Currency I don't have" now leaves those essences out.** It used to
  exclude nothing: each essence is priced under its own name, and only that name was checked.

- **The price note names every price that is not live.** It said "All prices are live market data, except
  50 essence variants" while three boss omens were priced from a quote copied in August, because they
  trade too thinly to price live. It now names those omens and the date of their quote; the saved quotes
  were refreshed on 2026-11-10 (the Omen of the Blackblooded had been 92 ex, against about 29 today).

- **A currency missing from the price sheet is no longer free.** One the sheet could not quote was priced
  at 0, so it won every plan it could reach; the boss omens had no guard against it at all. Such a step is
  now not offered. Every price on today's sheet is quoted, so no answer changed.

- **A fractured modifier is never removed in the true expected cost.** On an item you hold, a fractured
  modifier you did not ask for was treated as removable, so the odds were wrong and a craft that could only
  be finished by removing it still got a price. It now keeps its slot (leave a free slot for it), its
  family cannot roll again, and a craft it makes impossible says why.

- **The Variant menu stays inside its card on a phone** — it stuck out by the width of its longest option.

- **True expected costs are no longer overstated when junk sits on the item.** The model left a junk
  modifier's family in the next roll's pool, where the game takes it out, so every roll with junk on the
  item was priced a little worse than it is. Measured against the plan played on real items, costs were
  2–12% too high — worst on Precursor Tablets, whose pools are small. They now agree within 2%. Costs
  with a paid base or on tablets drop by those amounts; crafts that bin every miss barely move.

- **A craft loaded from scratch no longer keeps the last craft's free slots** — a streamer's item sent to
  the Plan tab carried over "any prefix / any suffix" slots it never asked for.

- **Life Regeneration and Leech read in the game's own units.** The game stores a few stats finer than
  it prints — Life Regeneration per MINUTE, Leech in hundredths of a percent — and the data kept the
  stored numbers, so a Body Armour's best Life Regeneration tier read "1986–2160 Life Regeneration per
  second" where the game says 33.1–36, Leech read 600–690% for 6–6.9%, and a Ritual tablet's free-reroll
  chance 300–600% for 3–6%. 311 ranges over seven stats now ship as printed, the refresh converts them
  on every rebuild (tools/refresh/displayUnits.mjs), and the trade searches ask for the printed numbers.

- **The route shows the way crafts that finish actually go.** It followed only rolls that moved strictly
  closer, and on a craft that starts over the one such roll from the start is the lucky one: a Ritual
  reroll read "Transmute (0.3%) → Regal → ✓" beside a plan that plays Chaos 28 times a craft. It now
  follows the rolls the finishing crafts come through — *Transmute → Regal → Chaos* — and each step also
  says how often it finishes the item outright and how often nothing changes and you play it again. On
  an item you hold nothing can fail, so the route there still follows the likeliest roll that moves
  closer, and it now backs out of a roll that only loops back instead of showing no route at all.

- **"What Chaos does from here" says what one Chaos really does.** A step into the target read "clears 2
  junk mods" when a Chaos had swapped ONE junk suffix for the target — every finished state is drawn as
  one clean goal, so comparing junk against it counted the junk left on a spare slot as cleared. A step
  into the goal now names only what it lands. And junk is compared per side: a Chaos whose new junk
  landed as a prefix read "no change", beside the roll that really changed nothing; it now reads
  *clears a junk suffix · adds a junk prefix*. On every graph, gear included.

- **A step that finishes the item says what it leaves, and counts all of it as onward.** Finishing
  outcomes are drawn as one goal, so a Regal that finishes a Ritual tablet read "magic · 1 mod → 1 mod,
  51% onward" — it now reads *adds a junk suffix (51%) or a junk prefix (49%)*, 100% onward, and a
  Chaos that lands the target *clears a junk suffix · most likely lands …*. Each step into the goal is
  one edge now, carrying the finished items it stands for; costs and plans are unchanged (the identity
  recording still matches byte for byte).

- **A tablet with four rare modifiers no longer ends in "a craft ran past 1000000 moves".** Playing such a
  craft out takes hundreds of thousands of orbs and fresh tablets EACH; the tab now stops after a few
  seconds and says so in words (*too long a craft to play out — about 270,183 orbs and fresh tablets a
  craft*), once, under the cost, which still stands. And when the solver stops before a number, it no
  longer says it "ran out of time … a six-mod target": it had used its sweeps, not its time.

- **Every tablet you pick now gets a number, at any Search effort.** A tablet's four rarest modifiers
  never settled before — Standard gave up in 1.5 s, and even Exhaustive's twenty million sweeps
  "settled" short of the answer, so the planner flipped between two plans forever. A tablet's lattice is
  a few hundred states, so the tab now solves it the sure way: each plan costed by solving its equations
  outright instead of iterating them. Ritual's four rarest: ~9.2×10⁸ ex, in 0.08 s. Where the old solve
  worked, the numbers are the same to the decimal; the two that needed Exhaustive move by 0.2–0.3%.

- **A craft that can only finish by starting over no longer quotes "at most 0".** With Chaos and Annul
  both turned off, a tablet full of the wrong modifiers can only be binned, and the true expected cost
  came back as "≤ 0" — or, with the other solver, no number at all. It now solves exactly (a Temple
  tablet wanting Unique Monsters' extra Rare modifier: 387 ex). The same bug gave a Wand from the
  streamer gear, with a desecrated target, "≤ 0"; it is 55,651 ex.

- **The true expected cost now knows that another modifier of your target's family blocks it.** A
  family can hold different modifiers — a Wand's Fire, Cold, Lightning, Chaos and Physical spell damage
  are one; so are its "+level to … spell skills" — and while any of them is on the item, yours cannot
  roll. The true cost counted them as harmless junk, so on a craft that keeps rolling with one on board
  it came out low: played out on real items, a Wand wanting +Fire spell levels from a 30 ex base cost
  **4.3% more** than quoted, and **6.2% more** with Fire damage added. The model now treats them as
  blocking, and its plans get cheaper for it — those crafts cost **1.6% and 2.9% less** to follow. The
  quoted number now runs a little *high* on such crafts (up to 7% on those Wands), from an approximation
  the model still makes: it does not take a junk modifier's own family out of the next roll. With a free
  base almost nothing moves — at most **0.1%** across the ten streamer items that settle — and crafts
  naming no such modifier are unchanged to the last digit. The graph says **blocked** rather than
  *off-tier* now, because a lower tier is only one of the two reasons.

- **A tab left open overnight failed on its first plan.** The site is updated every morning when the
  prices refresh, and a tab opened before that asked the new site for the old price file — which no
  longer exists — then failed with a meaningless error. The first plan in an old tab now works,
  because the data is loaded as soon as the page opens rather than on the first click.

- **In a tab older than the site, a cancelled plan then hung forever.** The next plan now says the
  site was updated and offers a **Reload**, which keeps your targets.

- **A failed data download no longer breaks the page until you reload** — the next plan tries again —
  and when one fails, the message now names the file and the error instead of a JSON parse error.

- **The Item tab's step-by-step routes never said why they had none.** When the step planner can't lay
  out a craft, the panel showed a generic guess — "usually the target needs more mods than fit, or a
  tier gated above the item level" — under a heading claiming every path had scored 0%. It now says
  *No step-by-step route for this craft*, gives the planner's own reason, and points to the true
  expected cost above, which isn't limited to fixed routes. The craft that exposed it — two Alloys to
  add on a Magic Sceptre — now gets routes instead; see *throwaway* above.

- **"Your item has done X% of this craft" now uses the same unit as the cost above it.** It could read
  "saves 3,321 chaos" one line under "1,733 div".

### Security

- **The build and test tools are up to date.** `npm audit` listed 16 findings, all in development tools
  (Vite, Vitest, ESLint and what they pull in); none was in what the site serves. They are updated and the
  audit is clean.

## [1.1.0] - 2026-09-16

### Added

- **Runes that change what an item can hold.** Two socketables alter the rules a craft obeys, and the
  app now plans with them: **Astrid's Creativity** allows a *second* crafted modifier, and **Serle's
  Triumph** a *fourth suffix*. Tick the ones you have socketed in either tab and every planner sees
  them; they travel in share links too, under their own link version, so an older build refuses a link
  rather than quietly planning the wrong item. The item keeps what the rune allowed after the rune is
  swapped out, so a plan may end by replacing it.
- **The six "Can roll …" runes now add their modifiers.** *Thrud's Might* (Destruction, weapons),
  *Uhtred's Sidereus* (Chronomancy, boots), *Kolr's Hunt* (Marksman) and *Katla's Gloom* (Decay, both
  gloves), *Vorana's Carnage* (Berserking, helmets) and *Medved's Tending* (Soul, body armour). Tick one
  in the **Runes** row and its modifiers appear in the pickers and in every plan; untick it and they
  leave again — 439 modifiers in all. Each rune's restrictions are the game's own: the caster-only
  Destruction modifier stays off a quarterstaff, and a Soul defence modifier only appears on the armour
  whose attributes grant that defence.
  **Their odds are an estimate and the app now says which estimate.** The game's data publishes no
  spawn weight for any of these, so one is assumed — and because weight decides the odds of *every*
  random step, a craft with a pool rune socketed says the whole thing is ballpark rather than blaming a
  Desecration the player never used.
- **The item a player asked for can now be planned.** A rare Sceptre carrying four rolled modifiers
  *and* both Puppet Master Alloys was refused outright — "an item can hold one essence modifier" —
  because one crafted modifier is the game's rule (0.5.0: "items can only have 1 crafted modifier at a
  time") and poe.ninja files every Essence, Perfect Essence and Alloy modifier as crafted. What lifts
  it is an Astrid's Creativity, which the refusal message now names.
- **A crafted modifier may share a family with a rolled one.** Real uncorrupted items carry a rolled
  and a crafted resistance of the same family side by side — three of them across the streamers read
  here — so crafted modifiers now exclude only other crafted modifiers. Crafts that ask for both a
  rolled and a guaranteed version of one stat are plannable for the first time.
- **Streamer gear reads crafted modifiers, and the runes socketed in it.** A crafted line carries no
  stats this app could match, so nine of them across five characters were listed as unread and the
  items looked emptier, and cheaper to finish, than they are. They resolve from the game's own modifier
  id now: 204 modifiers placed with 17 unread becomes **213 with 8**. Socketed runes are read as well,
  and **Craft this from scratch** plans the craft that actually produced the item rather than one the
  planner would refuse. One line stays unread on purpose — a Genesis Tree ring craft, a mechanic this
  app does not model, named rather than guessed at.
- **Rate the app.** A **💛 Rate the app** button in the header opens a small box: 1–5 stars and an
  optional "what's good, and what isn't?", and nothing else — no email, no name, no account. It reaches
  the maintainer through the site's first server function, `/api/feedback`, which accepts a rating
  only after Vercel's invisible BotID check (no puzzle for the player), then forwards the stars and the
  words — nothing that identifies the player — to a private Sentry project. Until that project is set
  up, the box says ratings aren't switched on and points at Discord.
- **Start from an item you buy instead.** Asked for fubgun's staff: "I enter how many mods the starting
  item should have, and you find the best way to the full item from the best first ones." A craft
  planned from scratch now lists every Magic and Rare item already carrying 1 to n−1 of the targets —
  pick how many — with what finishing from it costs and what it is worth paying for (crafting from
  scratch minus finishing). Type the trade price you find and each item shows its total against
  crafting from scratch, the cheapest tagged as the best buy; click **Route** for the route from it, ending where the plan would start over from a white
  base. All of it comes from the one solve the Lab already runs — no second solve, however many sizes,
  prices or routes you look at. On a streamer's item, **Craft this from scratch** leads there. It is its own section on every craft
  planned from scratch, open by default; **Hide** keeps it folded on later crafts until **Show**. When
  the solve stops before its costs settle, the section says so and offers **Compute again at** the next
  Search effort, in one click, rather than disappearing.
- **Ancient bones and the Omen of Abyssal Echoes.** Both answer "wouldn't we have better odds?". An
  Ancient bone ("Minimum Modifier Level: 40") offers three mods with every ordinary tier below level 40
  taken out — nearly twice the chance of a top tier on a Wand, for a bone that costs about 1,000ex. The
  omen lets you throw a bad offer back once for a fresh three, and is spent only if you do. The planner
  weighs both on every Desecration and the Quick check shows their rows. With the floor fix below,
  ordinary 3–5 mod crafts measured 32–62% cheaper and mostly faster to solve, and fubgun's Aldur staff
  falls from 705 to **596 divine**. Both can be marked "I don't have this"; Desecration now lists
  Preserved and Ancient.
- **The Quick currency check offers Desecration.** Asked "it says Exalted Orb but we could desecrate
  also?", the honest answer was that the panel only ever knew six orbs. It now shows a **Desecration**
  row on every add, plus a **Desecration + Omen of the …** row when the mod is a carved one, and
  carved mods are selectable in *Mod to add*. The odds are the three-mod offer a bone actually gives
  you, not a single draw — on a nearly-finished Wand wanting `+# to Intelligence`, a bone reads 26.8%
  at 0.62ex against the Exalt's 12.6% at 1ex, which is 3.5x cheaper per success and was invisible
  before. Essences and orb strengths are still absent, and the guide says so.
- Two rules the panel now states rather than hiding: an item holds **at most one desecrated mod**, so
  the row is refused while a carved mod is on it; and the boss omens work on a **Weapon or Jewellery**
  only, so on armour the row says why instead of vanishing.

### Fixed

- **GitHub's code scanning (CodeQL) findings are fixed.** Two patterns that read poe.ninja's streamer
  data could slow down quadratically on a hostile line — `[` after `[` with no closing bracket, or a
  long run of digits. They run only in the periodic streamer job, never in a player's browser, and now
  read each line in one pass. The rest were in tests and a measuring script: a hand-escaped pattern and
  a pattern built from a command-line argument now compare plain text, and a test that stripped HTML
  with patterns now parses the page.
- **Typing a trade price in "Start from an item you buy instead" works as expected.** Reported "when I
  try to change the prices it does not work". Two faults, both reproduced in Chrome on the live site: the
  price box silently dropped a comma, so "0,5" was read as 5, ten times the price; and the list
  re-ranked on every key, so the first digit sent the row to the top and the box you were looking at
  now belonged to another item. A comma is now a decimal point, a box turns red when it cannot read what
  you typed, and the rows stay put — the cheapest item you priced is tagged **best buy** instead, with a
  line saying whether it beats crafting from scratch. The panel also reads more plainly: the from-scratch
  cost stands on its own line, each row is tagged Magic or Rare with one modifier per line (a two-line
  modifier such as Spell Damage / maximum Mana no longer reads as two), the unit sits beside every price, each
  total says what it saves, and every row has a **Route** button. A route on screen is no longer redrawn
  on each key typed.
- **"What to look for when you buy one" counted a slot of alternatives wrongly, and priced a carved
  modifier on the wrong item.** A Cold-or-Lightning slot plus Cast Speed listed 8 items where there
  are 4 — "Cold + Lightning" as two modifiers, and Cold and Lightning as two items at one price. An
  item already holding a desecrated modifier was priced as if it could still be desecrated; it is now
  priced as the real item, which cannot. Crafts without alternatives or carved targets are unchanged.
- **Reset and a base change now clear the "True expected cost" card** — it stayed on screen for a
  craft that was no longer there.
- **Transmutation and Augmentation roll at modifier level 55 (Greater) and 70 (Perfect), not 35 and
  50.** Every orb had the Exalted Orb's ladder, so a Greater or Perfect Transmute could land a mod whose
  best tier is 54.
- **The planner considers Desecration for ordinary mods again, whatever a bone costs.** Asked "why do
  we not desecrate also, wouldn't we have better odds?" on fubgun's Aldur staff, the answer was that a
  price rule had switched bones off: it allowed them only while a bone cost less than three Exalted
  Orbs, and since early September none has (jawbone 4.2ex, rib 21ex, collarbone 110ex). The rule assumed
  three Exalts could stand in for one bone, but they put three mods on the item where a bone puts one,
  kept from three offers — and on a high-tier craft a miss costs far more than the bone. With bones back
  that staff costs **705 divine instead of 7,445**, and ordinary 3–5 mod crafts measured 11–73% cheaper.
  Solves that use them take 2–8x longer: two five-mod crafts that fit the Standard effort now need
  Exhaustive.
- **The Aldur staff's sixth modifier is "Extra Cold or Extra Lightning", not Cold alone.** Passion of
  Aldur converts either one to fire, so both finish the craft — asking for Cold alone threw away every
  roll that landed Lightning, and quoted a dearer craft than the real one. "Craft this from scratch" and
  "I have some of these" now send one slot holding both, and the rune note beside the targets counts
  that slot once ("2× fire", not "3×").
- **Crafting a streamer's Aldur-rune item from scratch sends all of its modifiers.** fubgun's staff holds
  two "Gain #% of Damage as Extra Fire Damage", made by rolling Fire and Cold and then socketing a Passion
  of Aldur. The Streamer gear tab was built to send that six-modifier craft, but in the app it sent five
  and never mentioned the rune — and the Lab's rune suggestion for two "gain as extra" targets never
  appeared either. Both work now.
- **The Streamer gear tab reads "reduced" modifiers.**
 "#% reduced Attribute Requirements", "reduced
  Duration of Bleeding" and "reduced Poison Duration" on you, and a belt's "reduced Flask/Charm Charges
  used" always showed as "could not match" on a streamer's item, though pasting the same item read
  them. The game data sends these as negative numbers, and the reader flipped the sign a second time.
- **Items on 1,019 more bases are recognised.**
 Pasting an item — or reading a streamer's gear — said
  "not a base in the 0.5.0 data" for every Ezomyte, Maraketh, Vaal or Karui base and every Runeforged or
  Runemastered one: low-level bases like Leather Vest, and endgame ones like Sekhema Sandals and the
  Akoyan Spear. The data had them all along; the data pipeline built each base row from one variant and
  named only that variant's bases. It now also names every variant that rolls the identical pool,
  checked modifier by modifier on each refresh. No modifier, weight or price changed. The Streamer gear
  tab shows the 11 items it could not read before.
- **An item can only hold one fractured modifier
, and both tabs now say so.** You could mark every mod
  on your item as fractured, which describes an item that cannot exist — the Fracturing Orb's own text
  is *"Fracture a random modifier on a rare item with at least 4 modifiers"* and *"Cannot be used on
  Fractured items"*. Marking a second now releases the first, the way the one-carved-mod rule already
  worked, and the note under the item says why. A share link carrying two is clamped on decode, across
  both sides, since the cap is per item. Deliberately **not** gated on "at least 4 modifiers" — that is
  a rule about applying the orb, not about the item afterwards, and annulling a fractured item down to
  two mods leaves the fracture in place.
- **"Copy my current mods" copies the tier too.** It set every target to the *worst* tier, which was
  the only honest option while a held mod had no tier of its own — now that the item builder carries
  the real one, it copies that, and the row reads `✓ on your item (T2)` rather than asking you to
  re-roll something you already have.

- **Alloys are named and priced properly.** The 13 Runes of Aldur Alloys were already modelled — poe2db
  files them beside the Perfect Essences because they share a mechanic — but under a name the pipeline
  invented (*"Perfect Essence of Sovereign Alloy"*; the game says **Sovereign Alloy**) and a price
  nobody set. All 272 of their mods carried one fabricated value, `4.331 ex`, the generic
  perfect-essence median, because the price lookup asked poe.ninja for `perfect-essence-of-…` and the
  Alloys are served under bare names from a feed the refresh never fetched. Now fetched from
  **`type=Verisium`**: 272 of 272 priced, **13 distinct prices from 3.63 to 2,261 ex**. Celestial Alloy
  was being charged **1/522nd** of what it costs — and the optimizer ranks plans by cost, so that did
  not just understate a total, it made Alloy routes look like the bargain of the frontier.
- Alloys are labelled `· Alloy` rather than `· Perfect Essence` in both pickers, and the entries the
  price sheet has to infer rather than observe **fell from 58 to 41**. The `source` line shown under
  every cost also stopped claiming omens are hand-transcribed "(no API serves them)" — they have come
  from the Ritual feed since 2026-09-02.

### Added

- **Wand and staff bases are split by spell element** (42 bases → 52). Reported as *"a cold wand base
  can only roll +x to cold spell skills, and not fire"* — true, and the dump says so outright: a base
  carries `no_fire_spell_mods` and friends, and every mod they gate lists that tag at weight 0. The
  refresh had deliberately skipped those variants, so the app shipped the unrestricted **Attuned Wand**
  as "Wands" — right for 9 of 18 wand bases, wrong for the other 7. Pick your base in the **Variant**
  menu: `Cold only · Frigid Wand`, `Chaos only · Primordial Wand, Withered Wand`, and so on, named by
  the base you actually own. Only Wands and Staves are affected; Quarterstaves' `ezomyte`/`maraketh`
  cultural variants gate no mod at all and stay collapsed.
- The correction is not just the missing rows. Gated mods stayed in the **denominator**, so the app
  understated the odds of every mod that *is* legal: one Exalt landing `+X to Level of all Cold Spell
  Skills` goes **2.273% → 3.030%**, and a 3-target cold craft **0.0072% → 0.0146% per run (2.03×)**,
  with two plans on the frontier where there had been one. The old error ran conservative, which made
  exactly the bases a cold or fire caster would buy look worse than they are.
- **The base picker names real game bases.** `listBases` had always thrown the data's name away and
  synthesised one from the id; it now prefers the data's when it carries more, which is what lets a row
  say `Frigid Wand` rather than `Wands cold`. Developer placeholder bases (`[DNT…]`) are filtered out.

### Fixed

- **115 mods labelled themselves with their WORST roll.** Reported by a player wanting `+5 to Level of
  all Fire Spell Skills` who was shown *"+1 to Level of all Fire Spell Skills"* beside a dropdown
  reading `T1 · of Inferno · ilvl 81 · 5–5`, and left to join the two up. `cleanText` in the refresh
  only collapses a *parenthesised* range to `#`, and RePoE renders a fixed roll without parentheses —
  so the literal from `tierIds[0]`, the worst tier, survived into the label of every tier.
  `15% reduced Attribute Requirements` really goes to **35%**. Fixed in the generator
  (`tools/refresh/modText.mjs`, so a refresh cannot put it back) and in the shipped data, by one rule a
  test holds both to. It rewrites only what it can prove — the rolls must vary, the worst must be a
  single value, and the text must hold exactly one number matching it in *magnitude*, since the sign
  lives in the words. One mod of the 115 has no number at all (`Loads an additional bolt`) and is
  correctly left alone.

### Added

- **A mod now reads with the numbers the tier you picked actually rolls** — `+5 to Level of all Fire
  Spell Skills`, not `+#`. On target rows in both tabs and on the item's own mod chips, resolved
  against that row's tier. The browse list keeps its `#`, because no tier has been chosen there yet.
  Mods with two or three values (153 of them) fill in order: `101–151 to 152–220 Physical Thorns
  damage`.
- **A fixed roll stops printing as a range.** The tier label said `· 5–5`; it says `· 5`. Negative
  rolls show their magnitude, low to high — `#% reduced Charm Charges used` is stored `[-10, -8]` and
  now reads `8–10` rather than `10–8`.

- **You can say what tier your mods are actually rolled at.** Reported as *"we cannot differentiate
  what mod we want / are going to add from the mods that are already there"*. Every held mod was
  recorded at its BEST tier with no control to change it, so the app assumed your item carried a
  perfect roll of everything on it. Each mod on the item now carries the same tier selector the target
  rows have. This is not cosmetic: `classifyStart` grades a held mod against the tier you asked for —
  at or above it the planner keeps the mod, below it the mod is **blocked** and has to come off before
  the slot can be re-rolled — so that whole branch of the engine was unreachable from the UI. On a Wand
  wanting T1 `#% increased Chaos Damage`, holding it at T1 costs 439,140 ex and holding it at T8 costs
  **501,850 ex**, a 14% difference the app had no way to be told about.
- **A target row now says which of three things it is, and says it where you look first.** Each row
  carries a coloured left stripe and a labelled badge: `✓ on your item (T3)` (green — your roll is at
  the tier you asked for or better), `↻ yours is T8 — must re-roll` (amber — you have the mod but too
  low, which is *worse* than not having it, since the slot and family are occupied and the bad roll
  must be stripped), `+ to add` (blue — not on the item yet). It showed only "already have", keyed on
  the mod id alone, so the middle case rendered green; the first fix put all three in a 10px badge on
  the right edge, which read as decoration.
- **A tally above the list** — `3 slots: 1 already on your item · 1 to re-roll · 1 to add`. Counted by
  SLOT rather than by target, because a slot's alternatives are one position filled by whichever mod
  lands, so three candidates must not read as three mods you need. The rows themselves cannot be
  grouped into those three sections for the same reason: a slot's members can be in different states
  and have to stay together.
- **The target picker offers mods you already hold**, labelled `· on your item`. It reused the Quick
  check's add list, which excludes them — so *"I have this wand, I want the mana roll better"*, the
  commonest from-item craft there is, could not be expressed at all except by `Copy my current mods`,
  which copies everything at its worst tier.

- **The Quick currency check offers orb strengths and essences** (TODO §18, now closed). Every add row
  also appears at **Greater** and **Perfect** where the sheet prices one and it can land — the route
  cards beside it have named those orbs since the orb-strength axis shipped, so the panel had been
  disagreeing with them on one screen. It surfaces genuinely non-obvious trades: on a Wand wanting
  `#% increased chance to Shock`, a **Greater** Exalt is 4.91% at 8.79ex against a plain one's 4.17% at
  1ex — while the **Perfect** Exalt is *worse* at 4.03% for 1023ex, because its ilvl floor cuts out the
  lower tiers that also satisfied the target.
- **Essence rows**: Perfect Essence on a Rare, quoting the odds it eats the mod you named, with the
  Sinistral/Dextral Crystallisation omens — and only the one for the side that mod is on. Regular
  Essence on the Magic branch at P=1, its level chosen by `cheapestEssenceLevel`, the same function
  both planners use. The check's dropdown now offers every mod some currency can place.

### Fixed

- **A Quick-check selection could outlive the mod it pointed at.** The parent cleared the add/sacrifice
  picks when a mod was dropped and when the base changed, but not on the rarity trim that silently
  removes mods when a Rare becomes Magic — leaving a pick on a trimmed mod, which renders a blocked
  "can't apply" row underneath a dropdown reading "— none —". The panel is now its own component and
  clamps both picks against the lists it is handed, which cannot have that bug.

### Changed

- **The step-plan cards no longer show a free-restart total, on either tab.** Reported as *"the prices
  are so high, I'd rather just keep the true expected cost"*. That total divided one run's price by the
  chance it lands, which prices binning the item and buying a fresh base after every miss — a policy
  forbidden to repair, and one no player follows from white any more than from a held Rare. **True
  expected cost** already answers the same question under optimal play *and* has "bin it and start
  again" among its actions, so wherever restarting really is cheapest it agrees, and where it is not it
  comes back orders of magnitude lower. A card now shows the two figures that survive intact: the
  chance one clean run lands, and what that run costs.
- **The frontier is filtered on the numbers a card actually shows.** The optimizer prunes on
  `(expected cost, probability)` — correct for the question it answers, wrong for a card that no longer
  shows expected cost. Because `expected` charges a step only by how often you *reach* it, a plan
  saving its 1023ex Perfect Exalt for last scored as though the orb were free. Measured over 61
  frontiers: 51 had a per-run cost that fell as the odds rose, and **229 of 470 cards were beaten on
  both visible numbers** by another card in the same list — one Helmet craft led with 25.2ex a run at 1
  in 60,000 while its last card asked 4.0ex at 1 in 10,500. Cards drop from an average of 7.9 to 4.3
  and every one left earns its place. The budget search is untouched; this is a display filter.
- **The budget panel's expanded plans match the cards.** A row's plan footer read
  "≈ n attempts · X expected"; it now says what one clean run lands and what it costs. Which plan a row
  picks was already sound — `bestByBudget` ranks on the within-budget CDF, not on expected cost — so
  this is display only.

- **Gone with it**, all claims that ranked on the hidden total: the `best value`, `cheapest` and
  `surest` badges, the "no route lands inside 40 attempts" note, `recommendPlan`,
  `MAX_PRACTICAL_ATTEMPTS`, and the `freeRestart` prop with its five branches. The Lab's screen-reader
  announcement now names the plan the cards lead with instead of announcing "Best value".

- **Numbers are written for a player, not a spreadsheet.** Reported as "some of the numbers can be
  pretty big and not user friendly, like 5.10e9 or having costs in the Billions". Scientific notation
  is gone from every panel: a chance below a hundredth of a percent is now stated as odds (`3.9e-10%`
  → **1 in 256.4 billion**), and a magnitude past a million is said in words (`6.1B div` → **6.1
  billion div**, `5.1e+9` → **5.1 billion**). Words start at a million and not below, which was
  measured rather than picked — "8.2 thousand ex" loses to "8,219 ex", so separators keep the middle
  of the range.
- **The plan cards stop printing one number twice.** `expectedAttempts` is `1 / total` and
  `probability` *is* that same `total`, so "chance per attempt" and "≈ n attempts" were exact
  reciprocals. On a real six-target Wand the card read `1 in 868,920` directly above `≈ 868,920
  attempts`. The duplication survived this long because the two used to render as `3.9e-10%` and
  `2.6e+11` — two unreadable strings do not look alike. The attempt count is gone; the per-run price
  beside it, which is genuinely a second fact, stays.

### Fixed

- **A long-shot row re-denominated the whole budget panel.** `pickUnit` took its max over every row's
  `expected`, which divides by a ~1e-9 chance and is astronomical by construction — so one hopeless row
  chose divine for the panel and a budget typed as "500" read back as "1.4 div". The same "one unit per
  QUANTITY, not per view" defect already fixed in `FrontierView`. The max is now over the costs that
  actually render.

- **Four percentage formatters had drifted apart.** `FrontierView`, `ItemActions`, `AlternativesView`
  and `PolicyGraph` each carried their own, and all four fell through to `toPrecision`, which emits an
  exponent below 1e-7. They now share `formatChance`/`formatOdds`/`formatCount` in `src/lib/currency.ts`
  — the same consolidation, one concern over, that the cost formatters in that file already record.
  Two keep a local rounding policy for a reason now written down: `AlternativesView` renders *brackets*
  ("45%–52%") where a second decimal doubles the width, and `PolicyGraph` writes into a 48px column
  where "1 in 5.3 million" would re-break the layout — it floors at `<0.001%` instead.
- **The Quick currency check priced its own orbs.** Every row now goes through the planners'
  `stepCost` on a `pricesForBase` sheet, which fixed two live defects on rows that already shipped: a
  Desecration would have been charged the flat `desecrate` key — the *rib* price, 0.30ex — on every
  base including weapons (0.62ex) and jewellery (4.00ex); and the Omen of Light surcharge was summed
  by hand, a second copy of the pricing rule. One step, one price: the same discipline the D8
  desecration mispricing was fixed by.
- **Long labels overlapped in the policy graph.** SVG text neither wraps nor truncates, so a state
  label ran under the ×N beside it and an action name ran under its cost — `5 mods · 1 off-tier ·
  desecrated` drawn on top of `Desecrate (Omen of the Sovereign)` on top of `2,934 chaos`. The box
  now lays its two rows out in HTML: the numbers keep their width and the label ends in an ellipsis,
  measured by the browser rather than guessed from a character count. Nothing is lost — the full state
  is in the box's tooltip and in the detail panel a click away.
- `addBlockedReason` told a player that a carved or essence-only mod "can’t roll on this base". It
  rolls there fine; it just needs a different currency. It now names the one that can place it.
- **The Item tab says how far along your item really is, in currency.** "I have four of the six, I
  just need two more" reads as two-thirds done. On a six-mod craft it measured **4.4%** — the last mod
  alone is 53% of the cost and the first three together are 0.27% of it. Cost is back-loaded: every mod
  already on the item leaves fewer open slots for the next one to land in, while a miss then needs an
  Annulment that takes a mod at random. The true-cost card now names what your item saves against the
  same base with none of those mods, and says outright that counting mods overstates your progress. It
  is free — the figure is a value the solve already computed. It also handles the other direction: an
  item carrying junk and none of your targets measured **489 ex worse than an empty base**, and reads
  as "behind a clean start" rather than as a negative percentage. Shown only when the solve converged,
  since two unconverged figures are floors whose difference bounds nothing.
- **An item that already matched its target took 71 seconds to be told so.** *Copy my current mods*
  sets every target to the worst tier, so whatever you hold satisfies it by construction — and the
  true-cost model then solved all 15,545 states to reach zero. Worse on the default setting, where it
  ran out of clock on the way and reported the result as a bound: **16 seconds to print "≥ 0 ex"**
  under the heading *True expected cost*. Both are 1–2 ms now. The step routes beside it had always
  short-circuited this; only the true-cost model did the work.
- **"best value" sat on the most expensive plan on the frontier.** The frontier ascends in both price
  and probability, so its last row is the surest AND the dearest. When no plan finishes inside a
  practical number of attempts the app falls back to that row — correct, a list has to open somewhere
  — but the badge restated the fallback as a claim. On a six-mod T1 Wand it therefore read "best
  value" on a 6.1-billion-divine plan while a 190-million-divine one sat on the same screen, 32x
  cheaper and differing only in the first step's orb. The fallback stays and keeps its highlight; the
  claim goes, and the screen-reader announcement that repeated it goes with it.
- **The expected-cost total now says what it assumes, on the crafts where the assumption stops
  holding.** That figure divides one run's cost by the chance it lands, which prices scrapping the
  item and starting from a fresh base after every miss — fair from white on an ordinary craft, and
  runaway on a long shot. On that same Wand, 99.3% of the 6.1 billion divine is a single Perfect
  Transmutation Orb bought 260 billion times, and the true expected cost of the same craft is four
  orders of magnitude lower because it repairs the item instead of replacing it. The number stays;
  a note beside it now explains what it is, and only where no route lands inside 40 attempts.
- **Attempt counts were unreadable at the top of the range** — `≈ 1050000000000.0 attempts`, twelve
  unseparated digits and a decimal place that is noise at that size. They now group in the thousands
  and go exponential past a million, matching how the chance beside them already renders.
- **The link preview was a grey rectangle.** Every meta tag was already correct — 1200x630,
  `summary_large_image`, absolute URL — but the image behind them was a flat fill and a monochrome
  outline, and Discord renders it about 500px wide, where that said nothing about what the site is.
  The new card carries the logo, what the tool does, and the domain, on a background with actual
  depth. It is rendered from `scripts/og-card.html` by `npm run og`, so the tagline and palette can
  be edited as text rather than re-exported from a design tool. The image URL gained a `?v=2`,
  which is the only cache key Discord, Slack, X and Facebook expose — replacing the file at the same
  path would have left everyone who had already seen the old card still seeing it.
- **A 70% chance read as a certainty.** The Quick check's plain-language line rounds "1 in N" to a
  whole number, which was harmless while nothing on the panel cleared 50% — the boss-omened
  Desecration lands at 70.4% and rendered as *"≈ 1 in 1 each orb"*, directly beneath the percentage
  saying otherwise. N now carries a decimal below 10, and above 95% the idiom is dropped for "almost
  every orb", since even a decimal shows 1.0 there. Only P=1 may still say "guaranteed".

## [1.0.0] - 2026-09-02

The release that retires the backend. **0.9.7 was a Java service** — a beam search behind an HTTP API,
with a thread pool sized down to stop it saturating a 2-core box and a connection leak fixed the week
before. **1.0.0 is a pure client-side TypeScript engine** that computes exact analytic probabilities,
prices every plan against live market data, and solves the craft as a Markov decision process that
ends on a proof of optimality rather than a tolerance. No server, no account, nothing to install.

It also says what it does not know. Where a number rests on an assumption the app labels it; where a
solve ran out of time it prints a bound with the inequality the right way round; where a route exists
that the planner does not search, the copy says so rather than calling it impossible.

### Added

- **A true expected cost, and the policy that achieves it.** The craft is modelled as an MDP over
  `(present, blocked, junk prefixes, junk suffixes, desecration flag, rarity)` and solved by policy
  iteration, so a converged answer is exact rather than within a tolerance. Measured over 18 realistic
  crafts and 108 solves, policy iteration resolved every craft it could start, and produced a ceiling
  **zero** times where value iteration produced one on up to 6. The optimal policy is drawn as a graph
  you can click through.
- **A cost ↔ probability frontier**, priced in Exalted-Orb equivalents: the cheapest route, the surest
  route, and the real trades between them, with per-step odds.
- **"I already have this item"** — per-currency odds for the item in your stash, and a planner that
  keeps the mods you started with instead of costing a craft from a blank base.
- **Budget mode.** "I have 200ex — what is the closest thing I can actually finish?", answered with the
  probability of finishing inside the budget rather than an expected cost that busts half the time.
- **Orb strengths on both planners.** Basic, Greater and Perfect are searched for every add currency,
  decided per step by a backward dynamic program rather than enumerated — which is what made the axis
  affordable at all (see *Changed*).
- **Currency exclusions.** Tick what you do not own and the search prunes it, so an excluded currency
  can never reach the frontier.
- **Interchangeable target slots** — "increased Cold **or** Lightning damage, either one" — with the
  state-space reduction that makes them cost about what one mod costs.
- **Desecration**, in full: the bone that matches your gear, the three boss omens (Weapon or Jewellery
  only, as the game has it), the untargeted draw that armour is limited to, and the rule that a bone
  **offers three modifiers and you keep one**, which is worth about 3x and is evaluated inside value
  iteration rather than folded into a distribution in advance.
- **Essences**, both grades. A regular Essence needs a Magic item and converts it; a Perfect Essence
  works on a Rare and swaps. Which level to buy is chosen by price, not by tier index — the sheet is
  not monotone in level for 83% of essences, and choosing by price moved the quoted cost of the 317
  essence targets from 8,595.8 ex to 646.6 ex.
- **Omen of Whittling** — the Chaos Orb that removes your lowest-**level** modifier. It appears as its
  own row beside the plain Chaos route.
- **Omen of Greater Exaltation** — one Exalted Orb landing two modifiers. Worth 42% off the cheapest
  route on a 6-target T1 Wand craft. The true-cost model deliberately does not use it: that model
  re-decides after every orb, and this omen is a promise not to.
- **Belts**, so every equipment slot is now supported. One base, because all 20 of the game's belt
  bases carry a byte-identical craftable pool.
- **Every solve runs in a Web Worker**, with a real progress bar and a working Cancel.
- **Share links and workspace persistence** — a craft survives a reload and travels as a URL.
- **Search effort presets** (Quick / Standard / Exhaustive), rendered on every tab that obeys them.
- **A self-refreshing price sheet.** `refresh-prices.yml` pulls poe.ninja daily and **merges its own
  pull request** when the data passes a market-depth check; a failed check leaves the PR open, titled
  `REVIEW NEEDED`. Depth is units traded per day, not the raw volume field, which is divine-denominated
  and ranks liquidity backwards.
- **Five browser tests**, the first this project has had: a cold load with zero console errors, a Lab
  compute, an Item compute, a share-link round trip and a mobile pass, run against the built site with
  its real security headers.
- **A linter in CI** (ESLint, type-checked rules), and three separate type-checks rather than one.
- **Error reporting worth reading** — source maps, and worker errors carried to the main thread so a
  crash in the hardest code in the app is no longer just a progress bar that stopped.

### Changed

- **The engine is analytic, not a search.** Probabilities come from exact weight-pool math anchored to
  frozen golden fixtures from the retired Java engine; Monte-Carlo is used to validate, not to answer.
- **Orb strength is decomposed, not enumerated.** A step's strength and omens change its price and its
  odds and nothing else, so the item trajectory is fixed by the sequence alone. That rewrites the cost
  as a suffix product and turns a `3^m` product into a backward DP whose pruning is exact. The result
  searched **192x more assignments while running 3.3–3.5x faster**, and from a white base 19–66x
  faster. It also changed answers: the old throttle deleted the cheap end of the frontier, and a
  6-target T1 craft's cheapest plan went from 42.7 billion ex to the real 2.47 billion.
- **A fixed policy is costed in closed form** rather than iterated to. A 3-target T1 craft fell from
  60.1s to 2.3s, and a 6-target T2 craft that used to run ~1,000s to a ceiling now returns an exact
  answer in 292s.
- **The solver never sees two spellings of one move**, which recovered 23–31% of its work.
- **The budget search screens before it settles** — 3.4–3.7x, with byte-identical rows.
- **Prices are live poe.ninja data**, including omens (which are served under Ritual, not Omens) and
  1,288 per-essence entries. Costs display on a unit ladder chosen per view, with the exact figure
  always in a tooltip.
- **The patch data the browser downloads is derived from the repo's copy, not identical to it** —
  minified and projected onto exactly the fields the app reads. 137,701 → 65,013 bytes over the wire
  (−52.8%), and first load −26.6%.
- **Sentry loads lazily**, keeping 90 kB gzip off the critical path.
- The header no longer says BETA, and its version number is read from the manifest instead of being
  restated in the source.

### Removed

- **The Java backend** (`src/main/java/`, `pom.xml`) and with it the HTTP API, the thread pool and the
  connection lifecycle. Its validation legacy survives as frozen golden fixtures the engine is still
  differentially tested against.
- **The Electron desktop build.** Chromium blocks module Workers from the `file://` origin a packaged
  app loads from, so the desktop wrapper and the solver could not coexist; the wrapper was the part
  not worth keeping.
- The orb-strength throttle and its `CurrencyDepth` badge, which described a ladder rung rather than
  what was searched, and a `maxPlans` dial that no longer moved anything.

### Fixed

- **A Chaos Orb's strengths were free.** `chaos_greater` and `chaos_perfect` are real listings and the
  engine had always honoured their ilvl floor, but the pricing key did not — a tiered Chaos billed at
  33.39 ex instead of 2,058, a 62x underquote, and "I don't own Perfect Chaos" did nothing.
- **A mid-plan add was placed at the worst tier a mod has**, regardless of what the step asked for.
  Invisible until a placed tier became an input to a probability.
- **Boss-omened Desecration was reported as impossible for 342 of 527 desecrated mods**, because the
  unomened draw was missing from one planner.
- **A malformed share link white-screened the app**, and a well-formed one with a wrong type escaped
  into app state and threw on Compute.
- **A league rollover would have priced essences at zero**, which the optimizer reads as free.
- The desecrated spawn weight was refitted on modifiers rather than offers — the earlier reading
  overstated it by 50%.

### Security

- A Content-Security-Policy served as a real response header, pinned by a test that fails if a `<meta>`
  tag reappears to shadow it.
- `npm audit` clean; the release workflow's third-party action is pinned to a commit rather than a
  mutable tag.

## [0.9.4] - 2025-11-28

### Added
- Web application deployment at poe2htc.com
- Buy Me a Coffee support button
- Desktop app download button
- BETA badge on title
- SEO optimization (meta tags, Open Graph, Twitter Cards)
- robots.txt and sitemap.xml for search engines

### Changed
- Increased header button sizes for better visibility
- Improved social media sharing previews

### Removed
- Check Updates button (replaced with Desktop App download)

### Security
- Added security headers (X-Content-Type-Options, X-Frame-Options, X-XSS-Protection)
- Implemented path traversal protection
- Added Nginx rate limiting (10 req/s)
- SSL/TLS configuration with ZeroSSL

## [0.9.0] - 2025-01-15

### Added
- Comprehensive documentation suite:
  - USER_GUIDE.md - Complete step-by-step usage instructions
  - DEVELOPMENT.md - Full development setup and contribution guide
  - ALGORITHM.md - In-depth explanation of Beam Search implementation
  - ABOUT.md - Project story, motivation, and developer background
  - CODE_OF_CONDUCT.md - Community guidelines
  - SECURITY.md - Security policy and reporting
- Report Bug button in header with GitHub Issues link
- Discord community link for support
- External link support in Electron with WSL fallback
- Tier value display in modifier selection dropdown
- Direct value display for single-tier modifiers
- Support for perfect essence modifiers (Hysteria, Horror)

### Changed
- Restructured README with summary+detailed-docs pattern
- Condensed README sections with links to comprehensive docs
- Improved "About Me & the Project" section
- Enhanced installation instructions with code signing notice

### Fixed
- Tier ordering to match PoE convention (T1 = best)
- Modifier selection logic for essence vs normal variants with same display text
- React key uniqueness warnings in modifier lists
- External URL opening in Electron on WSL environments
- Java code quality warnings (unused imports, variables)
- TypeScript compilation errors in SimulationContext and Sentry

### Documentation
- Complete algorithm deep-dive with examples and complexity analysis
- Step-by-step user guide with screenshots and troubleshooting
- Comprehensive development guide for contributors
- Personal story and project philosophy

## [0.5.9] - 2024-11-24

### Added
- Bundled JRE 21 with application for Java-free operation
- Auto-detection of bundled vs system Java
- Windows installer with all dependencies included

### Fixed
- Java not found errors on systems without Java installed
- Backend startup issues on fresh Windows installations

## [0.5.8] - 2024-11-24

### Added
- Comprehensive error logging to poe2htc.log file
- User-facing error dialogs with log file paths
- Detailed logging for backend startup process
- Timestamp-based logging for debugging

### Changed
- Improved error handling during application startup
- Better error messages for users

## [0.5.7] - 2024-11-20

### Added
- Auto-update functionality for Windows and Linux
- GitHub Actions workflow for automated releases
- Version checking and update notifications

### Changed
- Improved release build process
- Better artifact handling for distributions

## [0.5.0] - 2024-11-15

### Added
- Electron desktop application wrapper
- Modern React 19 UI with shadcn/ui components
- Real-time modifier selection with live updates
- Support for all crafting currencies and essences
- Omen support in crafting paths
- Probability calculations for each crafting step

### Changed
- Migrated from JavaFX GUI to Electron + React
- Redesigned user interface for better usability
- Improved performance with multithreaded backend

## [0.4.0] - 2024-11-01

### Added
- Desecrated currency support
- Essence modifier system
- Family conflict detection
- Global probability threshold system

### Fixed
- Probability calculation accuracy
- Memory leaks in beam search algorithm

## [0.3.0] - 2024-10-15

### Added
- Beam search algorithm for crafting path optimization
- Support for all Path of Exile 2 item types
- Modifier tier system
- Regal and Exalted orb probability calculations

### Changed
- Improved algorithm performance by 300%
- Refactored modifier class structure

## [0.2.0] - 2024-09-20

### Added
- Basic crafting path calculation
- Simple probability model
- JavaFX-based GUI

### Fixed
- Modifier weight calculation errors

## [0.1.0] - 2024-09-01

### Added
- Initial project setup
- Core modifier system
- Basic item class definitions
- Maven project structure
- Command-line interface for testing

---

## Release Notes Template

```markdown
## [X.X.X] - YYYY-MM-DD

### Added
- New features

### Changed
- Changes in existing functionality

### Deprecated
- Soon-to-be removed features

### Removed
- Removed features

### Fixed
- Bug fixes

### Security
- Vulnerability fixes
```
