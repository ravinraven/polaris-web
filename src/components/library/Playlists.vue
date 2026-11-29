<template>
	<div class="flex flex-col">
		<PageHeader title="Playlists" :actions="pageActions" />
		<div v-if="importSummary" data-pw="import-report" class="mb-6 rounded-md p-4 text-sm"
			:class="importSummary.skipped ? 'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'bg-ls-100 text-ls-800 dark:bg-ds-800 dark:text-ds-200'">
			<div class="flex items-start gap-3">
				<span class="material-icons-round" v-text="importSummary.skipped ? 'warning_amber' : 'check_circle'" />
				<div class="grow min-w-0">
					<p class="font-semibold" v-text="importSummary.headline" />
					<p v-if="importSummary.skipped" class="mt-1"
						v-text="`${importSummary.skipped} ${importSummary.skipped == 1 ? 'song was' : 'songs were'} not found in your library and left out.`" />
					<details v-if="importSummary.examples.length" class="mt-2">
						<summary class="cursor-pointer">Which songs?</summary>
						<ul class="mt-1 ml-4 list-disc break-all">
							<li v-for="example of importSummary.examples" v-text="example" />
						</ul>
					</details>
				</div>
				<Button icon="close" severity="tertiary" size="sm" @click="importReport = undefined" />
			</div>
		</div>
		<div v-if="playlists.listing.length" class="grow min-h-0 flex flex-col">
			<InputText class="mb-8" v-model="filter" id="filter" placeholder="Filter" icon="filter_alt" autofocus
				clearable />
			<div ref="viewport" class="-mx-4 px-4 overflow-y-auto whitespace-nowrap">
				<div v-if="filtered?.length" class="flex flex-col overflow-x-hidden
                divide-y divide-ls-200 dark:divide-ds-700">
					<div v-for="playlist in filtered" :key="playlist.name" data-pw="saved-playlist"
						class="flex items-center first:pt-1 py-4 gap-4">
						<Button icon="play_arrow" severity="secondary" @click="play(playlist)" />
						<div class="basis-fit shrink min-w-0 pr-8 flex flex-col">
							<span @click="onPlaylistClicked(playlist)" class="cursor-pointer
								font-semibold text-sm
                                overflow-hidden text-ellipsis
                                text-ls-700 dark:text-ds-300
                                hover:text-accent-600 hover:underline">
								{{ playlist.name }}
							</span>
							<span class="mt-1 text-xs text-ls-500 dark:text-ds-500"
								v-text="formatLongDuration(playlist.duration)" />
						</div>
						<div
							class="hidden xl:inline-flex basis-1/4 grow shrink-10 overflow-hidden max-h-14 flex-wrap justify-end gap-2">
							<Badge v-for="genre of getMainGenres(playlist)" :label="genre" auto-color
								@click="onGenreClicked(genre)" />
						</div>
					</div>
				</div>
				<div v-else class="grow flex mt-40 justify-center text-center">
					<BlankStateFiller icon="filter_alt_off">
						No playlists match this filter.
					</BlankStateFiller>
				</div>
			</div>
		</div>

		<div v-else-if="isLoading" class="grow flex mt-24 items-start justify-center">
			<Spinner />
		</div>

		<Error v-else-if="error">
			Something went wrong while listing playlists.
		</Error>

		<div v-else-if="!playlists.listing.length" class="grow flex mt-40 justify-center text-center">
			<BlankStateFiller icon="music_off">
				No playlists have been saved.
			</BlankStateFiller>
		</div>
	</div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from "vue";
import { useRouter } from "vue-router";

import { ImportedPlaylist, PlaylistHeader } from "@/api/dto";
import { exportPlaylists as doExportPlaylists, getPlaylist } from "@/api/endpoints";
import Badge from "@/components/basic/Badge.vue";
import BlankStateFiller from "@/components/basic/BlankStateFiller.vue";
import Button from "@/components/basic/Button.vue";
import Error from "@/components/basic/Error.vue";
import InputText from "@/components/basic/InputText.vue";
import Spinner from "@/components/basic/Spinner.vue";
import PageHeader from "@/components/basic/PageHeader.vue";
import { formatLongDuration } from "@/format";
import { saveScrollState, useHistory } from "@/history";
import notify from "@/notify";
import { makeGenreURL } from "@/router";
import { usePlaybackStore } from "@/stores/playback";
import { usePlaylistsStore } from "@/stores/playlists";

