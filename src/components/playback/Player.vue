<template>
	<div data-pw="player"
		class="relative flex flex-col gap-y-8 justify-center items-stretch min-h-0 lg:flex-row lg:items-center p-4 lg:px-8 bg-ls-0 dark:bg-ds-900 whitespace-nowrap">
		<!-- Two players take turns: while one plays, the other loads the next song (see "Gapless playback") -->
		<audio ref="audioA" preload="auto" @timeupdate="onTimeUpdate($event, 0)" @error="onPlaybackError($event, 0)"
			@ended="onEnded($event, 0)" @pause="onPaused($event, 0)" @playing="onPlaying($event, 0)"
			@waiting="onWaiting($event, 0)" />
		<audio ref="audioB" preload="auto" @timeupdate="onTimeUpdate($event, 1)" @error="onPlaybackError($event, 1)"
			@ended="onEnded($event, 1)" @pause="onPaused($event, 1)" @playing="onPlaying($event, 1)"
			@waiting="onWaiting($event, 1)" />
		<PlayerAlbum :mini-player="isMiniPlayer" class="lg:basis-80 min-w-0 min-h-0 lg:grow shrink" />
		<PlayerSong :mini-player="isMiniPlayer" :seconds-played="secondsPlayed" :duration="duration"
			:progress="trackProgress" @seek="seekTo" class="lg:grow-8 lg:basis-80 min-w-32 lg:mx-8 xl:mx-16" />
		<PlayerControls class="lg:basis-80 lg:min-w-0 lg:grow lg:shrink" v-model:volume="volume" :paused="paused"
			:buffering="buffering" :error="error" @play="play" @pause="pause" @previous="skipPrevious"
			@next="skipNext" />
	</div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, Ref, ref, useTemplateRef, watch } from "vue";
import { useMediaQuery } from "@vueuse/core";

import { makeAudioURL, makeThumbnailURL } from "@/api/endpoints";
import PlayerAlbum from "@/components/playback/PlayerAlbum.vue";
import PlayerControls from "@/components/playback/PlayerControls.vue";
import PlayerSong from "@/components/playback/PlayerSong.vue";
import notify from "@/notify";
import { useCastStore } from "@/stores/cast";
import { PlaylistEntry, usePlaybackStore } from "@/stores/playback";
import { usePreferencesStore } from "@/stores/preferences";
import { useTimeoutPoll } from "@vueuse/core";
import { formatSong } from "@/format";
import { useShortcuts } from "@/shortcuts";

const playback = usePlaybackStore();
const cast = useCastStore();
const preferences = usePreferencesStore();

const isMiniPlayer = useMediaQuery("(width < 64rem)");

const secondsPlayed = ref(0);
const duration = ref(1);
const paused = ref(true);
const buffering = ref(false);
const error: Ref<string | null> = ref(null);
const audioA = useTemplateRef("audioA");
const audioB = useTemplateRef("audioB");
type Slot = 0 | 1;
const activeSlot = ref<Slot>(0);
const htmlAudio = computed(() => (activeSlot.value == 0 ? audioA.value : audioB.value) ?? undefined);

function audioIn(slot: Slot) {
	return slot == 0 ? audioA.value : audioB.value;
}

// What each player has been given to load
const sources: (string | null)[] = [null, null];

function setSource(slot: Slot, url: string | null) {
	const element = audioIn(slot);
	if (!element || sources[slot] === url) {
		return;
	}
	sources[slot] = url;
	if (url) {
		element.src = url;
	} else {
		element.pause();
		element.removeAttribute("src");
		element.load();
	}
}

const audioURL = computed(() => playback.currentTrack ? makeAudioURL(playback.currentTrack.path) : null);
const gapless = computed(() => preferences.gaplessPlayback);
const artworkURL = computed(() => playback.currentSong?.artwork ? makeThumbnailURL(playback.currentSong.artwork, "small") : null);

// While casting, the volume is the device's
const volume = computed({
	get: () => cast.active ? cast.volume : playback.volume,
	set: (value) => cast.active ? cast.setVolume(value) : playback.setVolume(value),
});

useTimeoutPoll(() => {
	if (cast.active) {
		secondsPlayed.value = cast.position();
		duration.value = cast.duration || 1;
		paused.value = cast.paused;
		buffering.value = cast.buffering;
		error.value = cast.error;
		return;
	}
	if (htmlAudio.value) {
		secondsPlayed.value = htmlAudio.value.currentTime;
		duration.value = htmlAudio.value.duration || 1;
		preloadWhenDue();
		handOverWhenDue();
	}
}, 1000 / 60, { immediate: true });

