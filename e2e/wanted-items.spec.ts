import { test, expect } from '@playwright/test';

// Save the item you want, paste what dropped, press once: a cost appears. Never its value.
const ring = (...lines: string[]): string => ['Item Class: Rings', 'Rarity: Rare', 'Storm Loop', 'Sapphire Ring', '--------', 'Item Level: 82', '--------', ...lines].join('\n');

for (const [name, size] of [['a computer', { width: 1280, height: 900 }], ['a phone', { width: 390, height: 844 }]] as const) {
  test(`wanted items, on ${name}: kept for the next visit, and one press from a drop to its plan`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize(size);
    await page.goto('/');
    await page.getByRole('button', { name: 'I have an item' }).click();
    const box = page.getByLabel('Paste your item’s text from the game');
    await expect(box).toBeVisible({ timeout: 60_000 });
    await box.fill(ring('+129 to maximum Life', '+170 to maximum Mana', '+43% to Fire Resistance'));
    await page.getByRole('button', { name: 'Save as a wanted item' }).click();
    await expect(page.getByRole('button', { name: 'In your wanted items' })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('list', { name: 'Your wanted items' })).toBeVisible({ timeout: 60_000 });
    await box.fill(ring('+129 to maximum Life', '+43% to Cold Resistance'));
    const close = page.getByRole('group', { name: 'Your wanted items for this base' });
    await expect(close.getByText('1 of 3 on it')).toBeVisible();
    // Nothing runs off the side of the screen.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wanted-${size.width}.png`, fullPage: true });
    await close.getByRole('button', { name: /^Craft it/ }).click();
    await expect(page.getByRole('heading', { name: 'Average cost' })).toBeVisible({ timeout: 90_000 });
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wanted-done-${size.width}.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
}
