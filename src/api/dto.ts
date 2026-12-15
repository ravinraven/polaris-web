export const API_ARRAY_SEPARATOR = "\u{000C}";

export type Authorization = {
	username: string;
	token: string;
	is_admin: boolean;
};

export type InitialSetup = {
	has_any_users: boolean;
};

export type MountDir = {
	source: string;
	name: string;
};

export type User = {
	name: string;
	is_admin: boolean;
};

export type ApiKey = {
	id: string;
	label: string;
	/** Seconds since the Unix epoch. */
	created_at: number;
	/** Seconds since the Unix epoch. */
	last_used_at?: number | null;
};

export type NewApiKey = {
	label: string;
};

export type CreatedApiKey = ApiKey & {
	/** The secret key. Only returned when the key is created. */
	key: string;
};

export type NewUser = {
	name: string;
	password: string;
	admin: boolean;
};

export type UserUpdate = {
	new_password?: string;
	new_is_admin?: boolean;
};

export type Settings = {
	album_art_pattern: string;
	ddns_update_url: string;
	opensubsonic_enabled: boolean;
	chromecast_enabled: boolean;
};

export type NewSettings = {
	album_art_pattern?: string;
	ddns_update_url?: string;
	opensubsonic_enabled?: boolean;
	chromecast_enabled?: boolean;
};

// Chromecast, played from the server

export type CastDevice = {
	id: string;
	name: string;
	model?: string;
	address: string;
	configured: boolean;
};

export type CastState = "Connecting" | "Loading" | "Buffering" | "Playing" | "Paused" | "Idle";

export type CastSession = {
	device: CastDevice;
	owner: string;
	state: CastState;
	ended: boolean;
	error?: string;
	queue: string[];
	index: number;
	position: number;
	duration?: number;
	volume: number;
	muted: boolean;
};

export type StartCastInput = {
	device_id: string;
	paths: string[];
	index?: number;
	position?: number;
};

export type StartCastOutput = {
	session: CastSession;
	skipped: { path: string, reason: string }[];
};

export type CastControlInput = {
	action: "play" | "pause" | "next" | "previous" | "jump" | "seek" | "volume" | "mute";
	index?: number;
	seconds?: number;
	level?: number;
	muted?: boolean;
};

export type IndexStatus = {
	state: "OutOfDate" | "InProgress" | "UpToDate";
	last_start_time?: number,
	last_end_time?: number,
	num_songs_indexed: number,
};

export type TagField = "title" | "artist" | "album_artist" | "album";

export type LegacyEncoding = "thai" | "cyrillic" | "greek" | "hebrew" | "arabic"
	| "japanese" | "chinese_simplified" | "chinese_traditional" | "korean";

export type TagFix = {
	field: TagField;
	current: string;
	proposed: string;
	decoded_as: string;
};

export type TagIssueCandidate = {
	/** Absent when this reading only repairs UTF-8 text */
	encoding?: LegacyEncoding;
	confidence: "high" | "medium";
	fixes: TagFix[];
};

export type TagIssue = {
	path: string;
	candidates: TagIssueCandidate[];
	/** Index in `candidates`, absent when an admin has to choose */
	suggested?: number;
};

export type TagScanMode = "auto" | "none" | LegacyEncoding;

export type RetagFile = {
	path: string;
	encoding?: LegacyEncoding;
};

export type RetagStatus = "would_fix" | "fixed" | "nothing_to_fix" | "unsupported" | "failed";

export type RetagResult = {
	path: string;
	status: RetagStatus;
	error?: string;
	fixes: TagFix[];
	backup_path?: string;
};

export type RenameFileInput = {
	path: string;
	new_name: string;
};

export type RenameFileOutput = {
	path: string;
};

export type BrowserEntry = {
	is_directory: boolean;
	path: string;
};

export interface GenreHeader {
	name: string;
}

export interface Genre extends GenreHeader {
	related_genres: { [key: string]: number };
	main_artists: ArtistHeader[],
	recently_added: AlbumHeader[],
}

export interface ArtistHeader {
	name: string;
	num_albums_as_performer: number;
	num_albums_as_additional_performer: number;
	num_albums_as_composer: number;
	num_albums_as_lyricist: number;
	num_songs_by_genre: { [key: string]: number };
	num_songs: number;
}

export interface Contribution {
	performer: boolean,
	composer: boolean,
	lyricist: boolean,
}

export interface ArtistAlbum extends AlbumHeader {
	contributions: Contribution[],
}

export interface Artist extends ArtistHeader {
	albums: ArtistAlbum[]
}

export interface AlbumKey {
	artists: string[],
	name: string,
}

export interface AlbumHeader {
	name: string,
	main_artists: string[],
	artwork?: string,
	year?: number,
}

export interface Album extends AlbumHeader {
	songs: Song[],
}

export interface SongList {
	paths: string[];
	first_songs: Song[];
}

export interface Song {
	path: string;
	track_number?: number;
	disc_number?: number;
	title?: string;
	artists?: string[];
	album_artists?: string[];
	year?: number;
	album?: string;
	artwork?: string;
	duration?: number;
	lyricists?: string[];
	composers?: string[];
	genres?: string[];
	labels?: string[];
}

export type Peaks = Uint8Array;

export type SavePlaylistInput = {
	tracks: string[];
};

export interface ImportedPlaylist {
	name: string;
	/** How many songs the playlist has now */
	imported: number;
	/** Entries that match no song in the library (the first hundred), as written in the file */
	skipped: string[];
	/** How many entries match no song, including those not listed */
	num_skipped: number;
}

export interface PlaylistHeader {
	name: string;
	num_songs_by_genre: { [key: string]: number };
	duration: number;
};

export interface Playlist extends PlaylistHeader {
	songs: SongList,
};
