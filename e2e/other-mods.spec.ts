import { test, expect } from '@playwright/test';

/** A cost APPEARS, never its value (features.spec.ts): a Rare with one modifier is several times cheaper when the rest of it is free, whatever the prices. */
for (const width of [1280, 320]) {
  test(`${width} wide: a craft with places left offers the cheaper one, and one press ticks the box and solves it`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: /^\+? ?Suffix/ }).click({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Add #% increased Cast Speed', exact: true }).click();
    const box = page.getByLabel('Other modifiers are fine', { exact: true });
    await expect(box).not.toBeChecked();
    await page.getByLabel('Must end as a Rare').check();
    await page.getByRole('button', { name: 'Find the cheapest craft' }).first().click();
    const cheaper = page.getByRole('button', { name: /% cheaper .* if other modifiers are fine$/ });
    await expect(cheaper).toBeVisible({ timeout: 60_000 });
    const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await sideways()).toBeLessThanOrEqual(0);
    await cheaper.click();
    await expect(box).toBeChecked();
    await expect(cheaper).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByText('for your previous choices')).toHaveCount(0);
    await expect(page.getByText('Average cost')).toBeVisible();
    expect(await sideways()).toBeLessThanOrEqual(0);
  });
}

for (const width of [1280, 320]) {
  test(`${width} wide: an item in hand, asked for one modifier it lacks, offers the cheaper craft that lets the rest stay`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.getByRole('button', { name: 'I have an item' }).click();
    const paste = page.getByLabel('Paste your item’s text from the game');
    await expect(paste).toBeVisible({ timeout: 60_000 });
    await paste.fill([
      'Item Class: Rings', 'Rarity: Rare', 'Sol Loop', 'Sapphire Ring', '--------', 'Item Level: 82', '--------',
      '+129 to maximum Life', '+170 to maximum Mana', '+43% to Fire Resistance', '+43% to Lightning Resistance',
    ].join('\n'));
    await page.getByRole('button', { name: 'Use this item' }).click();
    await page.getByRole('button', { name: /^\+? ?Prefix/ }).last().click();
    await page.getByRole('button', { name: /^Add .*Cold damage to Attacks/i }).click();
    const box = page.getByLabel('Other modifiers are fine', { exact: true });
    await expect(box).not.toBeChecked();
    await page.getByRole('button', { name: 'Find the cheapest craft' }).first().click();
    const cheaper = page.getByRole('button', { name: /if other modifiers are fine$/ });
    await expect(cheaper).toBeVisible({ timeout: 45_000 });
    await cheaper.click();
    await expect(box).toBeChecked();
    await expect(cheaper).toHaveCount(0, { timeout: 45_000 });
    await expect(page.getByText('for your previous choices')).toHaveCount(0);
    await expect(page.getByText('Average cost')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

for (const width of [1280, 320]) {
  test(`${width} wide: an item in hand is compared with a white base, and one press plans that craft`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.getByRole('button', { name: 'I have an item' }).click();
    const paste = page.getByLabel('Paste your item’s text from the game');
    await expect(paste).toBeVisible({ timeout: 60_000 });
    await paste.fill([
      'Item Class: Rings', 'Rarity: Rare', 'Sol Loop', 'Sapphire Ring', '--------', 'Item Level: 82', '--------',
      '+129 to maximum Life', '+43% to Fire Resistance', '+43% to Lightning Resistance',
    ].join('\n'));
    await page.getByRole('button', { name: 'Use this item' }).click();
    await page.getByRole('button', { name: /^\+? ?Prefix/ }).last().click();
    await page.getByRole('button', { name: /^Add .*Cold damage to Attacks/i }).click();
    await page.getByRole('button', { name: 'Find the cheapest craft' }).first().click();
    const white = page.getByRole('group', { name: 'Start from white' });
    await expect(white).toContainText('cheaper', { timeout: 60_000 });
    const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await sideways()).toBeLessThanOrEqual(0);
    await page.getByRole('textbox', { name: 'A white base costs' }).fill('5');
    await expect(white).toContainText('incl. bases');
    await expect(white).toContainText(/\d/, { timeout: 60_000 });
    expect(await sideways()).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Plan it from white' }).click();
    await expect(page.getByRole('button', { name: 'Plan from scratch' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Average cost')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('+ 5 ex base')).toBeVisible();
    await expect(page.getByText('for your previous choices')).toHaveCount(0);
    expect(await sideways()).toBeLessThanOrEqual(0);
  });
}
