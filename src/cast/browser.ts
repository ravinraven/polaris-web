// Casting from the browser, with Google's Cast sender SDK.
//
// The browser asks the device to play a song at a time and follows what it reports, so playback
// stops being under control when the page is closed. Casting that goes on without the page is
// done by the server instead (see ./server.ts).
//
// The SDK is Google's script, loaded from their servers, and only when the user asks to cast
// from the browser.

const SDK_URL = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
const SDK_TIMEOUT_MS = 10_000;

// The parts of the SDK that are used here
interface RemotePlayer {
	isConnected: boolean;
	isMediaLoaded: boolean;
	isPaused: boolean;
	isMuted: boolean;
	playerState: string | null;
	currentTime: number;
	duration: number;
	volumeLevel: number;
}

interface RemotePlayerController {
	addEventListener(type: string, handler: (event: unknown) => void): void;
	removeEventListener(type: string, handler: (event: unknown) => void): void;
	playOrPause(): void;
	seek(): void;
	setVolumeLevel(): void;
	muteOrUnmute(): void;
	stop(): void;
}

interface CastSession {
	getCastDevice(): { friendlyName: string };
	getMediaSession(): { idleReason?: string | null } | null;
	loadMedia(request: unknown): Promise<string | undefined>;
	endSession(stopCasting: boolean): void;
}

interface CastContext {
	setOptions(options: unknown): void;
	requestSession(): Promise<string | undefined>;
	getCurrentSession(): CastSession | null;
	addEventListener(type: string, handler: (event: { sessionState: string }) => void): void;
	removeEventListener(type: string, handler: (event: { sessionState: string }) => void): void;
}

interface CastNamespace {
	framework: {
		CastContext: { getInstance(): CastContext };
		RemotePlayer: new () => RemotePlayer;
		RemotePlayerController: new (player: RemotePlayer) => RemotePlayerController;
		RemotePlayerEventType: { ANY_CHANGE: string, PLAYER_STATE_CHANGED: string };
		CastContextEventType: { SESSION_STATE_CHANGED: string };
		SessionState: { SESSION_ENDED: string };
	};
}

interface ChromeCastNamespace {
	cast: {
		AutoJoinPolicy: { PAGE_SCOPED: string };
		Image: new (url: string) => unknown;
		media: {
			DEFAULT_MEDIA_RECEIVER_APP_ID: string;
			StreamType: { BUFFERED: string };
			IdleReason: { FINISHED: string };
			MediaInfo: new (contentId: string, contentType: string) => Record<string, unknown>;
			MusicTrackMediaMetadata: new () => Record<string, unknown>;
			LoadRequest: new (media: unknown) => Record<string, unknown>;
		};
	};
}

declare global {
	interface Window {
		cast?: CastNamespace;
		__onGCastApiAvailable?: (available: boolean) => void;
	}
}

function sdk(): { cast: CastNamespace, chrome: ChromeCastNamespace } | undefined {
	const cast = window.cast;
	const chrome = (window as unknown as { chrome?: ChromeCastNamespace }).chrome;
	return cast?.framework && chrome?.cast?.media ? { cast, chrome } : undefined;
}

/** Whether this browser can be expected to have the Cast sender: Chrome and its relatives */
export function browserMayCast(): boolean {
	return /\b(Chrome|Chromium|CriOS|Edg)\//.test(navigator.userAgent) && !/Firefox\//.test(navigator.userAgent);
}

let loading: Promise<void> | undefined;

/** Loads Google's script, once. Rejects with the reason casting cannot be used from here */
export function loadSdk(): Promise<void> {
	if (sdk()) {
		return Promise.resolve();
	}
	if (!browserMayCast()) {
		return Promise.reject(new Error("Casting from the browser needs Chrome or Edge."));
	}
	if (!window.isSecureContext) {
		return Promise.reject(new Error("Casting from the browser needs this page to be served over HTTPS (or opened as localhost)."));
	}
	if (loading) {
		return loading;
	}

	const attempt = new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("Google's Cast script did not load in time.")), SDK_TIMEOUT_MS);
		window.__onGCastApiAvailable = (available) => {
			clearTimeout(timer);
			const found = sdk();
			if (!available || !found) {
				reject(new Error("Casting is not available in this browser."));
				return;
			}
			found.cast.framework.CastContext.getInstance().setOptions({
				receiverApplicationId: found.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
				// A page that was reloaded does not take over what an earlier page cast
				autoJoinPolicy: found.chrome.cast.AutoJoinPolicy.PAGE_SCOPED,
			});
			resolve();
		};
		const script = document.createElement("script");
		script.src = SDK_URL;
		script.async = true;
		script.onerror = () => {
			clearTimeout(timer);
			reject(new Error("Google's Cast script could not be loaded."));
		};
		document.head.appendChild(script);
	});
	// Another attempt is possible after a failure
	attempt.catch(() => { loading = undefined; });
	loading = attempt;
	return attempt;
}

export type RemoteState = "idle" | "buffering" | "playing" | "paused";

export interface BrowserMedia {
	url: string;
	contentType: string;
	title?: string;
	artist?: string;
	album?: string;
	imageUrl?: string;
	duration?: number;
}

export interface BrowserSnapshot {
	state: RemoteState;
	position: number;
	duration?: number;
	volume: number;
	muted: boolean;
}

export interface BrowserSessionEvents {
	/** Something about the device's playback changed */
	changed(): void;
	/** The song that was loaded played to its end */
	finished(): void;
	/** The cast ended: the user stopped it from the device, or lost it */
	ended(): void;
}