const router = useRouter();
const playback = usePlaybackStore();
const playlists = usePlaylistsStore();

const importReport = ref<ImportedPlaylist[] | undefined>(undefined);
const MAX_EXAMPLES = 10;

// What the last import did, in words
const importSummary = computed(() => {
	const report = importReport.value;
	if (!report) {
		return undefined;
	}
	const skipped = report.reduce((total, p) => total + p.num_skipped, 0);
	const saved = report.filter(p => p.imported > 0 || p.num_skipped == 0);
	const songs = saved.reduce((total, p) => total + p.imported, 0);
	const plural = (n: number, one: string, many: string) => `${n} ${n == 1 ? one : many}`;

	let headline = `Imported ${plural(saved.length, "playlist", "playlists")} with ${plural(songs, "song", "songs")}.`;
	if (!saved.length) {
		headline = "Nothing was imported.";
	} else if (saved.length < report.length) {
		const empty = report.length - saved.length;
		headline += ` ${plural(empty, "playlist was", "playlists were")} left out because none of ${empty == 1 ? "its" : "their"} songs are in your library.`;
	}
	const examples = report.flatMap(p => p.skipped).slice(0, MAX_EXAMPLES);
	return { headline, skipped, examples };
});

const isLoading = ref(false);
const error = ref(false);

onMounted(async () => {
	try {
		isLoading.value = true;
		await playlists.fetchList();
	} catch (e) {
		error.value = true;
	}
	isLoading.value = false;
});

const viewport = useTemplateRef("viewport");

const pageActions = computed(() => [
	{ label: "Import", icon: "download", action: importPlaylists },
	{ label: "Export", icon: "upload", action: exportPlaylists, disabled: !playlists.listing.length },
]);

const filter = ref("");

const filtered = computed(() => {
	if (!playlists.listing) {
		return undefined;
	}
	const query = filter.value.toLowerCase();
	return playlists.listing.filter(p => p.name.toLowerCase().includes(query));
});

function getMainGenres(playlist: PlaylistHeader) {
	let genres = Object.entries(playlist.num_songs_by_genre).map(([genre, count]) => ({ genre, count }));
	genres.sort((a, b) => {
		if (a.count != b.count) {
			return a.count - b.count
		} else {
			return a.genre < b.genre ? 1 : -1;
		}
	}).reverse();
	let displayGenres = genres.slice(0, 5).map(({ genre }) => genre);
	return displayGenres;
}

async function play(playlist: PlaylistHeader) {
	const songs = (await getPlaylist(playlist.name)).songs.paths;
	playback.clear();
	playback.stop();
	playback.queueTracks(songs);
	playback.setName(playlist.name);
}

function onPlaylistClicked(playlist: PlaylistHeader) {
	router.push("/playlists/" + encodeURIComponent(playlist.name)).catch(err => { });
}

function onGenreClicked(name: string) {
	router.push(makeGenreURL(name));
}

function exportPlaylists() {
	doExportPlaylists().then(({ filename, payload }) => {
		const link = document.createElement("a");
		const url = window.URL.createObjectURL(payload);
		link.href = url;
		link.download = filename;
		link.click();
		URL.revokeObjectURL(url);
	});
}

function importPlaylists() {
	const input = document.createElement("input");
	input.type = "file";
	input.accept = ".m3u,.m3u8,.zip";
	input.multiple = true;
	input.onchange = async e => {
		const files = [];
		const numFiles = input.files?.length || 0;
		for (let i = 0; i < numFiles; i++) {
			const file = input.files?.item(i);
			if (!file) {
				continue;
			}
			const data = new Blob([await file.bytes()]);
			files.push({
				filename: file.name,
				content: data,
			});
		}
		try {
			importReport.value = await playlists.importPlaylists(files);
		} catch (e: any) {
			if (e instanceof Response) {
				const text = await e.text();
				const throttle = false;
				notify("Playlist Import Error", null, text, throttle);
			}
		}
	}
	input.click();
}

useHistory("playlists", [filter, saveScrollState(viewport)]);
</script>
