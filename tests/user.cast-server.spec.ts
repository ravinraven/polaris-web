import { test, expect, Page } from '@playwright/test';
import { useLongAudio } from './long-audio';

// Playing on Chromecast from the server. The test server has no device to talk to, so the
// server's cast endpoints are replaced by a stand-in that remembers what it is asked.

type Json = Record<string, any>;

interface Mock {
    enabled: boolean;
    startFailure?: number;
    session: Json | null;
    requests: { method: string, path: string, body?: Json }[];
    sent: (method: string, path: string) => Json[];
}

const DEVICE = { id: 'kitchen', name: 'Kitchen', model: 'Chromecast Audio', address: '192.168.1.5:8009', configured: false };

async function mockCast(page: Page, options: { enabled?: boolean, session?: Json | null } = {}): Promise<Mock> {
    const mock: Mock = {
        enabled: options.enabled ?? true,
        session: options.session ?? null,
        requests: [],
        sent: (method, path) => mock.requests.filter(r => r.method == method && r.path == path).map(r => r.body ?? {}),
    };

    await page.route('**/api/cast/**', async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname.replace(/^.*\/api\/cast/, '');
        const body = request.postData() ? JSON.parse(request.postData()!) : undefined;
        mock.requests.push({ method: request.method(), path, body });

        if (!mock.enabled) {
            return route.fulfill({ status: 404, body: 'Chromecast support is turned off' });
        }
        if (path == '/devices') {
            return route.fulfill({ json: [DEVICE] });
        }
        if (path == '/sessions' && request.method() == 'GET') {
            return route.fulfill({ json: mock.session && !mock.session.ended ? [mock.session] : [] });
        }
        if (path == '/sessions' && request.method() == 'POST') {
            if (mock.startFailure) {
                return route.fulfill({ status: mock.startFailure, body: 'Chromecast device is in use' });
            }
            mock.session = {
                device: DEVICE, owner: 'testUser', state: 'Playing', ended: false,
                queue: body!.paths, index: body!.index ?? 0, position: body!.position ?? 0,
                duration: 200, volume: 0.5, muted: false,
            };
            return route.fulfill({ json: { session: mock.session, skipped: [] } });
        }
        const control = path.match(/^\/sessions\/[^/]+\/control$/);
        if (control && mock.session) {
            const action = body!.action;
            if (action == 'pause') mock.session.state = 'Paused';
            if (action == 'play') mock.session.state = 'Playing';
            if (action == 'volume') mock.session.volume = body!.level;
            if (action == 'jump') mock.session.index = body!.index;
            return route.fulfill({ status: 200, body: '' });
        }
        if (path.startsWith('/sessions/') && request.method() == 'DELETE') {
            mock.session = null;
            return route.fulfill({ status: 200, body: '' });
        }
        return route.fulfill({ status: 404, body: '' });
    });

    return mock;
}

test.beforeEach(async ({ page }) => {
    await useLongAudio(page);
});

async function playAlbum(page: Page) {
    await page.goto("/");
    await page.getByTestId('clear-playlist').click({ force: true });
    await page.getByTestId('sidebar').getByTestId('albums').click();
    await page.getByTestId('album').filter({ hasText: 'Hunted' }).getByTestId('album-art').click({ force: true });
    await page.getByTestId('play-all').click();
    await expect(page.getByTestId('player')).toContainText('Above The Water');
    await expect(page.getByTestId('playlist-song')).toHaveCount(5);
}

const openMenu = async (page: Page) => {
    await page.getByTestId('cast-button').click();
    await expect(page.getByTestId('cast-menu')).toBeVisible();
};

async function startOnKitchen(page: Page) {
    await openMenu(page);
    await page.getByTestId('cast-device').filter({ hasText: 'Kitchen' }).click();
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Kitchen');
}