export class BrowserSession {
	readonly deviceName: string;

	private readonly session: CastSession;
	private readonly context: CastContext;
	private readonly player: RemotePlayer;
	private readonly controller: RemotePlayerController;
	private readonly onAnyChange: () => void;
	private readonly onStateChange: () => void;
	private readonly onSessionState: (event: { sessionState: string }) => void;
	private readonly events: BrowserSessionEvents;
	private disposed = false;

	private constructor(session: CastSession, events: BrowserSessionEvents) {
		const { cast } = sdk()!;
		this.session = session;
		this.events = events;
		this.deviceName = session.getCastDevice().friendlyName;
		this.context = cast.framework.CastContext.getInstance();
		this.player = new cast.framework.RemotePlayer();
		this.controller = new cast.framework.RemotePlayerController(this.player);

		this.onAnyChange = () => this.events.changed();
		this.onStateChange = () => {
			if (this.player.playerState === "IDLE") {
				const reason = this.session.getMediaSession()?.idleReason;
				if (reason === sdk()!.chrome.cast.media.IdleReason.FINISHED) {
					this.events.finished();
				}
			}
		};
		this.onSessionState = (event) => {
			if (event.sessionState === cast.framework.SessionState.SESSION_ENDED) {
				this.events.ended();
			}
		};

		const types = cast.framework.RemotePlayerEventType;
		this.controller.addEventListener(types.ANY_CHANGE, this.onAnyChange);
		this.controller.addEventListener(types.PLAYER_STATE_CHANGED, this.onStateChange);
		this.context.addEventListener(cast.framework.CastContextEventType.SESSION_STATE_CHANGED, this.onSessionState);
	}

	/** Lets the user pick a device in Google's dialog. Resolves to nothing if they cancel */
	static async request(events: BrowserSessionEvents): Promise<BrowserSession | undefined> {
		await loadSdk();
		const context = sdk()!.cast.framework.CastContext.getInstance();
		const failure = await context.requestSession();
		if (failure) {
			if (failure === "cancel") {
				return undefined;
			}
			throw new Error(`Could not connect to the device (${failure}).`);
		}
		const session = context.getCurrentSession();
		if (!session) {
			throw new Error("Could not connect to the device.");
		}
		return new BrowserSession(session, events);
	}

	async load(media: BrowserMedia, position: number): Promise<void> {
		const { chrome } = sdk()!;
		const info = new chrome.cast.media.MediaInfo(media.url, media.contentType);
		info.streamType = chrome.cast.media.StreamType.BUFFERED;
		if (media.duration) {
			info.duration = media.duration;
		}
		const metadata = new chrome.cast.media.MusicTrackMediaMetadata();
		metadata.title = media.title;
		metadata.artist = media.artist;
		metadata.albumName = media.album;
		if (media.imageUrl) {
			metadata.images = [new chrome.cast.Image(media.imageUrl)];
		}
		info.metadata = metadata;

		const request = new chrome.cast.media.LoadRequest(info);
		request.autoplay = true;
		request.currentTime = position;
		const failure = await this.session.loadMedia(request);
		if (failure) {
			throw new Error(`The device could not play this song (${failure}).`);
		}
	}

	snapshot(): BrowserSnapshot {
		const player = this.player;
		let state: RemoteState = "idle";
		switch (player.playerState) {
			case "PLAYING": state = "playing"; break;
			case "PAUSED": state = "paused"; break;
			case "BUFFERING": state = "buffering"; break;
		}
		return {
			state,
			position: player.currentTime || 0,
			duration: player.duration || undefined,
			volume: player.volumeLevel ?? 1,
			muted: !!player.isMuted,
		};
	}

	play() {
		if (this.player.isPaused) {
			this.controller.playOrPause();
		}
	}

	pause() {
		if (!this.player.isPaused) {
			this.controller.playOrPause();
		}
	}

	seek(seconds: number) {
		this.player.currentTime = seconds;
		this.controller.seek();
	}

	setVolume(level: number) {
		this.player.volumeLevel = level;
		this.controller.setVolumeLevel();
	}

	setMuted(muted: boolean) {
		if (this.player.isMuted !== muted) {
			this.controller.muteOrUnmute();
		}
	}

	/** Ends the cast, and the device stops playing */
	stop() {
		this.dispose();
		this.session.endSession(true);
	}

	/** Stops listening, without ending the cast */
	dispose() {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		const { cast } = sdk()!;
		const types = cast.framework.RemotePlayerEventType;
		this.controller.removeEventListener(types.ANY_CHANGE, this.onAnyChange);
		this.controller.removeEventListener(types.PLAYER_STATE_CHANGED, this.onStateChange);
		this.context.removeEventListener(cast.framework.CastContextEventType.SESSION_STATE_CHANGED, this.onSessionState);
	}
}

/** What devices can play, by file extension. Others are not worth sending. */
const CONTENT_TYPES: Record<string, string> = {
	mp3: "audio/mpeg",
	m4a: "audio/mp4",
	m4b: "audio/mp4",
	flac: "audio/flac",
	ogg: "audio/ogg",
	opus: "audio/ogg",
	wav: "audio/wav",
	webm: "audio/webm",
};

export function castContentType(path: string): string | undefined {
	const dot = path.lastIndexOf(".");
	return dot < 0 ? undefined : CONTENT_TYPES[path.slice(dot + 1).toLowerCase()];
}
