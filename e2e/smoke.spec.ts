import { test, expect, type BrowserContext, type ConsoleMessage, type Locator, type Page } from '@playwright/test';

/**
 * Five smoke tests. See playwright.config.ts for why they exist and what they deliberately do NOT
 * assert: never a cost VALUE. Those move with the price sheet — which now refreshes hourly — and with
 * every solver improvement. A smoke test that pinned one would fail for reasons that are not defects,
 * which is exactly the mistake that broke the price-refresh automation on its first run.
 */

/** Console errors and uncaught exceptions, collected for the life of a page. */
function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/**
 * A CSP refusal surfaces as a console error naming the directive, so `watchForErrors` sees it — but
 * only if it is not filtered out as noise. Nothing here is filtered, on purpose: an app that runs its
 * solver in a Worker behind `worker-src 'self'` has no console errors it is entitled to.
 */
const cspish = (e: string) => /Content Security Policy|Refused to/i.test(e);

/** Wait until the engine data has loaded and the Lab is usable. */
async function waitForReady(page: Page) {
  // The Plan tab folds its base fields to one line once a modifier is chosen; "Change" opens them.
  const base = page.getByRole('button', { name: 'Change the base or item level' })
    .or(page.getByRole('combobox', { name: /base/i }));
  await expect(base.first()).toBeEnabled({ timeout: 60_000 });
}

/**
 * Add the first offered mod, at whatever tier it defaults to.
 *
 * Scoped to a container because the Item tab shows TWO pickers — the item you hold and the target you
 * want — and both label their buttons "Add …". An unscoped `.first()` always hit the item builder, so
 * `Find the cheapest craft` stayed disabled on "Pick at least one target mod above" and the test failed on a
 * precondition rather than on anything it meant to check.
 */
async function addFirstMod(page: Page, within?: Locator) {
  // The picker opens from "+ Prefix".
  const prefix = (within ?? page.locator('body')).getByRole('button', { name: /^Prefix \d of \d$/ });
  if (await prefix.isVisible()) await prefix.click();
  const add = (within ?? page.locator('body')).getByRole('button', { name: /^Add / }).first();
  await expect(add).toBeVisible();
  await add.click();
}

/**
 * Wait for a Plan-tab solve and show its step lists. Once the average cost answers they are on the tab
 * "Fixed step lists" (AnswerTabs); they are on the page when it did not. Either way the plan count shows.
 */
async function openRoutes(page: Page): Promise<void> {
  await expect(page.getByText(/Average cost|checked [\d,]+ plans?/).first()).toBeVisible({ timeout: 60_000 });
  const fold = page.getByRole('button', { name: /^Fixed step lists/ });
  if (await fold.isVisible()) await fold.click();
  await expect(page.getByText(/checked [\d,]+ plans?/)).toBeVisible({ timeout: 60_000 });
}

test('1 — cold load: the page comes up with no console errors and no CSP refusals', async ({ page }) => {
  const errors = watchForErrors(page);
  const res = await page.goto('/');

  // The header the whole suite exists to exercise. `vite preview` would serve none.
  expect(res?.headers()['content-security-policy']).toContain("worker-src 'self'");

  await waitForReady(page);
  expect(errors.filter(cspish), 'CSP refusals').toEqual([]);
  expect(errors, 'console errors and uncaught exceptions').toEqual([]);
});

test('1b — a base with estimated odds says so under the picker, on both gear tabs, before any compute', async ({ page }) => {
  await page.goto('/');
  await waitForReady(page);
  const hint = page.locator('[data-note="base-estimated"]');
  const pick = async (cat: string) => page.getByRole('combobox', { name: /base/i }).first().selectOption(cat);
  await pick('TwoHand_Swords');
  await expect(hint).toBeVisible();
  // Beside the base's line, above its fields and Find the cheapest craft — not after the buttons, where it first
  // landed, below the first screen.
  const hintBox = (await hint.boundingBox())!;
  expect(hintBox.y).toBeLessThan((await page.getByRole('combobox', { name: /base/i }).first().boundingBox())!.y);
  expect(hintBox.y).toBeLessThan((await page.getByRole('button', { name: 'Find the cheapest craft' }).boundingBox())!.y);
  await pick('Daggers'); // poe2db has every weight for them
  await expect(hint).toHaveCount(0);

  await page.getByRole('button', { name: 'I have an item' }).click();
  await expect(page.getByRole('heading', { name: 'Or build it by hand' })).toBeVisible({ timeout: 60_000 });
  await pick('Rings');
  await expect(hint).toBeVisible();
});