const trackProgress = computed(() => {
	if (isNaN(duration.value)) {
		return 0;
	}
	if (duration.value == 0) {
		return 1;
	}
	return Math.max(0, Math.min(secondsPlayed.value / duration.value, 1));
});

watch(() => playback.currentTrack, (track) => onTrackChanged(track, false));

// Casting takes over from this page's own audio, and gives it back where the device left off
watch(() => cast.active, (active) => {
	if (active) {
		htmlAudio.value?.pause();
		setSource(inactiveSlot(), null);
		preloadedFor = null;
		paused.value = true;
	} else {
		const where = cast.lastPosition;
		onTrackChanged(playback.currentTrack, true);
		if (where) {
			resumeAt(where);
		}
		paused.value = true;
		buffering.value = false;
		error.value = null;
	}
});

watch([volume, audioA, audioB], () => {
	for (const element of [audioA.value, audioB.value]) {
		if (element) {
			element.volume = Math.pow(volume.value, 3);
		}
	}
});

// Gapless playback
//
// While a song plays, the other player loads the next one. Shortly before the song ends, the
// other player starts, so the next song begins without waiting for the network or for the
// player to start up. Every case this does not cover (jumping to another song, the next song
// not being ready, a browser that refuses to start it) is the ordinary way: load, then play.

// How long before the end of a song the next one starts
const HANDOVER_LEAD_SECONDS = 0.06;
// A song is loaded ahead once it has played this long (so skipping through songs fetches nothing)...
const PRELOAD_AFTER_SECONDS = 3;
// ...or sooner when it is about to end
const PRELOAD_WITHIN_SECONDS = 20;
// What the next song needs before it can start without a pause (HAVE_FUTURE_DATA)
const READY_STATE = 3;

let preloadedFor: number | null = null;
let handoverPending = false;
let handoverTried: string | null = null;
let handedOverKey: number | null = null;

function inactiveSlot(): Slot {
	return activeSlot.value == 0 ? 1 : 0;
}

function preloadNext() {
	const slot = inactiveSlot();
	const next = gapless.value && !cast.active && playback.currentTrack ? playback.peekNext() : null;
	setSource(slot, next ? makeAudioURL(next.path) : null);
	preloadedFor = playback.currentTrack?.key ?? null;
}

function preloadWhenDue() {
	const current = playback.currentTrack;
	if (!gapless.value || !current || preloadedFor == current.key || !htmlAudio.value) {
		return;
	}
	const remaining = htmlAudio.value.duration - htmlAudio.value.currentTime;
	if (htmlAudio.value.currentTime >= PRELOAD_AFTER_SECONDS || remaining <= PRELOAD_WITHIN_SECONDS) {
		preloadNext();
	}
}

// What comes next changed (the playlist, the order) or the preference was turned on or off
watch([() => playback.playlist, () => playback.playbackOrder, gapless], () => {
	if (!gapless.value) {
		setSource(inactiveSlot(), null);
		preloadedFor = null;
	} else if (preloadedFor !== null) {
		preloadNext();
	}
});

/** Starts the song loaded in the other player, if it is ready. Whether it worked is returned */
async function switchToOtherPlayer(): Promise<boolean> {
	const incoming = audioIn(inactiveSlot());
	const outgoing = htmlAudio.value;
	if (!incoming || !outgoing || incoming.readyState < READY_STATE) {
		return false;
	}
	try {
		incoming.currentTime = 0;
		await incoming.play();
	} catch (e) {
		// Browsers may refuse to start a player that the user has not interacted with
		return false;
	}
	const finished = activeSlot.value;
	activeSlot.value = inactiveSlot();
	outgoing.pause();
	setSource(finished, null);
	paused.value = false;
	buffering.value = false;
	error.value = null;
	return true;
}

function handOverWhenDue() {
	const element = htmlAudio.value;
	if (!gapless.value || handoverPending || paused.value || !element || !isFinite(element.duration)) {
		return;
	}
	if (element.duration - element.currentTime > HANDOVER_LEAD_SECONDS) {
		return;
	}
	const current = playback.currentTrack;
	const next = playback.peekNext();
	if (!current || !next) {
		return;
	}
	// Once for each pair of songs: no retrying a refusal sixty times a second
	const attempt = `${current.key}>${next.key}`;
	if (handoverTried === attempt || sources[inactiveSlot()] !== makeAudioURL(next.path)) {
		return;
	}
	handoverTried = attempt;
	handoverPending = true;
	switchToOtherPlayer().then(async (worked) => {
		if (worked) {
			handedOverKey = next.key;
			playback.next();
			// The change of song is seen by the watcher before this resumes
			await nextTick();
			handedOverKey = null;
		} else if (element.ended) {
			skipNext();
		}
		handoverPending = false;
	});
}

