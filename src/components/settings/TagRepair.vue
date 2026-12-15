<template>
	<div class="grow overflow-y-auto -mx-4 px-4">
		<Section class="flex flex-col gap-4">
			<SectionTitle label="Tag Encoding" />
			<div class="max-w-3xl text-sm text-ls-600 dark:text-ds-300 flex flex-col gap-2">
				<p>
					Some MP3 files store their tags in another encoding while claiming to use Latin-1, so they show
					up as gibberish: <span class="font-mono">CafÃ©</span> instead of
					<span class="font-mono">Café</span>, or <span class="font-mono">»ÅÒÂ·Ò§</span> instead of
					<span class="font-mono">ปลายทาง</span>.
				</p>
				<p>
					Auto-detect tries every supported codepage. The same broken bytes often read as plausible text in
					several of them, so when the file name doesn't confirm one, you choose the reading that makes
					sense.
				</p>
				<p>
					Fixing a file rewrites its tags as Unicode. Only the title, artist, album artist and album are
					changed, and the audio is left as is. Each file is copied to a backup folder in the Polaris data
					directory before it is modified.
				</p>
			</div>

			<div class="flex gap-4 items-end">
				<Select v-model="modeOption" label="Detect" :options="modeOptions" data-pw="encoding" class="w-72" />
				<Button label="Scan Library" icon="search" severity="secondary" data-pw="scan" :disabled="busy"
					@click="scan" />
				<Spinner v-if="busy" />
			</div>

			<div v-if="errorText" class="text-sm text-red-600 dark:text-red-300" data-pw="tag-repair-error"
				v-text="errorText" />

			<div v-if="issues && !issues.length" class="text-sm text-ls-600 dark:text-ds-300" data-pw="no-issues">
				No broken tags found.
			</div>

			<div v-if="issues?.length" class="flex flex-col gap-2">
				<div class="flex items-center justify-between gap-4 text-sm text-ls-600 dark:text-ds-300">
					<label class="flex items-center gap-2 cursor-pointer">
						<input type="checkbox" :checked="allSelected" @change="toggleAll" />
						<span>
							{{ selected.size }} of {{ issues.length }} files selected
							<span v-if="undecidedCount" class="text-amber-600 dark:text-amber-400">
								· {{ undecidedCount }} need a choice
							</span>
						</span>
					</label>
					<Button :label="`Fix ${selected.size} Files`" icon="build" data-pw="fix"
						:disabled="busy || !selected.size" @click="fix" />
				</div>

				<!-- Stacked rather than a table: the settings panel is too narrow for five columns. -->
				<ul class="flex flex-col text-sm text-ls-700 dark:text-ds-300" data-pw="issues">
					<li v-for="issue in issues" :key="issue.path" :data-pw="`issue-${getPathTail(issue.path)}`"
						class="flex flex-col gap-1 py-3 border-t border-ls-200 dark:border-ds-700">
						<div class="flex items-center gap-2 min-w-0">
							<input type="checkbox" :checked="selected.has(issue.path)"
								:disabled="chosen.get(issue.path) === undefined || isFixed(issue)"
								v-tooltip="chosen.get(issue.path) === undefined ? 'Choose a reading first' : undefined"
								@change="toggle(issue.path)" />
							<span class="grow min-w-0 truncate font-medium" v-text="getPathTail(issue.path)"
								v-tooltip="issue.path" />
							<template v-if="chosenCandidate(issue)">
								<span v-if="chosenCandidate(issue)!.confidence == 'high'" class="shrink-0"
									v-tooltip="confidenceReason(chosenCandidate(issue)!)">High</span>
								<span v-else class="shrink-0 text-amber-600 dark:text-amber-400"
									v-tooltip="'Check this one: nothing else confirms the correction'">Medium</span>
							</template>
							<span v-else class="shrink-0 text-amber-600 dark:text-amber-400"
								v-tooltip="'These bytes read as plausible text in several codepages'">Choose a reading</span>
						</div>

						<div class="pl-6 flex flex-col gap-1">
							<!-- One reading: show it. Several: let the admin pick the one that makes sense. -->
							<div v-if="issue.candidates.length == 1" class="flex flex-col">
								<span class="text-xs font-medium text-ls-500 dark:text-ds-400"
									v-text="encodingLabel(issue.candidates[0].encoding)" />
								<FixLines :fixes="issue.candidates[0].fixes" />
							</div>
							<label v-else v-for="(candidate, index) in issue.candidates" :key="index"
								class="flex gap-2 items-start rounded-sm px-1 -mx-1"
								:class="[isFixed(issue) ? '' : 'cursor-pointer hover:bg-ls-100 dark:hover:bg-ds-800',
									chosen.get(issue.path) === index ? 'bg-accent-50 dark:bg-ds-800' : '']">
								<input type="radio" class="mt-1" :name="`reading-${issue.path}`"
									:checked="chosen.get(issue.path) === index" :disabled="isFixed(issue)"
									@change="choose(issue.path, index)" />
								<div class="flex flex-col min-w-0">
									<span class="text-xs font-medium text-ls-500 dark:text-ds-400">
										{{ encodingLabel(candidate.encoding) }}
										<span v-if="index === issue.suggested"> · suggested</span>
									</span>
									<FixLines :fixes="candidate.fixes" />
								</div>
							</label>

							<div v-if="results.get(issue.path)" v-text="resultText(results.get(issue.path))"
								:class="resultClass(results.get(issue.path))" />
						</div>
					</li>
				</ul>
			</div>
		</Section>
	</div>
