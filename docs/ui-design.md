# How the screens are built

The rules the interface follows since the rework of 2026-12-22. `CLAUDE.md` has the writing rules; this file has
the layout, the words and the shared pieces. When the two disagree, `CLAUDE.md` wins.

**Who it is for:** a player who has never used the app. They want two things: what does it cost, and which orb do I
use first. When a newcomer and an expert want different things on the first screen, the newcomer wins, and the
expert's part goes behind a fold with its key number on the line. Two things are open instead (the maintainer's
call, 2026-12-23: a player should see what they can do without a click): the paste box and the by-hand controls on
"I have an item", and Options on "Plan from scratch", below the main button so it stays on the first screen.

## The two halves

`Workbench` (`src/components/ui/workbench.tsx`) lays out every tab.

- **From 1024 px:** what you want on the left, the answer on the right. The left half stays in view.
- **Below:** one column, and a bar at the bottom holding whatever is next and off screen: the main button, then the
  progress with Cancel, then the cost, the first orb and "See the plan". Put the tab's main button in `RunSpot`.
- **An empty tab** puts the answer half first on a phone (`answerFirst`): what to start from.
- **After any change**, the old answer stays, dimmed, under the chip "for your previous choices" and an Update button
  (`outdated`). Never drop an answer because a field moved, and never leave it unmarked.

The answer is three tabs of equal weight, each with its key number (`AnswerTabs`; the maintainer's call, 2026-12-23):
**Best plan**, **Fixed step lists**, **Every situation**. The site reopens on the one last picked. Above them, for an item in hand, *Start over or keep going?* (`KeepOrStart`). On Best plan: cost →
the risk in two lines (`RiskLines`: how often → how much, how much → how often) → the next move → the steps. The folds of "More about this craft" sit under all three.

## One word per thing

| Say | Never |
|---|---|
| Average cost | true expected cost, expected cost, crafting it costs |
| Find the cheapest craft | find plans, compute, solve |
| unwanted modifier | junk |
| a miss, a bad roll | brick, back, regress |
| at most / at least | ceiling / floor |
| situations | states |
| the plan | policy, optimal policy |
| Prefix / Suffix, Essence, Perfect Essence, Desecrated | P / S, ess, perf, desec |
| tier 2 or better, best tier | T2, T1 |
| Greater Orb of Transmutation | Transmute (Greater) |
| about 1 in 12, about 7 in 10 | 8.3% onward |
| modifier | mod (in a sentence; a tight label may keep it) |

- The main cost is in one unit (`pickUnit`), with the same cost in the other two orbs small after it (`OtherUnits`). Nothing else on a screen says a price twice, but for an item in hand: `KeepOrStart` repeats its cost
  beside a white base's, because the two are read together.
- Orb names come from `orbName` / `orbText`, chances from `chanceWords` (`src/lib/orbNames.ts`), tiers from `tierWords`,
  sides and sources from `SideTag` / `SourceTag` (`src/components/ui/tags.tsx`).
- What a miss leads to comes from `missesOf` (`src/lib/policyPath.ts`): "start over on a new base", "play it again",
  "use Orb of Annulment". It is read from the plan, never guessed.
- A step **aims for** a modifier. It never adds it.

## Colour

One meaning each, always beside a word (`src/components/ui/tones.ts`):

| Colour | Means |
|---|---|
| Gold (`primary`) | an action, what is selected, the main cost of the screen. Nothing else |
| Green (`good`) | good, or already on your item |
| Red (`bad`) | a miss, a problem, something that must come off |
| Blue (`info`) | information, and every number that is an estimate or a bound |
| White | numbers |

No other Tailwind colour family. One gold filled button per screen.

## Text

- 14 px is the smallest (`text-xs`), 15 px for controls (`text-sm`), 16 px for what is read (`text-base`). No
  `text-[…px]`. The graph's boxes are the one exception: their width is measured.
- Sentence case. No uppercase labels with wide letter spacing in new or touched code.
- Targets for a finger are at least 40 px high, 24 px for an ⓘ.

## Shared pieces (`src/components/ui/`)

| Piece | For |
|---|---|
| `Fold` | one line that opens, its key number on the line; what is inside survives closing |
| `Chip` | one to three words beside a number, the sentence in its ⓘ |
| `Segmented` | two to five choices of one thing |
| `SideTag`, `SourceTag`, `tierWords` | what a modifier is |
| `InfoTip` | the explanation nobody needs first |
| `TONE_TEXT`, `TONE_CHIP`, `TONE_PANEL` | the colours, by meaning |

A choice menu on a row (⋯) opens in place, under the row. No popups, no dialogs.

## What holds it

`src/test/design.test.ts` (contrast from `index.css`, text sizes, colour families), `src/components/ui/pieces.test.tsx`,
and in a browser `e2e/features.spec.ts` (the answer in the first screen, the phone bar, no sideways scroll at 390 and
320 px).

Targets on a solved three-modifier craft: 35 controls or fewer (Options not counted, which are open since 2026-12-23), and 6 result numbers or fewer above the folds.
