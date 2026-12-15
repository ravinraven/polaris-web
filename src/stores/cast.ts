import { computed, nextTick, ref, shallowRef, watch } from "vue";
import { defineStore, acceptHMRUpdate } from "pinia";

import { CastControlInput, CastDevice, CastSession } from "@/api/dto";
import {
	controlCast,
	getCastDevices,
	getCastSessions,
	makeAudioURL,
	makeThumbnailURL,
	startCast,
	stopCast,
} from "@/api/endpoints";
import { BrowserSession, castContentType, loadSdk, RemoteState } from "@/cast/browser";
import { PlaylistEntry, usePlaybackStore } from "@/stores/playback";
import { usePreferencesStore } from "@/stores/preferences";
import { useSongsStore } from "@/stores/songs";
import { useUserStore } from "@/stores/user";

// Playing on a Google Cast device, in one of two ways:
//
// - "server": the Polaris server tells the device what to play, and keeps it going when this page
//   is closed. This page follows what the server reports, and sends it commands.
// - "browser": this page tells the device what to play, one song at a time, with Google's Cast
//   sender. It is over when the page is closed.
//
// While either is on, the player controls the device instead of its own audio.

export type CastKind = "server" | "browser";

type Target =
	| { kind: "server", deviceId: string, name: string }
	| { kind: "browser", name: string, session: BrowserSession };

interface Status {
	state: RemoteState | "connecting";
	/** Seconds into the song when it was last heard about */
	position: number;
	/** When that was, in milliseconds on the page's clock */
	heardAt: number;
	duration?: number;
	volume: number;
	muted: boolean;
}

const SERVER_POLL_MS = 1000;
const SERVER_POLL_FAILURES_ALLOWED = 5;
const VOLUME_SEND_DELAY_MS = 150;
const QUEUE_CHANGE_DELAY_MS = 400;
// What the server reports in the moment after a command may predate the command
const COMMAND_SETTLE_MS = 1500;

function newStatus(): Status {
	return { state: "idle", position: 0, heardAt: performance.now(), volume: 1, muted: false };
}

export type ServerAvailability = "unknown" | "off" | "on" | "failed";