// Starting closes the menu
const reopenMenu = async (page: Page) => {
    await page.getByTestId('cast-button').click();
    await expect(page.getByTestId('cast-target')).toHaveText('Casting to Kitchen');
};

const allLocalAudioPaused = (page: Page) => page.evaluate(() => [...document.querySelectorAll('audio')].every(a => a.paused));

test("offers the devices of the server", async ({ page }) => {
    await mockCast(page);
    await playAlbum(page);
    await openMenu(page);
    await expect(page.getByTestId('cast-device')).toHaveCount(1);
    await expect(page.getByTestId('cast-device')).toContainText('Kitchen');
    await expect(page.getByTestId('cast-device')).toContainText('Chromecast Audio');
});

test("says so when the server does not allow casting", async ({ page }) => {
    await mockCast(page, { enabled: false });
    await playAlbum(page);
    await openMenu(page);
    await expect(page.getByTestId('cast-server-off')).toBeVisible();
    await expect(page.getByTestId('cast-device')).toHaveCount(0);
});

test("starts the queue on a device, where the song is", async ({ page }) => {
    const mock = await mockCast(page);
    await playAlbum(page);
    await page.getByTestId('playlist-song').getByText('Candlelight').click({ clickCount: 2 });
    await expect(page.getByTestId('player')).toContainText('Candlelight');

    await startOnKitchen(page);

    const [started] = mock.sent('POST', '/sessions');
    expect(started.device_id).toBe('kitchen');
    expect(started.paths).toHaveLength(5);
    expect(started.paths[1]).toMatch(/02 - Candlelight\.mp3$/);
    expect(started.index).toBe(1);

    // The page does not play it too
    expect(await allLocalAudioPaused(page)).toBe(true);
    await expect(page.getByTestId('player')).toContainText('Candlelight');
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Kitchen');
});

test("controls the device from the player", async ({ page }) => {
    const mock = await mockCast(page);
    await playAlbum(page);
    await startOnKitchen(page);
    await page.getByTestId('player').click();

    // Playing, as the device says: space pauses it
    await page.keyboard.press('Space');
    await expect.poll(() => mock.sent('POST', '/sessions/kitchen/control').map(c => c.action)).toContain('pause');
    await expect(page.getByTestId('player')).toContainText('play_arrow');
    await page.keyboard.press('Space');
    await expect.poll(() => mock.sent('POST', '/sessions/kitchen/control').map(c => c.action)).toContain('play');

    await page.keyboard.press('l');
    await expect.poll(() => mock.sent('POST', '/sessions/kitchen/control').find(c => c.action == 'seek')?.seconds).toBeGreaterThan(9);

    await page.keyboard.press('ArrowUp');
    await expect.poll(() => mock.sent('POST', '/sessions/kitchen/control').find(c => c.action == 'volume')?.level).toBeCloseTo(0.55, 2);

    // Changing song is the device's doing, and what it plays is what the player shows
    await page.keyboard.press('n');
    await expect.poll(() => mock.sent('POST', '/sessions/kitchen/control').map(c => c.action)).toContain('next');
    mock.session!.index = 1;
    await expect(page.getByTestId('player')).toContainText('Candlelight');

    await page.keyboard.press('p');
    await expect.poll(() => mock.sent('POST', '/sessions/kitchen/control').map(c => c.action)).toContain('previous');

    // Nothing played here
    expect(await allLocalAudioPaused(page)).toBe(true);
});

test("jumps to a song picked in the playlist", async ({ page }) => {
    const mock = await mockCast(page);
    await playAlbum(page);
    await startOnKitchen(page);

    await page.getByTestId('playlist-song').getByText('Three Gates').click({ clickCount: 2 });
    await expect.poll(() => mock.sent('POST', '/sessions/kitchen/control').find(c => c.action == 'jump')?.index).toBe(2);
    await expect(page.getByTestId('player')).toContainText('Three Gates');
    expect(mock.sent('POST', '/sessions')).toHaveLength(1);
});

