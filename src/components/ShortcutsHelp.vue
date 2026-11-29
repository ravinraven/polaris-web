<template>
	<Teleport to="body">
		<div v-if="helpOpen" data-pw="shortcuts-help" class="fixed inset-0 z-200 flex items-center justify-center p-8"
			@keydown.esc.stop="closeShortcutsHelp">
			<div class="absolute inset-0 bg-black/40" @click="closeShortcutsHelp" />
			<div ref="dialog" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title" tabindex="-1"
				class="relative w-full max-w-2xl max-h-full overflow-y-auto rounded-lg shadow-xl p-8 outline-hidden
					bg-ls-0 text-ls-800 dark:bg-ds-900 dark:text-ds-200">
				<div class="flex items-center justify-between mb-6">
					<h2 id="shortcuts-title" class="text-xl font-semibold text-ls-900 dark:text-ds-0">Keyboard shortcuts</h2>
					<Button icon="close" severity="tertiary" tooltip="Close" @click="closeShortcutsHelp" />
				</div>
				<div class="grid sm:grid-cols-2 gap-x-10 gap-y-6">
					<section v-for="group of groups" :key="group.name">
						<h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-ls-500 dark:text-ds-500"
							v-text="group.name" />
						<dl class="flex flex-col gap-2 text-sm">
							<div v-for="shortcut of group.shortcuts" :key="shortcut.description"
								class="flex items-center justify-between gap-4">
								<dt v-text="shortcut.description" />
								<dd class="flex gap-1 shrink-0">
									<template v-for="(key, index) of shortcut.display" :key="key">
										<span v-if="index > 0" class="text-ls-400 dark:text-ds-600">or</span>
										<kbd class="min-w-6 text-center rounded-sm border border-ls-300 dark:border-ds-600 bg-ls-50 dark:bg-ds-800 px-1.5 py-0.5 text-xs font-mono"
											v-text="key" />
									</template>
								</dd>
							</div>
						</dl>
					</section>
				</div>
				<p class="mt-6 text-xs text-ls-500 dark:text-ds-500">
					Shortcuts do not work while you are typing in a box. Press <kbd class="font-mono">Esc</kbd> to leave it.
				</p>
			</div>
		</div>
	</Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";

import Button from "@/components/basic/Button.vue";
import { closeShortcutsHelp, helpOpen, listShortcuts, ShortcutGroup } from "@/shortcuts";

const dialog = ref<HTMLElement | null>(null);
let previouslyFocused: Element | null = null;

const ORDER: ShortcutGroup[] = ["Playback", "Navigation", "General"];

const groups = computed(() => {
	const all = listShortcuts();
	return ORDER
		.map(name => ({ name, shortcuts: all.filter(s => s.group == name) }))
		.filter(g => g.shortcuts.length);
});

// Keyboard focus moves into the dialog, and back to where it was when it closes
watch(helpOpen, async (open) => {
	if (open) {
		previouslyFocused = document.activeElement;
		await nextTick();
		dialog.value?.focus();
	} else {
		(previouslyFocused as HTMLElement | null)?.focus?.();
		previouslyFocused = null;
	}
});
</script>
