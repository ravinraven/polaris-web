// What an icon-only control does, by the name of its icon. Controls that need something more
// specific say so themselves.
const names: Record<string, string> = {
	play_arrow: "Play",
	pause: "Pause",
	playlist_add: "Add to queue",
	skip_previous: "Previous track",
	skip_next: "Next track",
	volume_down: "Mute",
	volume_mute: "Unmute",
	close: "Close",
	delete: "Delete",
	add: "Add",
	logout: "Sign out",
	cast: "Cast to a device",
	cast_connected: "Casting",
	clear: "Clear",
	save: "Save",
	shuffle: "Shuffle",
	filter_alt: "Filter",
	search: "Search",
	// The display modes of lists
	view_list: "List",
	view_module: "Grid",
	view_comfy: "Grid",
	compress: "Compact",
	queue: "Detailed",
};

export function iconName(icon: string | undefined): string | undefined {
	return icon ? names[icon.trim()] : undefined;
}