</template>

<script setup lang="ts">
import { computed, defineComponent, h, PropType, ref, watch } from "vue";
import { useLocalStorage } from "@vueuse/core";

import { LegacyEncoding, RetagFile, RetagResult, TagField, TagFix, TagIssue, TagIssueCandidate, TagScanMode } from "@/api/dto";
import { getTagIssues, retag } from "@/api/endpoints";
import Button from "@/components/basic/Button.vue";
import Section from "@/components/basic/Section.vue";
import SectionTitle from "@/components/basic/SectionTitle.vue";
import Select, { SelectOption } from "@/components/basic/Select.vue";
import Spinner from "@/components/basic/Spinner.vue";
import { getPathTail } from "@/format";

const fieldLabels: Record<TagField, string> = {
	title: "Title",
	artist: "Artist",
	album_artist: "Album Artist",
	album: "Album",
};

const encodingLabels: Record<LegacyEncoding, string> = {
	thai: "Thai (Windows-874)",
	cyrillic: "Cyrillic (Windows-1251)",
	greek: "Greek (Windows-1253)",
	hebrew: "Hebrew (Windows-1255)",
	arabic: "Arabic (Windows-1256)",
	japanese: "Japanese (Shift_JIS)",
	chinese_simplified: "Chinese, Simplified (GBK)",
	chinese_traditional: "Chinese, Traditional (Big5)",
	korean: "Korean (EUC-KR)",
};

function encodingLabel(encoding?: LegacyEncoding): string {
	return encoding ? encodingLabels[encoding] : "UTF-8";
}

const modeOptions: SelectOption<TagScanMode>[] = [
	{ label: "Auto-detect (recommended)", value: "auto" },
	{ label: "UTF-8 only", value: "none" },
	...(Object.keys(encodingLabels) as LegacyEncoding[]).map(e => ({ label: `Only ${encodingLabels[e]}`, value: e })),
];

const storedMode = useLocalStorage<TagScanMode>("polaris.tag-repair.mode", "auto");
const modeOption = computed({
	get: () => modeOptions.find(o => o.value == storedMode.value) || modeOptions[0],
	set: (option) => { storedMode.value = option.value; },
});

// Broken East Asian tags often hold control characters (U+0080-U+009F) that browsers do not
// draw at all, which would make `\x83s\x83N` look like `sN`.
function showInvisible(text: string): string {
	return text.replace(/[\u0080-\u009f]/g, c => "\\x" + c.charCodeAt(0).toString(16).toUpperCase());
}

const FixLines = defineComponent({
	props: { fixes: { type: Array as PropType<TagFix[]>, required: true } },
	setup(props) {
		return () => props.fixes.map(fix => h("div", { class: "flex flex-wrap gap-x-2" }, [
			h("span", { class: "text-ls-500 dark:text-ds-400" }, fieldLabels[fix.field]),
			h("span", { class: "font-mono line-through text-ls-400 dark:text-ds-500 break-all" }, showInvisible(fix.current)),
			h("span", "→"),
			h("span", { class: "font-medium" }, fix.proposed),
		]));
	},
});

