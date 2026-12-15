<template>
	<div class="flex flex-col">
		<PageHeader title="Settings" caption="Adjust color schemes and Polaris behavior." />
		<div class="grow min-h-0 flex gap-8">
			<!-- A list rather than tabs: it has room for every page, and groups the admin ones. -->
			<nav class="w-52 shrink-0 flex flex-col gap-6 overflow-y-auto" aria-label="Settings" data-pw="settings-nav">
				<div v-for="group in groups" :key="group.label" class="flex flex-col gap-0.5">
					<div class="px-3 mb-1 text-xs font-semibold uppercase tracking-wide text-ls-400 dark:text-ds-500"
						v-text="group.label" />
					<router-link v-for="item in group.items" :key="item.value" :to="`/settings/${item.value}`"
						:data-pw="item.value" :aria-current="item.value == category ? 'page' : undefined"
						class="h-9 flex items-center gap-3 px-3 rounded-md text-sm font-medium" :class="item.value == category
							? 'bg-accent-100 text-accent-700 dark:bg-ds-700 dark:text-ds-50'
							: 'text-ls-600 hover:bg-ls-100 hover:text-ls-900 dark:text-ds-300 dark:hover:bg-ds-700/50 dark:hover:text-ds-50'">
						<span class="material-icons-round text-lg" v-text="item.icon" aria-hidden="true" />
						<span v-text="item.label" />
					</router-link>
				</div>
			</nav>
			<div class="grow min-w-0 min-h-0 max-w-4xl flex flex-col">
				<router-view />
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';

import PageHeader from '@/components/basic/PageHeader.vue';
import { useUserStore } from '@/stores/user';

type Category = "preferences" | "api-keys" | "collection" | "users" | "ddns" | "chromecast" | "tag-repair";

type Item = { value: Category, label: string, icon: string };
type Group = { label: string, items: Item[] };

const router = useRouter();
const user = useUserStore();

const groups = computed(() => {
	const list: Group[] = [{
		label: "Personal",
		items: [
			{ value: "preferences", label: "Preferences", icon: "tune" },
			{ value: "api-keys", label: "API Keys", icon: "key" },
		],
	}];
	if (user.isAdmin) {
		list.push({
			label: "Administration",
			items: [
				{ value: "collection", label: "Collection", icon: "library_music" },
				{ value: "users", label: "Users", icon: "group" },
				{ value: "ddns", label: "Dynamic DNS", icon: "public" },
				{ value: "chromecast", label: "Chromecast", icon: "cast" },
				{ value: "tag-repair", label: "Tag Repair", icon: "build" },
			],
		});
	}
	return list;
});

// Preferences is also what `/settings` and unknown pages show.
const category = computed<Category>(() => {
	const page = router.currentRoute.value.path.split("/")[2];
	const all = groups.value.flatMap(g => g.items.map(i => i.value));
	return all.find(c => c == page) || "preferences";
});
</script>
