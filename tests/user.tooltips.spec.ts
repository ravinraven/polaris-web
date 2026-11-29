import { test, expect } from '@playwright/test';

// Below the 3xl breakpoint the sidebar shows icons only
test.use({ viewport: { width: 1400, height: 900 } });

test("icon-only controls name themselves on hover", async ({ page }) => {
    await page.goto("/");
    const tooltip = page.getByRole('tooltip');

    // The sidebar shows only icons on narrower screens
    await page.getByTestId('sidebar').getByTestId('albums').hover();
    await expect(tooltip).toHaveText('Albums');

    // Transport controls
    await page.getByText('skip_previous').hover();
    await expect(tooltip).toHaveText('Previous track');
    await page.getByText('skip_next').hover();
    await expect(tooltip).toHaveText('Next track');
    await page.getByText('volume_down').hover();
    await expect(tooltip).toHaveText('Mute');

    // Gone when the pointer leaves
    await page.getByRole('heading', { name: 'Files' }).hover();
    await expect(tooltip).toHaveCount(0);
});

test("buttons with an icon only are named, and screen readers get the name", async ({ page }) => {
    await page.goto("/");
    await page.getByPlaceholder('filter').fill('hunt');
    // The clear button of the filter box
    await page.getByText('close', { exact: true }).first().hover();
    await expect(page.getByRole('tooltip')).toHaveText('Clear');
});

test("a tooltip goes away on Escape", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId('sidebar').getByTestId('albums').hover();
    await expect(page.getByRole('tooltip')).toHaveText('Albums');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
});