async function onTrackChanged(track: PlaylistEntry | null, initial: boolean) {
	preloadedFor = null;
	if (cast.active) {
		// The device plays it, not this page
		if (!initial) {
			cast.trackChanged(track);
		}
		return;
	}
	if (!track) {
		setSource(0, null);
		setSource(1, null);
		return;
	}
	if (handedOverKey === track.key) {
		// Already playing, started by the handover
		return;
	}
	const url = makeAudioURL(track.path);
	// Moving on by hand (next, or double click) is quicker when the song is already loaded
	if (!initial && gapless.value && sources[inactiveSlot()] === url && await switchToOtherPlayer()) {
		return;
	}
	setSource(activeSlot.value, url);
	if (!initial) {
		playFromStart();
	}
}


onMounted(() => {
	// The song that was playing when the page was last closed, ready but not started
	onTrackChanged(playback.currentTrack, true);
	cast.restore();

	if (playback.elapsedSeconds && playback.elapsedSeconds > 0) {
		seekTo(playback.elapsedSeconds);
	}

	if (navigator.mediaSession && navigator.mediaSession.setActionHandler) {
		navigator.mediaSession.setActionHandler("previoustrack", skipPrevious);
		navigator.mediaSession.setActionHandler("nexttrack", skipNext);
	}
});

function playFromStart() {
	nextTick(async () => {
		if (!htmlAudio.value) {
			return;
		}
		error.value = null;
		paused.value = false;
		buffering.value = false;
		try {
			await htmlAudio.value.play();
			htmlAudio.value.currentTime = 0;
		} catch (e) {
			// https://developer.chrome.com/blog/play-request-was-interrupted/
			// This .play() promise will be rejected if we skip to a different
			// song while it is in progress.
		}
	});
}

function play() {
	if (cast.active) {
		cast.play();
		return;
	}
	if (!htmlAudio.value) {
		return;
	}
	htmlAudio.value.play();
	paused.value = false;
}

function pause() {
	if (cast.active) {
		cast.pause();
		return;
	}
	if (!htmlAudio.value) {
		return;
	}
	htmlAudio.value.pause();
	paused.value = true;
	buffering.value = false;
}

async function skipPrevious() {
	if (cast.active) {
		await cast.previous();
		return;
	}
	const oldTrack = playback.currentTrack;
	const newTrack = await playback.previous();
	if (newTrack?.key == oldTrack?.key) {
		playFromStart();
	}
}

async function skipNext() {
	if (cast.active) {
		await cast.next();
		return;
	}
	const oldTrack = playback.currentTrack;
	const newTrack = await playback.next();
	if (newTrack?.key == oldTrack?.key) {
		playFromStart();
	}
}

const SEEK_SMALL_SECONDS = 5;
const SEEK_LARGE_SECONDS = 10;
const VOLUME_STEP = 0.05;

let volumeBeforeMute = 1;
watch(volume, (v) => {
	if (v > 0) {
		volumeBeforeMute = v;
	}
}, { immediate: true });

function seekBy(seconds: number) {
	if (cast.active) {
		const length = cast.duration;
		const target = cast.position() + seconds;
		seekTo(Math.max(0, length ? Math.min(target, length) : target));
		return;
	}
	if (!htmlAudio.value) {
		return;
	}
	const length = htmlAudio.value.duration;
	const target = htmlAudio.value.currentTime + seconds;
	seekTo(Math.max(0, isFinite(length) ? Math.min(target, length) : target));
}

function changeVolume(delta: number) {
	volume.value = Math.max(0, Math.min(1, Math.round((volume.value + delta) * 100) / 100));
}

function toggleMute() {
	volume.value = volume.value > 0 ? 0 : volumeBeforeMute;
}

function togglePlayback() {
	// While casting, what the device is doing (the page's own state is a frame behind)
	if (cast.active ? cast.paused : paused.value) {
		play();
	} else {
		pause();
	}
}

