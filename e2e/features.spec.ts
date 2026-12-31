import { test, expect, type Page } from '@playwright/test';

/**
 * What the smoke tests never opened: the Tablets tab, the Odds of one orb, and a plan for an item
 * holding two fractured modifiers. Same rule as smoke.spec.ts — a cost or a chance APPEARS, never its value, and never which
 * plan was chosen: both move with the hourly price sheet.
 */

/** Console errors (a CSP refusal is one) and uncaught exceptions, for the life of the page. */
function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/** A Ring one prefix short, its other two prefixes fractured. */
const LIGHT_RING = [
  'Item Class: Rings', 'Rarity: Rare', 'Storm Loop', 'Sapphire Ring', '--------', 'Item Level: 82', '--------',
  '+129 to maximum Life (fractured)', '+170 to maximum Mana (fractured)',
].join('\n');
/** The same Ring with its suffixes full. */
const RING = [
  LIGHT_RING, '+43% to Fire Resistance', '+43% to Cold Resistance', '+43% to Lightning Resistance',
].join('\n');

/** Open the Item tab and load a Ring from its pasted text. */
async function pasteRing(page: Page, ring: string = RING): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'I have an item' }).click();
  const box = page.getByLabel('Paste your item’s text from the game');
  await expect(box).toBeVisible({ timeout: 60_000 }); // open on the page, item or not
  await box.fill(ring);
  await page.getByRole('button', { name: 'Use this item' }).click();
}

/** Add Cold Damage from the picker a button opens. */
async function addCold(page: Page, toggle: RegExp): Promise<void> {
  await page.getByRole('button', { name: toggle }).click();
  await page.getByRole('button', { name: /^Add .*Cold damage to Attacks/i }).click();
}