test('2 — lab compute: a craft solves in the Worker and renders a cost', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await waitForReady(page);

  await addFirstMod(page);
  await page.getByRole('button', { name: 'Find the cheapest craft' }).click();

  // The frontier renders a cost, and the plan count is a real number. Both are assertions that the
  // Worker ran at all: under a CSP that forbids it, this is where the app dies silently.
  await openRoutes(page);
  await expect(page.getByText('what one run costs').first()).toBeVisible();

  const checked = await page.getByText(/checked [\d,]+ plans?/).first().innerText();
  expect(Number(checked.replace(/\D/g, ''))).toBeGreaterThan(0);

  expect(errors.filter(cspish), 'CSP refusals').toEqual([]);
});

test('2b — craft along: the plan is followed one move at a time from the result', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await waitForReady(page);

  await addFirstMod(page);
  await page.getByRole('button', { name: 'Find the cheapest craft' }).click();

  // A one-mod craft settles exactly, so the result carries the plan for every state.
  const along = page.getByRole('button', { name: /Craft along/ });
  await expect(along).toBeVisible({ timeout: 60_000 });
  await along.click();
  const panel = page.getByRole('region', { name: 'Craft along' });
  await expect(panel.getByText(/over 0 moves/)).toBeVisible();

  // Pick the first outcome offered: the move is counted and the panel moves on to the next one. Picked by
  // what an outcome says ("… lands"), not by position: the panel's ⓘ buttons come before the outcomes.
  await panel.getByRole('button', { name: / lands / }).first().click();
  await expect(panel.getByText(/over 1 move\b/)).toBeVisible();

  expect(errors.filter(cspish), 'CSP refusals').toEqual([]);
});

test('2g — check my method: the best plan as rules is checked in the Worker and gets a cost', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await waitForReady(page);

  await addFirstMod(page);
  await page.getByRole('button', { name: 'Find the cheapest craft' }).click();

  // Folded under the true cost until asked for; the Worker writes the best plan's rules and checks them,
  // and they fill in with the check.
  const fold = page.getByRole('button', { name: /^Check my method your own rules/ });
  await expect(fold).toBeVisible({ timeout: 60_000 });
  await fold.click();
  const panel = page.getByRole('region', { name: 'Check my method' });
  await panel.getByRole('button', { name: 'Start from the best plan' }).click();
  // A cost appears — never its value, which moves with the price sheet.
  await expect(panel.getByText('Your rules', { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(panel.getByText(/^Rule 1$/)).toBeVisible();
  await expect(panel.getByText('Your method could not be costed')).toHaveCount(0);

  expect(errors.filter(cspish), 'CSP refusals').toEqual([]);
});

test('2c — an example craft on the empty Plan tab loads and solves in one click', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await waitForReady(page);

  // The card opens on Starter: the build-type crafts are a chip away.
  await page.getByRole('group', { name: 'Crafts to try' }).getByRole('button', { name: 'Caster' }).click();
  await page.getByRole('button', { name: /A caster Wand/ }).click();
  // Its targets fill the card, and the true cost answers — exactly, with no bound marker.
  await expect(page.getByRole('button', { name: /^Remove .+ from the target$/ })).toHaveCount(3);
  const cost = page.getByText('Average cost').locator('xpath=following-sibling::span');
  await expect(cost).toBeVisible({ timeout: 60_000 });
  await expect(cost).not.toHaveText(/[≤≥]/);

  expect(errors.filter(cspish), 'CSP refusals').toEqual([]);
});

test('2d — a build-type chip swaps the example crafts, and one of its crafts solves in one click', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await waitForReady(page);

  // The card opens on Starter; the Defence chip swaps it for the Defence crafts.
  const chips = page.getByRole('group', { name: 'Crafts to try' });
  await chips.getByRole('button', { name: 'Defence' }).click();
  await expect(chips.getByRole('button', { name: 'Defence' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /A caster Wand/ })).toHaveCount(0);

  await page.getByRole('button', { name: /^Armour Boots/ }).click();
  await expect(page.getByRole('button', { name: /^Remove .+ from the target$/ })).toHaveCount(3);
  const cost = page.getByText('Average cost').locator('xpath=following-sibling::span');
  await expect(cost).toBeVisible({ timeout: 60_000 });
  await expect(cost).not.toHaveText(/[≤≥]/);

  expect(errors.filter(cspish), 'CSP refusals').toEqual([]);
});

