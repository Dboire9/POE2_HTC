import { test, expect, type Page } from '@playwright/test';

/**
 * What the smoke tests never opened: the Tablets tab, the Quick currency check, and a plan for an item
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
  await page.getByRole('button', { name: /Paste your item/ }).click({ timeout: 60_000 });
  await page.getByLabel('Paste your item’s text from the game').fill(ring);
  await page.getByRole('button', { name: 'Use this item' }).click();
}

test('tablets: a craft is priced, and an unreadable tablet price holds the button', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: /^Tablets/ }).click();

  const go = page.getByRole('button', { name: 'What does it cost?' });
  await expect(go).toBeDisabled();
  await page.getByRole('button', { name: /^Add / }).first().click();
  const price = page.getByRole('textbox', { name: /plain tablet/i });
  await price.fill('abc');
  await expect(go).toBeDisabled();
  await price.fill('1');
  await go.click();

  await expect(page.getByText(/Crafting it costs [≤≥]?\s*[\d.,]+/)).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('quick check: each orb that could add a modifier shows its chance', async ({ page }) => {
  const errors = watchForErrors(page);
  await pasteRing(page);

  await page.getByRole('button', { name: 'Quick currency check' }).click();
  await page.getByLabel('Mod to add').selectOption('Rings/ColdDamage');
  await expect(page.getByRole('heading', { name: 'Currency options' })).toBeVisible();
  // The Ring has a free prefix, so an Exalted Orb can land it: neither certain nor impossible.
  await expect(page.getByText(/^≈ 1 in [\d.,]+ each orb$/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

// Craft along needs an exact cost. With its suffixes full this craft can hit the Standard effort's clock and
// answer "≥", so the light Ring is used: it settles in a second or two. The essence cycle has its own unit tests.
test('two fractured prefixes: the Ring is priced exactly, and Craft along starts on it', async ({ page }) => {
  const errors = watchForErrors(page);
  await pasteRing(page, LIGHT_RING);

  await page.getByRole('button', { name: 'Full plan to a target' }).click();
  await page.getByRole('button', { name: 'Copy my current mods' }).click();
  await page.getByRole('combobox', { name: /add a target mod/i }).selectOption('Rings/ColdDamage');
  await page.getByRole('button', { name: 'Compute plan' }).click();

  const cost = page.getByText('True expected cost').locator('xpath=following-sibling::span');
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
  await expect(page.getByText('Start from an item you buy instead')).toBeVisible({ timeout: 60_000 });
  expect(await sideways(page), 'the solved example').toBeLessThanOrEqual(0);

  await pasteRing(page);
  await page.getByRole('button', { name: 'Quick currency check' }).click();
  await page.getByLabel('Mod to add').selectOption('Rings/ColdDamage');
  await expect(page.getByRole('heading', { name: 'Currency options' })).toBeVisible();
  expect(await sideways(page), 'the quick check').toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Full plan to a target' }).click();
  await page.getByRole('button', { name: 'Copy my current mods' }).click();
  expect(await sideways(page), 'the plan form').toBeLessThanOrEqual(0);
});
