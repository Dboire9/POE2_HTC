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
