import { test, expect, Page } from '@playwright/test';
import { useLongAudio } from './long-audio';

test.beforeEach(async ({ page }) => {
    await useLongAudio(page);
});

// How many of the two players have been given a song to load
const loaded = (page: Page) => page.evaluate(() => document.querySelectorAll('audio[src]').length);
const sources = (page: Page) => page.evaluate(() => [...document.querySelectorAll('audio[src]')].map(a => a.getAttribute('src')));

async function playAlbum(page: Page) {
    await page.goto("/");
    await page.getByTestId('clear-playlist').click({ force: true });
    await page.getByTestId('sidebar').getByTestId('albums').click();
    await page.getByTestId('album').filter({ hasText: 'Hunted' }).getByTestId('album-art').click({ force: true });
    await page.getByTestId('play-all').click();
    await expect(page.getByTestId('player')).toContainText('Above The Water');
}

async function turnOnGapless(page: Page) {
    await page.goto("/");
    await page.getByTestId('sidebar').getByTestId('settings').click();
    await page.getByTestId('gapless-playback').getByRole('switch').click();
    await expect(page.getByTestId('gapless-playback').getByRole('switch')).toHaveAttribute('aria-checked', 'true');
}

test("loads only the current song by default", async ({ page }) => {
    await playAlbum(page);
    await expect.poll(() => loaded(page)).toBe(1);
    // Give it time to (wrongly) load another
    await page.waitForTimeout(1500);
    expect(await loaded(page)).toBe(1);
});

test("loads the next song ahead of time when gapless playback is on", async ({ page }) => {
    await turnOnGapless(page);
    await playAlbum(page);
    await expect.poll(() => loaded(page)).toBe(2);
});

test("moving on by hand uses the song that was loaded ahead", async ({ page }) => {
    await turnOnGapless(page);
    await playAlbum(page);
    await expect.poll(() => loaded(page)).toBe(2);
    const before = await sources(page);

    await page.getByTestId('player').click();
    await page.keyboard.press('n');
    await expect(page.getByTestId('player')).toContainText('Candlelight');

    // The next song is loaded for the song after that, and the first one's source was let go
    await expect.poll(() => loaded(page)).toBe(2);
    const after = await sources(page);
    expect(after.filter(s => before.includes(s)).length).toBe(1);
});

test("turning it off again lets go of the song loaded ahead", async ({ page }) => {
    await turnOnGapless(page);
    await playAlbum(page);
    await expect.poll(() => loaded(page)).toBe(2);

    await page.getByTestId('sidebar').getByTestId('settings').click();
    await page.getByTestId('gapless-playback').getByRole('switch').click();
    await expect.poll(() => loaded(page)).toBe(1);
});