export const useCastStore = defineStore("cast", () => {
	const playback = usePlaybackStore();
	const songs = useSongsStore();
	const preferences = usePreferencesStore();
	const user = useUserStore();

	const target = shallowRef<Target | null>(null);
	const status = ref<Status>(newStatus());
	/** What went wrong with the playback on the device, shown by the player */
	const error = ref<string | null>(null);
	/** The last thing worth telling the user about casting, shown in the cast menu */
	const message = ref<string | null>(null);
	/** Something is being set up: the player shows it as buffering */
	const starting = ref(false);

	const serverAvailability = ref<ServerAvailability>("unknown");
	const devices = ref<CastDevice[]>([]);
	const loadingDevices = ref(false);

	/** Where the player was when casting last stopped, so that local playback can pick it up */
	const lastPosition = ref<number | null>(null);

	const active = computed(() => target.value !== null);
	const kind = computed<CastKind | null>(() => target.value?.kind ?? null);
	const deviceName = computed(() => target.value?.name ?? "");
	const buffering = computed(() => active.value && (starting.value || ["connecting", "buffering"].includes(status.value.state)));
	const paused = computed(() => !active.value || ["idle", "paused"].includes(status.value.state));
	const volume = computed(() => status.value.volume);
	const duration = computed(() => status.value.duration);

	/** Seconds into the current song, which moves on between updates while it plays */
	function position(): number {
		const s = status.value;
		let seconds = s.position;
		if (s.state == "playing") {
			seconds += (performance.now() - s.heardAt) / 1000;
		}
		return s.duration ? Math.min(seconds, s.duration) : seconds;
	}

	function setStatus(change: Partial<Status>) {
		status.value = { ...status.value, heardAt: performance.now(), ...change };
	}

	function fail(text: string) {
		message.value = text;
	}

	function failPlayback(text: string) {
		error.value = text;
		message.value = text;
	}

	// Which songs of the playlist the server was given, in order
	let queueEntries: PlaylistEntry[] = [];
	// The playlist the cast was made from, to notice when it changes
	let playlistKeys: number[] = [];
	// Changes of song that come from the device, which the device does not need to hear about
	let applyingRemoteSong = false;

	function describeError(e: unknown, fallback: string): string {
		if (e instanceof Response) {
			return e.status == 409 ? "That device is being used by someone else."
				: e.status == 404 ? "Casting from the server is not turned on."
					: fallback;
		}
		return e instanceof Error ? e.message : fallback;
	}

	// Devices of the server

	async function refreshDevices() {
		if (loadingDevices.value) {
			return;
		}
		loadingDevices.value = true;
		try {
			devices.value = await getCastDevices();
			serverAvailability.value = "on";
		} catch (e) {
			devices.value = [];
			serverAvailability.value = e instanceof Response && e.status == 404 ? "off" : "failed";
		} finally {
			loadingDevices.value = false;
		}
	}

	// Playing from the server

	let pollTimer: ReturnType<typeof setInterval> | undefined;
	let pollFailures = 0;
	let volumeTimer: ReturnType<typeof setTimeout> | undefined;
	let queueTimer: ReturnType<typeof setTimeout> | undefined;
	let lastCommandAt = -Infinity;

	function currentIndex(): number {
		return Math.max(0, playback.playlist.findIndex(e => e.key == playback.currentTrack?.key));
	}

	async function startServer(device: CastDevice, from?: number) {
		const paths = playback.playlist.map(e => e.path);
		if (paths.length == 0) {
			fail("Add songs to the queue first.");
			return;
		}
		message.value = null;
		starting.value = true;
		try {
			if (target.value && !(target.value.kind == "server" && target.value.deviceId == device.id)) {
				await stop();
			}
			const output = await startCast({
				device_id: device.id,
				paths,
				index: currentIndex(),
				position: from ?? playback.elapsedSeconds,
			});
			const skipped = new Set(output.skipped.map(s => s.path));
			queueEntries = playback.playlist.filter(e => !skipped.has(e.path));
			playlistKeys = playback.playlist.map(e => e.key);
			if (output.skipped.length > 0) {
				fail(`${output.skipped.length} song${output.skipped.length == 1 ? " was" : "s were"} left out: devices cannot play them.`);
			}

			target.value = { kind: "server", deviceId: device.id, name: device.name };
			applySession(output.session);
			startPolling();
		} catch (e) {
			fail(describeError(e, "Could not start playing on the device."));
		} finally {
			starting.value = false;
		}
	}

	function startPolling() {
		stopPolling();
		pollFailures = 0;
		pollTimer = setInterval(poll, SERVER_POLL_MS);
	}

	function stopPolling() {
		clearInterval(pollTimer);
		pollTimer = undefined;
		clearTimeout(volumeTimer);
		clearTimeout(queueTimer);
	}

	async function poll() {
		const t = target.value;
		if (t?.kind != "server") {
			return;
		}
		try {
			const sessions = await getCastSessions();
			pollFailures = 0;
			if (target.value !== t) {
				return;
			}
			const session = sessions.find(s => s.device.id == t.deviceId);
			if (session) {
				applySession(session);
			} else {
				finish("The cast ended.");
			}
		} catch (e) {
			if (e instanceof Response && e.status == 404) {
				finish("Casting from the server was turned off.");
			} else if (++pollFailures >= SERVER_POLL_FAILURES_ALLOWED && target.value === t) {
				finish("Lost contact with the server.");
			}
		}
	}

	function applySession(session: CastSession) {
		if (session.ended) {
			finish(session.error ?? null);
			return;
		}

		if (performance.now() - lastCommandAt < COMMAND_SETTLE_MS) {
			// The answer may have been given before the device heard the command: keep what the page
			// expects it to have done
			setStatus({ duration: session.duration });
		} else {
			setStatus({
				state: session.state == "Connecting" || session.state == "Loading" ? "connecting"
					: session.state.toLowerCase() as RemoteState,
				position: session.position,
				duration: session.duration,
				volume: session.volume,
				muted: session.muted,
			});
		}
		error.value = session.error ?? null;

		// What the device plays is what the player shows
		const entry = queueEntries[session.index];
		if (entry && playback.currentTrack?.key != entry.key) {
			applyingRemoteSong = true;
			playback.play(entry);
			nextTick(() => { applyingRemoteSong = false; });
		}
		if (session.state == "Playing" || session.state == "Paused") {
			playback.setElapsedSeconds(session.position);
			if (session.duration) {
				playback.setDuration(session.duration);
			}
		}
	}

	/** Picks up a cast that is already going on, after a reload of the page */
	async function restore() {
		if (active.value || !user.isLoggedIn) {
			return;
		}
		try {
			const sessions = await getCastSessions();
			serverAvailability.value = "on";
			for (const session of sessions) {
				if (session.ended) {
					continue;
				}
				const entries = matchQueue(playback.playlist, session.queue);
				if (entries) {
					queueEntries = entries;
					playlistKeys = playback.playlist.map(e => e.key);
					target.value = { kind: "server", deviceId: session.device.id, name: session.device.name };
					applySession(session);
					startPolling();
					return;
				}
			}
		} catch (e) {
			serverAvailability.value = e instanceof Response && e.status == 404 ? "off" : serverAvailability.value;
		}
	}

	/** The entries of the playlist that the server's queue was made of, if it was made of this playlist */
	function matchQueue(playlist: PlaylistEntry[], queue: string[]): PlaylistEntry[] | null {
		const entries: PlaylistEntry[] = [];
		let at = 0;
		for (const path of queue) {
			while (at < playlist.length && playlist[at].path != path) {
				at++;
			}
			if (at >= playlist.length) {
				return null;
			}
			entries.push(playlist[at++]);
		}
		return queue.length > 0 ? entries : null;
	}

	async function sendControl(input: CastControlInput) {
		const t = target.value;
		if (t?.kind != "server") {
			return;
		}
		lastCommandAt = performance.now();
		try {
			await controlCast(t.deviceId, input);
		} catch (e) {
			if (e instanceof Response && e.status == 404) {
				finish("The cast ended.");
			} else {
				fail("The command did not reach the device.");
			}
		}
	}

	// The playlist was edited: the device has to be given the new one
	watch(() => playback.playlist, () => {
		if (target.value?.kind != "server") {
			return;
		}
		clearTimeout(queueTimer);
		queueTimer = setTimeout(() => {
			const keys = playback.playlist.map(e => e.key);
			const same = keys.length == playlistKeys.length && keys.every((k, i) => k == playlistKeys[i]);
			if (target.value?.kind == "server" && !same) {
				restartServer();
			}
		}, QUEUE_CHANGE_DELAY_MS);
	});

	async function restartServer() {
		const t = target.value;
		if (t?.kind != "server") {
			return;
		}
		if (playback.playlist.length == 0) {
			await stop();
			return;
		}
		// The position the page last heard of is a moment behind the device's, which is close enough
		await startServer({ id: t.deviceId, name: t.name, address: "", configured: false }, position());
	}

	// Playing from the browser

	function browserAddress(): URL {
		const configured = preferences.castServerAddress.trim();
		if (configured) {
			try {
				return new URL(configured.endsWith("/") ? configured : configured + "/");
			} catch {
				throw new Error("The address of this server in Preferences is not a valid URL.");
			}
		}
		const host = location.hostname;
		if (host == "localhost" || host == "127.0.0.1" || host == "[::1]" || host == "::1") {
			throw new Error("This page is open as localhost, which the device cannot reach. Set the address of this server in Preferences.");
		}
		return new URL(document.baseURI);
	}

	function absolute(url: string, base: URL): string {
		return new URL(url, base).href;
	}

	async function startBrowser() {
		message.value = null;
		starting.value = true;
		try {
			// Failing early, before the user picks a device that could not be used
			await loadSdk();
			browserAddress();

			const events = {
				changed: () => syncBrowser(),
				finished: () => onBrowserSongFinished(),
				ended: () => finish(null),
			};
			const session = await BrowserSession.request(events);
			if (!session) {
				return;
			}
			if (target.value?.kind == "server") {
				await stop();
			}
			target.value = { kind: "browser", name: session.deviceName, session };
			setStatus({ ...newStatus(), state: "connecting" });
			const entry = playback.currentTrack;
			if (entry) {
				await loadBrowserSong(entry, playback.elapsedSeconds);
			}
		} catch (e) {
			fail(describeError(e, "Could not start casting."));
		} finally {
			starting.value = false;
		}
	}

	function syncBrowser() {
		const t = target.value;
		if (t?.kind != "browser") {
			return;
		}
		const snapshot = t.session.snapshot();
		setStatus({ ...snapshot });
		if (snapshot.state != "idle") {
			playback.setElapsedSeconds(snapshot.position);
			if (snapshot.duration) {
				playback.setDuration(snapshot.duration);
			}
		}
	}

	async function loadBrowserSong(entry: PlaylistEntry, position: number) {
		const t = target.value;
		if (t?.kind != "browser") {
			return;
		}
		const contentType = castContentType(entry.path);
		if (!contentType) {
			failPlayback("This kind of file cannot be played on a Cast device. Skipping it.");
			await skipFromBrowser(entry);
			return;
		}

		const song = songs.cache.get(entry.path);
		try {
			const base = browserAddress();
			setStatus({ state: "connecting", position });
			await t.session.load({
				url: absolute(makeAudioURL(entry.path), base),
				contentType,
				title: song?.title ?? entry.path.split("/").pop(),
				artist: song?.artists?.join(", "),
				album: song?.album,
				imageUrl: song?.artwork ? absolute(makeThumbnailURL(song.artwork, "large"), base) : undefined,
				duration: song?.duration,
			}, position);
			error.value = null;
		} catch (e) {
			failPlayback(describeError(e, "The device could not play this song."));
			setStatus({ state: "idle" });
		}
	}

	async function skipFromBrowser(from: PlaylistEntry) {
		const next = playback.peekNext();
		if (next && next.key != from.key) {
			playback.next();
		} else {
			setStatus({ state: "idle" });
		}
	}

	function onBrowserSongFinished() {
		const before = playback.currentTrack;
		const next = playback.next();
		if (!next) {
			setStatus({ state: "idle", position: 0 });
		} else if (next.key == before?.key) {
			// The same song again: nothing changed for the watcher to see
			loadBrowserSong(next, 0);
		}
	}

	function endBrowser(stopDevice: boolean) {
		const t = target.value;
		if (t?.kind == "browser") {
			if (stopDevice) {
				t.session.stop();
			} else {
				t.session.dispose();
			}
		}
	}

	// What the player asks of the device

	function play() {
		const t = target.value;
		if (t?.kind == "browser") {
			t.session.play();
		} else if (t?.kind == "server") {
			setStatus({ state: "playing", position: position() });
			sendControl({ action: "play" });
		}
	}

	function pause() {
		const t = target.value;
		if (t?.kind == "browser") {
			t.session.pause();
		} else if (t?.kind == "server") {
			setStatus({ state: "paused", position: position() });
			sendControl({ action: "pause" });
		}
	}

	function seek(seconds: number) {
		const t = target.value;
		if (t?.kind == "browser") {
			t.session.seek(seconds);
		} else if (t?.kind == "server") {
			sendControl({ action: "seek", seconds });
		}
		setStatus({ position: seconds });
	}

	function setVolume(level: number) {
		const t = target.value;
		setStatus({ volume: level });
		if (t?.kind == "browser") {
			t.session.setVolume(level);
		} else if (t?.kind == "server") {
			// A slider being dragged would send a command for every pixel
			clearTimeout(volumeTimer);
			volumeTimer = setTimeout(() => sendControl({ action: "volume", level: status.value.volume }), VOLUME_SEND_DELAY_MS);
		}
	}

	async function next() {
		const t = target.value;
		if (t?.kind == "server") {
			const at = queueEntries.findIndex(e => e.key == playback.currentTrack?.key);
			if (at >= 0 && at + 1 < queueEntries.length) {
				await sendControl({ action: "next" });
			}
		} else if (t?.kind == "browser") {
			onBrowserSongFinished();
		}
	}

	async function previous() {
		const t = target.value;
		if (t?.kind == "server") {
			await sendControl({ action: "previous" });
		} else if (t?.kind == "browser") {
			const before = playback.currentTrack;
			const entry = playback.previous();
			if (entry && entry.key == before?.key) {
				await loadBrowserSong(entry, 0);
			}
		}
	}

	/** The player changed song by itself, because of a double click or the playlist */
	function trackChanged(entry: PlaylistEntry | null) {
		const t = target.value;
		if (!t || applyingRemoteSong) {
			return;
		}
		if (!entry) {
			// Nothing is selected anymore
			stop();
		} else if (t.kind == "browser") {
			loadBrowserSong(entry, 0);
		} else {
			// The entry may be the reactive copy of the one the queue was made from
			const at = queueEntries.findIndex(e => e.key == entry.key);
			if (at >= 0) {
				sendControl({ action: "jump", index: at });
			} else {
				restartServer();
			}
		}
	}

	/** Turns the cast off, and the device stops playing */
	async function stop() {
		const t = target.value;
		if (!t) {
			return;
		}
		lastPosition.value = position();
		stopPolling();
		target.value = null;
		setStatus(newStatus());
		if (t.kind == "browser") {
			t.session.stop();
		} else {
			try {
				await stopCast(t.deviceId);
			} catch {
				// Already over, or not reachable: nothing to stop
			}
		}
	}

	/** The cast is over without the user's doing */
	function finish(reason: string | null) {
		if (!target.value) {
			return;
		}
		lastPosition.value = position();
		endBrowser(false);
		stopPolling();
		target.value = null;
		setStatus(newStatus());
		if (reason) {
			fail(reason);
		}
	}

	watch(() => user.isLoggedIn, (loggedIn) => {
		if (!loggedIn) {
			finish(null);
			devices.value = [];
			serverAvailability.value = "unknown";
		}
	});

	return {
		active,
		buffering,
		deviceName,
		devices,
		duration,
		error,
		kind,
		message,
		lastPosition,
		loadingDevices,
		paused,
		serverAvailability,
		starting,
		volume,

		next,
		pause,
		play,
		position,
		previous,
		refreshDevices,
		restore,
		seek,
		setVolume,
		startBrowser,
		startServer,
		stop,
		trackChanged,
	};
});

if (import.meta.hot) {
	import.meta.hot.accept(acceptHMRUpdate(useCastStore, import.meta.hot));
}
