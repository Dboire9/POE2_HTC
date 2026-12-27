# POE2 How To Craft

<div align="center">

![CI](https://github.com/Dboire9/POE2_HTC/actions/workflows/ci.yml/badge.svg)
![Release](https://github.com/Dboire9/POE2_HTC/actions/workflows/build-release.yml/badge.svg)
![Version](https://img.shields.io/github/v/release/Dboire9/POE2_HTC?label=version)
![License](https://img.shields.io/badge/License-AGPL--3.0-blue)
![Platform](https://img.shields.io/badge/platform-Web-lightgrey)

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-4-6E9F18?logo=vitest&logoColor=white)

![Stars](https://img.shields.io/github/stars/Dboire9/POE2_HTC?style=social)
![Issues](https://img.shields.io/github/issues/Dboire9/POE2_HTC)
![Last Commit](https://img.shields.io/github/last-commit/Dboire9/POE2_HTC)

</div>

A free web app that works out **the cheapest way to craft the item you want in Path of Exile 2**: which orb to
use next, what to do when it misses, what the craft costs on average, and whether it pays at the price the item sells for.
You can start from a white base or from an item you already hold. It runs in your browser, with no account and
nothing to install. Game version 1.0.1, prices from poe.ninja every hour.

**Try it now at [poe2htc.com](https://poe2htc.com)** · **Join us on [Discord](https://discord.gg/RvxCWyFF3D)**

<a href="https://buymeacoffee.com/dboire" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" style="height: 40px !important;width: 145px !important;" ></a>

*If you find this tool helpful, consider supporting its development!*

## 📑 Table of Contents

- [✨ Features](#-features)
- [🚀 Quick Start](#-quick-start)
- [👤 About Me & the Project](#-about-me--the-project)
- [📖 How Does It Work?](#-how-does-it-work)
- [💻 Development](#-development)
- [🤝 Contributing](#-contributing)
- [📚 Documentation](#-documentation)
- [🐛 Known Issues](#-known-issues)
- [🗺️ Roadmap](#️-roadmap)
- [📄 License](#-license)
- [🙏 Acknowledgments](#-acknowledgments)
- [📞 Contact](#-contact)

## ✨ Features

**The questions it answers**

- 🧠 **What is the cheapest way to craft this, and what does it cost?** After a bad roll you don't always start over: you look
  at what you hold and pick the best move from there. The app works out that move for every item you could end up with
  (a Markov decision process), so the average cost includes the bad rolls and how you recover from them.
- 🎒 **I already have an item. What now?** Paste it from the game: the plan goes on from there, and says when a white base
  would be cheaper.
- 💸 **Does it pay?** *Sell it*: type what the finished item sells for. You get the profit or loss per item, how often one
  craft pays for itself, how many to make to come out ahead 9 times in 10, and what to keep in reserve.
- 🎲 **How much should I have ready?** Pick how often you want to finish, 50%, 80% or 90%, and it says how much to have. Or type what you
  have, and it says how often you finish. It plays the plan out many times to work that out.
- 🛒 **Should I buy a head start?** What finishing costs from an item that already has some of your modifiers, and what
  that item is worth paying for. Trade searches open in one click.
- 💰 **What can I finish with my budget?** The closest items that money can finish, each with the chance of finishing inside it.
- 📋 **Is my own method any good?** *Check my method*: write it as rules and see what it costs against the best plan, and where.

**What it covers**

- 🦴 **Every equipment slot, and the season's currency:** Basic, Greater and Perfect orbs, Essences, Alloys, Desecration with
  every bone, Forgemarks, Fracturing Orbs, catalysts and omens, the Omen of Whittling included
- 🧱 **All eight Precursor Tablets:** what one costs to roll, whether it is worth it, and what the ones you miss sell for
- 👣 **Craft along:** say what the orb did, and it shows the next move
- 🚫 **Currency you don't have:** tick it off and the plan goes around it
- 🏷️ **Your own prices:** type over any price and the plan is worked out again
- 🔗 **Share a craft** with a link that opens the same base, modifiers and tiers

**How far to trust it**

- The odds are calculated from the game's modifier weights. Where a weight is not published it is estimated, and **marked on screen**.
- A cost it could not finish working out says **"at most"** or **"at least"**.
- Every night, 300 random crafts are planned, played out and compared with the cost shown. Mistakes found that way are in the
  [changelog](docs/CHANGELOG.md), and every measurement is in the [validation log](docs/validation.md).
- What it can't do is under [Known Issues](#-known-issues).

Know the item you want? **[How do I craft it, step by step?](https://poe2htc.com/how-to-craft)** goes through a real one: what to buy, what to do first, what to do on a miss.

Read an older review? **[What can POE2HTC do?](https://poe2htc.com/what-it-does)** says how fast it is and what changed since.

**What leaves the page:** anonymous page-view counts, a count of which crafts are looked for (never by whom, with a switch at the
bottom of the page), an error report if the app breaks (with a replay of that session, so the bug can be reproduced), and a
rating if you choose to send one.

## 🚀 Quick Start

**Visit [poe2htc.com](https://poe2htc.com)** — that's the whole install step. It works in desktop and
mobile browsers.

New here? The **[User Guide](docs/USER_GUIDE.md)** walks through a first craft end to end.
Used it before? **[What's new](docs/WHATS-NEW.md)** is the tour of what the site does now.

### Running from source

**Prerequisites**: Node.js 20+ (no Java, no database)

```bash
git clone https://github.com/Dboire9/POE2_HTC.git
cd POE2_HTC
npm install      # .npmrc already sets legacy-peer-deps, which React 19 needs

npm run dev      # dev server on http://localhost:5173
npm run build    # or build the static site into dist/
```

Everything works locally except **Rate the app**, which posts to a Vercel server function that
`npm run dev` doesn't serve.

---

## 👤 About Me & the Project

Hi! I'm **Dorian**, a former student at **42 Paris**.

I built this project while actively searching for an internship, both to strengthen my skills and to add a meaningful, technical project to my portfolio. As someone passionate about both gaming and software development, combining Path of Exile 2's complex crafting system with algorithm optimization was the perfect challenge.

**Why this project?**
- 🎓 Demonstrates end-to-end product skills (React, TypeScript, Web Workers) — and a full engine rewrite from a Java backend to a pure-TS client-side engine
- 🧠 Showcases algorithm design (exact weight-pool probability, Pareto cost/success optimization, a Markov decision process solved by policy iteration, Monte-Carlo validation)
- 🎮 Solves a real problem for the PoE2 community
- 📈 Continuous learning through community feedback

**📘 For more about my journey, motivation, and project philosophy, see [About Me & the Project](docs/ABOUT.md).**

---

## 📖 How Does It Work?

Three ways in, depending on where you're starting from.

**From a white base** — *Plan from scratch*:

1. **Select** your base item type, item level, and the modifiers and tiers you want
2. **Compute** — the engine evaluates candidate plans with exact weight-pool probability math
3. **Review** a Pareto frontier, cheapest through likeliest, each with step-by-step instructions and
   per-step odds — above them, the average cost of playing optimally rather than following one fixed
   script, and the items worth buying instead of a white base
4. **Craft** in-game following the currency sequence

**From an item you're holding** — *I have an item*: enter the mods already on it, say what you want it to
end up as, and the engine answers from that state. It will tell you when the best move is to keep going,
and when it's to stop.

The engine accounts for item rarity transitions, modifier weights, currency behaviours and strengths
(Basic / Greater / Perfect), omens, family conflicts, item-level gates, fractured mods and slot limits.
The average cost and the odds never come from simulation. Playing the plan out thousands of times is used to show how far
bad luck can push the cost, and to check the maths.

### Two solvers, two questions

Two solvers run on every craft, and the app shows both because they answer different questions.

**The step planner** returns a **Pareto frontier** — the set of plans where no other plan is both
cheaper *and* likelier. Each plan is a fixed sequence of currencies, and its probability is computed
**analytically** from the modifier weight pools at each step: exact math over the affix pools, not
sampling. That answers *"what's the recipe, and what are my odds per attempt?"*

**The policy solver** models the craft as a Markov decision process — every reachable item state, every
legal move from it — and solves it by policy iteration for the **true expected cost**: what the craft
costs if, after every roll good or bad, you make the best move from wherever you actually are. That
answers *"what will this really cost me?"*, and it is almost always cheaper than the frontier's number,
because the frontier can only restart where a real crafter would recover.

**Key properties:**
- Exact, sampling-noise-free probability for each step and the plan as a whole
- Costs in exalt-equivalents from a poe.ninja price sheet refreshed hourly, so plans can be ranked by money
- Full PoE2 semantics: rarity transitions, orb strengths, omens, essences, desecration, family
  exclusion, item-level gates, currency tier floors, fractured mods
- Honest bounds: when a solve doesn't fully settle, the app prints "≥ x" or "≤ x" rather than a
  confident number
- Runs locally in a Web Worker — no network during a solve, cancellable, with a progress bar

**📘 For a walkthrough of every panel and what each number means, see the [User Guide](docs/USER_GUIDE.md).
For the maths, see [How it works](docs/ALGORITHM.md).**

---

## 💻 Development

**Architecture:**
- **App**: React 19 + TypeScript + Vite, a static site; the UI lives in `src/features/`, driven by the
  browser facade `src/lib/engine.ts`
- **Engine**: `packages/engine` — a pure-TS crafting engine (no I/O, no DOM) doing exact weight-pool
  probability math per currency
- **Optimizer**: `packages/optimizer` — the Pareto frontier, the from-item planner, and the MDP policy
  solver, with Monte-Carlo self-checks
- **Data**: `data/patches/<patch>/*.json` — versioned mod, base and price data (the app ships the patch named in `data/shipped-patch.json`, 1.0.0; `0.5.0` is the frozen anchor for exact-value tests)
- **Server**: two Vercel Functions. `api/feedback.ts` is the *Rate the app* endpoint, behind Vercel's BotID;
  `api/craft.ts` adds 1 to the day's totals when a craft ends. Nothing else runs on a server.
- **Automation**: a GitHub workflow checks poe.ninja every hour, publishes the prices to their own branch, and once a day merges its own
  pull request when the market data passes a liquidity check

**The verify chain** — what CI runs on every push:

```bash
npm test -- --run
npm run type-check && npm run type-check:engine && npm run type-check:optimizer
npm run lint
npm run build && npm run test:e2e
```

**📘 For detailed setup instructions, project structure, and contribution guidelines, see the [Development Guide](docs/DEVELOPMENT.md).**

---

## 🤝 Contributing

We welcome contributions! Here's how you can help:

1. **Report Bugs** - Open an issue with reproduction steps, or use *Report a problem* in the app
2. **Suggest Features** - Share your ideas for improvements
3. **Submit Pull Requests** - Fix bugs or add features
4. **Update Data** - Help keep modifier data current with game patches

**📘 For detailed contribution guidelines, development setup, and code style, see the [Contributing Guide](docs/CONTRIBUTING.md).**

---

## 📚 Documentation

Everything in `docs/`, so nothing is only findable by knowing it exists.

**If you play the game**

| | |
|---|---|
| [What's new](docs/WHATS-NEW.md) | What the site does now, and what changed. Start here if you've used it before. |
| [User Guide](docs/USER_GUIDE.md) | Every panel and every number, plus what to do when a result looks wrong. |
| [Running POE2HTC](docs/DOWNLOAD.md) | Short version: there is nothing to download. |

**If you want to know whether to trust it**

| | |
|---|---|
| [How it works](docs/ALGORITHM.md) | The maths — exact weight-pool probability and the decision model. |
| [Validation log](docs/validation.md) | Every measurement behind every claim, including the experiments that **failed**, kept on purpose. |
| [Copy audit](docs/copy-audit.md) | Every claim the app makes about the game, and what enforces it. Written because telling a player something is impossible when it isn't costs them real currency. |
| [Changelog](docs/CHANGELOG.md) | Release by release. |

**If you want to work on it**

| | |
|---|---|
| [Development guide](docs/DEVELOPMENT.md) | Setup, project structure, the verify chain. |
| [Contributing](docs/CONTRIBUTING.md) | How to propose a change. |
| [Data layer](docs/data-layer.md) | How the patch data is versioned, refreshed and shipped. |
| [1.0.0 refresh diff](docs/refresh-1.0.0-diff.md) | What changed between 0.5.0 and the 1.0.0 data the app ships. (The [0.5.0 diff](docs/refresh-0.5.0-diff.md) is the one from the Java-extracted baseline.) |
| [API examples](docs/API_EXAMPLES.md) | Calling the engine packages directly. |
| [Security policy](docs/SECURITY.md) · [Code of conduct](docs/CODE_OF_CONDUCT.md) | |

## 🐛 Known Issues

These are the real limits, named rather than hinted at.

- **Charms and Jewels are not supported.** Both are classed differently from ordinary gear (charms are
  flasks in the game data, jewels have their own affix model), so neither fits the 3-prefix/3-suffix
  rare that this optimizer plans for. Every equipment slot is supported. Recombinators, Bloodvials and Fluxes are not modelled.
- **It does not find you something to craft.** You choose the item. It opens trade searches but never reads the listings,
  and on gear a miss you could sell counts for nothing (the Tablets tab does count those).
- **Cheap crafts on an item you hold can cost up to about 4% more than shown.** The plan averages over the item's own unwanted
  modifiers instead of using the ones it has. The cause and a way to fix it are in [TODO.md](TODO.md), item 51.
- **Some odds are estimates.** poe2db has not published every weight. What a bone offers isn't published either: it was counted
  by **Krakenbul**, of the Prohibited Library Discord, over 200 bones on a bow. The app marks both.
- **The fixed step lists have no concept of filler.** Every step they hold names a modifier you want, so they cannot
  express "roll something unwanted, annul it off, then Desecrate", which works in game. The average cost can play that,
  which is one reason the two differ.
- **The biggest crafts take longer.** Of 126 crafts players looked for, timed from a white base on a laptop on 2026-12-27, half
  took under 2 seconds and 9 in 10 under 25; one stopped after 85 seconds with no cost. 14 were too big to also try the Omen of
  Whittling, which the page says. The longest search setting can take over ten minutes.

`docs/copy-audit.md` is the full inventory of what the app claims and what actually enforces it.
See the [Issues](https://github.com/Dboire9/POE2_HTC/issues) page for reported bugs.

## 🗺️ Roadmap

### Completed
- [x] Pure-TypeScript engine (retired the Java/Maven backend — the crafting is now fully client-side)
- [x] Cost ↔ success Pareto optimizer with Monte-Carlo validation
- [x] "I already have this item" flow (per-currency odds + from-item planner)
- [x] Heavy solves moved off the main thread into a Web Worker
- [x] **Crafting cost estimation** — every plan priced in Exalted-Orb equivalents from a poe.ninja
      sheet, plus the MDP's true expected cost of playing optimally
- [x] **Budget mode** — the best item a given number of exalts can actually finish, with the
      probability of finishing it in budget
- [x] **Orb strengths** — Basic, Greater and Perfect are searched for every add currency, on both the
      step planner and the policy solver (the policy solver
      plays a Greater or Perfect Chaos only with the Omen of Whittling)
- [x] **Currency exclusions** — plan around the currency and omens you don't have
- [x] **Belts** — every equipment slot is now supported
- [x] **Omen of Whittling** — the Chaos Orb that removes your lowest-level modifier
- [x] **Omen of Greater Exaltation** — one Exalted Orb landing two modifiers, searched by the step
      planner (the policy solver was measured in 2026-09 and never plays it: it re-decides after every
      orb, and this omen is a promise not to)
- [x] **Automated hourly price refresh** (daily until 2026-12-11) — the sheet updates itself from poe.ninja, on its own branch, and once a day merges its own
      pull request when the market data passes a liquidity check
- [x] **Share links** — a craft travels as a URL, and the workspace survives a reload
- [x] **Ancient bones and the Omen of Abyssal Echoes** — weighed on every Desecration, and Desecration
      offered under Odds of one orb
- [x] **Buy a head start** — which item to buy as a head start, with typed trade prices
      and the route from it
- [x] **Rate the app** — feedback with no email and no account, protected by an invisible bot check
- [x] **Sell it, Plan a run and the cost spread** — profit, risk, and how many to craft
- [x] **Precursor Tablets** — all eight, with what the misses sell for
- [x] **Craft along and Check my method** — follow the plan move by move, or price your own
- [x] **Forgemarks, Alloys, Fracturing Orbs and catalysts** in the average cost, and the Omen of Whittling with them

### Short-Term (Next Release)
- [ ] The last few percent on cheap crafts from a held item (TODO 51)
- [ ] More counts of what bones offer, on other items than Krakenbul's bow

### Long-Term
- [ ] Crafting simulator with step-by-step execution

## 📄 License

This project is licensed under the GNU Affero General Public License v3.0 (AGPL-3.0) - see the [LICENSE](LICENSE) file for details.

## 🙏 Acknowledgments

- Grinding Gear Games for creating Path of Exile 2
- The PoE community and POE2db for modifier data and crafting knowledge
- [@fZpHr](https://github.com/fZpHr) for the help and advices.
- [farmer](https://www.twitch.tv/xthefarmerx) for giving me this idea through his streams and his discord (Modikin, Bad Architect),
  and for two [videos](https://www.youtube.com/@XTheFarmerX_POE2) that showed where the odds of Greater and Perfect orbs and
  of rune modifiers were wrong.
- **Morce Faster** for the tablet rolling data — 19,147 modifiers counted across Ritual, Overseer and
  Temple tablets. The odds of those three rest on it; the other five are estimated, and marked.
- **Krakenbul**, of the Prohibited Library Discord, for using 200 bones to count what a Desecration offers. The Desecration
  odds in the app follow that count.
- [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2) (MIT) for the trade-site stat ids the
  tablet and gear searches are built from, and the trade site's item categories.

## 📞 Contact

- **Discord**: [discord.gg/RvxCWyFF3D](https://discord.gg/RvxCWyFF3D)
- **Issues**: [GitHub Issues](https://github.com/Dboire9/POE2_HTC/issues)
- **Discussions**: [GitHub Discussions](https://github.com/Dboire9/POE2_HTC/discussions)

---

**Note**: This is a third-party tool and is not affiliated with or endorsed by Grinding Gear Games.
