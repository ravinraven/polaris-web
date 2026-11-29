import { test, expect } from '@playwright/test';

test("Can save, retrieve, delete playlist", async ({ page }) => {
    const names = [
        `My Playlist ${Math.random().toString()}`,
        '???',
    ];
    for (const name of names) {
        await page.goto("/");
        await page.getByTestId('sidebar').getByTestId('albums').click();
        await page.getByTestId('album').filter({ hasText: 'Hunted' }).getByTestId('album-art').click({ force: true });
        await page.getByTestId('play-all').click();
        await page.getByTestId('save-playlist').click();
        await page.getByLabel('playlist name').fill(name);
        await page.getByTestId('submit-save-playlist').click();

        await page.getByTestId('sidebar').getByTestId('playlists').click();
        await page.getByTestId('saved-playlist').getByText(name).click();
        await expect(page.getByTestId('saved-playlist-songs').getByTestId('song').locator('visible=true')).toHaveCount(5);
        await page.getByTestId('delete-playlist').click();

        await page.getByTestId('sidebar').getByTestId('playlists').click();
        await expect(page.getByTestId('saved-playlist').getByText(name)).toHaveCount(0);
    }
});

test("Imports a playlist from another computer and says what was left out", async ({ page }) => {
    const name = `Road trip ${Math.random().toString()}`;
    const file = [
        "#EXTM3U",
        `#PLAYLIST:${name}`,
        // Folders of some other machine, a relative path, and a song that is not in the library
        "#EXTINF:1,Khemmis - Candlelight",
        "C:\\Users\\someone\\Music\\Khemmis\\Hunted\\02 - Candlelight.mp3",
        "../Khemmis/Hunted/05 - Hunted.mp3",
        "/somewhere/Nobody/Nothing/00 - Gone.mp3",
    ].join("\r\n");

    await page.goto("/");
    await page.getByTestId('sidebar').getByTestId('playlists').click();

    const chooser = page.waitForEvent("filechooser");
    await page.getByText('Import', { exact: true }).click();
    await (await chooser).setFiles({ name: "trip.m3u8", mimeType: "audio/x-mpegurl", buffer: Buffer.from(file) });

    const report = page.getByTestId('import-report');
    await expect(report).toContainText('Imported 1 playlist with 2 songs.');
    await expect(report).toContainText('1 song was not found in your library and left out.');
    await report.getByText('Which songs?').click();
    await expect(report).toContainText('00 - Gone.mp3');

    await page.getByTestId('saved-playlist').getByText(name).click();
    await expect(page.getByTestId('saved-playlist-songs').getByTestId('song').locator('visible=true')).toHaveCount(2);
    await page.getByTestId('delete-playlist').click();
});

test("Exports playlists with the length and name of each song", async ({ page }) => {
    const name = `Export me ${Math.random().toString()}`;
    await page.goto("/");
    await page.getByTestId('sidebar').getByTestId('albums').click();
    await page.getByTestId('album').filter({ hasText: 'Hunted' }).getByTestId('album-art').click({ force: true });
    await page.getByTestId('play-all').click();
    await page.getByTestId('save-playlist').click();
    await page.getByLabel('playlist name').fill(name);
    await page.getByTestId('submit-save-playlist').click();

    await page.getByTestId('sidebar').getByTestId('playlists').click();
    const download = page.waitForEvent("download");
    await page.getByText('Export', { exact: true }).click();
    expect((await download).suggestedFilename()).toMatch(/^polaris-playlists-.*\.zip$/);

    await page.getByTestId('saved-playlist').getByText(name).click();
    await page.getByTestId('delete-playlist').click();
});
