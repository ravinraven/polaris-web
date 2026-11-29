import { test, expect, Page } from '@playwright/test';

// Pages that start with the filter box focused need Escape before shortcuts apply
async function leaveFocusedField(page: Page) {
    await expect(page.getByPlaceholder('filter')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByPlaceholder('filter')).not.toBeFocused();
}

async function playAlbum(page: Page) {
    await page.getByTestId('sidebar').getByTestId('albums').click();
    await page.getByTestId('album').filter({ hasText: 'Hunted' }).getByTestId('album-art').click({ force: true });
    await page.getByTestId('play-all').click();
    await expect(page.getByTestId('player')).toContainText('Above The Water');
    // Clicking a button leaves it focused. Moving focus away lets arrow shortcuts apply
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

test("number keys go to the pages of the sidebar", async ({ page }) => {
    await page.goto("/");
    await leaveFocusedField(page);
    await page.keyboard.press('4');
    await expect(page).toHaveURL(/#\/albums/);
    await page.keyboard.press('1');
    await expect(page).toHaveURL(/#\/files/);
    await page.keyboard.press('5');
    await expect(page).toHaveURL(/#\/playlists/);
    // Pages that focus their filter box are left alone, so the next number works too
    await page.keyboard.press('3');
    await expect(page).toHaveURL(/#\/artists/);
});

test("the search page still gets the keyboard", async ({ page }) => {
    await page.goto("/");
    await leaveFocusedField(page);
    await page.keyboard.press('6');
    await expect(page).toHaveURL(/#\/search/);
    await expect(page.getByPlaceholder('search')).toBeFocused();
});

test("shortcuts do not fire while typing in a box", async ({ page }) => {
    await page.goto("/");
    const filter = page.getByPlaceholder('filter');
    await filter.fill('');
    await filter.focus();
    await page.keyboard.type('4m?');
    await expect(filter).toHaveValue('4m?');
    await expect(page).toHaveURL(/#\/files/);
    await expect(page.getByTestId('shortcuts-help')).toHaveCount(0);
});

test("question mark shows the list of shortcuts, Escape closes it", async ({ page }) => {
    await page.goto("/");
    await leaveFocusedField(page);
    await page.keyboard.press('?');
    const help = page.getByTestId('shortcuts-help');
    await expect(help).toBeVisible();
    await expect(help.getByRole('dialog')).toBeFocused();
    await expect(help).toContainText('Play or pause');
    await expect(help).toContainText('Go to a page, in the order of the sidebar');
    await expect(help).toContainText('Filter or search');
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
});

test("the sidebar can open the list of shortcuts", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId('sidebar').getByTestId('shortcuts').click();
    await expect(page.getByTestId('shortcuts-help')).toBeVisible();
    await page.getByTestId('shortcuts-help').getByRole('button').click();
    await expect(page.getByTestId('shortcuts-help')).toHaveCount(0);
});

test("slash focuses the filter", async ({ page }) => {
    await page.goto("/");
    await leaveFocusedField(page);
    await expect(page.getByPlaceholder('filter')).not.toBeFocused();
    await page.keyboard.press('/');
    await expect(page.getByPlaceholder('filter')).toBeFocused();
});

test("n and p change song, m mutes", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId('clear-playlist').click({ force: true });
    await playAlbum(page);
    const player = page.getByTestId('player');

    await page.keyboard.press('n');
    await expect(player).toContainText('Candlelight');
    await page.keyboard.press('p');
    await expect(player).toContainText('Above The Water');

    const volume = () => page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).volume);
    expect(await volume()).toBeGreaterThan(0);
    await page.keyboard.press('m');
    await expect.poll(volume).toBe(0);
    await page.keyboard.press('m');
    await expect.poll(volume).toBeGreaterThan(0);
});

test("arrows and minus change the volume", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId('clear-playlist').click({ force: true });
    await playAlbum(page);
    const volume = () => page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).volume);

    const before = await volume();
    await page.keyboard.press('-');
    await expect.poll(volume).toBeLessThan(before);
    await page.keyboard.press('ArrowUp');
    await expect.poll(volume).toBeCloseTo(before, 5);
});
