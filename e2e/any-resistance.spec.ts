import { test, expect } from '@playwright/test';

/** A cost APPEARS, never its value (features.spec.ts). A Ring as a shared link carries it, wanting Life on the Plan tab, holding it on the item tab. */
const link = (tab: 'p' | 'i'): string => `/?s=${Buffer.from(JSON.stringify({
  v: 2, m: tab, l: { b: 'Rings', lv: 82, t: [['IncreasedLife', 4]], f: [], p: [], bg: '', bc: '' },
  i: { b: 'Rings', lv: 82, r: 'r', px: [['IncreasedLife', 4]], sx: [], sm: 'p', t: [['IncreasedLife', 4]] },
})).toString('base64url')}`;

for (const [tab, width] of [['p', 1280], ['p', 320], ['i', 1280], ['i', 320]] as const) {
  test(`${width} wide, ${tab === 'p' ? 'from scratch' : 'an item in hand'}: any elemental resistance is one press, one row and one tier, and solves, and so do two of them`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(link(tab));
    await page.getByRole('button', { name: /^\+? ?Suffix/ }).last().click({ timeout: 60_000 });
    await page.getByRole('button', { name: /^Any elemental resistance/ }).click();
    const tier = page.getByRole('combobox', { name: 'Target tier for Any elemental resistance' });
    await tier.selectOption({ index: 3 });
    await expect(page.getByText('Any one of')).toHaveCount(0);
    await page.getByRole('button', { name: 'Find the cheapest craft' }).first().click();
    await expect(page.getByText('Average cost')).toBeVisible({ timeout: 60_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/any-${tab}-${width}.png` });
    // Two of them: a second place on the side, and another answer.
    await page.getByRole('combobox', { name: 'How many of them' }).selectOption('2');
    await expect(page.getByRole('button', { name: /^\+? ?Suffix 2 of 3/ }).last()).toBeVisible();
    await expect(page.getByText('for your previous choices')).toBeVisible();
    await page.getByRole('button', { name: 'Find the cheapest craft' }).first().click();
    await expect(page.getByText('for your previous choices')).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByText('Average cost')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/two-${tab}-${width}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Remove Any two elemental resistances from the target' }).click();
    await expect(page.getByRole('combobox', { name: 'How many of them' })).toHaveCount(0);
  });
}
