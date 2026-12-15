import { test, expect, Page } from '@playwright/test';

// Casting from the browser, with Google's sender script. The script is replaced by a stand-in with
// the same shape, so this checks how the page uses it, not Google's script itself.

// A browser that may cast
test.use({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36' });

const FAKE_SDK = `
(function () {
    const state = { calls: [], loaded: [], cancel: !!(window.__castPreset && window.__castPreset.cancel), connected: false, idleReason: null, options: null, contextListeners: {} };
    window.__cast = state;
    const ANY_CHANGE = 'anyChanged', PLAYER_STATE_CHANGED = 'playerStateChanged', SESSION_STATE_CHANGED = 'sessionstatechanged';

    class RemotePlayer {
        constructor() {
            Object.assign(this, { isConnected: true, isMediaLoaded: false, isPaused: false, isMuted: false, playerState: 'IDLE', currentTime: 0, duration: 0, volumeLevel: 1 });
            state.player = this;
        }
    }
    class RemotePlayerController {
        constructor(player) { this.player = player; this.listeners = {}; state.controller = this; }
        addEventListener(type, handler) { (this.listeners[type] = this.listeners[type] || []).push(handler); }
        removeEventListener(type, handler) { this.listeners[type] = (this.listeners[type] || []).filter(h => h !== handler); }
        emit(type) { (this.listeners[type] || []).forEach(h => h({})); }
        playOrPause() {
            state.calls.push(['playOrPause']);
            this.player.isPaused = !this.player.isPaused;
            this.player.playerState = this.player.isPaused ? 'PAUSED' : 'PLAYING';
            this.emit(ANY_CHANGE);
        }
        seek() { state.calls.push(['seek', this.player.currentTime]); this.emit(ANY_CHANGE); }
        setVolumeLevel() { state.calls.push(['volume', this.player.volumeLevel]); this.emit(ANY_CHANGE); }
        muteOrUnmute() { state.calls.push(['mute']); this.player.isMuted = !this.player.isMuted; this.emit(ANY_CHANGE); }
        stop() { state.calls.push(['stop']); }
    }

    const session = {
        getCastDevice: () => ({ friendlyName: 'Fake TV' }),
        getMediaSession: () => ({ idleReason: state.idleReason }),
        loadMedia: async (request) => {
            const media = request.media;
            state.loaded.push({
                url: media.contentId, contentType: media.contentType, title: media.metadata.title,
                artist: media.metadata.artist, album: media.metadata.albumName,
                image: media.metadata.images && media.metadata.images[0].url,
                currentTime: request.currentTime, autoplay: request.autoplay,
            });
            if (state.loadFailure) { return state.loadFailure; }
            Object.assign(state.player, { isMediaLoaded: true, isPaused: false, playerState: 'PLAYING', currentTime: request.currentTime, duration: 200 });
            state.idleReason = null;
            state.controller.emit(ANY_CHANGE);
            return undefined;
        },
        endSession: (stop) => { state.calls.push(['endSession', stop]); state.connected = false; },
    };

    const context = {
        setOptions: (options) => { state.options = options; },
        requestSession: async () => {
            state.requested = (state.requested || 0) + 1;
            if (state.cancel) { return 'cancel'; }
            if (state.requestFailure) { return state.requestFailure; }
            state.connected = true;
            return undefined;
        },
        getCurrentSession: () => state.connected ? session : null,
        addEventListener: (type, handler) => { (state.contextListeners[type] = state.contextListeners[type] || []).push(handler); },
        removeEventListener: (type, handler) => { state.contextListeners[type] = (state.contextListeners[type] || []).filter(h => h !== handler); },
    };

    // What the test does as the device
    state.finishSong = () => {
        state.player.playerState = 'IDLE';
        state.idleReason = 'FINISHED';
        state.controller.emit(PLAYER_STATE_CHANGED);
        state.controller.emit(ANY_CHANGE);
    };
    state.endSession = () => {
        (state.contextListeners[SESSION_STATE_CHANGED] || []).forEach(h => h({ sessionState: 'SESSION_ENDED' }));
    };

    window.cast = { framework: {
        CastContext: { getInstance: () => context },
        RemotePlayer, RemotePlayerController,
        RemotePlayerEventType: { ANY_CHANGE, PLAYER_STATE_CHANGED },
        CastContextEventType: { SESSION_STATE_CHANGED },
        SessionState: { SESSION_ENDED: 'SESSION_ENDED' },
    } };
    window.chrome = Object.assign(window.chrome || {}, { cast: {
        AutoJoinPolicy: { PAGE_SCOPED: 'page_scoped' },
        Image: function (url) { this.url = url; },
        media: {
            DEFAULT_MEDIA_RECEIVER_APP_ID: 'CC1AD845',
            StreamType: { BUFFERED: 'BUFFERED' },
            IdleReason: { FINISHED: 'FINISHED' },
            MediaInfo: function (contentId, contentType) { this.contentId = contentId; this.contentType = contentType; },
            MusicTrackMediaMetadata: function () { },
            LoadRequest: function (media) { this.media = media; },
        },
    } });
    window.__onGCastApiAvailable(true);
})();
`;

interface FakeState {
    calls: any[][];
    loaded: any[];
}

async function serveSdk(page: Page) {
    let served = 0;
    await page.route('https://www.gstatic.com/**', (route) => {
        served++;
        return route.fulfill({ contentType: 'text/javascript', body: FAKE_SDK });
    });
    return { served: () => served };
}

const fake = <T>(page: Page, read: (state: any) => T): Promise<T> => page.evaluate(`(${read.toString()})(window.__cast)`) as Promise<T>;
const calls = (page: Page) => fake<FakeState['calls']>(page, (s) => s.calls);
const loaded = (page: Page) => fake<FakeState['loaded']>(page, (s) => s.loaded);

async function playAlbum(page: Page) {
    await page.goto("/");
    await page.getByTestId('clear-playlist').click({ force: true });
    await page.getByTestId('sidebar').getByTestId('albums').click();
    await page.getByTestId('album').filter({ hasText: 'Hunted' }).getByTestId('album-art').click({ force: true });
    await page.getByTestId('play-all').click();
    await expect(page.getByTestId('player')).toContainText('Above The Water');
}

async function setServerAddress(page: Page, address: string) {
    await page.getByTestId('sidebar').getByTestId('settings').click();
    await page.locator('#cast-server-address').fill(address);
}

async function castFromBrowser(page: Page) {
    await page.getByTestId('cast-button').click();
    await page.getByTestId('cast-browser').click();
}

const allLocalAudioPaused = (page: Page) => page.evaluate(() => [...document.querySelectorAll('audio')].every(a => a.paused));

test.beforeEach(async ({ page }) => {
    // The server has no cast support to offer in these tests
    await page.route('**/api/cast/**', (route) => route.fulfill({ status: 404, body: '' }));
});

test("does not load Google's script until asked to cast from the browser", async ({ page }) => {
    const sdk = await serveSdk(page);
    await playAlbum(page);
    await page.getByTestId('cast-button').click();
    await expect(page.getByTestId('cast-menu')).toBeVisible();
    await page.waitForTimeout(500);
    expect(sdk.served()).toBe(0);
});

test("needs an address a device can reach when the page is open as localhost", async ({ page }) => {
    await serveSdk(page);
    await playAlbum(page);
    await castFromBrowser(page);
    await expect(page.getByTestId('cast-message')).toContainText('Set the address of this server in Preferences');
    expect(await loaded(page).catch(() => [])).toEqual([]);
});

test("loads the current song on the device, with an address the device can reach", async ({ page }) => {
    await serveSdk(page);
    await playAlbum(page);
    await setServerAddress(page, 'http://192.168.1.10:5050');
    await page.getByTestId('sidebar').getByTestId('albums').click();
    await castFromBrowser(page);

    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Fake TV');
    const [song] = await loaded(page);
    expect(song.url).toMatch(/^http:\/\/192\.168\.1\.10:5050\//);
    expect(song.url).toContain('auth_token=');
    expect(song.contentType).toBe('audio/mpeg');
    expect(song.title).toBe('Above The Water');
    expect(song.artist).toBe('Khemmis');
    expect(song.album).toBe('Hunted');
    expect(song.image).toMatch(/^http:\/\/192\.168\.1\.10:5050\//);
    expect(song.autoplay).toBe(true);

    expect(await allLocalAudioPaused(page)).toBe(true);
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Fake TV');

    const options = await fake(page, (s) => s.options);
    expect(options.receiverApplicationId).toBe('CC1AD845');
    expect(options.autoJoinPolicy).toBe('page_scoped');
});

test("controls the device from the player", async ({ page }) => {
    await serveSdk(page);
    await playAlbum(page);
    await setServerAddress(page, 'http://192.168.1.10:5050');
    await castFromBrowser(page);
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Fake TV');
    await page.getByTestId('player').click();

    await page.keyboard.press('Space');
    await expect.poll(async () => (await calls(page)).map(c => c[0])).toContain('playOrPause');
    await expect(page.getByTestId('player')).toContainText('play_arrow');
    await page.keyboard.press('Space');
    await expect.poll(async () => (await calls(page)).filter(c => c[0] == 'playOrPause').length).toBe(2);

    await page.keyboard.press('l');
    await expect.poll(async () => (await calls(page)).find(c => c[0] == 'seek')?.[1]).toBeGreaterThan(9);

    await page.keyboard.press('ArrowDown');
    await expect.poll(async () => (await calls(page)).find(c => c[0] == 'volume')?.[1]).toBeCloseTo(0.95, 2);

    await page.keyboard.press('m');
    await expect.poll(async () => (await calls(page)).filter(c => c[0] == 'volume').pop()?.[1]).toBe(0);
});

test("moves on to the next song when one has played to the end", async ({ page }) => {
    await serveSdk(page);
    await playAlbum(page);
    await setServerAddress(page, 'http://192.168.1.10:5050');
    await castFromBrowser(page);
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Fake TV');

    await fake(page, (s) => s.finishSong());
    await expect(page.getByTestId('player')).toContainText('Candlelight');
    await expect.poll(async () => (await loaded(page)).length).toBe(2);
    expect((await loaded(page))[1].title).toBe('Candlelight');
    expect((await loaded(page))[1].currentTime).toBe(0);
});

test("changes song on the device with next, previous and a double click", async ({ page }) => {
    await serveSdk(page);
    await playAlbum(page);
    await setServerAddress(page, 'http://192.168.1.10:5050');
    await castFromBrowser(page);
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Fake TV');
    await page.getByTestId('player').click();

    await page.keyboard.press('n');
    await expect.poll(async () => (await loaded(page)).map(s => s.title)).toEqual(['Above The Water', 'Candlelight']);
    await page.keyboard.press('p');
    await expect.poll(async () => (await loaded(page)).map(s => s.title)).toEqual(['Above The Water', 'Candlelight', 'Above The Water']);

    // Settings is a wide page, without the queue: go back to one that shows it.
    await page.getByTestId('sidebar').getByTestId('albums').click();
    await page.getByTestId('playlist-song').getByText('Hunted').last().click({ clickCount: 2 });
    await expect.poll(async () => (await loaded(page)).length).toBe(4);
    expect((await loaded(page))[3].title).toBe('Hunted');
});

test("gives playback back to the page when casting stops, where the device was", async ({ page }) => {
    await serveSdk(page);
    await playAlbum(page);
    await setServerAddress(page, 'http://192.168.1.10:5050');
    await castFromBrowser(page);
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Fake TV');

    await page.getByTestId('cast-button').click();
    await page.getByTestId('cast-stop').click();
    await expect.poll(async () => (await calls(page)).some(c => c[0] == 'endSession' && c[1] === true)).toBe(true);
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Cast to a device');
    await expect(page.getByTestId('player')).toContainText('Above The Water');
    expect(await allLocalAudioPaused(page)).toBe(true);
});

test("notices when the cast is ended from the device", async ({ page }) => {
    await serveSdk(page);
    await playAlbum(page);
    await setServerAddress(page, 'http://192.168.1.10:5050');
    await castFromBrowser(page);
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Fake TV');

    await fake(page, (s) => s.endSession());
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Cast to a device');
});

test("does nothing when the device picker is closed without choosing", async ({ page }) => {
    await page.addInitScript(() => { (window as any).__castPreset = { cancel: true }; });
    await serveSdk(page);
    await playAlbum(page);
    await setServerAddress(page, 'http://192.168.1.10:5050');
    await castFromBrowser(page);

    await expect.poll(() => fake(page, (s) => s.requested)).toBe(1);
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Cast to a device');
    await expect(page.getByTestId('cast-message')).toHaveCount(0);
    expect(await loaded(page)).toEqual([]);
});

test("says when the device could not be reached", async ({ page }) => {
    await serveSdk(page);
    await playAlbum(page);
    await setServerAddress(page, 'http://192.168.1.10:5050');
    await castFromBrowser(page);
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Fake TV');
    await page.getByTestId('cast-button').click();
    await page.getByTestId('cast-stop').click();

    await fake(page, (s) => { s.requestFailure = 'receiver_unavailable'; });
    await page.getByTestId('cast-button').click();
    await page.getByTestId('cast-browser').click();
    await expect(page.getByTestId('cast-message')).toContainText('Could not connect to the device (receiver_unavailable)');
});

test("says when a device cannot play the song", async ({ page }) => {
    await serveSdk(page);
    await playAlbum(page);
    await setServerAddress(page, 'http://192.168.1.10:5050');
    await castFromBrowser(page);
    await expect(page.getByTestId('cast-button')).toHaveAttribute('aria-label', 'Casting to Fake TV');

    await fake(page, (s) => { s.loadFailure = 'LOAD_FAILED'; });
    await page.getByTestId('player').click();
    await page.keyboard.press('n');
    await expect(page.getByTestId('player').getByText('error_outline')).toBeVisible();
    await page.getByTestId('cast-button').click();
    await expect(page.getByTestId('cast-message')).toContainText('could not play this song');
});

test("says casting from the browser needs a browser that can", async ({ browser }) => {
    const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
        storageState: 'playwright/.auth/user.json',
    });
    const page = await context.newPage();
    await page.route('**/api/cast/**', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto("/");
    await page.getByTestId('cast-button').click();
    await page.getByTestId('cast-browser').click();
    await expect(page.getByTestId('cast-message')).toContainText('needs Chrome or Edge');
    await context.close();
});
