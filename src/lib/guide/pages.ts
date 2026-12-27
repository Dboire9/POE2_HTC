/**
 * The pages written at build time beside the app: the guide, and short ones on what players search for
 * (`docs/pages/*.md`). BUILD TIME ONLY, like `guideHtml.ts`: the app never imports it.
 */

export interface Page {
  /** Its address, `poe2htc.com/<slug>`, and its folder in `dist/`. */
  readonly slug: string;
  /** The markdown it is written from, under `docs/`. */
  readonly file: string;
  readonly title: string;
  readonly description: string;
  /** What the other pages call it. */
  readonly link: string;
}

export const GUIDE: Page = {
  slug: 'guide', file: 'USER_GUIDE.md', link: 'How to use the calculator',
  title: 'Using the PoE2 Crafting Calculator & Simulator | POE2HTC',
  description: 'How to plan a Path of Exile 2 craft: average cost, odds, omens, Essences, Desecration, Forgemarks and tablets, '
    + 'and what every number on the page means.',
};

export const PAGES: readonly Page[] = [
  GUIDE,
  {
    slug: 'how-to-craft', file: 'pages/how-to-craft.md', link: 'How do I craft this item, step by step?',
    title: 'How to Craft an Item in PoE2, Step by Step | POE2HTC',
    description: 'You know the Path of Exile 2 item you want: get the crafting path to it, what to buy, which orb to use first '
      + 'and what to do on a miss.',
  },
  {
    slug: 'crafting-cost', file: 'pages/crafting-cost.md', link: 'How much does it cost to craft an item?',
    title: 'How Much Does It Cost to Craft an Item in PoE2? | POE2HTC',
    description: 'Real average costs for the same Path of Exile 2 boots: what each modifier, each tier and the price of your base add, '
      + 'and how far bad luck can push it.',
  },
  {
    slug: 'desecration', file: 'pages/desecration.md', link: 'Desecration and omens, explained',
    title: 'PoE2 Desecration and Omens: Odds and Prices | POE2HTC',
    description: 'How Desecration works in Path of Exile 2: which bone to use, what each omen does and costs today, '
      + 'and how much it raises your odds.',
  },
  {
    slug: 'forgemarks', file: 'pages/forgemarks.md', link: 'Forgemarks, explained',
    title: 'PoE2 Forgemarks Explained: Odds and Prices | POE2HTC',
    description: 'How Forgemarks and the Reforging Bench work in Path of Exile 2: which one to use, today’s prices, the odds, '
      + 'and when a reveal is worth it.',
  },
  {
    slug: 'first-weapon', file: 'pages/first-weapon.md', link: 'Craft your first weapon without trading',
    title: 'PoE2: Craft Your First Weapon Without Trading | POE2HTC',
    description: 'Make a good first weapon in Path of Exile 2 from orbs and Essences that drop while you play. '
      + 'Which modifiers to look for, step by step.',
  },
  {
    slug: 'what-it-does', file: 'pages/what-it-does.md', link: 'What can POE2HTC do?',
    title: 'What Can POE2HTC Do? PoE2 Crafting Planner',
    description: 'What the Path of Exile 2 crafting planner POE2HTC does: the cheapest steps, the risk, whether a craft pays, '
      + 'how fast it is, and what changed.',
  },
];

/**
 * A page's address with the "/" a local preview needs: `vite preview` answers `/guide` with the home page, where the
 * real host serves the page, so the links between the pages looked broken there (2026-12-23). Any other address as it is.
 */
export function previewAddress(url: string): string {
  const [path, query] = url.split('?');
  return PAGES.some((p) => path === `/${p.slug}`) ? `${path}/${query === undefined ? '' : `?${query}`}` : url;
}

export const pageUrl = (p: Page): string => `https://poe2htc.com/${p.slug}`;
