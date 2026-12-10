import { Page } from '@playwright/test';

// The songs of the test collection last about half a second. Where audio really plays (as on
// CI) a whole album is over in a few seconds, which leaves the queue on its last song before a
// test gets to look at it. This answers the requests for songs with the same song, repeated to
// last a couple of minutes, so a song stays the current one for as long as a test needs.

const TARGET_BYTES = 4 * 1024 * 1024;

// MPEG-1 Layer III only, which is what the test collection holds.
const BITRATES_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const SAMPLE_RATES = [44100, 48000, 32000, 0];

function frameLength(buf: Buffer, at: number): number {
    if (buf[at] !== 0xff || (buf[at + 1] & 0xfe) !== 0xfa) {
        return 0; // Not an MPEG-1 Layer III frame header
    }
    const bitrate = BITRATES_KBPS[buf[at + 2] >> 4] * 1000;
    const sampleRate = SAMPLE_RATES[(buf[at + 2] >> 2) & 0b11];
    const padding = (buf[at + 2] >> 1) & 1;
    if (!bitrate || !sampleRate) {
        return 0;
    }
    return Math.floor((144 * bitrate) / sampleRate) + padding;
}

// Only the audio frames of an MP3: no ID3 tags, and no Xing/Info frame (which declares the
// length of the original file and would cut the repeated one short).
export function audioFrames(mp3: Buffer): Buffer | null {
    let start = 0;
    if (mp3.subarray(0, 3).toString('latin1') === 'ID3') {
        start = 10 + ((mp3[6] << 21) | (mp3[7] << 14) | (mp3[8] << 7) | mp3[9]);
    }
    let end = mp3.length;
    if (end - 128 > start && mp3.subarray(end - 128, end - 125).toString('latin1') === 'TAG') {
        end -= 128;
    }
    const length = frameLength(mp3, start);
    if (!length) {
        return null;
    }
    // Where the marker sits depends on the channel mode (mono or not)
    const header = mp3.subarray(start, start + length).toString('latin1');
    if (['Xing', 'Info'].some((marker) => [21, 36].some((offset) => header.startsWith(marker, offset)))) {
        start += length;
    }
    return start < end ? mp3.subarray(start, end) : null;
}

export async function useLongAudio(page: Page) {
    await page.route('**/api/audio/**', async (route) => {
        try {
            const response = await route.fetch();
            const frames = response.ok() ? audioFrames(await response.body()) : null;
            if (!frames) {
                await route.fulfill({ response }); // Not an MP3 we know how to repeat
                return;
            }
            const copies = Math.ceil(TARGET_BYTES / frames.length);
            await route.fulfill({
                status: 200,
                headers: { 'content-type': 'audio/mpeg' },
                body: Buffer.concat(Array(copies).fill(frames)),
            });
        } catch {
            // The player gave up on this song (or the test ended) while it was being fetched
        }
    });
}