test('2f — the ready crafts come first, and Hide folds them away for the next visit too', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await waitForReady(page);

  // A first visit meets the card before the base picker and the modifiers — on screen, not just in order.
  const title = page.getByRole('heading', { name: 'New here? Start with a ready craft' });
  const search = page.getByRole('heading', { name: 'Modifiers you want' });
  const [t, s] = [await title.boundingBox(), await search.boundingBox()];
  expect(t && s && t.y < s.y, 'card above the modifiers').toBe(true);

  await page.getByRole('button', { name: 'Hide crafts to try' }).click();
  await expect(title).toHaveCount(0);
  const line = page.getByRole('button', { name: /Crafts to try/ });
  await expect(line).toHaveAttribute('aria-expanded', 'false');

  // The next visit keeps it folded; one click opens it again.
  await page.reload();
  await waitForReady(page);
  await expect(line).toHaveAttribute('aria-expanded', 'false');
  await expect(title).toHaveCount(0);
  await line.click();
  await expect(title).toBeVisible();

  expect(errors.filter(cspish), 'CSP refusals').toEqual([]);
});

test('2e — a starter recipe loads at the typed item level and reads as what you will use, never a cost', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await waitForReady(page);

  const chips = page.getByRole('group', { name: 'Crafts to try' });
  await expect(chips.getByRole('button', { name: 'Starter' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('spinbutton', { name: 'Item level of your base' }).fill('16');
  await page.getByRole('button', { name: /^A hard-hitting Bow/ }).click();

  // Its two slots fill the targets card, the second one of alternatives, and the rest of the item is
  // left free — "the others can be anything" — on both sides.
  await expect(page.getByRole('button', { name: /^Remove .+ from the target$/ })).toHaveCount(6);
  await expect(page.getByRole('button', { name: 'Stop leaving a prefix free' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop leaving a suffix free' }).first()).toBeVisible();
  const uses = page.getByRole('list', { name: 'What you’ll use' });
  await expect(uses).toBeVisible({ timeout: 60_000 });
  await expect(uses.getByText('Orb of Transmutation')).toBeVisible();
  await expect(uses.getByText('Bases, counting the one you start with')).toBeVisible();
  // Counted, never priced: no cost in a currency anywhere, and no true-cost card.
  await expect(page.getByText('Average cost')).toHaveCount(0);
  await expect(page.getByText(/\d\s?(ex|chaos|div)\b/)).toHaveCount(0);

  await page.getByRole('button', { name: /^Craft along/ }).click();
  await expect(page.getByRole('region', { name: 'Craft along' }).getByText('0 moves so far.')).toBeVisible();

  expect(errors.filter(cspish), 'CSP refusals').toEqual([]);
});

test('3 — item compute: the from-item planner answers on a held item', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await waitForReady(page);

  await page.getByRole('button', { name: 'I have an item' }).click();
  await expect(page.getByRole('heading', { name: 'Or build it by hand' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Finish this item' })).toBeVisible();
  await page.getByRole('button', { name: 'Finish this item' }).click();

  // A free slot is a position, not a modifier: a craft of nothing but free slots has nothing to aim at,
  // and the button stays disabled.
  const compute = page.getByRole('button', { name: 'Find the cheapest craft' });
  const suffix = page.getByRole('button', { name: /^Suffix \d of \d$/ });
  await suffix.click();
  await page.getByRole('button', { name: 'Any suffix will do' }).click();
  await expect(page.getByRole('button', { name: /Stop leaving a suffix free/i })).toBeVisible();
  await expect(compute).toBeDisabled();
  await page.getByRole('button', { name: /Stop leaving a suffix free/i }).click();

  await suffix.click();
  await page.getByRole('button', { name: /^Add / }).first().click();

  await expect(compute).toBeEnabled();
  await compute.click();

  await expect(
    page.getByText(/Average cost|checked [\d,]+ plans?|Fixed step lists/).first(),
  ).toBeVisible({ timeout: 60_000 });

  expect(errors.filter(cspish), 'CSP refusals').toEqual([]);
});

/** Only Chromium lets a test read the real clipboard. Elsewhere what the page writes is kept beside it. */
async function readableClipboard(context: BrowserContext, browserName: string): Promise<void> {
  if (browserName === 'chromium') return context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (text: string) => { sessionStorage.setItem('copied', text); },
      readText: async () => sessionStorage.getItem('copied') ?? '',
    } });
  });
}
const copied = (page: Page): Promise<string> => page.evaluate(() => navigator.clipboard.readText());

test('4 — share link: a workspace survives a round trip through the URL', async ({ page, context, browserName }) => {
  await readableClipboard(context, browserName);
  await page.goto('/');
  await waitForReady(page);

  await addFirstMod(page);
  const target = await page.getByRole('button', { name: /^Remove / }).first().getAttribute('aria-label');
  expect(target, 'a target was actually added').toBeTruthy();

  await page.getByRole('button', { name: 'Copy link' }).click();
  const url = await copied(page);
  expect(url).toContain('?s=');

  // A fresh CONTEXT, not merely a fresh page. `context.newPage()` shares this origin's localStorage,
  // so the "fresh" page was restoring the very workspace the link is supposed to carry — the test
  // passed on saved state and would have passed with the link doing nothing at all.
  const iso = await context.browser()!.newContext();
  const fresh = await iso.newPage();
  await fresh.goto(url);
  await waitForReady(fresh);
  await expect(fresh.getByRole('button', { name: target! })).toBeVisible({ timeout: 30_000 });
  await iso.close();
});

test('4b — a share link on a base other than the default keeps its targets', async ({ page, context, browserName }) => {
  // The bug this pins: the Lab cleared the craft from an effect watching `baseId`, so applying a link
  // whose base differed from the one on screen wiped every target it carried. Test 4 could not see it
  // — it never left the default base, and its second page had the answer in localStorage already.
  await readableClipboard(context, browserName);
  await page.goto('/');
  await waitForReady(page);

  await page.getByRole('combobox', { name: /^Base$/ }).selectOption({ label: 'Bows' });
  await addFirstMod(page);
  const target = await page.getByRole('button', { name: /^Remove / }).first().getAttribute('aria-label');
  expect(target, 'a target was actually added on the non-default base').toBeTruthy();

  await page.getByRole('button', { name: 'Copy link' }).click();
  const url = await copied(page);

  const iso = await context.browser()!.newContext();
  const fresh = await iso.newPage();
  await fresh.goto(url);
  await waitForReady(fresh);
  await expect(fresh.getByRole('button', { name: target! })).toBeVisible({ timeout: 30_000 });
  await iso.close();
});

test('5 — mobile: the mod columns stack and nothing overflows sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await waitForReady(page);
  await addFirstMod(page);
  // The page's own button: the phone bar holds a second one while that is off screen.
  await page.getByRole('button', { name: 'Find the cheapest craft' }).first().click();
  // Opened, so the overflow check below covers the route cards too.
  await openRoutes(page);

  // The `flex-col sm:flex-row` fix from 2026-08-22 has never been verified by anything: jsdom has no
  // layout engine, so it cannot tell a stacked column from a side-by-side one.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);

  // …and nothing pokes out of its card. The page above can stay within the viewport while a control
  // sticks past its card's edge: the Variant menu did, sized by its longest option (found 2026-11-10).
  const poking = await page.evaluate(() => [...document.querySelectorAll('select, input, button')]
    .filter((el) => (el as HTMLElement).offsetParent !== null)
    .flatMap((el) => {
      const card = el.closest('.bg-card');
      if (!card) return [];
      const r = el.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      return r.right > c.right + 0.5 ? [`${el.tagName} ${el.getAttribute('aria-label') ?? el.textContent?.slice(0, 30) ?? ''} by ${Math.round(r.right - c.right)}px`] : [];
    }));
  expect(poking, 'controls past their card\'s right edge').toEqual([]);
});

test('6 — the user guide opens, renders, and fits a phone', async ({ page }) => {
  // The guide is 67 table rows of prose rendered from docs/USER_GUIDE.md, several of them wider than
  // a phone. It is by far the most likely thing in the app to break the no-horizontal-overflow rule,
  // and jsdom has no layout engine, so only a browser can tell.
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto('/');
  await waitForReady(page);

  await page.getByRole('button', { name: /How to use this/i }).click();
  await page.getByRole('button', { name: /Read the full guide/i }).click();

  // Content APPEARS — this suite never asserts a value, and the guide's text is the .md's business.
  await expect(page.getByRole('heading', { level: 1, name: /User Guide/i })).toBeVisible({ timeout: 30_000 });

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'horizontal overflow in px on the guide').toBeLessThanOrEqual(0);

  // Back to the app, with the lab still there — it was hidden, not torn down.
  await page.getByRole('button', { name: /Back to the app/i }).click();
  await expect(page.getByRole('button', { name: 'Find the cheapest craft' })).toBeVisible();

  expect(errors, 'console errors while reading the guide').toEqual([]);
});