test('tablets: a craft is priced, and an unreadable tablet price holds the button', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: /^Tablets/ }).click();

  const go = page.getByRole('button', { name: 'Find the cheapest craft' });
  await expect(go).toBeDisabled();
  await page.getByRole('button', { name: /^Add / }).first().click();
  const price = page.getByRole('textbox', { name: /plain tablet/i });
  await price.fill('abc');
  await expect(go).toBeDisabled();
  await price.fill('1');
  await go.click();

  await expect(page.getByRole('heading', { name: 'Average cost' })).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('quick check: each orb that could add a modifier shows its chance', async ({ page }) => {
  const errors = watchForErrors(page);
  await pasteRing(page);

  await page.getByRole('button', { name: 'Odds of one orb' }).click();
  await addCold(page, /^Prefix to add$/);
  await expect(page.getByRole('heading', { name: 'Odds with each orb' })).toBeVisible();
  // The Ring has a free prefix, so an Exalted Orb can land it: neither certain nor impossible.
  await expect(page.getByText(/^about (\d+ in 10|1 in [\d,]+)$/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

// Craft along needs an exact cost. With its suffixes full this craft can hit the Standard effort's clock and
// answer "≥", so the light Ring is used: it settles in a second or two. The essence cycle has its own unit tests.
test('two fractured prefixes: the Ring is priced exactly, and Craft along starts on it', async ({ page }) => {
  const errors = watchForErrors(page);
  await pasteRing(page, LIGHT_RING);

  await page.getByRole('button', { name: 'Finish this item' }).click();
  await page.getByRole('button', { name: 'Keep all' }).click();
  await addCold(page, /^Prefix \d of \d$/);
  await page.getByRole('button', { name: 'Find the cheapest craft' }).click();

  const cost = page.getByText('Average cost').locator('xpath=following-sibling::span');
  await expect(cost).toBeVisible({ timeout: 60_000 });
  await expect(cost).toHaveText(/\d/);
  await expect(cost).not.toHaveText(/[≤≥]/);

  await page.getByRole('button', { name: /^Craft along/ }).click();
  await expect(page.getByRole('region', { name: 'Craft along' }).getByText(/over 0 moves/)).toBeVisible();
  expect(errors).toEqual([]);
});

/** How far the page is wider than the screen: jsdom has no layout, so only a browser can measure it. */
const sideways = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('phone: nothing scrolls sideways on a solved example, an item with a plan, or the quick check', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('group', { name: 'Crafts to try' }).getByRole('button', { name: 'Caster' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: /A caster Wand/ }).click();
  await expect(page.getByRole('button', { name: /^Buy a head start/ })).toBeVisible({ timeout: 60_000 });
  expect(await sideways(page), 'the solved example').toBeLessThanOrEqual(0);

  await pasteRing(page);
  await page.getByRole('button', { name: 'Odds of one orb' }).click();
  await addCold(page, /^Prefix to add$/);
  await expect(page.getByRole('heading', { name: 'Odds with each orb' })).toBeVisible();
  expect(await sideways(page), 'the quick check').toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Finish this item' }).click();
  await page.getByRole('button', { name: 'Keep all' }).click();
  expect(await sideways(page), 'the plan form').toBeLessThanOrEqual(0);
});

// The rework's promise (docs/ui-design.md): one click on a ready craft, and the answer is there to read.
test('a solved craft shows its cost in the first screen, and nothing has to be scrolled to see it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByRole('group', { name: 'Crafts to try' }).getByRole('button', { name: 'Caster' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: /A caster Wand/ }).click();
  const cost = page.getByText('Average cost').locator('xpath=following-sibling::span');
  await expect(cost).toBeInViewport({ timeout: 60_000 });
  // Beside the choices that made it, not under them.
  await expect(page.getByRole('button', { name: 'Change the base or item level' })).toBeInViewport();
});

test('phone: the bottom bar holds the cost and the first orb until the plan is on screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('group', { name: 'Crafts to try' }).getByRole('button', { name: 'Caster' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: /A caster Wand/ }).click();
  const see = page.getByRole('button', { name: 'See the plan' });
  await expect(see).toBeInViewport({ timeout: 60_000 });
  const bar = page.locator('[data-bar]');
  await expect(bar).toContainText(/\d/);
  await expect(bar).toContainText(/First: .+(Orb|bone|Essence)/);
  // Only the first line of the answer peeks in at the bottom: the cost is not readable yet, so the bar stays.
  const top = await page.getByRole('heading', { name: 'Average cost' }).evaluate((h) => h.getBoundingClientRect().top);
  await page.setViewportSize({ width: 390, height: Math.ceil(top) + 10 });
  await page.waitForTimeout(300);
  await expect(bar).toContainText(/First: /);
  await see.click();
  await expect(page.getByText('Average cost')).toBeInViewport();
  await expect(bar).toHaveCount(0);
});

for (const width of [1280, 320]) {
  test(`the risk under the cost at ${width}: what to have ready, and the odds with what you have`, async ({ page }) => {
    const errors = watchForErrors(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.getByRole('group', { name: 'Crafts to try' }).getByRole('button', { name: 'Caster' }).click({ timeout: 60_000 });
    await page.getByRole('button', { name: /A caster Wand/ }).click();
    const ready = page.getByText(/^of the time, have about .*\d.* ready\.$/);
    await expect(ready).toBeVisible({ timeout: 60_000 });
    const at80 = await ready.textContent();
    await page.getByRole('button', { name: '90%' }).click();
    await expect(ready).not.toHaveText(at80!);
    await page.getByRole('textbox', { name: 'What you have to spend' }).fill('1');
    await expect(page.getByText(/^you finish .*\d% of the time\.$/)).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

test('an answer is marked once the choices change, and Update replaces it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('group', { name: 'Crafts to try' }).getByRole('button', { name: 'Caster' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: /A caster Wand/ }).click();
  await expect(page.getByText('Average cost')).toBeVisible({ timeout: 60_000 });
  const mark = page.getByText('for your previous choices');
  await expect(mark).toHaveCount(0);
  await page.getByRole('button', { name: /^Remove / }).first().click();
  await expect(mark).toBeVisible();
  await expect(page.getByText('Average cost')).toBeVisible();
  await page.getByRole('button', { name: 'Update' }).first().click();
  await expect(mark).toHaveCount(0, { timeout: 60_000 });
});

test('phone: ten modifiers are said to be too many before anything is searched, on both gear tabs', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  // An Amulet whose three slots name ten modifiers between them, as a shared link carries them: [modifier, tier, slot].
  const t = [
    ['ChaosResistance', 2, 1], ['ColdResistance', 2, 1], ['FireResistance', 2, 1], ['LightningResistance', 2, 1], ['ItemFoundRarityIncrease', 1, 1],
    ['AllResistances', 1, 1], ['IncreasedLife', 1, 4], ['MaximumLifeIncreasePercent', 1, 4], ['ItemFoundRarityIncreasePrefix', 1, 4], ['GlobalEnergyShieldPercent', 1, 4],
  ];
  const link = (tab: 'p' | 'i'): string => `/?s=${Buffer.from(JSON.stringify({
    v: 2, m: tab, l: { b: 'Amulets', lv: 81, t, f: [], p: [], bg: '', bc: '' }, i: { b: 'Amulets', lv: 81, r: 'r', px: [], sx: [], sm: 'p', t },
  })).toString('base64url')}`;
  for (const tab of ['p', 'i'] as const) {
    await page.goto(link(tab));
    await expect(page.getByText('10 modifiers: 9 at most for an average cost').filter({ visible: true })).toBeVisible({ timeout: 60_000 });
    expect(await sideways(page), tab).toBeLessThanOrEqual(0);
  }
});

for (const width of [390, 320]) {
  test(`phone ${width}: no tab scrolls sideways, solved`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await page.getByRole('group', { name: 'Crafts to try' }).getByRole('button', { name: 'Caster' }).click({ timeout: 60_000 });
    await page.getByRole('button', { name: /A caster Wand/ }).click();
    await expect(page.getByText('Average cost')).toBeVisible({ timeout: 60_000 });
    expect(await sideways(page), 'Plan').toBeLessThanOrEqual(0);

    await pasteRing(page, LIGHT_RING);
    await page.getByRole('button', { name: 'Keep all' }).click();
    await addCold(page, /^Prefix \d of \d$/);
    await page.getByRole('button', { name: 'Find the cheapest craft' }).first().click();
    await expect(page.getByText('Average cost')).toBeVisible({ timeout: 60_000 });
    expect(await sideways(page), 'I have an item').toBeLessThanOrEqual(0);

    await page.getByRole('button', { name: 'Tablets' }).click();
    await page.getByRole('button', { name: /^Add / }).first().click();
    await page.getByRole('textbox', { name: /plain tablet/i }).fill('1');
    await page.getByRole('button', { name: 'Find the cheapest craft' }).first().click();
    await expect(page.getByRole('heading', { name: 'Average cost' })).toBeVisible({ timeout: 60_000 });
    expect(await sideways(page), 'Tablets').toBeLessThanOrEqual(0);
  });
}

test('one prefix and one suffix: the plan stops on a Magic item, unless a Rare is asked for', async ({ page }) => {
  await page.goto('/');
  for (const [side, mod] of [['Prefix', 'Add #% more Spell Damage'], ['Suffix', 'Add +# to Intelligence']] as const) {
    await page.getByRole('button', { name: new RegExp(`^\\+? ?${side}`) }).click({ timeout: 60_000 });
    await page.getByRole('button', { name: mod, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Find the cheapest craft' }).first().click();
  await expect(page.getByText(/ends? as a Magic item/)).toBeVisible({ timeout: 60_000 });
  await page.getByLabel('Must end as a Rare').check();
  await page.getByRole('button', { name: 'Update' }).first().click();
  await expect(page.getByText('for your previous choices')).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByText(/ends? as a Magic item/)).toHaveCount(0);
  await expect(page.getByText('✓ Done', { exact: true })).toBeVisible();
});

/** A disabled or removed button drops the keyboard's focus, which only a real browser shows. */
test('keyboard only: the focus stays on the button through a solve, then on each move', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Caster', exact: true }).click();
  await page.getByRole('button', { name: /A caster Wand/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Average cost' })).toBeVisible({ timeout: 60_000 });
  const go = page.getByRole('button', { name: 'Find the cheapest craft' });
  await go.focus();
  await page.keyboard.press('Enter');
  await expect(go).not.toHaveAttribute('aria-disabled', 'true', { timeout: 60_000 }); // the solve is over
  await expect(go).toBeFocused();

  await page.getByRole('button', { name: 'Craft along' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(':focus')).toContainText('Next:');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator(':focus')).toContainText('Next:');
});

test('the three answers are tabs on the first screen, and the one last used opens next time', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Caster', exact: true }).click();
  await page.getByRole('button', { name: /A caster Wand/ }).click();
  await expect(page.getByRole('group', { name: 'Answers' })).toBeVisible({ timeout: 60_000 });
  const tab = (name: RegExp) => page.getByRole('group', { name: 'Answers' }).getByRole('button', { name });
  for (const name of [/^Best plan/, /^Fixed step lists/, /^Every situation/]) await expect(tab(name)).toBeInViewport();
  await tab(/^Every situation/).click();
  await expect(page.getByRole('img', { name: 'Every situation of the plan, as a graph' })).toBeVisible();
  await tab(/^Fixed step lists/).click();
  await expect(page.getByText('chance per run').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Average cost' })).toBeHidden();
  // The craft itself is kept between visits, so only the button is pressed again.
  await page.reload();
  await page.getByRole('button', { name: 'Find the cheapest craft' }).click();
  await expect(page.getByText('chance per run').first()).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('a price typed under Prices changes the plan on Update, and clearing it brings the market back', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Caster', exact: true }).click();
  await page.getByRole('button', { name: /A caster Wand/ }).click();
  const cost = page.getByText('Average cost').locator('xpath=following-sibling::span').first();
  await expect(cost).toBeVisible({ timeout: 60_000 });
  const market = (await cost.textContent())!;
  // Every row names a price, and the first orb of the steps carries its own.
  const prices = page.getByRole('region', { name: 'Prices' });
  await expect(prices.getByRole('listitem').first()).toContainText(/\d ex/);
  await expect(page.getByRole('list', { name: 'The steps' }).getByRole('listitem').first()).toContainText(/\d ex · /);
  // The switch rewrites every price of an orb, the steps' included, and never the cost of the craft.
  const firstStep = page.getByRole('list', { name: 'The steps' }).getByRole('listitem').first();
  await prices.getByRole('button', { name: 'chaos', exact: true }).click();
  await expect(prices.getByRole('listitem').first()).toContainText(/\d chaos/);
  await expect(firstStep).toContainText(/\d chaos · /);
  await expect(cost).toHaveText(market);
  await prices.getByRole('button', { name: 'ex', exact: true }).click();
  await expect(firstStep).toContainText(/\d ex · /);
  const box = prices.getByRole('textbox').first();
  await box.fill('50');
  await box.press('Enter');
  await page.getByRole('button', { name: 'Update' }).first().click();
  await expect(page.getByText('1 of your prices')).toBeVisible({ timeout: 60_000 });
  await expect(cost).not.toHaveText(market);
  await prices.getByRole('button', { name: 'Use market prices' }).click();
  await page.getByRole('button', { name: 'Update' }).first().click();
  await expect(page.getByText('1 of your prices')).toHaveCount(0, { timeout: 60_000 });
  await expect(cost).toHaveText(market);
  expect(errors).toEqual([]);
});

/** The hourly prices come from outside the build, and only a browser has the page, the worker and the CSP together. */
test('a newer live price sheet prices the craft, and an unreachable one leaves the shipped prices', async ({ browser, request }) => {
  type Sheet = { updatedAt: string; prices: Record<string, number>; omens: Record<string, number>; bones: Record<string, number> };
  const sheet = await (await request.get('/live/prices.json')).json() as Sheet;
  const dearer = (block: Record<string, number>): Record<string, number> =>
    Object.fromEntries(Object.entries(block).map(([k, v]) => [k, k === 'exalt' ? v : v * 3]));
  const live = {
    ...sheet, updatedAt: new Date().toISOString(), prices: dearer(sheet.prices), omens: dearer(sheet.omens), bones: dearer(sheet.bones),
  };

  /** The craft's cost for a new visitor, whose live prices answer as given. */
  const solved = async (answer: Parameters<Page['route']>[1], age?: string): Promise<string> => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.route('**/live/prices.json', answer);
    await page.goto('/');
    await page.getByRole('button', { name: 'Caster', exact: true }).click({ timeout: 60_000 });
    await page.getByRole('button', { name: /A caster Wand/ }).click();
    const cost = page.getByText('Average cost').locator('xpath=following-sibling::span').first();
    await expect(cost).toBeVisible({ timeout: 60_000 });
    if (age) await expect(page.getByRole('region', { name: 'Prices' })).toContainText(age);
    const text = (await cost.textContent())!;
    await context.close();
    return text;
  };
  const shipped = await solved((route) => route.fulfill({ json: sheet }));
  expect(await solved((route) => route.fulfill({ json: live }), 'under an hour ago')).not.toBe(shipped);
  expect(await solved((route) => route.abort())).toBe(shipped);
});

/** Gloves with a modifier only a rune's pool holds (Kolr's Hunt), and an ordinary one. */
const RUNE_GLOVES = [
  'Item Class: Gloves', 'Rarity: Rare', 'Grim Grip', 'Suede Bracers', '--------', 'Item Level: 81', '--------',
  '+2 to Level of all Projectile Skills', '+30 to Dexterity',
].join('\n');

test('reforge odds, on a phone: a pasted rune modifier is named, a mark shows what can come out and what it costs', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'I have an item' }).click();
  const box = page.getByLabel('Paste your item’s text from the game');
  await expect(box).toBeVisible({ timeout: 60_000 });
  await box.fill(RUNE_GLOVES);
  await expect(page.getByText('from Kolr’s Hunt')).toBeVisible();
  await page.getByRole('button', { name: 'Use this item' }).click();

  await page.getByRole('button', { name: 'Odds of one orb' }).click();
  await page.getByRole('button', { name: /^Reforge odds/ }).click();
  await page.getByRole('group', { name: 'Mark' }).getByRole('checkbox').first().check();
  await expect(page.getByRole('heading', { name: 'What can come out' })).toBeVisible();
  await page.getByRole('group', { name: 'Prefixes' }).getByRole('checkbox').first().check();
  await expect(page.getByText(/^The mark lands on what you want/)).toBeVisible();
  await page.getByRole('textbox', { name: /A base like this costs/ }).fill('5');
  await expect(page.getByText(/until one hits/)).toBeVisible();
  expect(await sideways(page), 'the reforge odds').toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('another item like it can be bought: the plan counts its price, and an unreadable one holds the button', async ({ page }) => {
  await pasteRing(page, LIGHT_RING.replaceAll(' (fractured)', ''));
  await page.getByRole('button', { name: 'Keep all' }).click();
  await addCold(page, /^Prefix \d of \d$/);
  const go = page.getByRole('button', { name: 'Find the cheapest craft' });
  const another = page.getByRole('textbox', { name: 'Another like it costs' });
  await another.fill('cheap');
  await expect(go).toBeDisabled();
  await another.fill('30');
  await go.click();
  await expect(page.getByText('another costs 30 ex')).toBeVisible({ timeout: 60_000 });
});

test('a missed tablet’s price is counted, never above what a plain one costs', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Tablets/ }).click();
  await page.getByRole('button', { name: /^Add / }).first().click();
  await page.getByRole('textbox', { name: /plain tablet/i }).fill('6');
  const miss = page.getByRole('textbox', { name: 'A missed tablet sells for' });
  await miss.fill('9');
  await expect(page.getByText(/^counted as 6/)).toBeVisible();
  await miss.fill('3');
  await page.getByRole('button', { name: 'Find the cheapest craft' }).click();
  await expect(page.getByText(/^misses sell 3/)).toBeVisible({ timeout: 60_000 });
});

// A player's report (2026-12-25): the ⓘ at the bottom of the screen opened below it. Every one the page shows,
// scrolled so that it sits at the bottom edge, opens inside the screen — on a computer and on a phone held sideways.
for (const [width, height] of [[1280, 720], [844, 390]] as const) {
  test(`an ⓘ at the bottom of a ${width}x${height} screen opens inside it`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.getByRole('button', { name: 'I have an item' }).click();
    await expect(page.getByLabel('Paste your item’s text from the game')).toBeVisible({ timeout: 60_000 });
    const tips = page.locator('main button[aria-expanded]:has(svg circle):visible');
    const count = await tips.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const tip = tips.nth(i);
      await tip.evaluate((el) => {
        // The left half scrolls by itself where it is taller than the screen, and the page under it does not.
        el.scrollIntoView({ block: 'end', behavior: 'instant' });
        window.scrollBy({ top: el.getBoundingClientRect().bottom - window.innerHeight, behavior: 'instant' });
        (el as HTMLElement).focus({ preventScroll: true });
      });
      await page.keyboard.press('Enter');
      const box = (await page.getByRole('note').boundingBox())!;
      expect(box.y, `ⓘ ${i + 1}`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `ⓘ ${i + 1}`).toBeLessThanOrEqual(height);
      await page.keyboard.press('Escape');
    }
  });
}

test('an item copied in Japanese is read, and planned from', async ({ page }) => {
  await pasteRing(page, [
    'アイテムクラス: 指輪', 'レアリティ: レア', '決戦の鞭', 'Ruby Ring', '--------', '装備条件：レベル 57', '--------', 'アイテムレベル: 81', '--------',
    '{ プレフィックスモッド「豊かな」 (ティア: 1) — ライフ }', '最大ライフ +110(100-119)',
    '{ サフィックスモッド 「追放の」 (ティア: 2) — 混沌, 耐性 }', '混沌耐性 +20(20-23)%',
  ].join('\n'));
  await expect(page.getByText(/maximum Life/).first()).toBeVisible();
  await expect(page.getByText(/to Chaos Resistance/).first()).toBeVisible();
});