test("gives the device the new queue when the playlist changes", async ({ page }) => {
    const mock = await mockCast(page);
    await playAlbum(page);
    await startOnKitchen(page);

    await page.getByTestId('playlist-song').getByText('Beyond The Door').click();
    await page.getByTestId('playlist-song').getByText('Beyond The Door').press('Delete');
    await expect(page.getByTestId('playlist-song')).toHaveCount(4);

    await expect.poll(() => mock.sent('POST', '/sessions').length).toBe(2);
    expect(mock.sent('POST', '/sessions')[1].paths).toHaveLength(4);
    expect(mock.sent('POST', '/sessions')[1].paths.some((p: string) => p.includes('Beyond The Door'))).toBe(false);
});

test("stopping gives playback back to the page, where the device was", async ({ page }) => {
    const mock = await mockCast(page);
    await playAlbum(page);
    await startOnKitchen(page);
    mock.session!.position = 42;
    await expect.poll(async () => page.evaluate(() => (document.querySelector('[data-pw=player]') as HTMLElement).innerText)).toMatch(/0:4\d/);
    // Where the device is when it stops (the test songs are shorter than half a second)
    mock.session!.position = 0.2;
    await expect.poll(async () => page.evaluate(() => (document.querySelector('[data-pw=player]') as HTMLElement).innerText)).toMatch(/0:00/);

    await reopenMenu(page);
    await page.getByTestId('cast-stop').click();
    await expect.poll(() => mock.sent('DELETE', '/sessions/kitchen').length).toBe(1);
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Cast to a device');
    await expect(page.getByTestId('player')).toContainText('Above The Water');

    // The page's own player has the song, at the position of the device, and is not playing it
    const local = () => page.evaluate(() => {
        const audio = [...document.querySelectorAll('audio')].find(a => a.getAttribute('src'));
        return audio ? { paused: audio.paused, time: audio.currentTime } : null;
    });
    await expect.poll(async () => (await local())?.time).toBeGreaterThan(0.1);
    expect((await local())!.paused).toBe(true);
});

test("returns to the page when the cast ends on the server", async ({ page }) => {
    const mock = await mockCast(page);
    await playAlbum(page);
    await startOnKitchen(page);

    mock.session = null;
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Cast to a device', { timeout: 8000 });
});

test("says when the device is in use by someone else", async ({ page }) => {
    const mock = await mockCast(page);
    mock.startFailure = 409;
    await playAlbum(page);
    await openMenu(page);
    await page.getByTestId('cast-device').click();
    await expect(page.getByTestId('cast-message')).toContainText('being used by someone else');
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Cast to a device');
});

test("does not start with an empty queue", async ({ page }) => {
    const mock = await mockCast(page);
    await page.goto("/");
    await page.getByTestId('clear-playlist').click({ force: true });
    await openMenu(page);
    await page.getByTestId('cast-device').click();
    await expect(page.getByTestId('cast-message')).toContainText('Add songs');
    expect(mock.sent('POST', '/sessions')).toHaveLength(0);
});

test("picks up a cast that is going on after a reload", async ({ page }) => {
    const mock = await mockCast(page);
    await playAlbum(page);
    await startOnKitchen(page);

    await page.reload();
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Kitchen');
    expect(mock.sent('POST', '/sessions')).toHaveLength(1);
    expect(await allLocalAudioPaused(page)).toBe(true);
});

test("ignores a cast made from another queue", async ({ page }) => {
    const mock = await mockCast(page, {
        session: {
            device: DEVICE, owner: 'testUser', state: 'Playing', ended: false,
            queue: ['somewhere/else.mp3'], index: 0, position: 3, duration: 200, volume: 1, muted: false,
        },
    });
    await playAlbum(page);
    await page.reload();
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Cast to a device');
    expect(mock.sent('DELETE', '/sessions/kitchen')).toHaveLength(0);
});