useShortcuts(() => [
	{ keys: ["Space"], display: ["Space"], group: "Playback", description: "Play or pause", action: togglePlayback },
	{ keys: ["n"], display: ["N"], group: "Playback", description: "Next song", action: skipNext },
	{ keys: ["p"], display: ["P"], group: "Playback", description: "Previous song", action: skipPrevious },
	{ keys: ["ArrowLeft"], display: ["←"], group: "Playback", description: `Back ${SEEK_SMALL_SECONDS} seconds`, whenNothingFocused: true, action: () => seekBy(-SEEK_SMALL_SECONDS) },
	{ keys: ["ArrowRight"], display: ["→"], group: "Playback", description: `Forward ${SEEK_SMALL_SECONDS} seconds`, whenNothingFocused: true, action: () => seekBy(SEEK_SMALL_SECONDS) },
	{ keys: ["j"], display: ["J"], group: "Playback", description: `Back ${SEEK_LARGE_SECONDS} seconds`, action: () => seekBy(-SEEK_LARGE_SECONDS) },
	{ keys: ["l"], display: ["L"], group: "Playback", description: `Forward ${SEEK_LARGE_SECONDS} seconds`, action: () => seekBy(SEEK_LARGE_SECONDS) },
	{ keys: ["ArrowUp"], display: ["↑", "+"], group: "Playback", description: "Volume up", whenNothingFocused: true, action: () => changeVolume(VOLUME_STEP) },
	{ keys: ["ArrowDown"], display: ["↓", "-"], group: "Playback", description: "Volume down", whenNothingFocused: true, action: () => changeVolume(-VOLUME_STEP) },
	{ keys: ["+", "="], display: ["+"], group: "Playback", description: "Volume up", listed: false, action: () => changeVolume(VOLUME_STEP) },
	{ keys: ["-"], display: ["-"], group: "Playback", description: "Volume down", listed: false, action: () => changeVolume(-VOLUME_STEP) },
	{ keys: ["m"], display: ["M"], group: "Playback", description: "Mute or unmute", action: toggleMute },
]);

/** Moves this page's player to where the device was, once it knows how long the song is */
function resumeAt(seconds: number) {
	const element = htmlAudio.value;
	if (!element) {
		return;
	}
	const apply = () => {
		// Seeking to the very end would end the song, and move on to the next
		const length = element.duration;
		element.currentTime = isFinite(length) ? Math.min(seconds, Math.max(0, length - 0.25)) : seconds;
	};
	if (element.readyState >= 1) {
		apply();
	} else {
		element.addEventListener("loadedmetadata", apply, { once: true });
	}
}

function seekTo(seconds: number) {
	if (cast.active) {
		cast.seek(seconds);
		return;
	}
	if (!htmlAudio.value) {
		return;
	}
	htmlAudio.value.currentTime = seconds;
}

function onEnded(event: Event, slot: Slot) {
	if (slot != activeSlot.value || handoverPending) {
		return;
	}
	paused.value = true;
	buffering.value = false;
	skipNext();
}

function onPaused(event: Event, slot: Slot) {
	if (slot != activeSlot.value) {
		return;
	}
	buffering.value = false;
	paused.value = true;
}

function onPlaying(event: Event, slot: Slot) {
	if (slot != activeSlot.value) {
		return;
	}
	paused.value = false;
	buffering.value = false;
}

function onWaiting(event: Event, slot: Slot) {
	if (slot != activeSlot.value) {
		return;
	}
	paused.value = false;
	buffering.value = true;
}

function onTimeUpdate(event: Event, slot: Slot) {
	if (slot != activeSlot.value || !htmlAudio.value) {
		return;
	}
	playback.setDuration(htmlAudio.value.duration || 1);
	playback.setElapsedSeconds(htmlAudio.value.currentTime);
}

function onPlaybackError(event: Event, slot: Slot) {
	// Taking a player's source away is not an error either
	if (slot != activeSlot.value || !sources[slot]) {
		return;
	}
	const songInfo = playback.currentSong ? formatSong(playback.currentSong) : "Unknown Song";
	const errorPrefix = `'${songInfo}' could not be played because `;
	const mediaError = (event.target as HTMLAudioElement).error;
	if (!mediaError) {
		return;
	}
	let errorText;
	switch (mediaError.code) {
		case mediaError.MEDIA_ERR_NETWORK:
			errorText = errorPrefix + "of a network error.";
			break;
		case mediaError.MEDIA_ERR_DECODE:
			errorText = errorPrefix + "of a decoding error.";
			break;
		case mediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
			errorText = errorPrefix + "it is not a suitable source of audio.";
			break;
		default:
			errorText = errorPrefix + `of an unknown error ('${mediaError.code}').`;
			break;
	}
	pause();
	error.value = errorText;
	const throttle = true;
	notify("Playback Error", artworkURL.value, errorText, throttle);
}
</script>