const issues = ref<TagIssue[] | null>(null);
/** Index of the chosen candidate of each issue, absent until one is chosen */
const chosen = ref(new Map<string, number>());
const selected = ref(new Set<string>());
const results = ref(new Map<string, RetagResult>());
const busy = ref(false);
const errorText = ref("");

const selectable = computed(() => (issues.value || []).filter(i => chosen.value.has(i.path) && !isFixed(i)));
const allSelected = computed(() => !!selectable.value.length && selectable.value.every(i => selected.value.has(i.path)));
const undecidedCount = computed(() => (issues.value || []).filter(i => !chosen.value.has(i.path)).length);

function chosenCandidate(issue: TagIssue): TagIssueCandidate | undefined {
	const index = chosen.value.get(issue.path);
	return index === undefined ? undefined : issue.candidates[index];
}

function confidenceReason(candidate: TagIssueCandidate): string {
	return candidate.encoding ? "The corrected title also appears in the file name" : "The text was valid UTF-8";
}

function isFixed(issue: TagIssue): boolean {
	return results.value.get(issue.path)?.status == "fixed";
}

async function scan() {
	busy.value = true;
	errorText.value = "";
	results.value = new Map();
	try {
		const found = await getTagIssues(storedMode.value);
		const nextChosen = new Map<string, number>();
		const nextSelected = new Set<string>();
		for (const issue of found) {
			if (issue.suggested !== undefined) {
				nextChosen.set(issue.path, issue.suggested);
				// Only the readings confirmed by UTF-8 or the file name are picked by default.
				if (issue.candidates[issue.suggested].confidence == "high") {
					nextSelected.add(issue.path);
				}
			}
		}
		issues.value = found;
		chosen.value = nextChosen;
		selected.value = nextSelected;
	} catch (e) {
		errorText.value = "Could not scan the library.";
	} finally {
		busy.value = false;
	}
}

// The list was found with another mode: fixing it with this one would be wrong.
watch(storedMode, () => {
	issues.value = null;
	chosen.value = new Map();
	selected.value = new Set();
	results.value = new Map();
});

function choose(path: string, index: number) {
	chosen.value = new Map(chosen.value).set(path, index);
	selected.value = new Set(selected.value).add(path);
}

function toggle(path: string) {
	const next = new Set(selected.value);
	next.has(path) ? next.delete(path) : next.add(path);
	selected.value = next;
}

function toggleAll() {
	selected.value = allSelected.value ? new Set() : new Set(selectable.value.map(i => i.path));
}

async function fix() {
	const files: RetagFile[] = (issues.value || [])
		.filter(i => selected.value.has(i.path))
		.map(i => ({ path: i.path, encoding: chosenCandidate(i)?.encoding }));
	busy.value = true;
	errorText.value = "";
	try {
		// Preview against the files themselves first: the index may be out of date.
		const preview = await retag(files, true);
		const toFix = files.filter((_, i) => preview[i]?.status == "would_fix");
		storeResults(preview.filter(r => r.status != "would_fix"));
		if (!toFix.length) {
			errorText.value = "None of the selected files need fixing anymore.";
			return;
		}
		const confirmed = window.confirm(
			`Rewrite the tags of ${toFix.length} file(s)?\n\n` +
			"A backup of each file is kept on the server, in the tag_backups folder of the Polaris data directory."
		);
		if (!confirmed) {
			return;
		}
		const written = await retag(toFix, false);
		storeResults(written);
		const next = new Set(selected.value);
		written.filter(r => r.status == "fixed").forEach(r => next.delete(r.path));
		selected.value = next;
	} catch (e) {
		errorText.value = "Something went wrong while fixing tags.";
	} finally {
		busy.value = false;
	}
}

function storeResults(list: RetagResult[]) {
	const next = new Map(results.value);
	list.forEach(r => next.set(r.path, r));
	results.value = next;
}

function resultText(result?: RetagResult): string {
	switch (result?.status) {
		case "fixed": return "Fixed";
		case "nothing_to_fix": return "Already fine";
		case "unsupported": return "Not an MP3";
		case "failed": return `Failed: ${result.error || "unknown error"}`;
		default: return "";
	}
}

function resultClass(result?: RetagResult): string {
	switch (result?.status) {
		case "fixed": return "text-green-600 dark:text-green-400";
		case "failed": return "text-red-600 dark:text-red-300";
		default: return "text-ls-500 dark:text-ds-400";
	}
}
</script>