test('7 — the crawler fallback is served, then replaced by the app', async ({ page }) => {
  // index.html ships real text inside #root so a crawler that does not run the script still learns
  // what the page is — Search Console called the empty version a soft 404 on 2026-09-06. The risk of
  // that fix is the opposite failure: the fallback surviving into the running app and being shown to
  // people. jsdom cannot answer this; only a browser that actually boots React can.
  const raw = await page.request.get('/');
  expect(await raw.text(), 'fallback missing from the served HTML').toContain('like a crafting simulator');

  await page.goto('/');
  await waitForReady(page);
  await expect(page.getByText('like a crafting simulator')).toHaveCount(0);
  // …and what replaced it is the real app.
  await expect(page.getByRole('button', { name: 'Find the cheapest craft' })).toBeVisible();
});


test('8 — the guide is a page of its own, which a search engine can reach', async ({ page }) => {
  // It lived behind `#guide`, which is no page to a search engine (2026-12-23). Read under the real CSP, on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = watchForErrors(page);
  await page.goto('/');
  await waitForReady(page);
  const link = page.getByRole('link', { name: 'Guide', exact: true });
  await expect(link).toHaveAttribute('href', '/guide');
  // A plain click stays in the app, so a solve still running is not lost.
  await link.click();
  await expect(page).toHaveURL(/#guide$/);

  await page.goto('/guide');
  await expect(page).toHaveTitle(/PoE2 Crafting Calculator/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'horizontal overflow in px on /guide').toBeLessThanOrEqual(0);
  await page.getByRole('link', { name: 'Open the calculator' }).first().click();
  await waitForReady(page);
  expect(errors, 'console errors around the guide page').toEqual([]);
});

test('9 — each short page fits a phone, and its craft opens and solves', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = watchForErrors(page);
  await page.goto('/guide');
  const pages = await page.getByRole('navigation').getByRole('link').all();
  const paths = await Promise.all(pages.map((l) => l.getAttribute('href')));
  expect(paths.length).toBeGreaterThanOrEqual(4);
  for (const path of paths) {
    await page.goto(path!);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('main')).not.toContainText('{{');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `horizontal overflow in px on ${path}`).toBeLessThanOrEqual(0);
  }
  await page.goto('/crafting-cost');
  await page.getByRole('link', { name: 'Open this craft' }).first().click();
  await waitForReady(page);
  await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(2, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Find the cheapest craft' }).first().click();
  await expect(page.getByText('Average cost').first()).toBeVisible({ timeout: 60_000 });
  expect(errors, 'console errors around the short pages').toEqual([]);
});
